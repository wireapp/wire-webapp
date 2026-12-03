/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {createFireAndForgetInvoker, type FireAndForgetInvoker} from '@enormora/fire-and-forget';

declare const jest: {
  advanceTimersByTime: (time: number) => void;
  requireActual: <T>(moduleName: string) => T;
};

declare const afterEach: (callback: () => Promise<void>) => void;
declare const expect: (actualValue: unknown) => {toEqual: (expectedValue: unknown) => void};

type ExecutingInvokerWithReportedErrors = {
  readonly invoker: FireAndForgetInvoker;
  readonly reportedErrors: unknown[];
};

const executingInvokersWithDetachedWork = new Set<ExecutingInvokerWithReportedErrors>();
const executingInvokersByPublicInvoker = new WeakMap<FireAndForgetInvoker, ExecutingInvokerWithReportedErrors>();

export async function assertNoUnexpectedDetachedErrorsForTest(): Promise<void> {
  const executingInvokers = new Set<ExecutingInvokerWithReportedErrors>();

  while (executingInvokersWithDetachedWork.size > 0) {
    const invokersWithPendingWork = Array.from(executingInvokersWithDetachedWork);
    executingInvokersWithDetachedWork.clear();
    invokersWithPendingWork.forEach(invoker => {
      executingInvokers.add(invoker);
    });

    await Promise.all(
      invokersWithPendingWork.map(async ({invoker}) => {
        await invoker.waitUntilAllSettled();
      }),
    );
  }

  const reportedErrors = Array.from(executingInvokers).flatMap(({reportedErrors: errors}) => {
    return [...errors];
  });
  executingInvokers.forEach(({reportedErrors}) => {
    reportedErrors.length = 0;
  });

  expect(reportedErrors).toEqual([]);
}

afterEach(assertNoUnexpectedDetachedErrorsForTest);

export async function expectFireAndForgetInvokerErrorsForTest(
  fireAndForgetInvoker: FireAndForgetInvoker,
  expectedErrors: readonly unknown[] = [],
): Promise<void> {
  const executingInvoker = executingInvokersByPublicInvoker.get(fireAndForgetInvoker);
  if (executingInvoker === undefined) {
    throw new Error('Expected an executing fire-and-forget test invoker');
  }

  await executingInvoker.invoker.waitUntilAllSettled();
  const reportedErrors = [...executingInvoker.reportedErrors];
  executingInvokersWithDetachedWork.delete(executingInvoker);
  executingInvoker.reportedErrors.length = 0;

  expect(reportedErrors).toEqual(expectedErrors);
}

export function createExecutingFireAndForgetInvokerForTest(): FireAndForgetInvoker {
  const reportedErrors: unknown[] = [];
  const invoker = createFireAndForgetInvoker({
    reportError(error: unknown) {
      reportedErrors.push(error);
    },
  });
  const trackedInvoker = {invoker, reportedErrors};
  const executingInvoker: FireAndForgetInvoker = {
    fireAndForget(asyncAction) {
      executingInvokersWithDetachedWork.add(trackedInvoker);
      invoker.fireAndForget(asyncAction);
    },
    waitUntilAllSettled() {
      return invoker.waitUntilAllSettled();
    },
  };
  executingInvokersByPublicInvoker.set(executingInvoker, trackedInvoker);

  return executingInvoker;
}

export const advanceJestTimersWithPromise = async (time: number): Promise<void> => {
  jest.advanceTimersByTime(time);
  const timers = jest.requireActual<{setImmediate: (callback: () => void) => void}>('timers');
  return new Promise<void>(resolve => {
    timers.setImmediate(resolve);
  });
};
