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

import type {CSSObject} from '@emotion/react';

import {maximumVisibleCaptions} from '../../../repositories/calling/liveCaptions/liveCaptionsTranscript';

const lineHeightInPixels = 24;

export const liveCaptionsBannerStyles: CSSObject = {
  flexShrink: 0,
  boxSizing: 'content-box',
  height: lineHeightInPixels * maximumVisibleCaptions,
  padding: '8px 16px',
  overflow: 'hidden',
  backgroundColor: 'var(--app-bg-secondary)',
  color: 'var(--main-color)',
  fontSize: '1rem',
  lineHeight: `${lineHeightInPixels}px`,
};

export const liveCaptionStyles: CSSObject = {
  display: 'flex',
  gap: 8,
  maxWidth: 960,
  margin: '0 auto',
};

export const liveCaptionSpeakerStyles: CSSObject = {
  flexShrink: 0,
  maxWidth: '30%',
  overflow: 'hidden',
  fontWeight: 600,
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const createLiveCaptionTextStyles = (visibleCaptionCount: number): CSSObject => {
  return {
    display: 'flex',
    flex: 1,
    flexDirection: 'column',
    justifyContent: 'flex-end',
    minWidth: 0,
    maxHeight: lineHeightInPixels * (maximumVisibleCaptions / visibleCaptionCount),
    overflow: 'hidden',
    overflowWrap: 'anywhere',
  };
};

export const liveCaptionsStatusStyles: CSSObject = {
  textAlign: 'center',
};
