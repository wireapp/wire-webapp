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

import {bufferToString, concatToBuffer} from './buffer';
import {describe, expect, it} from 'vitest';

describe('"bufferToString"', () => {
  it('converts an ArrayBuffer to a string', () => {
    const array = new Uint8Array([87, 105, 114, 101]);
    const stringResult = bufferToString(array.buffer);
    const stringExpected = 'Wire';

    expect(stringResult).toBe(stringExpected);
  });
});

describe('concatToBuffer', () => {
  it('preserves multipart strings and binary bytes in a Node Buffer', () => {
    const multipartBody = concatToBuffer('header', new Uint8Array([0, 128, 255]), 'footer');
    const expectedBytes = Buffer.from([104, 101, 97, 100, 101, 114, 0, 128, 255, 102, 111, 111, 116, 101, 114]);

    expect(Buffer.isBuffer(multipartBody)).toBe(true);
    expect(multipartBody).toEqual(expectedBytes);
  });
});
