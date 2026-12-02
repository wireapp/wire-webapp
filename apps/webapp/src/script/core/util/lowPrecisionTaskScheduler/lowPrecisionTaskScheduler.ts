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
import type {Clock, IntervalIdentifier} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isObject} from '@sindresorhus/is';

import {getLogger} from '../../../logger/getLogger';

type IntervalTask = {
  firingDate: number;
  task: () => PromiseLike<unknown> | void;
  fireAndForgetInvoker: FireAndForgetInvoker;
};

type ScheduleLowPrecisionTaskParams = IntervalTask & {
  key: string;
  intervalDelay: number;
};

type CancelLowPrecisionTaskParams = {
  key: string;
  intervalDelay: number;
};

type LowPrecisionTaskSchedulerClock = Pick<Clock, 'currentUnixEpochMilliseconds' | 'setInterval' | 'clearInterval'>;
type IntervalRegistration = {
  readonly timeoutIdentifier: IntervalIdentifier;
  tasks: Record<string, IntervalTask>;
};

export type LowPrecisionTaskSchedulerDependencies = {
  readonly clock: LowPrecisionTaskSchedulerClock;
};

const logger = getLogger('@wireapp/core/TaskScheduler');

type LowPrecisionTaskSchedulerApi = {
  readonly addTask: (options: ScheduleLowPrecisionTaskParams) => void;
  readonly cancelTask: (options: CancelLowPrecisionTaskParams) => void;
};

export function createLowPrecisionTaskScheduler(
  options: LowPrecisionTaskSchedulerDependencies,
): LowPrecisionTaskSchedulerApi {
  const {clock} = options;
  const intervals = new Map<number, IntervalRegistration>();

  function addTask(options: ScheduleLowPrecisionTaskParams): void {
    const {fireAndForgetInvoker, key, firingDate, task, intervalDelay} = options;
    const existingInterval = intervals.get(intervalDelay);
    if (existingInterval !== undefined) {
      clock.clearInterval(existingInterval.timeoutIdentifier);
    }

    const tasks = existingInterval?.tasks ?? {};
    tasks[key] = {firingDate, task, fireAndForgetInvoker};

    const timeoutIdentifier = clock.setInterval(() => {
      const currentUnixEpochMilliseconds = clock.currentUnixEpochMilliseconds;
      const scheduledTasks = intervals.get(intervalDelay)?.tasks;

      if (scheduledTasks === undefined) {
        return;
      }

      for (const scheduledTaskKey in scheduledTasks) {
        const intervalTask = scheduledTasks[scheduledTaskKey];

        if (intervalTask === undefined) {
          continue;
        }

        if (intervalTask.firingDate <= currentUnixEpochMilliseconds) {
          const {fireAndForgetInvoker, task} = intervalTask;
          try {
            logger.info(`Executing task with key "${scheduledTaskKey}"`);
            delete scheduledTasks[scheduledTaskKey];
            const taskCompletion = task();

            if (isObject(taskCompletion)) {
              fireAndForgetInvoker.fireAndForget(async () => {
                return taskCompletion;
              });
            }
          } catch (error: unknown) {
            fireAndForgetInvoker.fireAndForget(async () => {
              throw error;
            });
            return;
          }
        }
      }
    }, intervalDelay);

    logger.info(`New scheduled task to be executed at "${new Date(firingDate)}" with key "${key}"`);
    intervals.set(intervalDelay, {timeoutIdentifier, tasks});
  }

  function cancelTask(options: CancelLowPrecisionTaskParams): void {
    const {intervalDelay, key} = options;
    const intervalRegistration = intervals.get(intervalDelay);
    if (intervalRegistration !== undefined) {
      const newTasks = {...intervalRegistration.tasks};
      delete newTasks[key];

      intervalRegistration.tasks = newTasks;

      logger.info(`Scheduled task with key "${key}" prematurely cleared`);
      if (Object.keys(newTasks).length === 0) {
        clock.clearInterval(intervalRegistration.timeoutIdentifier);
        intervals.delete(intervalDelay);
      }
    }
  }

  return {addTask, cancelTask};
}

export const LowPrecisionTaskScheduler = createLowPrecisionTaskScheduler({clock: createClock()});
