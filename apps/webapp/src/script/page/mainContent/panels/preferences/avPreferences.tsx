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

import {memo, type FunctionComponent} from 'react';

import {container} from 'tsyringe';

import {AudioOutPreferences} from './avPreferences/audioOutPreferences';
import {CallOptions} from './avPreferences/callOptions';
import {CameraPreferences} from './avPreferences/cameraPreferences';
import {MicrophonePreferences} from './avPreferences/microphonePreferences';
import {SaveCallLogs} from './avPreferences/saveCallLogs';
import {SendCallLogs} from './avPreferences/sendCallLogs';
import {PreferencesPage} from './components/preferencesPage';
import {PreferencesSection} from './components/preferencesSection';
import {useCameraReloadOnCallEnd} from './useCameraReloadOnCallEnd';

import {sendCallLogsFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {useInitializeMediaDevices} from '../../../../hooks/useInitializeMediaDevices';
import type {CallingRepository} from '../../../../repositories/calling/callingRepository';
import {MediaConstraintsHandler} from '../../../../repositories/media/mediaConstraintsHandler';
import {MediaDevicesHandler} from '../../../../repositories/media/mediaDevicesHandler';
import type {MediaDeviceType} from '../../../../repositories/media/mediaDeviceType';
import {MediaStreamHandler} from '../../../../repositories/media/mediaStreamHandler';
import type {PropertiesRepository} from '../../../../repositories/properties/propertiesRepository';
import {useApplicationContext} from '../../../rootProvider';

interface AVPreferencesProps {
  callingRepository: CallingRepository;
  propertiesRepository: PropertiesRepository;
  videoInputDevices: MediaDeviceInfo[];
  videoInputDeviceId: string;
  setVideoInputDeviceId: (id: string) => void;
  deviceSupport: Pick<
    Record<MediaDeviceType, boolean>,
    MediaDeviceType.AUDIO_INPUT | MediaDeviceType.AUDIO_OUTPUT | MediaDeviceType.VIDEO_INPUT
  >;
}

const AVPreferencesComponent: FunctionComponent<AVPreferencesProps> = ({
  propertiesRepository,
  callingRepository,
  deviceSupport,
  videoInputDevices,
  videoInputDeviceId,
  setVideoInputDeviceId,
}: AVPreferencesProps) => {
  const {fireAndForgetInvoker, translate, isFeatureToggleEnabled} = useApplicationContext();
  const devicesHandler = container.resolve(MediaDevicesHandler);
  const constraintsHandler = container.resolve(MediaConstraintsHandler);
  const streamHandler = container.resolve(MediaStreamHandler);
  const {shouldReloadCamera} = useCameraReloadOnCallEnd(callingRepository);
  const {areMediaDevicesInitialized} = useInitializeMediaDevices({devicesHandler, fireAndForgetInvoker, streamHandler});

  return (
    <PreferencesPage title={translate('preferencesAV')}>
      {!areMediaDevicesInitialized && (
        <div className="preferences-av-spinner-select">
          <div className="icon-spinner spin accent-text"></div>
        </div>
      )}
      {areMediaDevicesInitialized && deviceSupport.audioinput && (
        <MicrophonePreferences
          {...{devicesHandler, streamHandler}}
          refreshStream={() => {
            return callingRepository.refreshAudioInput();
          }}
          hasActiveCall={callingRepository.hasActiveCall()}
        />
      )}
      {areMediaDevicesInitialized && deviceSupport.audiooutput && (
        <AudioOutPreferences
          translate={translate}
          refreshCallOutputSpeaker={() => {
            return callingRepository.refreshAudioOutput();
          }}
          hasActiveCall={callingRepository.hasActiveCall()}
        />
      )}
      {areMediaDevicesInitialized && deviceSupport.videoinput && (
        <CameraPreferences
          videoInputDevices={videoInputDevices}
          videoInputDeviceId={videoInputDeviceId}
          setVideoInputDeviceId={setVideoInputDeviceId}
          key={`camera-${shouldReloadCamera}`} // Force remount when call ends
          {...{streamHandler}}
          refreshStream={() => {
            return callingRepository.refreshVideoInput();
          }}
          hasActiveCameraStream={callingRepository.hasActiveCameraStream()}
        />
      )}
      <CallOptions
        {...{constraintsHandler, propertiesRepository}}
        hasActiveCall={callingRepository.hasActiveCall}
        refreshAudioInput={() => {
          return callingRepository.refreshAudioInput();
        }}
      />
      {callingRepository.supportsCalling && (
        <PreferencesSection title={translate('preferencesOptionsCallLogs')}>
          <SaveCallLogs callingRepository={callingRepository} />
          {isFeatureToggleEnabled(sendCallLogsFeatureToggleName) && (
            <SendCallLogs callingRepository={callingRepository} />
          )}
        </PreferencesSection>
      )}
    </PreferencesPage>
  );
};
export const AVPreferences = memo(AVPreferencesComponent);
