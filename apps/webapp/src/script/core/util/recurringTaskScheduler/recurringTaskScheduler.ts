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

import {createClock} from '@enormora/clock/clock';
import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {TimeInMillis} from '../../../commons/util/timeUtil';
import {LowPrecisionTaskScheduler} from '../lowPrecisionTaskScheduler/lowPrecisionTaskScheduler';
import {TaskScheduler} from '../taskScheduler/taskScheduler';

const windowFocusMinimumIntervalInMinutes = 15;
const maximumRecurringIntervalInDays = 20;

interface RecurringTaskSchedulerStorage {
  set: (key: string, timestamp: number) => Promise<void>;
  get: (key: string) => Promise<number | undefined>;
  delete: (key: string) => Promise<void>;
}

export interface TaskParams {
  every: number;
  task: () => Promise<unknown> | unknown;
  key: string;
  addTaskOnWindowFocusEvent?: boolean;
}

type RecurringTaskSchedulerClock = Pick<Clock, 'currentUnixEpochMilliseconds'>;
type PreciseTaskScheduler = Pick<typeof TaskScheduler, 'addTask' | 'cancelTask'>;
type LowPrecisionScheduler = Pick<typeof LowPrecisionTaskScheduler, 'addTask' | 'cancelTask'>;

type RecurringTaskSchedulerDependencies = {
  readonly clock: RecurringTaskSchedulerClock;
  readonly taskScheduler: PreciseTaskScheduler;
  readonly lowPrecisionTaskScheduler: LowPrecisionScheduler;
};

function createDefaultDependencies(): RecurringTaskSchedulerDependencies {
  return {
    clock: createClock(),
    taskScheduler: TaskScheduler,
    lowPrecisionTaskScheduler: LowPrecisionTaskScheduler,
  };
}

const WINDOW_FOCUS_MIN_INTERVAL_MS = windowFocusMinimumIntervalInMinutes * TimeInMillis.MINUTE;

export class RecurringTaskScheduler {
  private readonly focusListeners = new Map<string, () => void>();
  private readonly lastExecutedAt = new Map<string, number>();
  private readonly executingTaskKeys = new Set<string>();
  private readonly windowFocusTaskKeys = new Set<string>();
  private readonly clock: RecurringTaskSchedulerClock;
  private readonly taskScheduler: PreciseTaskScheduler;
  private readonly lowPrecisionTaskScheduler: LowPrecisionScheduler;

  constructor(
    private readonly storage: RecurringTaskSchedulerStorage,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    dependencies: RecurringTaskSchedulerDependencies = createDefaultDependencies(),
  ) {
    this.clock = dependencies.clock;
    this.taskScheduler = dependencies.taskScheduler;
    this.lowPrecisionTaskScheduler = dependencies.lowPrecisionTaskScheduler;
  }

  public readonly registerTask = async ({
    every,
    task,
    key,
    addTaskOnWindowFocusEvent = false,
  }: TaskParams): Promise<void> => {
    if (addTaskOnWindowFocusEvent) {
      this.windowFocusTaskKeys.add(key);
    }

    const firingDate = (await this.storage.get(key)) ?? this.clock.currentUnixEpochMilliseconds + every;
    await this.storage.set(key, firingDate);

    const executeTask = async (): Promise<void> => {
      if (this.executingTaskKeys.has(key)) {
        return;
      }

      this.executingTaskKeys.add(key);

      await this.storage.delete(key);
      try {
        await task();
      } finally {
        this.executingTaskKeys.delete(key);
        this.lastExecutedAt.set(key, this.clock.currentUnixEpochMilliseconds);
        await this.registerTask({
          every,
          task,
          key,
          addTaskOnWindowFocusEvent: this.windowFocusTaskKeys.has(key),
        });
      }
    };

    const taskConfig = {
      firingDate,
      fireAndForgetInvoker: this.fireAndForgetInvoker,
      key,
      task: executeTask,
    };

    if (every > TimeInMillis.DAY * maximumRecurringIntervalInDays) {
      // If the firing date is in more that 20 days, we could switch to a lowPrecision scheduler that will avoid hitting the limit of setTimeout
      // (see https://developer.mozilla.org/en-US/docs/Web/API/setTimeout#maximum_delay_value)
      this.lowPrecisionTaskScheduler.addTask({...taskConfig, intervalDelay: TimeInMillis.MINUTE});
    } else {
      this.taskScheduler.addTask(taskConfig);
    }

    if (this.windowFocusTaskKeys.has(key) && typeof window !== 'undefined') {
      this.removeWindowFocusListener(key);

      const focusHandler = (): void => {
        if (this.executingTaskKeys.has(key)) {
          return;
        }

        const lastRun = this.lastExecutedAt.get(key);
        if (lastRun !== undefined && this.clock.currentUnixEpochMilliseconds - lastRun < WINDOW_FOCUS_MIN_INTERVAL_MS) {
          return;
        }

        this.fireAndForgetInvoker.fireAndForget(executeTask);
      };

      this.focusListeners.set(key, focusHandler);
      window.addEventListener('focus', focusHandler);
    }
  };

  public readonly cancelTask = async (taskKey: string): Promise<void> => {
    this.windowFocusTaskKeys.delete(taskKey);
    this.removeWindowFocusListener(taskKey);
    this.lastExecutedAt.delete(taskKey);
    this.executingTaskKeys.delete(taskKey);
    await this.storage.delete(taskKey);
    this.taskScheduler.cancelTask(taskKey);
    this.lowPrecisionTaskScheduler.cancelTask({intervalDelay: TimeInMillis.MINUTE, key: taskKey});
  };

  public readonly hasTask = async (taskKey: string): Promise<boolean> => {
    return (await this.storage.get(taskKey)) !== undefined;
  };

  private readonly removeWindowFocusListener = (key: string): void => {
    const handler = this.focusListeners.get(key);
    if (handler === undefined || typeof window === 'undefined') {
      return;
    }

    window.removeEventListener('focus', handler);
    this.focusListeners.delete(key);
  };
}
