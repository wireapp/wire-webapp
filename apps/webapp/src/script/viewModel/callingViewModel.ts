/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import ko from 'knockout';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';

import {REASON as CALL_REASON, STATE as CALL_STATE} from '@wireapp/avs';
import {Availability} from '@wireapp/protocol-messaging';

import {QualifiedId} from '../apiClient/user/qualifiedId';
import '../components/calling/chooseScreen';
import {PrimaryModal} from '../components/modals/primaryModal';
import type {PrimaryModalTranslatedMessage} from '../components/modals/primaryModal/primaryModalTypes';
import {Config} from '../config';
import type {AudioRepository} from '../repositories/audio/audioRepository';
import {AudioType} from '../repositories/audio/audioType';
import type {Call} from '../repositories/calling/call';
import {CallingRepository} from '../repositories/calling/callingRepository';
import type {CallMediaChoice} from '../repositories/calling/callMediaChoice';
import {CallState, DesktopScreenShareMenu} from '../repositories/calling/callState';
import {LEAVE_CALL_REASON} from '../repositories/calling/enum/leaveCallReason';
import {isMeetingConversation} from '../repositories/conversation/conversationSelectors';
import {ConversationState} from '../repositories/conversation/conversationState';
import {ConversationVerificationState} from '../repositories/conversation/conversationVerificationState';
import type {Conversation} from '../repositories/entity/conversation';
import type {User} from '../repositories/entity/user';
import type {MediaDevicesHandler} from '../repositories/media/mediaDevicesHandler';
import type {MediaStreamHandler} from '../repositories/media/mediaStreamHandler';
import {mediaDevicesStore} from '../repositories/media/useMediaDevicesStore';
import {isPermissionGranted} from '../repositories/permission/permissionHandlers';
import {PermissionType} from '../repositories/permission/permissionType';
import {PropertiesRepository} from '../repositories/properties/propertiesRepository';
import {PROPERTIES_TYPE} from '../repositories/properties/propertiesType';
import type {TeamRepository} from '../repositories/team/teamRepository';
import {TeamState} from '../repositories/team/teamState';
import {ROLE} from '../repositories/user/userPermission';
import {type Translate} from '../util/localizerUtil';
import {matchQualifiedIds} from '../util/qualifiedId';
import {safeWindowOpen} from '../util/sanitizationUtil';
import {WebAppEvents} from '../webAppEvents';

const callStateSettleDelayInMilliseconds = 1000;

type ActiveScreenShareSelection = {
  readonly call: Call;
  readonly selectionId: number;
  readonly subscriptions: readonly ko.Subscription[];
};

export interface CallActions {
  answer: (call: Call, media?: CallMediaChoice) => Promise<boolean>;
  changePage: (newPage: number, call: Call) => void;
  leave: (call: Call) => void;
  reject: (call: Call) => void;
  startAudio: (conversationEntity: Conversation, media?: CallMediaChoice) => Promise<boolean>;
  switchCameraInput: (deviceId: string) => void;
  switchScreenInput: (deviceId: string) => void;
  toggleCamera: (call: Call) => void;
  toggleMute: (call: Call, muteState: boolean) => void;
  toggleScreenshare: (call: Call, desktopScreenShareMenu: DesktopScreenShareMenu) => void;
}

export enum CallViewTab {
  ALL = 'all',
  SPEAKERS = 'speakers',
}

const MAX_USERS_TO_CALL_WITHOUT_CONFIRM = Config.getConfig().FEATURE.MAX_USERS_TO_PING_WITHOUT_ALERT;

export class CallingViewModel {
  readonly activeCalls: ko.PureComputed<Call[]>;
  readonly callActions: CallActions;
  readonly isSelfVerified: ko.Computed<boolean>;
  private screenShareSelectionGeneration = 0;
  private activeScreenShareSelection: ActiveScreenShareSelection | undefined;

  constructor(
    readonly callingRepository: CallingRepository,
    readonly audioRepository: AudioRepository,
    readonly mediaDevicesHandler: MediaDevicesHandler,
    readonly mediaStreamHandler: MediaStreamHandler,
    readonly teamRepository: TeamRepository,
    readonly propertiesRepository: PropertiesRepository,
    private readonly selfUser: ko.Observable<User>,
    private readonly translate: Translate,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly conversationState = container.resolve(ConversationState),
    readonly callState = container.resolve(CallState),
    private readonly teamState = container.resolve(TeamState),
  ) {
    const {setVideoInputDeviceId, setScreenInputDeviceId} = mediaDevicesStore.getState();
    this.isSelfVerified = ko.pureComputed(() => {
      return selfUser().is_verified();
    });
    this.activeCalls = ko.pureComputed(() => {
      return this.callState.calls().filter(call => {
        const {conversation} = call;
        if (conversation.isSelfUserRemoved()) {
          return false;
        }

        return call.reason() !== CALL_REASON.ANSWERED_ELSEWHERE;
      });
    });

    const toggleState = async (): Promise<void> => {
      const conversation = this.conversationState.activeConversation();
      if (!isUndefined(conversation)) {
        const isActiveCall = this.callingRepository.findCall(conversation.qualifiedId);

        if (!isUndefined(isActiveCall)) {
          this.callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.ELECTRON_TRAY_MENU_MESSAGE);
          return;
        }

        await handleCallAction(conversation);
      }
    };

    amplify.subscribe(WebAppEvents.CALL.STATE.TOGGLE, toggleState); // This event needs to be kept, it is sent by the wrapper

    const ring = (call: Call): void => {
      if (isMeetingConversation(call.conversation)) {
        return;
      }

      const sounds: Partial<Record<CALL_STATE, AudioType>> = {
        [CALL_STATE.INCOMING]: AudioType.INCOMING_CALL,
        [CALL_STATE.OUTGOING]: AudioType.OUTGOING_CALL,
      };
      const initialCallState = call.state();
      const soundId = sounds[initialCallState];
      if (soundId === undefined || typeof call.reason() !== 'undefined') {
        return;
      }

      this.fireAndForgetInvoker.fireAndForget(async () => {
        await audioRepository.loop(soundId);
        const stateSubscription = ko.computed(() => {
          const shouldStopSound = call.state() !== initialCallState || !isUndefined(call.reason());
          if (shouldStopSound) {
            window.setTimeout(() => {
              audioRepository.stop(soundId);
              stateSubscription.dispose();
            });
          }
        });
      });
    };

    const startCall = async (conversation: Conversation, media?: CallMediaChoice): Promise<boolean> => {
      const canStart = await this.canInitiateCall(conversation.qualifiedId, {
        action: this.translate('modalCallSecondOutgoingAction'),
        message: this.translate('modalCallSecondOutgoingMessage'),
        title: this.translate('modalCallSecondOutgoingHeadline'),
      });

      if (!canStart) {
        return false;
      }

      const call =
        media !== undefined
          ? await this.callingRepository.startCall(conversation, media)
          : await this.callingRepository.startCall(conversation);
      if (call === undefined) {
        return false;
      }

      ring(call);
      return true;
    };

    const answerCall = async (call: Call, media?: CallMediaChoice): Promise<boolean> => {
      const canAnswer = await this.canInitiateCall(call.conversation.qualifiedId, {
        action: this.translate('modalCallSecondIncomingAction'),
        message: this.translate('modalCallSecondIncomingMessage'),
        title: this.translate('modalCallSecondIncomingHeadline'),
      });
      if (!canAnswer) {
        return false;
      }

      if (media !== undefined) {
        await this.callingRepository.answerCall(call, undefined, media);
      } else {
        await this.callingRepository.answerCall(call);
      }

      const currentCall = this.callingRepository.findCall(call.conversation.qualifiedId);
      return !isUndefined(currentCall) && currentCall.reason() !== CALL_REASON.ERROR;
    };

    const hasSoundlessCallsEnabled = (): boolean => {
      return this.propertiesRepository.getPreference(PROPERTIES_TYPE.CALL.ENABLE_SOUNDLESS_INCOMING_CALLS);
    };

    const hasJoinedCall = (): boolean => {
      return this.callState.joinedCall() !== undefined;
    };

    this.callingRepository.onIncomingCall(async (call: Call) => {
      const shouldRing = this.selfUser().availability() !== Availability.Type.AWAY;
      if (shouldRing && (!hasSoundlessCallsEnabled() || !hasJoinedCall())) {
        ring(call);
      }
    });

    const showE2EICallModal = (conversationEntity: Conversation, media?: CallMediaChoice): void => {
      PrimaryModal.show(
        PrimaryModal.type.CONFIRM,
        {
          primaryAction: {
            action: async () => {
              conversationEntity.mlsVerificationState(ConversationVerificationState.UNVERIFIED);

              if (shouldShowMaxUsersToCallModal(conversationEntity)) {
                showMaxUsersToCallModalWithoutConfirm(conversationEntity);
              } else {
                await startCall(conversationEntity, media);
              }
            },
            text: this.translate('conversation.E2EICallAnyway'),
          },
          secondaryAction: {
            action: noop,
            text: this.translate('conversation.E2EICancel'),
          },
          text: {
            message: this.translate('conversation.E2EIDegradedInitiateCall'),
            title: this.translate('conversation.E2EIConversationNoLongerVerified'),
          },
        },
        undefined,
        this.translate,
      );
    };

    const showMaxUsersToCallModalWithoutConfirm = (conversationEntity: Conversation, media?: CallMediaChoice): void => {
      const memberCount = conversationEntity.participating_user_ets().length;

      PrimaryModal.show(
        PrimaryModal.type.WITHOUT_TITLE,
        {
          preventClose: true,
          primaryAction: {
            action: async () => {
              return await startCall(conversationEntity, media);
            },
            text: this.translate('groupCallModalPrimaryBtnName'),
          },
          secondaryAction: {
            text: this.translate('modalConfirmSecondary'),
          },
          text: {
            translatedMessage: {
              compatibilityReplacements: [],
              components: [],
              kind: 'translation',
              layout: 'group-call-description',
              translationKey: 'groupCallConfirmationModalTitle',
              values: [
                {
                  alternatePlaceholders: [],
                  placeholder: 'memberCount',
                  runtimeText: memberCount.toString(),
                },
              ],
            } satisfies PrimaryModalTranslatedMessage,
            closeBtnLabel: this.translate('groupCallModalCloseBtnLabel'),
          },
        },
        undefined,
        this.translate,
      );
    };

    const shouldShowMaxUsersToCallModal = (conversationEntity: Conversation): boolean => {
      return (
        !conversationEntity.isMeeting() &&
        conversationEntity.participating_user_ets().length > MAX_USERS_TO_CALL_WITHOUT_CONFIRM
      );
    };

    const handleCallAction = async (conversationEntity: Conversation, media?: CallMediaChoice): Promise<boolean> => {
      const isE2EIDegraded = conversationEntity.mlsVerificationState() === ConversationVerificationState.DEGRADED;

      if (isE2EIDegraded) {
        showE2EICallModal(conversationEntity, media);
        return false;
      }

      if (shouldShowMaxUsersToCallModal(conversationEntity)) {
        showMaxUsersToCallModalWithoutConfirm(conversationEntity, media);
        return false;
      }

      return startCall(conversationEntity, media);
    };

    this.callActions = {
      answer: async (call: Call, media?: CallMediaChoice) => {
        if (call.isConference && !this.callingRepository.supportsConferenceCalling) {
          PrimaryModal.show(
            PrimaryModal.type.ACKNOWLEDGE,
            {
              primaryAction: {
                action: () => {
                  this.callingRepository.rejectCall(call.conversation.qualifiedId);
                },
              },
              text: {
                message: `${this.translate('modalConferenceCallNotSupportedMessage')} ${this.translate(
                  'modalConferenceCallNotSupportedJoinMessage',
                )}`,
                title: this.translate('modalConferenceCallNotSupportedHeadline'),
              },
            },
            undefined,
            this.translate,
          );
          return false;
        }

        return answerCall(call, media);
      },
      changePage: (newPage, call) => {
        this.callingRepository.changeCallPage(call, newPage);
      },
      leave: ({conversation}: Call) => {
        this.callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
        callState.activeCallViewTab(CallViewTab.ALL);
      },
      reject: ({conversation}: Call) => {
        this.callingRepository.rejectCall(conversation.qualifiedId);
      },
      startAudio: async (conversationEntity: Conversation, media?: CallMediaChoice) => {
        const conferenceCallingEnabledState = this.teamState.isConferenceCallingEnabled;
        const isConferenceCallingEnabled =
          typeof conferenceCallingEnabledState === 'function'
            ? conferenceCallingEnabledState()
            : conferenceCallingEnabledState;
        if ((conversationEntity.isGroupOrChannel() || conversationEntity.isMeeting()) && !isConferenceCallingEnabled) {
          this.showRestrictedConferenceCallingModal();
          return false;
        }

        return handleCallAction(conversationEntity, media);
      },
      switchCameraInput: (deviceId: string) => {
        setVideoInputDeviceId(deviceId);
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.callingRepository.refreshVideoInput();
        });
      },
      switchScreenInput: (deviceId: string) => {
        setScreenInputDeviceId(deviceId);
      },
      toggleCamera: (call: Call) => {
        this.callingRepository.toggleCamera(call);
      },
      toggleMute: (call: Call, muteState: boolean) => {
        this.callingRepository.muteCall(call, muteState);
      },
      toggleScreenshare: (call, desktopScreenShareMenu): void => {
        if (!this.isCallAttemptActive(call)) {
          this.onCancelScreenSelection();
          return;
        }

        const isAlreadySharingScreen = call.getSelfParticipant().sharesScreen();
        if (isAlreadySharingScreen) {
          this.onCancelScreenSelection();
          this.fireAndForgetInvoker.fireAndForget(async () => {
            if (!this.isCallAttemptActive(call)) {
              return;
            }

            await this.callingRepository.toggleScreenshare(call);
          });
          return;
        }

        const selectionId = this.beginScreenShareSelection();

        this.fireAndForgetInvoker.fireAndForget(async () => {
          let didShowDesktopScreenSelection = false;

          const showScreenSelection = async (): Promise<void> => {
            didShowDesktopScreenSelection = true;
            this.beginDesktopScreenSelection(selectionId, call, desktopScreenShareMenu);

            let sources: Awaited<ReturnType<MediaDevicesHandler['getScreenSources']>>;
            try {
              sources = await this.mediaDevicesHandler.getScreenSources();
            } catch (error: unknown) {
              this.cancelScreenShareSelection(selectionId);
              throw error;
            }

            if (!this.isActiveScreenShareSelection(selectionId)) {
              return;
            }

            const screenSources = sources.filter(source => {
              return source.id.startsWith('screen');
            });
            const windowSources = sources.filter(source => {
              return source.id.startsWith('window');
            });
            const firstValidSource = screenSources.at(0) ?? windowSources.at(0);
            if (isUndefined(firstValidSource)) {
              this.cancelScreenShareSelection(selectionId);
              return;
            }

            if (sources.length === 1) {
              this.callingRepository.onChooseScreen(firstValidSource.id);
              return;
            }

            this.callState.selectableScreens(screenSources);
            this.callState.selectableWindows(windowSources);
          };

          await this.mediaStreamHandler.selectScreenToShare(showScreenSelection);

          if (!didShowDesktopScreenSelection && this.isCurrentScreenShareSelection(selectionId)) {
            this.finishNativeScreenSelection(selectionId, call);
          }
        });
      },
    };
  }

  /**
   * Will reject or leave the call depending on the state of the call.
   * @param activeCall - the call to gracefully tear down
   */
  private async gracefullyTeardownCall(activeCall: Call): Promise<void> {
    const {conversation} = activeCall;
    if (activeCall.state() === CALL_STATE.INCOMING) {
      this.callingRepository.rejectCall(conversation.qualifiedId);
    } else {
      this.callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_TO_JOIN_ANOTHER_CALL);
    }
    // We want to wait a bit to be sure the call have been tear down properly
    await new Promise(resolve => {
      return setTimeout(resolve, callStateSettleDelayInMilliseconds);
    });
  }

  /**
   * Will make sure everything is ready for a call to start/be joined in the given conversation.
   * If there is another ongoing call, the user will be asked to first leave that other call before starting a new call.
   *
   * @param conversationId - the conversation in which the call should be started/joined
   * @param warningStrings - the strings to display in case there is already an active call
   * @returns true if the call can be started, false otherwise
   */
  private canInitiateCall(
    conversationId: QualifiedId,
    warningStrings: {action: string; message: string; title: string},
  ): Promise<boolean> {
    const idleCallStates = [CALL_STATE.INCOMING, CALL_STATE.NONE, CALL_STATE.UNKNOWN];
    const otherActiveCall = this.callState.calls().find(call => {
      return (
        !matchQualifiedIds(call.conversation.qualifiedId, conversationId) && !idleCallStates.includes(call.state())
      );
    });
    if (isUndefined(otherActiveCall)) {
      return Promise.resolve(true);
    }

    return new Promise(resolve => {
      PrimaryModal.show(
        PrimaryModal.type.CONFIRM,
        {
          primaryAction: {
            action: async () => {
              await this.gracefullyTeardownCall(otherActiveCall);
              resolve(true);
            },
            text: warningStrings.action,
          },
          secondaryAction: {
            action: () => {
              return resolve(false);
            },
          },
          text: {
            message: warningStrings.message,
            title: warningStrings.title,
          },
        },
        undefined,
        this.translate,
      );
    });
  }

  private showRestrictedConferenceCallingModal(): void {
    if (this.teamState.isInTeam(this.selfUser())) {
      if (this.selfUser().teamRole() === ROLE.OWNER) {
        PrimaryModal.show(
          PrimaryModal.type.CONFIRM,
          {
            primaryAction: {
              action: () => {
                safeWindowOpen(Config.getConfig().URL.TEAMS_BILLING);
              },
              text: this.translate('callingRestrictedConferenceCallOwnerModalUpgradeButton'),
            },
            text: {
              translatedMessage: {
                compatibilityReplacements: [],
                components: [
                  {
                    className: 'modal__text__read-more',
                    dataUieName: 'read-more-pricing',
                    href: Config.getConfig().URL.PRICING,
                    kind: 'link',
                    legacyClosingTokens: [],
                    legacyOpeningTokens: [],
                    markerName: 'link',
                    rel: 'nofollow noopener noreferrer',
                    target: '_blank',
                  },
                ],
                kind: 'translation',
                layout: 'default',
                translationKey: 'callingRestrictedConferenceCallOwnerModalDescription',
                values: [
                  {
                    alternatePlaceholders: [],
                    placeholder: 'brandName',
                    runtimeText: Config.getConfig().BRAND_NAME,
                  },
                ],
              },
              title: this.translate('callingRestrictedConferenceCallOwnerModalTitle'),
            },
          },
          undefined,
          this.translate,
        );
      } else {
        PrimaryModal.show(
          PrimaryModal.type.ACKNOWLEDGE,
          {
            text: {
              message: this.translate('callingRestrictedConferenceCallTeamMemberModalDescription'),
              title: this.translate('callingRestrictedConferenceCallTeamMemberModalTitle'),
            },
          },
          undefined,
          this.translate,
        );
      }
    } else {
      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          text: {
            translatedMessage: {
              compatibilityReplacements: [],
              components: [],
              kind: 'translation',
              layout: 'default',
              translationKey: 'callingRestrictedConferenceCallPersonalModalDescription',
              values: [
                {
                  alternatePlaceholders: [],
                  placeholder: 'brandName',
                  runtimeText: Config.getConfig().BRAND_NAME,
                },
              ],
            },
            title: this.translate('callingRestrictedConferenceCallPersonalModalTitle'),
          },
        },
        undefined,
        this.translate,
      );
    }
  }

  isIdle(call: Call): boolean {
    return call.state() === CALL_STATE.NONE;
  }

  isOutgoing(call: Call): boolean {
    return call.state() === CALL_STATE.OUTGOING;
  }

  isConnecting(call: Call): boolean {
    return call.state() === CALL_STATE.ANSWERED;
  }

  isIncoming(call: Call): boolean {
    return call.state() === CALL_STATE.INCOMING;
  }

  isOngoing(call: Call): boolean {
    return call.state() === CALL_STATE.MEDIA_ESTAB;
  }

  getConversationById(conversationId: QualifiedId): Conversation | undefined {
    return this.conversationState.findConversation(conversationId);
  }

  hasAccessToCamera(): boolean {
    return isPermissionGranted(PermissionType.CAMERA);
  }

  readonly onCancelScreenSelection = (): void => {
    this.cancelScreenShareSelection();
  };

  private beginScreenShareSelection(): number {
    this.cancelScreenShareSelection();

    return this.screenShareSelectionGeneration;
  }

  private beginDesktopScreenSelection(
    selectionId: number,
    call: Call,
    desktopScreenShareMenu: DesktopScreenShareMenu,
  ): void {
    if (!this.isCurrentScreenShareSelection(selectionId)) {
      return;
    }

    if (!this.isCallAttemptActive(call)) {
      this.cancelScreenShareSelection(selectionId);
      return;
    }

    const callingViewModel = this;
    function cancelSelectionWhenCallIsInactive(): void {
      if (!callingViewModel.isCallAttemptActive(call)) {
        callingViewModel.cancelScreenShareSelection(selectionId);
      }
    }

    const subscriptions = [
      call.endedAt.subscribe(cancelSelectionWhenCallIsInactive),
      this.callState.calls.subscribe(cancelSelectionWhenCallIsInactive),
    ];

    this.activeScreenShareSelection = {call, selectionId, subscriptions};
    this.callState.desktopScreenShareMenu(desktopScreenShareMenu);
    this.callingRepository.onChooseScreen = (screenId: string): void => {
      this.chooseScreenForSelection(selectionId, screenId);
    };
  }

  private chooseScreenForSelection(selectionId: number, screenId: string): void {
    if (!this.isActiveScreenShareSelection(selectionId)) {
      return;
    }

    if (!isNonEmptyString(screenId)) {
      this.cancelScreenShareSelection(selectionId);
      return;
    }

    const activeScreenShareSelection = this.activeScreenShareSelection;
    if (isUndefined(activeScreenShareSelection)) {
      return;
    }

    this.finishScreenShareSelection(selectionId);
    mediaDevicesStore.getState().setScreenInputDeviceId(screenId);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      if (!this.isCallAttemptActive(activeScreenShareSelection.call)) {
        return;
      }

      await this.callingRepository.toggleScreenshare(activeScreenShareSelection.call);
    });
  }

  private finishNativeScreenSelection(selectionId: number, call: Call): void {
    if (!this.isCurrentScreenShareSelection(selectionId)) {
      return;
    }

    if (!this.isCallAttemptActive(call)) {
      this.cancelScreenShareSelection(selectionId);
      return;
    }

    this.finishScreenShareSelection(selectionId);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      if (!this.isCallAttemptActive(call)) {
        return;
      }

      await this.callingRepository.toggleScreenshare(call);
    });
  }

  private finishScreenShareSelection(selectionId: number): void {
    if (!this.isCurrentScreenShareSelection(selectionId)) {
      return;
    }

    this.screenShareSelectionGeneration += 1;
    this.disposeActiveScreenShareSelection();
    this.callingRepository.onChooseScreen = noop;
    this.clearScreenShareSelectionState();
  }

  private cancelScreenShareSelection(selectionId?: number): void {
    const shouldCancelSelection = isUndefined(selectionId) || this.isCurrentScreenShareSelection(selectionId);
    if (!shouldCancelSelection) {
      return;
    }

    this.screenShareSelectionGeneration += 1;
    this.disposeActiveScreenShareSelection();
    this.callingRepository.onChooseScreen = noop;
    this.clearScreenShareSelectionState();
  }

  private disposeActiveScreenShareSelection(): void {
    const activeScreenShareSelection = this.activeScreenShareSelection;
    if (!isUndefined(activeScreenShareSelection)) {
      activeScreenShareSelection.subscriptions.forEach(subscription => {
        subscription.dispose();
      });
    }

    this.activeScreenShareSelection = undefined;
  }

  private clearScreenShareSelectionState(): void {
    this.callState.selectableScreens([]);
    this.callState.selectableWindows([]);
    this.callState.desktopScreenShareMenu(DesktopScreenShareMenu.NONE);
  }

  private isCurrentScreenShareSelection(selectionId: number): boolean {
    return this.screenShareSelectionGeneration === selectionId;
  }

  private isCallAttemptActive(call: Call): boolean {
    const currentCall = this.callingRepository.findCall(call.conversation.qualifiedId);
    const isSameCallAttempt = currentCall === call;
    const hasNotEnded = call.endedAt() === 0;

    return isSameCallAttempt && hasNotEnded;
  }

  private isActiveScreenShareSelection(selectionId: number): boolean {
    const activeSelection = this.activeScreenShareSelection;
    if (isUndefined(activeSelection)) {
      return false;
    }

    if (activeSelection.selectionId !== selectionId) {
      return false;
    }

    if (!this.isCallAttemptActive(activeSelection.call)) {
      this.cancelScreenShareSelection(selectionId);
      return false;
    }

    return this.isCurrentScreenShareSelection(selectionId);
  }
}
