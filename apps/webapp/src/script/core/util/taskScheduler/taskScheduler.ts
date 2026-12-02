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
import type {Clock, TimeoutIdentifier} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {TaskSchedulerStore} from './taskScheduler.store';

import {getLogger} from '../../../logger/getLogger';

const logger = getLogger('@wireapp/core/TaskScheduler');

type ScheduleTaskParams = {
  fireAndForgetInvoker: FireAndForgetInvoker;
  task: () => Promise<void> | void;
  firingDate: number;
  key: string;
  persist?: boolean;
};

type TaskSchedulerClock = Pick<Clock, 'currentUnixEpochMilliseconds' | 'setTimeout' | 'clearTimeout'>;
type TaskSchedulerPersistence = Pick<typeof TaskSchedulerStore, 'get' | 'has' | 'add' | 'remove'>;
export type TaskSchedulerDependencies = {
  readonly clock: TaskSchedulerClock;
  readonly persistence: TaskSchedulerPersistence;
};

type TaskSchedulerApi = {
  readonly addTask: (options: ScheduleTaskParams) => void;
  readonly cancelTask: (key: string) => void;
  readonly continueTask: (options: Omit<ScheduleTaskParams, 'firingDate' | 'persist'>) => void;
  readonly hasActiveTask: (key: string) => boolean;
};

export function createTaskScheduler(options: TaskSchedulerDependencies): TaskSchedulerApi {
  const {clock, persistence} = options;
  const activeTimeouts = new Map<string, TimeoutIdentifier>();

  /**
   * Execute a task at a given time.
   *
   * @param task function to be executed
   * @param firingDate execution date
   * @param key unique key for the task
   */
  function addTask(options: ScheduleTaskParams): void {
    const {fireAndForgetInvoker, task, firingDate, key, persist = false} = options;
    const execute = new Date(firingDate);
    const delay = execute.getTime() - clock.currentUnixEpochMilliseconds;

    if (persistence.has(key)) {
      persistence.remove(key);
    }
    if (activeTimeouts.has(key)) {
      cancelTask(key);
    }

    const timeoutIdentifier = clock.setTimeout(
      () => {
        fireAndForgetInvoker.fireAndForget(async () => {
          logger.info(`Executing task with key "${key}"`);
          activeTimeouts.delete(key);
          persistence.remove(key);
          await task();
        });
      },
      delay > 0 ? delay : 0,
    );

    activeTimeouts.set(key, timeoutIdentifier);
    if (persist) {
      persistence.add(key, firingDate);
    }

    logger.info(`New scheduled task to be executed at "${execute}" with key "${key}"`);
  }

  /**
   * Cancel a scheduled task early
   *
   * @param key unique key for the task
   */
  function cancelTask(key: string): void {
    const timeoutIdentifier = activeTimeouts.get(key);
    if (timeoutIdentifier !== undefined) {
      clock.clearTimeout(timeoutIdentifier);
      activeTimeouts.delete(key);
      logger.info(`Scheduled task with key "${key}" prematurely cleared`);
    }
  }

  /**
   * Checks if a task has been scheduled in the past and reschedules it
   * @param task function to be executed
   * @param key unique key for the task
   */
  function continueTask(options: Omit<ScheduleTaskParams, 'firingDate' | 'persist'>): void {
    const {fireAndForgetInvoker, key, task} = options;
    const activeTaskEndTime = persistence.get(key);
    if (activeTaskEndTime !== undefined) {
      addTask({fireAndForgetInvoker, task, firingDate: activeTaskEndTime, key, persist: true});
    }
  }

  function hasActiveTask(key: string): boolean {
    return activeTimeouts.has(key);
  }

  return {addTask, cancelTask, continueTask, hasActiveTask};
}

export const TaskScheduler = createTaskScheduler({clock: createClock(), persistence: TaskSchedulerStore});
