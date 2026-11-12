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

import {memo, useCallback, useEffect, useRef, useState, type FunctionComponent} from 'react';

import {useDebouncedCallback} from 'use-debounce';

import {DeviceSelect} from './deviceSelect';

import * as Icon from '../../../../../components/icon';
import {NoCameraMessage} from '../../../../../components/noCameraMessage';
import {Config} from '../../../../../config';
import {MediaStreamHandler} from '../../../../../repositories/media/mediaStreamHandler';
import {MediaType} from '../../../../../repositories/media/mediaType';
import {useMediaDevicesStore} from '../../../../../repositories/media/useMediaDevicesStore';
import {
  createReactTranslationMarker,
  renderReactTranslation,
} from '../../../../../util/localizerUtil/reactLocalizerUtil';
import type {Translate} from '../../../../../util/localizerUtil/translationTypes';
import {getLogger} from '../../../../../util/logger';
import {useApplicationContext} from '../../../../rootProvider';
import {PreferencesSection} from '../components/preferencesSection';

const logger = getLogger('CameraPreferences');

interface CameraPreferencesProps {
  hasActiveCameraStream: boolean;
  refreshStream: () => Promise<MediaStream | void>;
  streamHandler: MediaStreamHandler;
  videoInputDevices: MediaDeviceInfo[];
  videoInputDeviceId: string;
  setVideoInputDeviceId: (id: string) => void;
}

const DEBOUNCE_TIMEOUT = 100;

const CameraPreferencesComponent: FunctionComponent<CameraPreferencesProps> = ({
  streamHandler,
  refreshStream,
  hasActiveCameraStream,
  videoInputDevices,
  videoInputDeviceId,
  setVideoInputDeviceId,
}: CameraPreferencesProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [isRequesting, setIsRequesting] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const videoElement = useRef<HTMLVideoElement>(null);

  const {URL: urls, BRAND_NAME: brandName} = Config.getConfig();

  const requestStream = useCallback(async () => {
    setIsRequesting(true);
    try {
      // we should be able to change camera from preferences page in middle of the call
      if (hasActiveCameraStream) {
        const refreshedStream = await refreshStream();
        if (refreshedStream === undefined || refreshedStream === null) {
          throw new Error('No stream returned');
        }
        setStream(refreshedStream);
      } else {
        const stream = await streamHandler.requestMediaStream(false, true, false, false);
        if (stream === undefined || stream === null) {
          throw new Error('No stream returned');
        }
        setStream(stream);
      }
    } catch (error: unknown) {
      if (error instanceof Error) {
        logger.warn(`Requesting MediaStream for type "${MediaType.VIDEO}" failed: ${error.message}`, {error});
      }
      setStream(null);
    } finally {
      setIsRequesting(false);
    }
  }, [hasActiveCameraStream, refreshStream, streamHandler]);

  // Debounce to handle rapid device changes (removeAllDevices + enumerateDevices)
  const debouncedRequestStream = useDebouncedCallback(() => {
    fireAndForgetInvoker.fireAndForget(requestStream);
  }, DEBOUNCE_TIMEOUT);

  const cleanUpVideoSrc = (): void => {
    if (videoElement.current !== null) {
      videoElement.current.srcObject = null;
    }
  };

  useEffect(() => {
    debouncedRequestStream();
  }, [videoInputDeviceId, videoInputDevices.length, debouncedRequestStream]);

  useEffect(() => {
    if (videoElement.current !== null && stream !== null) {
      cleanUpVideoSrc();

      // Attach the new stream (autoPlay attribute handles playback)
      videoElement.current.srcObject = stream;
    }

    // Cleanup function to properly detach stream when component unmounts or stream changes
    return () => {
      cleanUpVideoSrc();
    };
  }, [stream]);

  useEffect(() => {
    return () => {
      if (stream !== null && !hasActiveCameraStream) {
        streamHandler.releaseTracksFromStream(stream);
      }
    };
  }, [hasActiveCameraStream, stream, streamHandler]);

  return (
    <PreferencesSection title={translate('preferencesAVCamera')}>
      {stream === null && !isRequesting && (
        <div className="preferences-av-detail">
          <a rel="nofollow noopener noreferrer" target="_blank" href={urls.SUPPORT.DEVICE_ACCESS_DENIED}>
            {translate('preferencesAVPermissionDetail')}
          </a>
        </div>
      )}
      <DeviceSelect
        uieName="enter-camera"
        devices={videoInputDevices}
        value={videoInputDeviceId}
        defaultDeviceName={translate('preferencesAVCamera')}
        icon={Icon.CameraIcon}
        isRequesting={isRequesting}
        onChange={deviceId => {
          return setVideoInputDeviceId(deviceId);
        }}
        title={translate('preferencesAVCamera')}
      />

      {isRequesting ? (
        <div className="preferences-av-video-disabled">
          <div className="icon-spinner spin accent-text" />
        </div>
      ) : (
        <>
          {stream !== null ? (
            <video className="preferences-av-video mirror" autoPlay playsInline muted ref={videoElement} />
          ) : (
            <div className="preferences-av-video-disabled">
              <NoCameraMessage brandName={brandName} translate={translate} />
              <button
                type="button"
                className="button-reset-default preferences-av-video-disabled__try-again"
                onClick={requestStream}
                data-uie-name="do-try-again-preferences-av"
              >
                {translate('preferencesAVTryAgain')}
              </button>
            </div>
          )}
        </>
      )}
    </PreferencesSection>
  );
};

export const CameraPreferences = memo(CameraPreferencesComponent);
