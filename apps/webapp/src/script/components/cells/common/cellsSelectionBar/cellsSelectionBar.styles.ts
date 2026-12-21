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

import {CSSObject} from '@emotion/react';

export const selectionBarBreadcrumbAnchorStyles: CSSObject = {
  position: 'absolute',
  zIndex: 1,
  top: 0,
  right: 0,
  left: 0,
  height: '32px',
};

export const selectionBarContainerStyles: CSSObject = {
  position: 'relative',
  width: '100%',
  height: '42px',
  pointerEvents: 'none',
};

export const selectionBarStyles: CSSObject = {
  position: 'absolute',
  zIndex: 1,
  inset: 0,
  display: 'flex',
  width: '100%',
  minWidth: 0,
  height: '42px',
  alignItems: 'center',
  gap: '8px',
  padding: '0 8px',
  borderRadius: '12px',
  background: 'linear-gradient(var(--accent-color-fade-16), var(--accent-color-fade-16)), var(--modal-bg)',
  color: 'var(--main-color)',
  pointerEvents: 'auto',

  '@media (forced-colors: active)': {
    background: 'Highlight',
    color: 'HighlightText',
  },
};

export const selectionActionsStyles: CSSObject = {
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  gap: '8px',
  marginLeft: 'auto',
};

export const clearSelectionButtonStyles: CSSObject = {
  flexShrink: 0,
  display: 'inline-flex',
  width: '32px',
  height: '32px',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  border: 0,
  borderRadius: '50%',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',

  '&:hover, &:focus-visible': {
    backgroundColor: 'var(--accent-color-fade-24)',
  },

  '&:focus-visible': {
    outline: '2px solid var(--accent-color-focus)',
    outlineOffset: '2px',
  },
};

export const selectionCountStyles: CSSObject = {
  minWidth: 0,
  overflow: 'hidden',
  fontWeight: 'var(--font-weight-semibold)',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const bulkActionButtonStyles: CSSObject = {
  flexShrink: 0,
  display: 'inline-flex',
  minHeight: '30px',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '4px',
  padding: '0 12px',
  border: '1px solid var(--border-color)',
  borderRadius: '16px',
  background: 'var(--modal-bg)',
  color: 'var(--main-color)',
  cursor: 'pointer',

  '&:hover, &:focus-visible': {
    backgroundColor: 'var(--accent-color-fade-24)',
  },

  '&:focus-visible': {
    outline: '2px solid var(--accent-color-focus)',
    outlineOffset: '2px',
  },

  '@media (forced-colors: active)': {
    borderColor: 'ButtonText',
    background: 'ButtonFace',
    color: 'ButtonText',
  },
};

export const selectionActionButtonStyles: CSSObject = {
  ...bulkActionButtonStyles,
  height: '30px',
  marginBottom: 0,
  font: 'inherit',

  '&:disabled': {
    cursor: 'not-allowed',
    color: 'var(--foreground-fade-48)',
  },
};
