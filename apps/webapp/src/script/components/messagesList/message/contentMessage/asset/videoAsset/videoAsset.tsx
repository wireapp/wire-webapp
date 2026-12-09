/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {useCallback, useEffect, useRef, useState, type FunctionComponent} from 'react';

import {isUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {container} from 'tsyringe';

import {useApplicationContext} from '../../../../../../page/rootProvider';
import {AssetError} from '../../../../../../repositories/assets/assetError';
import {AssetRepository} from '../../../../../../repositories/assets/assetRepository';
import {AssetTransferState} from '../../../../../../repositories/assets/assetTransferState';
import type {ContentMessage} from '../../../../../../repositories/entity/message/contentMessage';
import type {FileAsset as FileAssetType} from '../../../../../../repositories/entity/message/fileAsset';
import {TeamState} from '../../../../../../repositories/team/teamState';
import {Button, ButtonVariant} from '../../../../../../uiKit/inputs/button/button';
import {TabIndex} from '../../../../../../uiKit/utils/enums';
import {useTimeout} from '../../../../../../uiKit/utils/useTimeout';
import {useKoSubscribableChildren} from '../../../../../../util/componentUtil';
import {formatSeconds} from '../../../../../../util/timeUtil';
import {useEffectRef} from '../../../../../../util/useEffectRef';
import {RestrictedVideo} from '../../../../../asset/restrictedVideo';
import {MediaButton} from '../common/mediaButton/mediaButton';
import {SeekBar} from '../common/seekBar/seekBar';
import {AssetUrl, useAssetTransfer} from '../common/useAssetTransfer/useAssetTransfer';
import {FileAsset} from '../fileAsset/fileAsset';

interface VideoAssetProps {
  assetRepository?: AssetRepository;
  isQuote?: boolean;
  message: ContentMessage;
  teamState?: TeamState;
  isFocusable?: boolean;
}

const hideControlsDelayMilliseconds = 2000;

const VideoAsset: FunctionComponent<VideoAssetProps> = ({
  message,
  isQuote,
  teamState = container.resolve(TeamState),
  assetRepository = container.resolve(AssetRepository),
  isFocusable = true,
}: VideoAssetProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const asset = message.getFirstAsset() as FileAssetType;
  const {isObfuscated} = useKoSubscribableChildren(message, ['isObfuscated']);
  const {preview_resource: assetPreviewResource} = useKoSubscribableChildren(asset, ['preview_resource']);
  const [videoPlaybackError, setVideoPlaybackError] = useState(false);
  const [videoTimeRest, setVideoTimeRest] = useState<number>(0);
  const [videoPreview, setVideoPreview] = useState<AssetUrl>();
  const [videoSrc, setVideoSrc] = useState<AssetUrl>();
  const [videoElement, setVideoElement] = useEffectRef<HTMLVideoElement>();
  const [isVideoLoaded, setIsVideoLoaded] = useState(false);

  const {isFileSharingReceivingEnabled} = useKoSubscribableChildren(teamState, ['isFileSharingReceivingEnabled']);
  const [displaySmall, setDisplaySmall] = useState(isQuote === true);
  const {transferState, isUploading, isPendingUpload, uploadProgress, cancelUpload, getAssetUrl, downloadAsset} =
    useAssetTransfer(message, assetRepository);

  const [hideControls, setHideControls] = useState(false);
  const hideControlsCallback = useCallback(() => {
    return setHideControls(true);
  }, []);
  const {removeTimeout, startTimeout} = useTimeout(hideControlsCallback, hideControlsDelayMilliseconds);

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      return videoPreview?.dispose();
    };
  }, [videoPreview]);

  useEffect(() => {
    return () => {
      return videoSrc?.dispose();
    };
  }, [videoSrc]);

  useEffect(() => {
    if (isUndefined(assetPreviewResource) || !isFileSharingReceivingEnabled) {
      setVideoPreview(undefined);
      return;
    }

    let cancelled = false;

    fireAndForgetInvoker.fireAndForget(async () => {
      await getAssetUrl(assetPreviewResource).then(url => {
        if (cancelled) {
          url.dispose();
          return;
        }

        setVideoPreview(url);
      });
    });

    return () => {
      cancelled = true;
    };
  }, [assetPreviewResource, getAssetUrl, isFileSharingReceivingEnabled, fireAndForgetInvoker]);

  // Initial check if video is supported with `canPlayType` method, which checks for MIME type, e.g. 'video/mp4' or 'video/mov'.
  // It's not 100% reliable (e.g. doesn't check codecs), but it's synchorous, which is helpful for initial rendering.
  const isVideoMimeTypeSupported = (mimeType: string): boolean => {
    const video = document.createElement('video');
    const canPlay = video.canPlayType(mimeType) !== '';

    // ToDo: This needs to be revisited
    // if (!canPlay) {
    //   amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.PLAY_FAILED);
    //   amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.UNSUPPORTED_MIME_TYPE);
    // }

    return canPlay;
  };

  // Advanced check for video playability.
  // It's more reliable than `isVideoMimeTypeSupported` (e.g. checks for codecs), but it's async, so it's not suitable for initial rendering.
  // It's used when user tries to play the video.
  const isVideoPlayable = async (url: string): Promise<boolean> => {
    const video = document.createElement('video');
    return new Promise<boolean>(resolve => {
      video.onloadedmetadata = () => {
        // Detects is the video track is properly available.
        // If these dimensions are 0, typically the video track can't be properly decoded/rendered.
        if (video.videoWidth === 0 || video.videoHeight === 0) {
          resolve(false);
          return;
        }
        resolve(true);
      };
      video.onerror = () => {
        return resolve(false);
      };
      video.src = url;
    });
  };

  const onPlayButtonClicked = async (): Promise<void> => {
    if (isFileSharingReceivingEnabled) {
      setDisplaySmall(false);

      if (!isUndefined(videoSrc) && !isUndefined(videoElement)) {
        fireAndForgetInvoker.fireAndForget(async () => {
          await videoElement.play();
        });
      } else {
        asset.status(AssetTransferState.DOWNLOADING);

        try {
          const assetUrl = await getAssetUrl(asset.original_resource());

          if (!isMountedRef.current) {
            assetUrl.dispose();
            return;
          }

          const playable = await isVideoPlayable(assetUrl.url);

          if (!isMountedRef.current) {
            assetUrl.dispose();
            return;
          }

          if (!playable) {
            // ToDo: This needs to be revisited
            // amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.PLAY_FAILED);
            // amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.UNPLAYABLE_ERROR);
            assetUrl.dispose();
            setVideoPlaybackError(true);
            return;
          }

          setVideoSrc(assetUrl);
          setIsVideoLoaded(true);
          // ToDo: This needs to be revisited
          //amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.PLAY_SUCCESS);
        } catch (error: unknown) {
          if (!isMountedRef.current) {
            return;
          }

          if (error instanceof Error) {
            if (error.name !== AssetError.CANCEL_ERROR) {
              setVideoPlaybackError(true);
            }
          }
          // ToDo: This needs to be revisited
          //amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.PLAY_FAILED);
          console.error('Failed to load video asset ', error);
        }

        if (isMountedRef.current) {
          asset.status(AssetTransferState.UPLOADED);
        }
      }
    }
  };

  const onPauseButtonClicked = (): void => {
    videoElement?.pause();
  };

  const onVideoPlaying = (): void => {
    if (isUndefined(videoElement)) {
      return;
    }
    videoElement.style.backgroundColor = '#000';
  };

  useEffect(() => {
    if (!isUndefined(videoSrc) && !isUndefined(videoElement)) {
      const playPromise = videoElement.play();

      playPromise?.catch((error: unknown) => {
        console.error('Failed to load video asset ', error);
      });
    }
  }, [videoElement, videoSrc]);

  const syncVideoTimeRest = (): void => {
    if (!isUndefined(videoElement)) {
      setVideoTimeRest(videoElement.duration - videoElement.currentTime);
    }
  };

  if (isObfuscated) {
    return null;
  }

  if (!isVideoMimeTypeSupported(asset.file_type ?? '')) {
    return <FileAsset message={message} isFocusable={isFocusable} />;
  }

  return (
    <div className="video-asset" data-uie-name="video-asset" data-uie-value={asset.file_name}>
      {!isFileSharingReceivingEnabled ? (
        <RestrictedVideo />
      ) : (
        <>
          <div
            className={cx('video-asset__container', {'video-asset__container--small': displaySmall})}
            onPointerLeave={startTimeout}
            onPointerEnter={() => {
              removeTimeout();
              setHideControls(false);
            }}
          >
            <video
              ref={setVideoElement}
              playsInline
              src={videoSrc?.url}
              poster={videoPreview?.url}
              onError={event => {
                setVideoPlaybackError(true);
                // ToDo: This needs to be revisited
                //amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.MESSAGES.VIDEO.PLAY_FAILED);
                console.error('Video cannot be played', event);
              }}
              onPlaying={onVideoPlaying}
              onTimeUpdate={syncVideoTimeRest}
              onLoadedMetadata={syncVideoTimeRest}
              className={cx({hidden: isUploading})}
              style={{backgroundColor: !isUndefined(videoPreview) ? '#000' : ''}}
              tabIndex={TabIndex.UNFOCUSABLE}
            />
            {videoPlaybackError ? (
              <div className="video-asset__playback-error">
                <p className="label-medium">{translate('conversationPlaybackError')}</p>
                <Button
                  variant={ButtonVariant.TERTIARY}
                  onClick={() => {
                    return downloadAsset(asset);
                  }}
                >
                  {translate('conversationPlaybackErrorDownload')}
                </Button>
              </div>
            ) : (
              <>
                {isPendingUpload ? (
                  <div className="asset-placeholder loading-dots" />
                ) : (
                  <div
                    className={cx('video-asset__controls', {
                      'video-asset__controls--hidden': isVideoLoaded && hideControls,
                    })}
                  >
                    <div className="video-asset__controls-center">
                      <MediaButton
                        mediaElement={videoElement}
                        large={!displaySmall}
                        asset={asset}
                        play={onPlayButtonClicked}
                        pause={onPauseButtonClicked}
                        cancel={() => {
                          return isUploading ? cancelUpload() : asset.cancelDownload();
                        }}
                        transferState={transferState}
                        uploadProgress={uploadProgress}
                        isFocusable={isFocusable}
                      />
                    </div>

                    {isVideoLoaded &&
                      (!isUndefined(videoElement) ? (
                        <div className="video-asset__controls__bottom">
                          <SeekBar
                            fireAndForgetInvoker={fireAndForgetInvoker}
                            className="video-asset__controls__bottom__seekbar"
                            data-uie-name="status-video-seekbar"
                            mediaElement={videoElement}
                            isFocusable={isFocusable}
                          />
                          <span
                            className="video-asset__controls__bottom__time label-xs"
                            data-uie-name="status-video-time"
                          >
                            {formatSeconds(videoTimeRest)}
                          </span>
                        </div>
                      ) : (
                        videoElement
                      ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="video-asset__container__sizer"></div>
        </>
      )}
    </div>
  );
};

export {VideoAsset};
