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

import '../../../../test/vitest/reactTestSetup';

import {renderHook} from '@testing-library/react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';

import {useMeetNowModal} from './meetNowModal/useMeetNowModal';
import {useMeetingActions} from './useMeetingActions';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../util/test/translateForTest';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

describe('useMeetingActions', () => {
  let originalMeetNowModalState = useMeetNowModal.getState();

  beforeEach(() => {
    originalMeetNowModalState = useMeetNowModal.getState();
    useMeetNowModal.getState().close();
    useMeetNowModal.getState().reset();
  });

  afterEach(() => {
    useMeetNowModal.setState(originalMeetNowModalState, true);
  });

  it('opens the meet-now modal', () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T10:00:00.000Z')) * 1_000n,
    });
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest, clock}),
    );
    const {result} = renderHook(
      () => {
        return useMeetingActions();
      },
      {wrapper: rootProviderWrapper},
    );

    expect(useMeetNowModal.getState().isOpen).toBe(false);

    result.current.handleMeetNow();

    expect(useMeetNowModal.getState().isOpen).toBe(true);
  });
});
