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

import {useEffect, useState, type FunctionComponent} from 'react';

import {useDebouncedCallback} from 'use-debounce';

import {DeviceSelect} from './deviceSelect';
import {InputLevel} from './inputLevel';

import * as Icon from '../../../../../components/icon';
import {Config} from '../../../../../config';
import {MediaDevicesHandler} from '../../../../../repositories/media/mediaDevicesHandler';
import {MediaStreamHandler} from '../../../../../repositories/media/mediaStreamHandler';
import {MediaType} from '../../../../../repositories/media/mediaType';
import {useMediaDevicesStore} from '../../../../../repositories/media/useMediaDevicesStore';
import {getLogger} from '../../../../../util/logger';
import {useApplicationContext} from '../../../../rootProvider';
import {PreferencesSection} from '../components/preferencesSection';

const logger = getLogger('MicrophonePreferences');

interface MicrophonePreferencesProps {
  devicesHandler: MediaDevicesHandler;
  refreshStream: () => Promise<MediaStream>;
  streamHandler: MediaStreamHandler;
  hasActiveCall: boolean;
}

const DEBOUNCE_TIMEOUT = 100;

const MicrophonePreferences: FunctionComponent<MicrophonePreferencesProps> = ({
  streamHandler,
  refreshStream,
  hasActiveCall,
}: MicrophonePreferencesProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [isRequesting, setIsRequesting] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const {audioInputDevices, audioInputDeviceId, setAudioInputDeviceId} = useMediaDevicesStore(state => {
    return {
      audioInputDevices: state.audio.input.devices,
      audioInputDeviceId: state.audio.input.activeId,
      setAudioInputDeviceId: state.setAudioInputDeviceId,
    };
  });

  const {URL: urls} = Config.getConfig();

  const requestStream = async (): Promise<void> => {
    setIsRequesting(true);
    try {
      setStream(await refreshStream());
    } catch (error: unknown) {
      if (error instanceof Error) {
        logger.warn(`Requesting MediaStream for type "${MediaType.AUDIO}" failed: ${error.message}`, {error});
      }
      setStream(null);
    } finally {
      setIsRequesting(false);
    }
  };

  // Debounce to handle rapid device changes (removeAllDevices + enumerateDevices)
  const debouncedRequestStream = useDebouncedCallback(requestStream, DEBOUNCE_TIMEOUT);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await debouncedRequestStream();
    });
  }, [audioInputDeviceId, audioInputDevices.length, debouncedRequestStream, fireAndForgetInvoker]);

  useEffect(() => {
    return () => {
      if (stream !== null && !hasActiveCall) {
        streamHandler.releaseTracksFromStream(stream);
      }
    };
  }, [hasActiveCall, stream, streamHandler]);

  return (
    <PreferencesSection title={translate('preferencesAVMicrophone')}>
      {stream === null && !isRequesting && (
        <div className="preferences-av-detail">
          <a rel="nofollow noopener noreferrer" target="_blank" href={urls.SUPPORT.DEVICE_ACCESS_DENIED}>
            {translate('preferencesAVPermissionDetail')}
          </a>
        </div>
      )}

      <DeviceSelect
        uieName="enter-microphone"
        devices={audioInputDevices}
        value={audioInputDeviceId}
        defaultDeviceName={translate('preferencesAVMicrophone')}
        icon={Icon.MicOnIcon}
        isRequesting={isRequesting}
        onChange={deviceId => {
          return setAudioInputDeviceId(deviceId);
        }}
        title={translate('preferencesAVMicrophone')}
      />
      {isRequesting ? (
        <div className="preferences-av-spinner">
          <div className="icon-spinner spin accent-text"></div>
        </div>
      ) : (
        <InputLevel className="preferences-av-meter accent-text" disabled={stream === null} mediaStream={stream} />
      )}
    </PreferencesSection>
  );
};

export {MicrophonePreferences};
