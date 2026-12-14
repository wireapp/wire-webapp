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
import {isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import ko from 'knockout';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';

import {REASON as CALL_REASON, STATE as CALL_STATE} from '@wireapp/avs';
import {Availability} from '@wireapp/protocol-messaging';

import {QualifiedId} from '../apiClient/user/qualifiedId';
import '../components/calling/chooseScreen';
import {PrimaryModal} from '../components/modals/primaryModal';
import type {PrimaryModalTranslatedMessage} from '../components/modals/primaryModal/primaryModalTranslatedMessage';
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
import type {User} from '../repositories/entity/user/user';
import type {ElectronDesktopCapturerSource} from '../repositories/media/desktopCapturerSource';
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
import type {Translate} from '../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../util/qualifiedId';
import {safeWindowOpen} from '../util/sanitizationUtil';
import {WebAppEvents} from '../webAppEvents';

const callStateSettleDelayInMilliseconds = 1000;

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

      this.fireAndForgetInvoker.fireAndForget(() => {
        return audioRepository.loop(soundId).then(() => {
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
      toggleScreenshare: (call, desktopScreenShareMenu): Promise<void> => {
        const operation = (async (): Promise<void> => {
          const selfParticipant = call.getSelfParticipant();
          if (!isUndefined(selfParticipant) && selfParticipant.sharesScreen()) {
            return this.callingRepository.toggleScreenshare(call);
          }

          const showScreenSelection = (): Promise<void> => {
            this.callState.desktopScreenShareMenu(desktopScreenShareMenu);
            return new Promise(resolve => {
              this.callingRepository.onChooseScreen = (deviceId: string): void => {
                setScreenInputDeviceId(deviceId);
                this.callState.selectableScreens([]);
                this.callState.selectableWindows([]);
                resolve();
              };
              this.fireAndForgetInvoker.fireAndForget(async () => {
                const sources: ElectronDesktopCapturerSource[] = await this.mediaDevicesHandler.getScreenSources();
                if (sources.length === 1) {
                  this.callingRepository.onChooseScreen(sources[0].id);
                  return;
                }
                this.callState.selectableScreens(
                  sources.filter(source => {
                    return source.id.startsWith('screen');
                  }),
                );
                this.callState.selectableWindows(
                  sources.filter(source => {
                    return source.id.startsWith('window');
                  }),
                );
              });
            });
          };

          const screenSelectionPromise = this.mediaStreamHandler.selectScreenToShare(showScreenSelection);
          screenSelectionPromise
            .then(() => {
              this.fireAndForgetInvoker.fireAndForget(async () => {
                await this.callingRepository.toggleScreenshare(call);
              });
            })
            .catch((error: unknown) => {
              this.fireAndForgetInvoker.fireAndForget(async () => {
                throw error;
              });
            });
        })();

        this.fireAndForgetInvoker.fireAndForget(() => {
          return operation;
        });

        return operation;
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
}
