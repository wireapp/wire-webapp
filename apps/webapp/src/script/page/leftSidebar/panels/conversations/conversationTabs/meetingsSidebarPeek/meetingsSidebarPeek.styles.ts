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

import {overlayPortalZIndex} from '../../../../../../uiKit/utils/overlayPortal';
import {neutralPillColors, pillShape, soonPillColors} from '../meetingsSidebarTab/meetingsSidebarTab.styles';

export const peekStyles: CSSObject = {
  width: '100%',
  boxSizing: 'border-box',
  overflow: 'hidden',
  border: '1px solid var(--border-color)',
  borderRadius: '12px',
  background: 'var(--text-input-background)',
  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)',
  color: 'var(--main-color)',
  fontSize: '14px',
  outline: 'none',
  'body.theme-dark &': {
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)',
  },
};

export const headerStyles: CSSObject = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 14px 8px',
};

export const headingStyles: CSSObject = {
  margin: 0,
  fontSize: '14px',
  fontWeight: 'var(--font-weight-semibold)',
};

export const linkButtonStyles: CSSObject = {
  padding: 0,
  border: 'none',
  background: 'none',
  color: 'var(--accent-color)',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 'var(--font-weight-semibold)',
  '&:focus-visible': {
    borderRadius: '4px',
    outline: '1px solid var(--accent-color-focus)',
    outlineOffset: '2px',
  },
};

export const rowStyles: CSSObject = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  padding: '10px 14px',
  borderTop: '1px solid var(--border-color)',
};

export const accentRowStyles: CSSObject = {
  background: 'var(--accent-color-highlight)',
};

export const liveRowStyles: CSSObject = {
  background: 'color-mix(in srgb, var(--success-color) 12%, transparent)',
};

export const listStyles: CSSObject = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
};

export const rowTextStyles: CSSObject = {
  minWidth: 0,
};

export const rowTitleStyles: CSSObject = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const rowMetaStyles: CSSObject = {
  gap: '4px',
};

export const liveLabelStyles: CSSObject = {
  color: 'var(--success-color)',
  fontWeight: 'var(--font-weight-semibold)',
};

const countdownPillStyles: CSSObject = {
  ...pillShape,
  height: '20px',
  padding: '0 8px',
  borderRadius: '10px',
  fontSize: '12px',
};

export const soonCountdownStyles: CSSObject = {
  ...countdownPillStyles,
  ...soonPillColors,
};

export const upcomingCountdownStyles: CSSObject = {
  ...countdownPillStyles,
  ...neutralPillColors,
};

const secondaryLineStyles: CSSObject = {
  padding: '10px 14px',
  borderTop: '1px solid var(--border-color)',
  fontSize: '12px',
};

export const emptyStyles: CSSObject = {
  ...secondaryLineStyles,
  padding: '12px 14px 14px',
  color: 'var(--base-secondary-text)',
};

export const earlierStyles: CSSObject = {
  ...secondaryLineStyles,
  color: 'var(--base-secondary-text)',
};

export const errorStyles: CSSObject = {
  ...secondaryLineStyles,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  padding: '12px 14px 14px',
};

export const moreStyles: CSSObject = {
  ...secondaryLineStyles,
};

/** Width of the peek when it cannot line up with the conversation list. */
export const peekFallbackWidth = 'min(340px, calc(100vw - 16px))';

export const peekPopoverOverlayStyles = {zIndex: overlayPortalZIndex};
