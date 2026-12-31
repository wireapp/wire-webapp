/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import {type FunctionComponent, useEffect} from 'react';

import {useStore} from 'zustand';

import {
  createLiveCaptionTextStyles,
  liveCaptionsBannerStyles,
  liveCaptionSpeakerStyles,
  liveCaptionsStatusStyles,
  liveCaptionStyles,
} from './liveCaptionsBanner.styles';

import type {
  LiveCaptionsController,
  LiveCaptionsStatus,
} from '../../../repositories/calling/liveCaptions/liveCaptionsController';
import {getCaptionText} from '../../../repositories/calling/liveCaptions/liveCaptionsTranscript';
import type {Translate} from '../../../util/localizerUtil/translationTypes';

type LiveCaptionsBannerProps = {
  readonly liveCaptions: LiveCaptionsController;
  readonly translate: Translate;
};

const statusTranslationKeys = {
  loading: 'liveCaptionsLoading',
  active: 'liveCaptionsListening',
  failed: 'liveCaptionsFailed',
} as const satisfies Record<Exclude<LiveCaptionsStatus, 'off'>, string>;

export const LiveCaptionsBanner: FunctionComponent<LiveCaptionsBannerProps> = ({liveCaptions, translate}) => {
  const {status, language, captions} = useStore(liveCaptions.store);

  useEffect(() => {
    return liveCaptions.attachView();
  }, [liveCaptions]);

  if (status === 'off') {
    return null;
  }

  return (
    <section
      css={liveCaptionsBannerStyles}
      aria-label={translate('liveCaptionsTitle')}
      data-uie-name="live-captions-banner"
      data-uie-value={status}
    >
      {captions.length === 0 && (
        <div css={liveCaptionsStatusStyles} role="status">
          {translate(statusTranslationKeys[status], {language: language.label})}
        </div>
      )}
      {captions.map(caption => {
        return (
          <div key={caption.sessionId} css={liveCaptionStyles} data-uie-name="live-caption">
            {caption.speakerName !== undefined && (
              <span css={liveCaptionSpeakerStyles} data-uie-name="live-caption-speaker">
                {caption.speakerName}:
              </span>
            )}
            <span css={createLiveCaptionTextStyles(captions.length)} data-uie-name="live-caption-text">
              <span lang={language.code}>{getCaptionText(caption)}</span>
            </span>
          </div>
        );
      })}
    </section>
  );
};
