/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {createRequire} from 'node:module';
import {resolve} from 'node:path';

import {formatDate} from './timeUtil';

const requireFromRepositoryRoot = createRequire(resolve(process.cwd(), 'package.json'));
const sinon = requireFromRepositoryRoot('sinon') as typeof import('sinon');

function expectFormattedDateAtTimestamp(timestamp: string, expectedFormattedDate: string): void {
  const fakeClock = sinon.useFakeTimers();
  try {
    fakeClock.setSystemTime(new Date(timestamp));
    expect(formatDate()).toEqual(expectedFormattedDate);
  } finally {
    fakeClock.restore();
  }
}

describe('TimeUtil', () => {
  it('formats the time correctly', () => {
    expectFormattedDateAtTimestamp('1999-12-31T23:59:59.999Z', '1999-12-31 23:59:59');
    expectFormattedDateAtTimestamp('2000-01-01T00:00:00.000Z', '2000-01-01 00:00:00');
  });
});
