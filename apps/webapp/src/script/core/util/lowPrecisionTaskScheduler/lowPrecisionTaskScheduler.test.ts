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

import {advanceJestTimersWithPromise} from '../../../commons/util/testUtils';
import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {LowPrecisionTaskScheduler} from './lowPrecisionTaskScheduler';

const reportUnexpectedBackgroundError = jest.fn();
const fireAndForgetInvoker = createFireAndForgetInvoker({reportError: reportUnexpectedBackgroundError});

describe('LowPrecisionTaskScheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(0));
  });
  afterEach(async () => {
    await fireAndForgetInvoker.waitUntilAllSettled();
    expect(reportUnexpectedBackgroundError).not.toHaveBeenCalled();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it("task won't run again after it was executed previously", async () => {
    const mockedTask = jest.fn(() => {
      return Promise.resolve('hello task');
    });

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'test-key',
      firingDate: 0,
      intervalDelay: 2000,
      task: mockedTask,
    });

    await advanceJestTimersWithPromise(5000);

    expect(mockedTask).toHaveBeenCalledTimes(1);
  });

  it('adds single task to schedule and runs it after given delay', async () => {
    const mockedTask = jest.fn(() => {
      return Promise.resolve('hello task');
    });

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'test-key',
      firingDate: 0,
      intervalDelay: 1000,
      task: mockedTask,
    });

    await advanceJestTimersWithPromise(1001);

    expect(mockedTask).toHaveBeenCalled();
  });

  it('reports scheduled task failures', async () => {
    const taskError = new Error('Low precision task failed');
    const reportError = jest.fn();
    const errorReportingInvoker = createFireAndForgetInvoker({reportError});

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'rejected-task',
      task: async () => {
        throw taskError;
      },
      firingDate: 0,
      intervalDelay: 1000,
    });

    jest.advanceTimersByTime(1000);
    await errorReportingInvoker.waitUntilAllSettled();
    LowPrecisionTaskScheduler.cancelTask({key: 'rejected-task', intervalDelay: 1000});

    expect(reportError.mock.calls).toEqual([[taskError]]);
  });

  it('reports synchronous failures and defers later due tasks until the next interval tick', async () => {
    const taskError = new Error('Synchronous low precision task failed');
    const reportError = jest.fn();
    const errorReportingInvoker = createFireAndForgetInvoker({reportError});
    const laterTask = jest.fn();

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'synchronous-failure',
      task: () => {
        throw taskError;
      },
      firingDate: 0,
      intervalDelay: 1000,
    });
    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'later-task',
      task: laterTask,
      firingDate: 0,
      intervalDelay: 1000,
    });

    jest.advanceTimersByTime(1000);
    await errorReportingInvoker.waitUntilAllSettled();

    expect(laterTask).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(taskError);

    jest.advanceTimersByTime(1000);
    await errorReportingInvoker.waitUntilAllSettled();

    expect(laterTask).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('continues the interval tick after a rejected task thenable', async () => {
    const taskError = new Error('Rejected low precision task failed');
    const reportError = jest.fn();
    const errorReportingInvoker = createFireAndForgetInvoker({reportError});
    const laterTask = jest.fn();
    const taskCompletion: PromiseLike<never> = {
      then(onFulfilled, onRejected) {
        return Promise.reject(taskError).then(onFulfilled, onRejected);
      },
    };

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'rejected-task',
      task: () => {
        return taskCompletion;
      },
      firingDate: 0,
      intervalDelay: 1000,
    });
    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker: errorReportingInvoker,
      key: 'independent-task',
      task: laterTask,
      firingDate: 0,
      intervalDelay: 1000,
    });

    jest.advanceTimersByTime(1000);
    await errorReportingInvoker.waitUntilAllSettled();

    expect(laterTask).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(taskError);
  });

  it('adds multiple tasks to schedule and runs it after given delay', async () => {
    const mockedTask1 = jest.fn().mockReturnValue(Promise.resolve('hello task 1'));
    const mockedTask2 = jest.fn().mockReturnValue(Promise.resolve('hello task 2'));

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'test1-key',
      firingDate: 0,
      intervalDelay: 5000,
      task: mockedTask1,
    });

    await advanceJestTimersWithPromise(1000);

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'test2-key',
      firingDate: 0,
      intervalDelay: 5000,
      task: mockedTask2,
    });

    await advanceJestTimersWithPromise(5001);

    expect(mockedTask1).toHaveBeenCalled();
    expect(mockedTask2).toHaveBeenCalled();
  });

  it('adding a task with the same delay and key should overwrite the previous task', async () => {
    const mockedTask1 = jest.fn().mockReturnValue(Promise.resolve('hello task 1'));

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'same-key',
      firingDate: 5000,
      intervalDelay: 1000,
      task: mockedTask1,
    });

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'same-key',
      firingDate: 7000,
      intervalDelay: 1000,
      task: mockedTask1,
    });

    await advanceJestTimersWithPromise(5000);
    expect(mockedTask1).not.toHaveBeenCalled();

    await advanceJestTimersWithPromise(2000);
    expect(mockedTask1).toHaveBeenCalled();
  });

  it('cancels tasks', async () => {
    const mockedTask3 = jest.fn().mockReturnValue(Promise.resolve('hello task 3'));
    const mockedTask4 = jest.fn().mockReturnValue(Promise.resolve('hello task 4'));

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'test3-key',
      firingDate: 0,
      intervalDelay: 4000,
      task: mockedTask3,
    });

    await advanceJestTimersWithPromise(1000);

    LowPrecisionTaskScheduler.addTask({
      fireAndForgetInvoker,
      key: 'test4-key',
      firingDate: 0,
      intervalDelay: 4000,
      task: mockedTask4,
    });

    LowPrecisionTaskScheduler.cancelTask({
      intervalDelay: 4000,
      key: 'test3-key',
    });

    await advanceJestTimersWithPromise(4001);

    expect(mockedTask3).not.toHaveBeenCalled();
    expect(mockedTask4).toHaveBeenCalled();
  });
});
