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

import '../../../util/test/mock/wireEnvMock';
import '../../../../../test/vitest/intersectionObserverTestSetup';
import '../../../../../test/vitest/testIdAttributeTestSetup';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {fireEvent, render, screen, waitFor} from '@testing-library/react';

import {describe, expect, it, vi} from 'vitest';

import {User} from '../../../repositories/entity/user/user';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import {translateForTest} from '../../../util/test/translateForTest';

import {AdminSearchInput} from './adminSearchInput';

describe('AdminSearchInput', () => {
  it('renders user options with the provided translation outside RootProvider', async () => {
    const eligibleUser = new User('eligible-user', '', translateForTest);
    eligibleUser.name('Anton Bertha');

    render(
      <ThemeProvider>
        <AdminSearchInput
          translate={translateForTest}
          fireAndForgetInvoker={createExecutingFireAndForgetInvokerForTest()}
          clearContent={false}
          eligibleUsers={[eligibleUser]}
          selectedUser={null}
          onClearContentChange={vi.fn()}
          onUserSelect={vi.fn()}
        />
      </ThemeProvider>,
    );

    const userSearchInput = screen.getByRole('combobox');
    fireEvent.focus(userSearchInput);
    fireEvent.keyDown(userSearchInput, {key: 'ArrowDown', code: 'ArrowDown'});

    await waitFor(() => {
      expect(screen.getByTestId('element-avatar-user')).toBeInTheDocument();
    });
  });
});
