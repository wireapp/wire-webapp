/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {waitFor} from './waitFor';
import {vi} from 'vitest';

type TestTimerApi = Pick<
  typeof jest,
  'useFakeTimers' | 'advanceTimersByTime' | 'runAllTimers' | 'clearAllTimers' | 'useRealTimers'
>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

describe('waitFor', () => {
  beforeEach(() => {
    testTimerApi.useFakeTimers();
  });

  afterEach(() => {
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  it('should resolve if condition is true', async () => {
    const condition = vi.fn().mockReturnValue(true);

    const result = await waitFor(condition);

    expect(result).toBe(true);
  });

  it('should resolve if condition is true after some time', async () => {
    const condition = vi.fn().mockReturnValue(false);
    setTimeout(() => {
      return condition.mockReturnValue('hello');
    }, 100);

    const promise = waitFor(condition, 200, 50);
    testTimerApi.advanceTimersByTime(101);

    const result = await promise;
    expect(result).toBe('hello');
  });

  it('should resolve with undefined if condition is never true', async () => {
    const condition = vi.fn().mockReturnValue(false);

    const promise = waitFor(condition, 50, 50);
    testTimerApi.runAllTimers();

    const result = await promise;
    expect(result).toBe(undefined);
  });
});
