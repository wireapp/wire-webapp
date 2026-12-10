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

import {
  assertNoUnexpectedDetachedErrorsForTest,
  createExecutingFireAndForgetInvokerForTest,
} from '../../commons/util/testUtils';
import {describe, expect, it} from 'vitest';

describe('root context test support', () => {
  it('fails teardown when an unexpected detached operation rejects', async () => {
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const detachedOperationStarted = Promise.withResolvers<void>();
    const detachedOperationCompletion = Promise.withResolvers<void>();

    fireAndForgetInvoker.fireAndForget(async () => {
      detachedOperationStarted.resolve();
      await detachedOperationCompletion.promise;
    });
    await detachedOperationStarted.promise;
    detachedOperationCompletion.reject(new Error('Unexpected detached failure'));

    await expect(assertNoUnexpectedDetachedErrorsForTest()).rejects.toThrow();
  });
});
