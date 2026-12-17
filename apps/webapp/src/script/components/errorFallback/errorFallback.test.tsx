/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {render} from '@testing-library/react';

import {PrimaryModal} from '../modals/primaryModal';
import {translateForTest} from '../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import {ErrorFallback} from './errorFallback';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('ErrorFallback', () => {
  it('Correctly prints the error', () => {
    const action = vi.fn();
    vi.spyOn(PrimaryModal, 'show').mockImplementation(() => {
      return action();
    });
    const resetErrorBoundary = vi.fn();

    render(<ErrorFallback error={new Error('failed to render')} resetErrorBoundary={resetErrorBoundary} />, {
      wrapper: rootProviderWrapper,
    });

    expect(action).toHaveBeenCalled();
  });
});
