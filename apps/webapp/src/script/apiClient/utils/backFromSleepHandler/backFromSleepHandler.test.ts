/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {createDeterministicClock, type DeterministicClock} from '@enormora/clock/deterministic-clock';
import {isUndefined} from '@sindresorhus/is';
import {afterEach, describe, expect, it, type Mock, vi} from 'vitest';

import {onBackFromSleep, type BackFromSleepDetails} from './backFromSleepHandler';

const CHECK_INTERVAL = 2000;
const TOLERANCE = CHECK_INTERVAL * 2;

type BackFromSleepTestContext = {
  readonly callback: Mock<(details: BackFromSleepDetails) => void>;
  readonly clock: DeterministicClock;
  readonly stop: () => void;
};

type BackFromSleepTestOptions = {
  readonly isDisconnected?: () => boolean;
};

const stopFunctions: (() => void)[] = [];

function createBackFromSleepTestContext(options: BackFromSleepTestOptions = {}): BackFromSleepTestContext {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_000_000n});
  const callback = vi.fn<(details: BackFromSleepDetails) => void>();
  const registration = isUndefined(options.isDisconnected)
    ? {callback, clock}
    : {callback, clock, isDisconnected: options.isDisconnected};
  const stop = onBackFromSleep(registration);
  stopFunctions.push(stop);

  return {callback, clock, stop};
}

function advanceClockAcrossSleep(clock: DeterministicClock, observedIntervalMilliseconds: number): void {
  const skippedTimerIntervalMilliseconds = observedIntervalMilliseconds - CHECK_INTERVAL;
  const skippedUnixEpochMicroseconds = BigInt(skippedTimerIntervalMilliseconds) * 1000n;
  clock.setCurrentUnixEpochMicroseconds(clock.currentUnixEpochMicroseconds + skippedUnixEpochMicroseconds);
  clock.advanceByMilliseconds(CHECK_INTERVAL);
}

describe('onBackFromSleep', () => {
  afterEach(() => {
    stopFunctions.forEach(stopFunction => {
      stopFunction();
    });
    stopFunctions.length = 0;
  });

  it('should call the callback when system wakes up from sleep', () => {
    const {callback, clock} = createBackFromSleepTestContext();

    advanceClockAcrossSleep(clock, TOLERANCE + 1);

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('reports the observed timer gap and suspension duration', () => {
    const {callback, clock} = createBackFromSleepTestContext();

    advanceClockAcrossSleep(clock, CHECK_INTERVAL * 4);

    expect(callback).toHaveBeenCalledWith({
      expectedIntervalMilliseconds: CHECK_INTERVAL,
      observedIntervalMilliseconds: CHECK_INTERVAL * 4,
      suspensionDurationMilliseconds: CHECK_INTERVAL * 3,
    });
  });

  it('should not call the callback for small delays', () => {
    const {callback, clock} = createBackFromSleepTestContext();

    advanceClockAcrossSleep(clock, TOLERANCE - 1);

    expect(callback).not.toHaveBeenCalled();
  });

  it('should call the callback if disconnected during sleep', () => {
    const isDisconnected = vi.fn(() => {
      return true;
    });
    const {callback, clock} = createBackFromSleepTestContext({isDisconnected});

    advanceClockAcrossSleep(clock, TOLERANCE + 1);

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('should not call the callback if not disconnected during sleep', () => {
    const isDisconnected = vi.fn(() => {
      return false;
    });
    const {callback, clock} = createBackFromSleepTestContext({isDisconnected});

    advanceClockAcrossSleep(clock, TOLERANCE + 1);

    expect(callback).not.toHaveBeenCalled();
  });

  it('should call the callback only once after sleep', () => {
    const {callback, clock} = createBackFromSleepTestContext();

    advanceClockAcrossSleep(clock, TOLERANCE + 1);

    expect(callback).toHaveBeenCalledTimes(1);

    for (let intervalIndex = 0; intervalIndex < 10; intervalIndex += 1) {
      clock.advanceByMilliseconds(CHECK_INTERVAL);
    }

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('should stop checking when returned function is called', () => {
    const {callback, clock, stop} = createBackFromSleepTestContext();
    stop();

    advanceClockAcrossSleep(clock, TOLERANCE + 1);

    expect(callback).not.toHaveBeenCalled();
  });
});
