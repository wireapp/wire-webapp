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
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {fn} from '@vitest/spy';
import type {Mock} from '@vitest/spy';

import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../commons/util/testUtils';
import {TimeUtil} from '../../../commons/util';
import {createLowPrecisionTaskScheduler} from '../lowPrecisionTaskScheduler/lowPrecisionTaskScheduler';
import {createTaskScheduler} from '../taskScheduler/taskScheduler';

import {RecurringTaskScheduler} from './recurringTaskScheduler';

type TestRecurringTaskScheduler = {
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly recurringTaskScheduler: RecurringTaskScheduler;
  readonly storage: Map<string, number>;
};

type FocusListener = (eventName: string, listener: EventListenerOrEventListenerObject) => void;
type FocusListenerMock = Mock<FocusListener>;

function createRecurringTaskSchedulerForTest(): TestRecurringTaskScheduler {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
  const storage = new Map<string, number>();
  const scheduledTaskDates = new Map<string, number>();
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const taskScheduler = createTaskScheduler({
    clock,
    persistence: {
      get(key: string) {
        return scheduledTaskDates.get(key);
      },
      has(key: string) {
        return scheduledTaskDates.has(key);
      },
      add(key: string, firingDate: number) {
        scheduledTaskDates.set(key, firingDate);
      },
      remove(key: string) {
        scheduledTaskDates.delete(key);
      },
    },
  });
  const lowPrecisionTaskScheduler = createLowPrecisionTaskScheduler({clock});
  const recurringTaskScheduler = new RecurringTaskScheduler(
    {
      async set(key: string, timestamp: number) {
        storage.set(key, timestamp);
      },
      async get(key: string) {
        return storage.get(key);
      },
      async delete(key: string) {
        storage.delete(key);
      },
    },
    fireAndForgetInvoker,
    {clock, taskScheduler, lowPrecisionTaskScheduler},
  );

  return {clock, fireAndForgetInvoker, recurringTaskScheduler, storage};
}

describe('RecurringTaskScheduler', () => {
  it('executes a task periodically', async () => {
    const {clock, fireAndForgetInvoker, recurringTaskScheduler} = createRecurringTaskSchedulerForTest();
    const task = fn<() => void>();
    await recurringTaskScheduler.registerTask({every: TimeUtil.TimeInMillis.MINUTE, task, key: 'test-task'});

    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE);
    await fireAndForgetInvoker.waitUntilAllSettled();
    expect(task).toHaveBeenCalledTimes(1);

    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE);
    await fireAndForgetInvoker.waitUntilAllSettled();
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('reports scheduled task failures and reschedules recurring work', async () => {
    const {clock, fireAndForgetInvoker, recurringTaskScheduler} = createRecurringTaskSchedulerForTest();
    const taskError = new Error('Recurring task failed');
    const task = fn<() => Promise<void>>().mockRejectedValue(taskError);
    const taskKey = 'failing-recurring-task';

    await recurringTaskScheduler.registerTask({every: TimeUtil.TimeInMillis.MINUTE, task, key: taskKey});
    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE);
    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [taskError]);

    expect(await recurringTaskScheduler.hasTask(taskKey)).toBe(true);

    await recurringTaskScheduler.cancelTask(taskKey);
  });

  it('resumes a task after re-registering a recurring task', async () => {
    const {clock, fireAndForgetInvoker, recurringTaskScheduler} = createRecurringTaskSchedulerForTest();
    const task = fn<() => void>();

    await recurringTaskScheduler.registerTask({every: TimeUtil.TimeInMillis.MINUTE, task, key: 'test-task2'});
    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE / 2);

    await recurringTaskScheduler.registerTask({every: TimeUtil.TimeInMillis.MINUTE, task, key: 'test-task2'});
    expect(task).toHaveBeenCalledTimes(0);

    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE / 2);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(task).toHaveBeenCalledTimes(1);
  });

  it('cancels a task before it is run', async () => {
    const {clock, fireAndForgetInvoker, recurringTaskScheduler} = createRecurringTaskSchedulerForTest();
    const task = fn<() => void>();
    const testKey = 'test-task-1';

    await recurringTaskScheduler.registerTask({
      key: testKey,
      every: TimeUtil.TimeInMillis.MINUTE,
      task,
    });

    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE - 1);
    expect(task).not.toHaveBeenCalled();

    await recurringTaskScheduler.cancelTask(testKey);
    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(task).not.toHaveBeenCalled();
  });

  it('adds multiple tasks to schedule and runs them after their given delay', async () => {
    const {clock, fireAndForgetInvoker, recurringTaskScheduler} = createRecurringTaskSchedulerForTest();
    const firstTask = fn<() => void>();
    const secondTask = fn<() => void>();

    await recurringTaskScheduler.registerTask({
      key: 'test1-key',
      every: TimeUtil.TimeInMillis.MINUTE,
      task: firstTask,
    });

    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE);
    await fireAndForgetInvoker.waitUntilAllSettled();
    expect(firstTask).toHaveBeenCalledTimes(1);

    await recurringTaskScheduler.registerTask({
      key: 'test2-key',
      every: TimeUtil.TimeInMillis.MINUTE,
      task: secondTask,
    });

    clock.advanceByMilliseconds(TimeUtil.TimeInMillis.MINUTE);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(firstTask).toHaveBeenCalledTimes(2);
    expect(secondTask).toHaveBeenCalledTimes(1);
  });

  describe('window focus tasks', () => {
    let focusTaskScheduler: RecurringTaskScheduler;
    let fireAndForgetInvoker: FireAndForgetInvoker;
    let clock: ReturnType<typeof createDeterministicClock>;
    let addEventListenerSpy: FocusListenerMock;
    let removeEventListenerSpy: FocusListenerMock;
    let originalWindow: typeof globalThis.window | undefined;

    function getFocusHandler(): () => void {
      const focusCalls = addEventListenerSpy.mock.calls.filter(([eventName]) => {
        return eventName === 'focus';
      });
      expect(focusCalls.length).toBeGreaterThan(0);
      return focusCalls[focusCalls.length - 1]?.[1] as () => void;
    }

    async function runFocusHandler(handler: () => void): Promise<void> {
      handler();
      await fireAndForgetInvoker.waitUntilAllSettled();
      await Promise.resolve();
      await Promise.resolve();
    }

    beforeEach(() => {
      const testScheduler = createRecurringTaskSchedulerForTest();
      clock = testScheduler.clock;
      fireAndForgetInvoker = testScheduler.fireAndForgetInvoker;
      focusTaskScheduler = testScheduler.recurringTaskScheduler;
      addEventListenerSpy = fn<FocusListener>();
      removeEventListenerSpy = fn<FocusListener>();
      originalWindow = globalThis.window;
      globalThis.window = {
        addEventListener: addEventListenerSpy,
        removeEventListener: removeEventListenerSpy,
      } as unknown as Window & typeof globalThis;
    });

    afterEach(() => {
      if (originalWindow === undefined) {
        // @ts-expect-error restoring test environment without window
        delete globalThis.window;
      } else {
        globalThis.window = originalWindow;
      }
    });

    it('replaces the focus listener when a focus task is re-registered', async () => {
      const task = fn<() => void>();
      await focusTaskScheduler.registerTask({
        every: TimeUtil.TimeInMillis.DAY,
        task,
        key: 'focus-task',
        addTaskOnWindowFocusEvent: true,
      });

      const initialFocusHandler = getFocusHandler();
      await runFocusHandler(initialFocusHandler);

      expect(task).toHaveBeenCalledTimes(1);
      expect(removeEventListenerSpy).toHaveBeenCalledWith('focus', initialFocusHandler);

      const focusAddCalls = addEventListenerSpy.mock.calls.filter(([eventName]) => {
        return eventName === 'focus';
      });
      expect(focusAddCalls).toHaveLength(2);
    });

    it('does not run a focus task again within the minimum interval', async () => {
      const task = fn<() => void>();
      await focusTaskScheduler.registerTask({
        every: TimeUtil.TimeInMillis.DAY,
        task,
        key: 'throttle-task',
        addTaskOnWindowFocusEvent: true,
      });

      await runFocusHandler(getFocusHandler());
      expect(task).toHaveBeenCalledTimes(1);

      clock.advanceByMilliseconds(5 * TimeUtil.TimeInMillis.MINUTE);
      await runFocusHandler(getFocusHandler());
      expect(task).toHaveBeenCalledTimes(1);

      clock.advanceByMilliseconds(11 * TimeUtil.TimeInMillis.MINUTE);
      await runFocusHandler(getFocusHandler());
      expect(task).toHaveBeenCalledTimes(2);
    });

    it('does not run a focus task while it is already executing', async () => {
      let resolveTask: () => void = () => {
        return undefined;
      };
      const task = fn<() => Promise<void>>().mockImplementation(() => {
        return new Promise<void>(resolve => {
          resolveTask = resolve;
        });
      });

      await focusTaskScheduler.registerTask({
        every: TimeUtil.TimeInMillis.DAY,
        task,
        key: 'concurrent-focus-task',
        addTaskOnWindowFocusEvent: true,
      });

      const focusHandler = getFocusHandler();
      focusHandler();
      await Promise.resolve();

      focusHandler();
      expect(task).toHaveBeenCalledTimes(1);

      resolveTask();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    it('removes the focus listener when a focus task is cancelled', async () => {
      const task = fn<() => void>();
      const taskKey = 'cancel-focus-task';

      await focusTaskScheduler.registerTask({
        every: TimeUtil.TimeInMillis.DAY,
        task,
        key: taskKey,
        addTaskOnWindowFocusEvent: true,
      });

      const focusHandler = getFocusHandler();
      await focusTaskScheduler.cancelTask(taskKey);

      expect(removeEventListenerSpy).toHaveBeenCalledWith('focus', focusHandler);
    });
  });
});
