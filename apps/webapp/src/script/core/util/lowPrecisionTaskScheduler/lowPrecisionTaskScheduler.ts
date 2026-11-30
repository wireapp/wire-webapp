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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isObject} from '@sindresorhus/is';

import {getLogger} from '../../../logger/getLogger';

interface IntervalTask {
  firingDate: number;
  task: () => PromiseLike<unknown> | void;
  fireAndForgetInvoker: FireAndForgetInvoker;
}

interface ScheduleLowPrecisionTaskParams extends IntervalTask {
  key: string;
  intervalDelay: number;
}

interface CancelLowPrecisionTaskParams {
  key: string;
  intervalDelay: number;
}

const logger = getLogger('@wireapp/core/TaskScheduler');
const intervals: Record<number, {timeoutId: NodeJS.Timeout; tasks: Record<string, IntervalTask>}> = {};

const addTask = ({
  fireAndForgetInvoker,
  key,
  firingDate,
  task,
  intervalDelay,
}: ScheduleLowPrecisionTaskParams): void => {
  const existingIntervalId = intervals[intervalDelay]?.timeoutId;
  if (existingIntervalId !== undefined) {
    clearInterval(existingIntervalId);
  }

  const tasks = intervals[intervalDelay]?.tasks ?? {};

  tasks[key] = {firingDate, task, fireAndForgetInvoker};

  const timeoutId = setInterval(() => {
    const nowTime = new Date().getTime();

    const tasks = intervals[intervalDelay]?.tasks;

    if (tasks === undefined) {
      return;
    }

    for (const key in tasks) {
      const intervalTask = tasks[key];

      if (intervalTask === undefined) {
        continue;
      }

      if (intervalTask.firingDate <= nowTime) {
        const {fireAndForgetInvoker, task} = intervalTask;
        try {
          logger.info(`Executing task with key "${key}"`);
          delete tasks[key];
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
  intervals[intervalDelay] = {timeoutId, tasks};
};

interface CancelLowPrecisionTaskParams {
  key: string;
  intervalDelay: number;
}

const cancelTask = ({intervalDelay, key}: CancelLowPrecisionTaskParams): void => {
  if (intervals[intervalDelay] !== undefined) {
    const tasks = intervals[intervalDelay].tasks ?? {};

    const newTasks = {...tasks};
    delete newTasks[key];

    intervals[intervalDelay].tasks = newTasks;

    logger.info(`Scheduled task with key "${key}" prematurely cleared`);
    if (Object.keys(newTasks).length === 0) {
      clearInterval(intervals[intervalDelay].timeoutId);
      delete intervals[intervalDelay];
    }
  }
};

export const LowPrecisionTaskScheduler = {addTask, cancelTask};
