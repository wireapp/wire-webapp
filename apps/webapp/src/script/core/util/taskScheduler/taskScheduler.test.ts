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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {describe, expect, it, vi} from 'vitest';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {createTaskScheduler} from './taskScheduler';

type TaskSchedulerForTest = {
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly scheduler: ReturnType<typeof createTaskScheduler>;
};

function createTaskSchedulerForTest(): TaskSchedulerForTest {
  const taskDates = new Map<string, number>();
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});

  return {
    clock,
    scheduler: createTaskScheduler({
      clock,
      persistence: {
        get(key: string) {
          return taskDates.get(key);
        },
        has(key: string) {
          return taskDates.has(key);
        },
        add(key: string, firingDate: number) {
          taskDates.set(key, firingDate);
        },
        remove(key: string) {
          taskDates.delete(key);
        },
      },
    }),
  };
}

describe('TaskScheduler', () => {
  it('reports scheduled task failures', async () => {
    const taskError = new Error('Scheduled task failed');
    const reportError = vi.fn<(error: unknown) => void>();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError});
    const taskKey = 'rejected-scheduled-task';
    const {clock, scheduler} = createTaskSchedulerForTest();

    scheduler.addTask({
      fireAndForgetInvoker,
      task: async () => {
        throw taskError;
      },
      firingDate: clock.currentUnixEpochMilliseconds,
      key: taskKey,
    });

    clock.advanceByMilliseconds(1);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(reportError.mock.calls).toEqual([[taskError]]);
    expect(scheduler.hasActiveTask(taskKey)).toBe(false);
  });
});
