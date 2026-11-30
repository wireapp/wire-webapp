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

const activeTimeouts: Record<string, NodeJS.Timeout> = {};

/**
 * Execute a task at a given time.
 *
 * @param task function to be executed
 * @param firingDate execution date
 * @param key unique key for the task
 */
const addTask = ({fireAndForgetInvoker, task, firingDate, key, persist = false}: ScheduleTaskParams): void => {
  const now = Date.now();
  const execute = new Date(firingDate);
  const delay = execute.getTime() - now;

  if (TaskSchedulerStore.has(key)) {
    TaskSchedulerStore.remove(key);
  }
  if (activeTimeouts[key] !== undefined) {
    cancelTask(key);
  }

  const timeout = setTimeout(
    () => {
      fireAndForgetInvoker.fireAndForget(async () => {
        logger.info(`Executing task with key "${key}"`);
        delete activeTimeouts[key];
        TaskSchedulerStore.remove(key);
        await task();
      });
    },
    delay > 0 ? delay : 0,
  );

  // add the task to the list of active tasks
  activeTimeouts[key] = timeout;
  if (persist) {
    TaskSchedulerStore.add(key, firingDate);
  }

  logger.info(`New scheduled task to be executed at "${execute}" with key "${key}"`);
};

/**
 * Cancel a scheduled task early
 *
 * @param key unique key for the task
 */
const cancelTask = (key: string): void => {
  const timeout = activeTimeouts[key];
  if (timeout !== undefined) {
    clearTimeout(timeout);
    delete activeTimeouts[key];
    logger.info(`Scheduled task with key "${key}" prematurely cleared`);
  }
};

/**
 * Checks if a task has been scheduled in the past and reschedules it
 * @param task function to be executed
 * @param key unique key for the task
 */
const continueTask = ({fireAndForgetInvoker, key, task}: Omit<ScheduleTaskParams, 'firingDate' | 'persist'>): void => {
  const activeTaskEndTime = TaskSchedulerStore.get(key);
  if (activeTaskEndTime !== undefined) {
    addTask({fireAndForgetInvoker, task, firingDate: activeTaskEndTime, key, persist: true});
  }
};

const hasActiveTask = (key: string): boolean => {
  return activeTimeouts[key] !== undefined;
};

export const TaskScheduler = {
  addTask,
  cancelTask,
  continueTask,
  hasActiveTask,
};
