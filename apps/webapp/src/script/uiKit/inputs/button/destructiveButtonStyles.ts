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

export const destructiveButtonStyles: CSSObject = {
  backgroundColor: 'var(--danger-button-bg)',
  color: '#fff',

  '&:hover:not(:disabled)': {
    backgroundColor: 'var(--danger-button-hover-bg)',
  },

  '&:active:not(:disabled)': {
    backgroundColor: 'var(--danger-button-active-bg)',
  },

  '&:focus-visible': {
    outline: '2px solid var(--accent-color-focus)',
    outlineOffset: '2px',
  },

  '&:disabled': {
    backgroundColor: 'var(--button-tertiary-disabled-bg)',
    color: 'var(--text-input-placeholder)',
  },

  'body.theme-dark &&': {
    backgroundColor: 'var(--danger-button-bg)',
    color: '#fff',

    '&:hover:not(:disabled), &:focus-visible:not(:disabled)': {
      backgroundColor: 'var(--danger-button-hover-bg)',
    },

    '&:active:not(:disabled)': {
      backgroundColor: 'var(--danger-button-active-bg)',
    },
  },

  '@media (forced-colors: active)': {
    border: '1px solid ButtonText',
    background: 'ButtonFace',
    color: 'ButtonText',
  },
};
