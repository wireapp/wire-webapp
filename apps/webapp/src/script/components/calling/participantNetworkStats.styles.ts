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

export const networkStatsToolbarIcon = (isOff: boolean): CSSObject => {
  return {
    display: 'inline-flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    lineHeight: 1,
    color: isOff ? 'var(--gray-60)' : 'inherit',
    '> span': {fontSize: 9, lineHeight: '9px', fontWeight: 600, letterSpacing: '0.4px'},
  };
};

export const networkStatsPanel: CSSObject = {
  padding: 16,
  outline: 'none',
  fontSize: 13,
  small: {display: 'block', color: 'var(--gray-60)', fontSize: 11, marginTop: 4},
  '.quality': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: '0 0 12px',
    background: 'var(--app-bg-secondary)',
    borderRadius: 8,
    marginBottom: 8,
  },
  '.quality strong': {display: 'flex', alignItems: 'center', gap: 6, fontSize: 12},
  '.quality i': {width: 7, height: 7, background: '#27883e', borderRadius: '50%'},
  section: {
    background: 'var(--app-bg-secondary)',
    border: '1px solid var(--separator-color)',
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    overflow: 'hidden',
  },
  h3: {fontSize: 13, fontWeight: 600, margin: '0 0 5px'},
};

export const networkStatsRows: CSSObject = {
  margin: 0,
  '> div': {display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0'},
  dt: {color: 'var(--main-color)'},
  dd: {margin: 0, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'},
};
