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

import React, {CSSProperties, useEffect, useState, type FunctionComponent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import cx from 'classnames';

import {clamp} from '../../../../../../../util/numberUtil';
import {useMessageFocusedTabIndex} from '../../../../util';

const percentageScale = 100;
const decimalRadix = 10;

interface SeekBarProps extends React.HTMLProps<HTMLDivElement> {
  dark?: boolean;
  ['data-uie-name']?: string;
  disabled?: boolean;
  mediaElement: HTMLAudioElement;
  isFocusable?: boolean;
  fireAndForgetInvoker: FireAndForgetInvoker;
}

export interface SeekBarCSS extends CSSProperties {
  '--seek-bar-progress': string;
}

const SeekBar: FunctionComponent<SeekBarProps> = ({
  dark: darkMode,
  disabled,
  mediaElement,
  fireAndForgetInvoker,
  className,
  'data-uie-name': dataUieName,
  isFocusable = true,
}: SeekBarProps) => {
  const [isSeekBarMouseOver, setIsSeekBarMouseOver] = useState<boolean>(false);
  const [isSeekBarThumbDragged, setIsSeekBarThumbDragged] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const messageFocusedTabIndex = useMessageFocusedTabIndex(isFocusable);

  useEffect(() => {
    const onTimeUpdate = (): void => {
      if (mediaElement.currentTime > mediaElement.duration) {
        mediaElement.currentTime = mediaElement.duration;
      }
      const value = (percentageScale / mediaElement.duration) * mediaElement.currentTime;
      setProgress(value);
    };

    const onEnded = (): void => {
      setProgress(percentageScale);
    };

    mediaElement?.addEventListener('timeupdate', onTimeUpdate);
    mediaElement?.addEventListener('ended', onEnded);

    return () => {
      mediaElement?.removeEventListener('timeupdate', onTimeUpdate);
      mediaElement?.removeEventListener('ended', onEnded);
    };
  }, [mediaElement]);

  return (
    <div className={cx('seek-bar', className)} data-uie-name={dataUieName}>
      <input
        data-uie-name="asset-control-media-seek-bar"
        className={cx({
          'element-disabled': disabled,
          'seek-bar--dark': darkMode,
          'show-seek-bar-thumb': isSeekBarThumbDragged || isSeekBarMouseOver,
        })}
        max={100}
        onChange={({target}: React.ChangeEvent<HTMLInputElement>) => {
          const currentTime = mediaElement.duration * (parseInt(target.value, 10) / percentageScale);
          mediaElement.currentTime = clamp(currentTime, 0, mediaElement.duration);
        }}
        onMouseDown={() => {
          mediaElement.pause();
          setIsSeekBarThumbDragged(true);
        }}
        onMouseUp={() => {
          fireAndForgetInvoker.fireAndForget(async () => {
            await mediaElement.play();
          });
          setIsSeekBarThumbDragged(false);
        }}
        onMouseEnter={() => {
          return setIsSeekBarMouseOver(true);
        }}
        onMouseLeave={() => {
          return setIsSeekBarMouseOver(false);
        }}
        style={
          {
            '--seek-bar-progress': `${progress.toString(decimalRadix)}%`,
          } as SeekBarCSS
        }
        type="range"
        value={isNaN(progress) ? 0 : progress}
        tabIndex={messageFocusedTabIndex}
      />
    </div>
  );
};

export {SeekBar};
