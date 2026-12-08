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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {describe, expect, it, vi} from 'vitest';
import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {createLowPrecisionTaskScheduler} from './lowPrecisionTaskScheduler';

function createLowPrecisionTaskSchedulerForTest(): {
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly scheduler: ReturnType<typeof createLowPrecisionTaskScheduler>;
} {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});

  return {
    clock,
    scheduler: createLowPrecisionTaskScheduler({clock}),
  };
}

describe('LowPrecisionTaskScheduler', () => {
  it("task won't run again after it was executed previously", async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const mockedTask = vi.fn(() => {
      return Promise.resolve('hello task');
    });
    const reportUnexpectedBackgroundError = vi.fn<(error: unknown) => void>();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError: reportUnexpectedBackgroundError});

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'test-key',
      firingDate: 0,
      intervalDelay: 2000,
      task: mockedTask,
    });

    clock.advanceByMilliseconds(5000);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(mockedTask).toHaveBeenCalledTimes(1);
    expect(reportUnexpectedBackgroundError).not.toHaveBeenCalled();
    scheduler.cancelTask({key: 'test-key', intervalDelay: 2000});
  });

  it('adds single task to schedule and runs it after given delay', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const mockedTask = vi.fn(() => {
      return Promise.resolve('hello task');
    });
    const reportUnexpectedBackgroundError = vi.fn<(error: unknown) => void>();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError: reportUnexpectedBackgroundError});

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'test-key',
      firingDate: 0,
      intervalDelay: 1000,
      task: mockedTask,
    });

    clock.advanceByMilliseconds(1001);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(mockedTask).toHaveBeenCalled();
    expect(reportUnexpectedBackgroundError).not.toHaveBeenCalled();
    scheduler.cancelTask({key: 'test-key', intervalDelay: 1000});
  });

  it('reports scheduled task failures', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const taskError = new Error('Low precision task failed');
    const reportError = vi.fn<(error: unknown) => void>();
    const errorReportingInvoker = createFireAndForgetInvoker({reportError});

    scheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'rejected-task',
      task: async () => {
        throw taskError;
      },
      firingDate: 0,
      intervalDelay: 1000,
    });

    clock.advanceByMilliseconds(1000);
    await errorReportingInvoker.waitUntilAllSettled();
    scheduler.cancelTask({key: 'rejected-task', intervalDelay: 1000});

    expect(reportError.mock.calls).toEqual([[taskError]]);
  });

  it('reports synchronous failures and defers later due tasks until the next interval tick', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const taskError = new Error('Synchronous low precision task failed');
    const reportError = vi.fn<(error: unknown) => void>();
    const errorReportingInvoker = createFireAndForgetInvoker({reportError});
    const laterTask = vi.fn();

    scheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'synchronous-failure',
      task: () => {
        throw taskError;
      },
      firingDate: 0,
      intervalDelay: 1000,
    });
    scheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'later-task',
      task: laterTask,
      firingDate: 0,
      intervalDelay: 1000,
    });

    clock.advanceByMilliseconds(1000);
    await errorReportingInvoker.waitUntilAllSettled();

    expect(laterTask).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(taskError);

    clock.advanceByMilliseconds(1000);
    await errorReportingInvoker.waitUntilAllSettled();

    expect(laterTask).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    scheduler.cancelTask({key: 'later-task', intervalDelay: 1000});
  });

  it('continues the interval tick after a rejected task thenable', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const taskError = new Error('Rejected low precision task failed');
    const reportError = vi.fn<(error: unknown) => void>();
    const errorReportingInvoker = createFireAndForgetInvoker({reportError});
    const laterTask = vi.fn();
    const taskCompletion: PromiseLike<never> = {
      then(onFulfilled, onRejected) {
        return Promise.reject(taskError).then(onFulfilled, onRejected);
      },
    };

    scheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'rejected-task',
      task: () => {
        return taskCompletion;
      },
      firingDate: 0,
      intervalDelay: 1000,
    });
    scheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'independent-task',
      task: laterTask,
      firingDate: 0,
      intervalDelay: 1000,
    });

    clock.advanceByMilliseconds(1000);
    await errorReportingInvoker.waitUntilAllSettled();

    expect(laterTask).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(taskError);
    scheduler.cancelTask({key: 'independent-task', intervalDelay: 1000});
  });

  it('adds multiple tasks to schedule and runs it after given delay', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const mockedTask1 = vi.fn().mockReturnValue(Promise.resolve('hello task 1'));
    const mockedTask2 = vi.fn().mockReturnValue(Promise.resolve('hello task 2'));
    const reportUnexpectedBackgroundError = vi.fn<(error: unknown) => void>();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError: reportUnexpectedBackgroundError});

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'test1-key',
      firingDate: 0,
      intervalDelay: 5000,
      task: mockedTask1,
    });

    clock.advanceByMilliseconds(1000);

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'test2-key',
      firingDate: 0,
      intervalDelay: 5000,
      task: mockedTask2,
    });

    clock.advanceByMilliseconds(5001);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(mockedTask1).toHaveBeenCalled();
    expect(mockedTask2).toHaveBeenCalled();
    expect(reportUnexpectedBackgroundError).not.toHaveBeenCalled();
    scheduler.cancelTask({key: 'test1-key', intervalDelay: 5000});
  });

  it('adding a task with the same delay and key should overwrite the previous task', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const mockedTask1 = vi.fn().mockReturnValue(Promise.resolve('hello task 1'));
    const reportUnexpectedBackgroundError = vi.fn<(error: unknown) => void>();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError: reportUnexpectedBackgroundError});

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'same-key',
      firingDate: 5000,
      intervalDelay: 1000,
      task: mockedTask1,
    });

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'same-key',
      firingDate: 7000,
      intervalDelay: 1000,
      task: mockedTask1,
    });

    clock.advanceByMilliseconds(5000);
    await fireAndForgetInvoker.waitUntilAllSettled();
    expect(mockedTask1).not.toHaveBeenCalled();

    clock.advanceByMilliseconds(2000);
    await fireAndForgetInvoker.waitUntilAllSettled();
    expect(mockedTask1).toHaveBeenCalled();
    expect(reportUnexpectedBackgroundError).not.toHaveBeenCalled();
    scheduler.cancelTask({key: 'same-key', intervalDelay: 1000});
  });

  it('cancels tasks', async () => {
    const {clock, scheduler} = createLowPrecisionTaskSchedulerForTest();
    const mockedTask3 = vi.fn().mockReturnValue(Promise.resolve('hello task 3'));
    const mockedTask4 = vi.fn().mockReturnValue(Promise.resolve('hello task 4'));
    const reportUnexpectedBackgroundError = vi.fn<(error: unknown) => void>();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError: reportUnexpectedBackgroundError});

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'test3-key',
      firingDate: 0,
      intervalDelay: 4000,
      task: mockedTask3,
    });

    clock.advanceByMilliseconds(1000);

    scheduler.addTask({
      fireAndForgetInvoker,
      key: 'test4-key',
      firingDate: 0,
      intervalDelay: 4000,
      task: mockedTask4,
    });

    scheduler.cancelTask({
      intervalDelay: 4000,
      key: 'test3-key',
    });

    clock.advanceByMilliseconds(4001);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(mockedTask3).not.toHaveBeenCalled();
    expect(mockedTask4).toHaveBeenCalled();
    expect(reportUnexpectedBackgroundError).not.toHaveBeenCalled();
    scheduler.cancelTask({key: 'test4-key', intervalDelay: 4000});
  });
});
