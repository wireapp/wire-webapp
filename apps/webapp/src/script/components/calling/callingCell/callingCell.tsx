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

import React, {useCallback, useEffect, useRef, type FunctionComponent} from 'react';

import {isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {CALL_TYPE, REASON as CALL_REASON, STATE as CALL_STATE} from '@wireapp/avs';

import {callingContainer} from './callingCell.styles';
import {CallingControls} from './callingControls/callingControls';
import {CallingHeader} from './callingHeader/callingHeader';
import {usePressSpaceToUnmute} from './usePressSpaceToUnmute/usePressSpaceToUnmute';

import {Config} from '../../../config';
import {useConversationCall} from '../../../hooks/useConversationCall';
import {useNoInternetCallGuard} from '../../../hooks/useNoInternetCallGuard/useNoInternetCallGuard';
import {useUserPropertyValue} from '../../../hooks/useUserProperty';
import {useApplicationContext} from '../../../page/rootProvider';
import {useAppMainState, ViewType} from '../../../page/state';
import type {Call} from '../../../repositories/calling/call';
import type {CallingRepository} from '../../../repositories/calling/callingRepository';
import {CallingViewMode, CallState, MuteState} from '../../../repositories/calling/callState';
import type {Participant} from '../../../repositories/calling/participant';
import {useVideoGrid} from '../../../repositories/calling/videoGridHandler';
import {PropertiesRepository} from '../../../repositories/properties/propertiesRepository';
import {PROPERTIES_TYPE} from '../../../repositories/properties/propertiesType';
import {TeamState} from '../../../repositories/team/teamState';
import {generateConversationUrl} from '../../../router/routeGenerator';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {isEnterKey, isSpaceOrEnterKey} from '../../../util/keyboardUtil';
import {getLogger} from '../../../util/logger';
import {CallActions, CallViewTab} from '../../../viewModel/callingViewModel';
import {WebAppEvents} from '../../../webAppEvents';
import {useAppNotification} from '../../appNotification/appNotification';
import {ConversationClassifiedBar} from '../../classifiedBar/classifiedBar';
import * as Icon from '../../icon';
import {useMeetingNotificationStore} from '../../meeting/meetingNotificationStore/meetingNotificationStore';
import {GroupVideoGrid} from '../groupVideoGrid';
import {useCallAlertState} from '../useCallAlertState';

interface VideoCallProps {
  hasAccessToCamera?: boolean;
  teamState?: TeamState;
  conversationDisplayName?: string;
}

interface AnsweringControlsProps {
  call: Call;
  callActions: CallActions;
  callingRepository: CallingRepository;
  propertiesRepository: PropertiesRepository;
  isFullUi?: boolean;
  callState?: CallState;
  classifiedDomains?: string[];
  isTemporaryUser?: boolean;
  setMaximizedParticipant?: (participant: Participant | null) => void;
  isNotificationHostVisible?: boolean;
}

export type CallingCellProps = VideoCallProps & AnsweringControlsProps;

export type CallLabel = {dataUieName: string; text: string};

const logger = getLogger('CallingCell');
export const CallingCell: FunctionComponent<CallingCellProps> = ({
  classifiedDomains,
  isTemporaryUser,
  call,
  callActions,
  isFullUi = false,
  hasAccessToCamera,
  conversationDisplayName,
  callingRepository,
  propertiesRepository,
  setMaximizedParticipant,
  isNotificationHostVisible = true,
  teamState = container.resolve(TeamState),
  callState = container.resolve(CallState),
}: CallingCellProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {conversation} = call;
  const {reason, state, isCbrEnabled, startedAt, maximizedParticipant, muteState} = useKoSubscribableChildren(call, [
    'reason',
    'state',
    'isCbrEnabled',
    'startedAt',
    'maximizedParticipant',
    'pages',
    'currentPage',
    'muteState',
  ]);

  const {
    isGroupOrChannel,
    isChannel,
    isMeeting,
    participating_user_ets: userEts,
    selfUser,
    display_name: conversationName,
  } = useKoSubscribableChildren(conversation, [
    'isGroupOrChannel',
    'isChannel',
    'isMeeting',
    'participating_user_ets',
    'selfUser',
    'display_name',
  ]);
  const {activeCallViewTab, viewMode} = useKoSubscribableChildren(callState, ['activeCallViewTab', 'viewMode']);
  const hasMeetingNotifications = useMeetingNotificationStore(state => {
    return state.notifications.length > 0;
  });

  const guardCall = useNoInternetCallGuard({
    description: translate('callNotEstablishedDescription'),
    descriptionPoints: [
      translate('callNotEstablishedDescriptionPoint1'),
      translate('callNotEstablishedDescriptionPoint2'),
      translate('callNotEstablishedDescriptionPoint3'),
    ],
    title: translate('callNotEstablishedTitle'),
    translate,
  });
  const {isCallConnecting} = useConversationCall(conversation);

  // Ref for immediate synchronous protection from multiple clicks
  const isAnsweringRef = useRef(false);

  const selfParticipant = call.getSelfParticipant();

  const {sharesCamera: selfSharesCamera, hasActiveVideo: selfHasActiveVideo} = useKoSubscribableChildren(
    selfParticipant,
    ['sharesCamera', 'hasActiveVideo'],
  );

  const {activeSpeakers} = useKoSubscribableChildren(call, ['activeSpeakers']);

  const isVideoCall = call.initialType === CALL_TYPE.VIDEO;
  const isDetachedWindow = viewMode === CallingViewMode.DETACHED_WINDOW;
  const isFullScreen = viewMode === CallingViewMode.FULL_SCREEN;

  const isMuted = muteState !== MuteState.NOT_MUTED;
  const isCurrentlyMuted = useCallback(() => {
    return muteState === MuteState.SELF_MUTED;
  }, [muteState]);

  const isDeclined =
    reason !== undefined &&
    reason !== null &&
    [CALL_REASON.STILL_ONGOING, CALL_REASON.ANSWERED_ELSEWHERE].includes(reason);

  const isOutgoing = state === CALL_STATE.OUTGOING;
  const isIncoming = state === CALL_STATE.INCOMING;
  const isConnecting = state === CALL_STATE.ANSWERED;
  const isOngoing = state === CALL_STATE.MEDIA_ESTAB;

  useEffect(() => {
    logger.info('Call popup mounted', {conversationId: conversation.qualifiedId});
    return () => {
      logger.info('Call popup unmounted', {conversationId: conversation.qualifiedId});
    };
  }, [call, conversation]);

  useEffect(() => {
    logger.info('Call popup display state', {
      conversationId: conversation.qualifiedId,
      state,
      reason,
      viewMode,
      isFullUi,
      visible: !isFullScreen && (!isDeclined || isTemporaryUser === true),
      notificationsDisabled: conversation.showNotificationsNothing(),
    });
  }, [call, conversation, state, reason, viewMode, isFullUi, isFullScreen, isDeclined, isTemporaryUser]);

  // Reset local state when call state changes from incoming
  if (isAnsweringRef.current && !isIncoming) {
    isAnsweringRef.current = false;
  }

  // Button is disabled if either local state or call state indicates answering
  const isAnswerButtonDisabled = isAnsweringRef.current || isCallConnecting;

  const callStatus: Partial<Record<CALL_STATE, CallLabel>> = {
    [CALL_STATE.OUTGOING]: {
      dataUieName: 'call-label-outgoing',
      text: translate('callStateOutgoing'),
    },
    [CALL_STATE.INCOMING]: {
      dataUieName: 'call-label-incoming',
      text: translate('callStateIncoming'),
    },
    [CALL_STATE.ANSWERED]: {
      dataUieName: 'call-label-connecting',
      text: translate('callStateConnecting'),
    },
  };

  const currentCallStatus = callStatus[state];

  const showNoCameraPreview = hasAccessToCamera !== true && isVideoCall && !isOngoing;

  const videoGrid = useVideoGrid(call);

  const isGroupCall = isGroupOrChannel || isMeeting;
  const resolvedConversationName = conversationDisplayName ?? conversationName;
  const conversationParticipants = isUndefined(selfUser) ? userEts : userEts.concat(selfUser);
  const conversationUrl = generateConversationUrl(conversation.qualifiedId);

  const isOutgoingVideoCall = isOutgoing && selfSharesCamera;

  const toggleMute = useCallback(
    (shouldMute: boolean) => {
      return callActions.toggleMute(call, shouldMute);
    },
    [call, callActions],
  );

  const isPressSpaceToUnmutePreferenceEnabled =
    useUserPropertyValue(() => {
      return propertiesRepository.getPreference(PROPERTIES_TYPE.CALL.ENABLE_PRESS_SPACE_TO_UNMUTE);
    }, WebAppEvents.PROPERTIES.UPDATE.CALL.ENABLE_PRESS_SPACE_TO_UNMUTE) === true;
  const isPressSpaceToUnmuteEnabled =
    isPressSpaceToUnmutePreferenceEnabled && Config.getConfig().FEATURE.ENABLE_PRESS_SPACE_TO_UNMUTE;

  usePressSpaceToUnmute({
    callState,
    toggleMute,
    isMuted: isCurrentlyMuted,
    enabled: isPressSpaceToUnmuteEnabled,
    notificationMessage: translate('videoCallParticipantPressSpaceToUnmuteNotification'),
  });

  const screenSharingEndedNotification = useAppNotification({
    message: translate('videoCallScreenShareEnded'),
    activeWindow: window,
  });

  useEffect(() => {
    const screenSharingEndedHandler = (): void => {
      screenSharingEndedNotification.show();
    };

    window.addEventListener(WebAppEvents.CALL.SCREEN_SHARING_ENDED, screenSharingEndedHandler);

    return () => {
      window.removeEventListener(WebAppEvents.CALL.SCREEN_SHARING_ENDED, screenSharingEndedHandler);
    };
  }, [screenSharingEndedNotification]);

  const handleMaximizeKeydown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!isOngoing) {
        return;
      }
      if (isSpaceOrEnterKey(event.key)) {
        fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
          await callingRepository.setViewModeFullScreen();
        });
      }
    },
    [callingRepository, fireAndForgetInvoker, isOngoing],
  );

  const handleMaximizeClick = useCallback(() => {
    if (!isOngoing) {
      return;
    }
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await callingRepository.setViewModeFullScreen();
    });
  }, [callingRepository, fireAndForgetInvoker, isOngoing]);

  const {setCurrentView} = useAppMainState(state => {
    return state.responsiveView;
  });
  const {showAlert, clearShowAlert} = useCallAlertState();

  const answerCall = useCallback(() => {
    if (isAnsweringRef.current || isAnswerButtonDisabled) {
      return;
    }

    isAnsweringRef.current = true;

    guardCall(async () => {
      try {
        await callActions.answer(call);
        isAnsweringRef.current = false;
        setCurrentView(ViewType.MOBILE_LEFT_SIDEBAR);
      } catch {
        isAnsweringRef.current = false;
      }
    });
  }, [call, callActions, guardCall, isAnswerButtonDisabled, setCurrentView]);

  const answerOrRejectCall = useCallback(
    (event: KeyboardEvent) => {
      const answerCallShortcut = !event.shiftKey && event.ctrlKey && isEnterKey(event);
      const hangUpCallShortcut = event.ctrlKey && event.shiftKey && isEnterKey(event);

      const removeEventListener = (): void => {
        return window.removeEventListener('keydown', answerOrRejectCall);
      };

      if (answerCallShortcut || hangUpCallShortcut) {
        event.preventDefault();
        event.stopPropagation();
      }

      if (answerCallShortcut) {
        answerCall();
        removeEventListener();
      }

      if (hangUpCallShortcut) {
        callActions.reject(call);
        removeEventListener();
      }
    },
    [answerCall, call, callActions],
  );

  useEffect(() => {
    if (isIncoming) {
      // Capture will be dispatched to registered element before being dispatched to any EventTarget beneath it in the DOM Tree.
      // It's needed because when someone is calling we need to change order of shortcuts to the top of keyboard usage.
      // If we didn't pass this prop other Event Listeners will be dispatched in same time.
      document.addEventListener('keydown', answerOrRejectCall, {capture: true});

      return () => {
        document.removeEventListener('keydown', answerOrRejectCall, {capture: true});
      };
    }

    return () => {
      clearShowAlert();
    };
  }, [answerOrRejectCall, clearShowAlert, isIncoming]);

  const call1To1StartedAlert = translate(
    isOutgoingVideoCall ? 'startedVideoCallingAlert' : 'startedAudioCallingAlert',
    {
      conversationName: resolvedConversationName,
      cameraStatus: translate(selfSharesCamera ? 'cameraStatusOn' : 'cameraStatusOff'),
    },
  );

  const onGoingCallAlert = translate(isOutgoingVideoCall ? 'ongoingVideoCall' : 'ongoingAudioCall', {
    conversationName: resolvedConversationName,
    cameraStatus: translate(selfSharesCamera ? 'cameraStatusOn' : 'cameraStatusOff'),
  });

  const callGroupStartedAlert = translate(
    isOutgoingVideoCall ? 'startedVideoGroupCallingAlert' : 'startedGroupCallingAlert',
    {
      conversationName: resolvedConversationName,
      cameraStatus: translate(selfSharesCamera ? 'cameraStatusOn' : 'cameraStatusOff'),
    },
  );

  const onGoingGroupCallAlert = translate(isOutgoingVideoCall ? 'ongoingGroupVideoCall' : 'ongoingGroupAudioCall', {
    conversationName: resolvedConversationName,
    cameraStatus: translate(selfSharesCamera ? 'cameraStatusOn' : 'cameraStatusOff'),
  });

  const toggleDetachedWindow = (): void => {
    if (isDetachedWindow) {
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await callingRepository.setViewModeMinimized();
      });
      return;
    }
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await callingRepository.setViewModeDetached();
    });
  };

  if (isFullScreen) {
    return null;
  }

  return (
    <div css={callingContainer(isNotificationHostVisible && hasMeetingNotifications)}>
      {isIncoming && (
        <p role="alert" className="visually-hidden">
          {translate('callConversationAcceptOrDecline', {conversationName: resolvedConversationName})}
        </p>
      )}

      {(!isDeclined || isTemporaryUser === true) && (
        <div
          className="conversation-list-calling-cell-background"
          data-uie-name="item-call"
          data-uie-id={conversation.id}
          data-uie-value={conversation.display_name()}
        >
          {muteState === MuteState.REMOTE_MUTED && isFullUi && (
            <div className="conversation-list-calling-cell__info-bar">{translate('muteStateRemoteMute')}</div>
          )}

          <CallingHeader
            isMeeting={isMeeting}
            isGroupCall={isGroupCall}
            isChannel={isChannel}
            isOngoing={isOngoing}
            showAlert={showAlert}
            isVideoCall={isVideoCall}
            clearShowAlert={clearShowAlert}
            conversationUrl={conversationUrl}
            callStartedAlert={isGroupCall ? callGroupStartedAlert : call1To1StartedAlert}
            ongoingCallAlert={isGroupCall ? onGoingGroupCallAlert : onGoingCallAlert}
            isTemporaryUser={isTemporaryUser === true}
            conversationParticipants={conversationParticipants}
            conversationName={resolvedConversationName}
            currentCallStatus={currentCallStatus}
            startedAt={startedAt}
            isCbrEnabled={isCbrEnabled}
            toggleDetachedWindow={toggleDetachedWindow}
            isDetachedWindow={isDetachedWindow}
            conversationID={conversation.id}
            isConversationLinkDisabled={call.isSelfCallGuest}
          />

          {(isOngoing || selfHasActiveVideo) && !isDetachedWindow && videoGrid?.grid?.length > 0 && isFullUi ? (
            <>
              {!isDetachedWindow && (
                <div
                  className="group-video__minimized-wrapper"
                  onClick={handleMaximizeClick}
                  onKeyDown={handleMaximizeKeydown}
                  role="button"
                  tabIndex={TabIndex.FOCUSABLE}
                  aria-label={translate('callMaximizeLabel')}
                >
                  <GroupVideoGrid
                    grid={activeCallViewTab === CallViewTab.ALL ? videoGrid : {grid: activeSpeakers, thumbnail: null}}
                    minimized
                    maximizedParticipant={maximizedParticipant}
                    selfParticipant={selfParticipant}
                    call={call}
                    setMaximizedParticipant={setMaximizedParticipant}
                  />

                  {isOngoing && (
                    <div className="group-video__minimized-wrapper__overlay" data-uie-name="do-maximize-call">
                      <Icon.FullscreenIcon />
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            showNoCameraPreview &&
            isFullUi && (
              <div
                className="group-video__minimized-wrapper group-video__minimized-wrapper--no-camera-access"
                data-uie-name="label-no-camera-access-preview"
              >
                {translate('callNoCameraAccess')}
              </div>
            )
          )}

          {classifiedDomains !== undefined && (
            <ConversationClassifiedBar conversation={conversation} classifiedDomains={classifiedDomains} />
          )}

          <CallingControls
            answerCall={answerCall}
            call={call}
            callActions={callActions}
            isFullUi={isFullUi}
            isMuted={isMuted}
            isConnecting={isConnecting}
            isDetachedWindow={isDetachedWindow}
            isIncoming={isIncoming}
            isOutgoing={isOutgoing}
            isDeclined={isDeclined}
            isGroup={isGroupCall}
            isVideoCall={isVideoCall}
            isOngoing={isOngoing}
            selfParticipant={selfParticipant}
            disableScreenButton={!callingRepository.supportsScreenSharing}
            teamState={teamState}
            supportsVideoCall={conversation.supportsVideoCall(call.isConference)}
            isAnswerButtonDisabled={isAnswerButtonDisabled}
          />
        </div>
      )}
    </div>
  );
};
