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

import {useEffect, useState, type FunctionComponent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {container} from 'tsyringe';

import {AudioSeekBar} from './audioSeekBar/audioSeekBar';
import {RestrictedAudio} from './restrictedAudio/restrictedAudio';

import {AssetTransferState} from '../../../../../../repositories/assets/assetTransferState';
import type {ContentMessage} from '../../../../../../repositories/entity/message/contentMessage';
import type {FileAsset} from '../../../../../../repositories/entity/message/fileAsset';
import {TeamState} from '../../../../../../repositories/team/teamState';
import {useKoSubscribableChildren} from '../../../../../../util/componentUtil';
import {getLogger} from '../../../../../../util/logger';
import {formatSeconds} from '../../../../../../util/timeUtil';
import {useEffectRef} from '../../../../../../util/useEffectRef';
import * as Icon from '../../../../../icon';
import {AssetHeader} from '../common/assetHeader/assetHeader';
import {MediaButton} from '../common/mediaButton/mediaButton';
import {SeekBar} from '../common/seekBar/seekBar';
import {AssetUrl, useAssetTransfer} from '../common/useAssetTransfer/useAssetTransfer';

const logger = getLogger('AudioAssetComponent');

interface AudioAssetProps {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  className?: string;
  /* Does the asset have a visible header? */
  hasHeader?: boolean;
  message: ContentMessage;
  teamState?: TeamState;
  isFocusable?: boolean;
}

export const AudioAsset: FunctionComponent<AudioAssetProps> = ({
  fireAndForgetInvoker,
  message,
  className,
  hasHeader = false,
  teamState = container.resolve(TeamState),
  isFocusable = true,
}: AudioAssetProps) => {
  const asset = message.getFirstAsset() as FileAsset;
  const [audioElement, setAudioElement] = useEffectRef<HTMLMediaElement>();
  const {isFileSharingReceivingEnabled} = useKoSubscribableChildren(teamState, ['isFileSharingReceivingEnabled']);
  const {isObfuscated} = useKoSubscribableChildren(message, ['isObfuscated']);
  const {transferState, uploadProgress, cancelUpload, getAssetUrl} = useAssetTransfer(message);
  const [audioTime, setAudioTime] = useState<number>(asset?.meta?.duration ?? 0);
  const [audioSrc, setAudioSrc] = useState<AssetUrl>();
  const onTimeupdate = (): void => {
    if (!isUndefined(audioElement)) {
      setAudioTime(audioElement.currentTime);
    }
  };
  const showLoudnessPreview = (asset.meta?.loudness?.length ?? 0) > 0;
  const onPauseButtonClicked = (): void | undefined => {
    return audioElement?.pause();
  };

  const onPlayButtonClicked = async (): Promise<void> => {
    if (!isUndefined(audioSrc)) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await audioElement?.play();
      });
    } else {
      asset.status(AssetTransferState.DOWNLOADING);
      try {
        const url = await getAssetUrl(asset.original_resource());
        setAudioSrc(url);
      } catch (error: unknown) {
        logger.error('Failed to load audio asset ', {error});
      }
      asset.status(AssetTransferState.UPLOADED);
    }
  };

  useEffect(() => {
    if (!isUndefined(audioSrc) && !isUndefined(audioElement)) {
      const playPromise = audioElement.play();

      playPromise?.catch((error: unknown) => {
        logger.error('Failed to load audio asset ', {error});
      });
    }
  }, [audioElement, audioSrc]);

  useEffect(() => {
    return () => {
      return audioSrc?.dispose();
    };
  }, []);

  return (
    <div className={cx('audio-asset', className)} data-uie-name="audio-asset" data-uie-value={asset.file_name}>
      <audio ref={setAudioElement} src={audioSrc?.url} onTimeUpdate={onTimeupdate} />

      {!isObfuscated ? (
        <>
          {hasHeader && (
            <div style={{width: '100%'}}>
              <AssetHeader message={message} />
            </div>
          )}
          {isFileSharingReceivingEnabled ? (
            <>
              {transferState === AssetTransferState.UPLOAD_PENDING && (
                <div className="asset-placeholder loading-dots" />
              )}
              {transferState !== AssetTransferState.UPLOAD_PENDING && (
                <div className="audio-controls">
                  <MediaButton
                    mediaElement={audioElement}
                    asset={asset}
                    play={onPlayButtonClicked}
                    pause={onPauseButtonClicked}
                    cancel={cancelUpload}
                    transferState={transferState}
                    uploadProgress={uploadProgress}
                    isFocusable={isFocusable}
                  />

                  {transferState !== AssetTransferState.UPLOADING &&
                    (!isUndefined(audioElement) ? (
                      <>
                        <span className="audio-controls-time label-xs" data-uie-name="status-audio-time">
                          {formatSeconds(audioTime)}
                        </span>
                        {showLoudnessPreview ? (
                          <AudioSeekBar audioElement={audioElement} asset={asset} disabled={isUndefined(audioSrc)} />
                        ) : (
                          <SeekBar
                            fireAndForgetInvoker={fireAndForgetInvoker}
                            dark
                            mediaElement={audioElement}
                            disabled={isUndefined(audioSrc)}
                            data-uie-name="status-audio-seekbar"
                          />
                        )}
                      </>
                    ) : (
                      audioElement
                    ))}
                </div>
              )}
            </>
          ) : (
            <RestrictedAudio />
          )}
        </>
      ) : (
        <Icon.MicOnIcon />
      )}
    </div>
  );
};
