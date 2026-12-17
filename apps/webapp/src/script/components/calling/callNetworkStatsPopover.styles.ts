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

export const connectionStatsCloseButton: CSSObject = {
  display: 'inline-flex',
  width: 24,
  height: 24,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  border: 'none',
  margin: '-2px -4px 0 0',
  background: 'transparent',
  borderRadius: 6,
  cursor: 'pointer',
  '&:focus-visible': {outline: '2px solid var(--accent-color)'},
};

export const connectionStatsTrigger: CSSObject = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '2px 6px',
  border: '1px solid var(--separator-color)',
  borderRadius: 5,
  color: 'var(--main-color)',
  background: 'var(--dropdown-menu-bg)',
  font: 'inherit',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  '&[data-hovered], &[data-pressed], &[aria-expanded="true"]': {
    background: 'var(--app-bg)',
    borderColor: 'var(--separator-color)',
  },
  '&[data-focus-visible]': {outline: '2px solid var(--accent-color)', outlineOffset: 2},
};

export const connectionStatsPopover: CSSObject = {
  width: 360,
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 'calc(100dvh - 100px)',
  overflowY: 'auto',
  border: '1px solid var(--foreground-fade-16)',
  borderRadius: 12,
  background: 'var(--dropdown-menu-bg)',
  color: 'var(--main-color)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14)',
  zIndex: 100,
};

export const connectionStatsDetailsButton: CSSObject = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  width: '100%',
  padding: '8px 10px',
  border: '1px solid var(--separator-color)',
  borderRadius: 6,
  background: 'var(--app-bg-secondary)',
  color: 'var(--main-color)',
  font: 'inherit',
  fontSize: 13,
  cursor: 'pointer',
  '&:focus-visible': {outline: '2px solid var(--accent-color)', outlineOffset: 2},
};

export const connectionStatsFooter: CSSObject = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  padding: '8px 16px 16px',
};

export const connectionStatsReportButton: CSSObject = {
  ...connectionStatsDetailsButton,
  width: 'auto',
  justifyContent: 'center',
};

export const connectionStatsTextAction: CSSObject = {
  border: 0,
  padding: '8px 0',
  background: 'transparent',
  color: 'var(--accent-color)',
  font: 'inherit',
  fontSize: 13,
  cursor: 'pointer',
  '&:hover': {textDecoration: 'underline'},
  '&[aria-pressed="true"]': {textDecoration: 'underline'},
  '&:focus-visible': {outline: '2px solid var(--accent-color)', outlineOffset: 3},
  '&:disabled': {color: 'var(--gray-60)', cursor: 'default', textDecoration: 'none'},
};

export const connectionStatsTilesAction: CSSObject = {
  ...connectionStatsTextAction,
  marginLeft: 'auto',
  textAlign: 'right',
};

export const connectionStatsReportError: CSSObject = {
  width: '100%',
  margin: 0,
};

export const connectionStatsInfoWrapper: CSSObject = {
  padding: '0 16px 4px',
};
