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

import {describe, expect, it} from 'vitest';

import {sanitizeInCallEmojis} from './inCallEmojis';

describe('sanitizeInCallEmojis', () => {
  it('keeps readable reactions as they are', () => {
    expect(sanitizeInCallEmojis({'+1': 1, x: 3})).toEqual({'+1': 1, x: 3});
  });

  it('clamps the count of a reaction', () => {
    expect(sanitizeInCallEmojis({x: 2_000_000_000, y: 0, z: -4, w: 2.7})).toEqual({x: 5, y: 1, z: 1, w: 2});
  });

  it('keeps a few distinct reactions only', () => {
    expect(Object.keys(sanitizeInCallEmojis({a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1}))).toHaveLength(5);
  });

  it('drops unreadable reactions', () => {
    expect(sanitizeInCallEmojis({'': 1, ['x'.repeat(17)]: 1, nan: Number.NaN, text: '3', ok: 1})).toEqual({ok: 1});
  });

  it.each([null, undefined, 'x', 3, ['x']])('drops the malformed reactions %s', emojis => {
    expect(sanitizeInCallEmojis(emojis)).toEqual({});
  });
});
