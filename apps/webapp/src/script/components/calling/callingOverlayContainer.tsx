/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import {Fragment, useEffect, type ReactNode} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {ChooseScreen} from './chooseScreen';
import {FullscreenVideoCall} from './fullscreenVideoCall';
import {useCallAlertState} from './useCallAlertState';

import {Call} from '../../repositories/calling/call';
import {CallingRepository} from '../../repositories/calling/callingRepository';
import {CallingViewMode, CallState, DesktopScreenShareMenu, MuteState} from '../../repositories/calling/callState';
import {LEAVE_CALL_REASON} from '../../repositories/calling/enum/leaveCallReason';
import {Participant} from '../../repositories/calling/participant';
import {useVideoGrid} from '../../repositories/calling/videoGridHandler';
import {MediaDevicesHandler} from '../../repositories/media/mediaDevicesHandler';
import {useMediaDevicesStore} from '../../repositories/media/useMediaDevicesStore';
import {PropertiesRepository} from '../../repositories/properties/propertiesRepository';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {CallViewTab} from '../../viewModel/callingViewModel';

interface CallingContainerProps {
  readonly propertiesRepository: PropertiesRepository;
  readonly callingRepository: CallingRepository;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly cancelScreenSelection: () => void;
  readonly callState?: CallState;
  readonly toggleScreenshare: (call: Call, desktopScreenShareMenu: DesktopScreenShareMenu) => void;
}

interface CallingContainerWithJoinedCallProps extends CallingContainerProps {
  readonly callState: CallState;
  readonly joinedCall: Call;
}

function CallingContainer(props: CallingContainerProps): ReactNode {
  const callState = isUndefined(props.callState) ? container.resolve(CallState) : props.callState;
  const {joinedCall} = useKoSubscribableChildren(callState, ['joinedCall']);

  if (isUndefined(joinedCall)) {
    return null;
  }

  return <CallingContainerWithJoinedCall {...props} callState={callState} joinedCall={joinedCall} />;
}

function CallingContainerWithJoinedCall({
  propertiesRepository,
  callingRepository,
  fireAndForgetInvoker,
  cancelScreenSelection,
  callState,
  joinedCall,
  toggleScreenshare,
}: CallingContainerWithJoinedCallProps): ReactNode {
  const mediaDevicesHandler = container.resolve(MediaDevicesHandler);
  const {activeCallViewTab, hasAvailableScreensToShare, desktopScreenShareMenu, viewMode} = useKoSubscribableChildren(
    callState,
    ['activeCallViewTab', 'hasAvailableScreensToShare', 'desktopScreenShareMenu', 'viewMode'],
  );

  const isFullScreenOrDetached = [CallingViewMode.DETACHED_WINDOW, CallingViewMode.FULL_SCREEN].includes(viewMode);

  const {
    maximizedParticipant,
    state: currentCallState,
    muteState,
  } = useKoSubscribableChildren(joinedCall, ['maximizedParticipant', 'state', 'muteState']);

  const isMuted = muteState !== MuteState.NOT_MUTED;

  useEffect(() => {
    if (currentCallState === undefined) {
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await callingRepository.setViewModeMinimized();
      });
    }
  }, [callingRepository, currentCallState, fireAndForgetInvoker]);

  const videoGrid = useVideoGrid(joinedCall);

  const changePage = (newPage: number, call: Call): void => {
    return callingRepository.changeCallPage(call, newPage);
  };

  const {clearShowAlert} = useCallAlertState();

  const leave = (call: Call): void => {
    callingRepository.setViewModeMinimized();
    callingRepository.leaveCall(call.conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
    callState.activeCallViewTab(CallViewTab.ALL);
    call.maximizedParticipant(null);
    clearShowAlert();
  };

  const setMaximizedParticipant = (call: Call, participant: Participant | null): void => {
    call.maximizedParticipant(participant);
  };

  const setActiveCallViewTab = (tab: CallViewTab): void => {
    callState.activeCallViewTab(tab);
    if (tab === CallViewTab.ALL) {
      callingRepository.requestCurrentPageVideoStreams(joinedCall);
    }
  };

  const {setVideoInputDeviceId, setAudioInputDeviceId, setAudioOutputDeviceId} = useMediaDevicesStore(state => {
    return {
      setVideoInputDeviceId: state.setVideoInputDeviceId,
      setAudioInputDeviceId: state.setAudioInputDeviceId,
      setAudioOutputDeviceId: state.setAudioOutputDeviceId,
    };
  });

  const switchCameraInput = (deviceId: string): void => {
    setVideoInputDeviceId(deviceId);
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await callingRepository.refreshVideoInput();
    });
  };

  const switchMicrophoneInput = (deviceId: string): void => {
    setAudioInputDeviceId(deviceId);
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await callingRepository.refreshAudioInput();
    });
  };

  const switchSpeakerOutput = (deviceId: string): void => {
    setAudioOutputDeviceId(deviceId);
    callingRepository.refreshAudioOutput();
  };

  const sendEmoji = (emoji: string, call: Call): void => {
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await callingRepository.sendInCallEmoji(emoji, call);
    });
  };

  const sendHandRaised = (isHandUp: boolean, call: Call): void => {
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await callingRepository.sendInCallHandRaised(isHandUp, call);
    });
  };

  const toggleCamera = (call: Call): void => {
    return callingRepository.toggleCamera(call);
  };

  const toggleMute = (call: Call, muteState: boolean): void => {
    return callingRepository.muteCall(call, muteState);
  };

  const conversation = joinedCall.conversation;

  if (isNullOrUndefined(conversation) || conversation.isSelfUserRemoved()) {
    return null;
  }

  const toggleScreenShare = (call: Call): void => {
    toggleScreenshare(call, DesktopScreenShareMenu.DETACHED_WINDOW);
  };

  const isScreenshareActive =
    hasAvailableScreensToShare && desktopScreenShareMenu === DesktopScreenShareMenu.DETACHED_WINDOW;

  return (
    <Fragment>
      {isFullScreenOrDetached && videoGrid?.grid.length > 0 && (
        <FullscreenVideoCall
          key={conversation.id}
          videoGrid={videoGrid}
          call={joinedCall}
          activeCallViewTab={activeCallViewTab}
          conversation={conversation}
          canShareScreen={callingRepository.supportsScreenSharing}
          maximizedParticipant={maximizedParticipant}
          propertiesRepository={propertiesRepository}
          callingRepository={callingRepository}
          mediaDevicesHandler={mediaDevicesHandler}
          isMuted={isMuted}
          muteState={muteState}
          isChoosingScreen={isScreenshareActive}
          sendEmoji={sendEmoji}
          sendHandRaised={sendHandRaised}
          switchCameraInput={switchCameraInput}
          switchMicrophoneInput={switchMicrophoneInput}
          switchSpeakerOutput={switchSpeakerOutput}
          switchVideoBackgroundEffect={effect => {
            return callingRepository.switchVideoBackgroundEffect(effect);
          }}
          fireAndForgetInvoker={fireAndForgetInvoker}
          setMaximizedParticipant={setMaximizedParticipant}
          setActiveCallViewTab={setActiveCallViewTab}
          toggleMute={toggleMute}
          toggleCamera={toggleCamera}
          toggleScreenshare={toggleScreenShare}
          leave={leave}
          changePage={changePage}
        />
      )}

      {isScreenshareActive && (
        <ChooseScreen cancelSelection={cancelScreenSelection} choose={callingRepository.onChooseScreen} />
      )}
    </Fragment>
  );
}

export {CallingContainer};
