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

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {advanceJestTimersWithPromise} from '../../../commons/util/testUtils';

import {TaskScheduler} from './taskScheduler';

describe('TaskScheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(0));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports scheduled task failures', async () => {
    const taskError = new Error('Scheduled task failed');
    const reportError = jest.fn();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError});
    const taskKey = 'rejected-scheduled-task';

    TaskScheduler.addTask({
      fireAndForgetInvoker,
      task: async () => {
        throw taskError;
      },
      firingDate: Date.now(),
      key: taskKey,
    });

    await advanceJestTimersWithPromise(1);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(reportError.mock.calls).toEqual([[taskError]]);
    expect(TaskScheduler.hasActiveTask(taskKey)).toBe(false);
  });
});
