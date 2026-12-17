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

/** @vitest-environment jsdom */

import '../../../test/vitest/webappLegacyTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';

import {Config} from '../config';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {createExecutingFireAndForgetInvokerForTest} from '../commons/util/testUtils';
import {APIClient} from './apiClientSingleton';

const fireAndForgetInvokerForTest = createExecutingFireAndForgetInvokerForTest();

describe('APIClientSingleton', () => {
  afterEach(async () => {
    await fireAndForgetInvokerForTest.waitUntilAllSettled();
  });

  it('uses the injected Clock for API client timestamps', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_234_000n});
    using apiClient = new APIClient({clock, fireAndForgetInvoker: fireAndForgetInvokerForTest});

    expect(apiClient.clock).toBe(clock);
    expect(apiClient.config.wallClock.currentTimestampInMilliseconds).toBe(1_234);

    clock.advanceByMilliseconds(10);

    expect(apiClient.config.wallClock.currentTimestampInMilliseconds).toBe(1_244);
  });

  it('executes API client timeouts when the injected Clock advances', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    using apiClient = new APIClient({clock, fireAndForgetInvoker: fireAndForgetInvokerForTest});
    const timeoutCallback = vi.fn();

    apiClient.config.wallClock.setTimeout(timeoutCallback, 100);

    clock.advanceByMilliseconds(99);
    expect(timeoutCallback).not.toHaveBeenCalled();

    clock.advanceByMilliseconds(1);
    expect(timeoutCallback).toHaveBeenCalledTimes(1);
  });

  it('clears API client timeouts through the injected Clock', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    using apiClient = new APIClient({clock, fireAndForgetInvoker: fireAndForgetInvokerForTest});
    const timeoutCallback = vi.fn();

    const timeoutIdentifier = apiClient.config.wallClock.setTimeout(timeoutCallback, 100);
    apiClient.config.wallClock.clearTimeout(timeoutIdentifier);

    clock.advanceByMilliseconds(100);

    expect(timeoutCallback).not.toHaveBeenCalled();
  });

  it('configures wire client metadata headers for backend requests', () => {
    using apiClient = new APIClient({
      clock: createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
      fireAndForgetInvoker: fireAndForgetInvokerForTest,
    });

    expect(apiClient.config.headers).toEqual({
      'Wire-Client': 'Web',
      'Wire-Client-Version': Config.getConfig().VERSION,
    });
  });

  it('uses the incremental http retry backoff http client by default', () => {
    using apiClient = new APIClient({
      clock: createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
      fireAndForgetInvoker: fireAndForgetInvokerForTest,
    });

    expect(apiClient.transport.http['incrementalRetryBackoffRunner']).toBeDefined();
  });
});
