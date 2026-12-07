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

import {cleanup, renderHook, act} from '@testing-library/react';

import {formatLocale, formatTimeShort} from '../util/timeUtil';

import {createRelativeTimestampFormatter, useRelativeTimestamp} from './useRelativeTimestamp';

type TestTimerApi = Pick<
  typeof jest,
  'useFakeTimers' | 'setSystemTime' | 'advanceTimersByTime' | 'clearAllTimers' | 'useRealTimers'
>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

const relativeTimestampFormatter = createRelativeTimestampFormatter({
  justNow: 'conversationJustNow',
  today: 'conversationToday',
  yesterday: 'conversationYesterday',
});

describe('useRelativeTimestamp', () => {
  beforeEach(() => {
    testTimerApi.useFakeTimers();
    testTimerApi.setSystemTime(0);
  });

  afterEach(() => {
    cleanup();
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  it('updates the timestamp as time passes on', () => {
    const timestamp = Date.now();
    const {result} = renderHook(() => {
      return useRelativeTimestamp(timestamp, false, relativeTimestampFormatter);
    });
    expect(result.current).toBe('conversationJustNow');

    act(() => {
      testTimerApi.advanceTimersByTime(5 * 60 * 1001);
    });
    expect(result.current).toBe('5 minutes ago');

    act(() => {
      testTimerApi.advanceTimersByTime(2 * 60 * 60 * 1001);
    });
    expect(result.current).toEqual(formatTimeShort(timestamp));
  });

  it.each([
    [24 * 60 * 60 * 1001, 'conversationYesterday 12:00 AM'],
    [5 * 24 * 60 * 60 * 1001, formatLocale(0, 'EEEE p')],
    [10 * 24 * 60 * 60 * 1001, 'Thursday, Jan 1, 12:00 AM'],
    [366 * 24 * 60 * 60 * 1001, 'Thursday, Jan 1 1970, 12:00 AM'],
  ])('computes the right time according to the given timestamp', (currentTime, expected) => {
    testTimerApi.setSystemTime(currentTime);
    const {result} = renderHook(() => {
      return useRelativeTimestamp(0, true, relativeTimestampFormatter);
    });
    expect(result.current).toEqual(expected);
  });
});
