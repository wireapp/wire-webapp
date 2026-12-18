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
import '@testing-library/jest-dom/vitest';
import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';

import '../../../../../test/runnerFixtures/leaveGroupAdminModal.mocks';

import React from 'react';

import {act, fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';

import {User} from '../../../repositories/entity/user/user';
import {generateConversation} from '../../../../../test/helper/conversationGenerator';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import {LeaveGroupAdminModal} from './leaveGroupAdminModal';
import {useLeaveGroupAdminModalStore} from './useLeaveGroupAdminModalStore';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

const renderModalWithRootProvider = (): RenderResult => {
  return render(
    <ThemeProvider>
      {defaultTranslateRootProviderWrapper({
        children: <LeaveGroupAdminModal translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />,
      })}
    </ThemeProvider>,
    {wrapper: rootProviderWrapper},
  );
};

const createEligibleUser = (id: string): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name(`User ${id}`);
  user.username(`user.${id}`);
  return user;
};

describe('LeaveGroupAdminModal', () => {
  afterEach(() => {
    act(() => {
      useLeaveGroupAdminModalStore.getState().hide();
    });
    vi.clearAllMocks();
  });

  it('shows the no-eligible-users variant and does not show leave/promote action', () => {
    const conversation = generateConversation({name: 'Team Group'});

    act(() => {
      useLeaveGroupAdminModalStore.getState().show({
        conversation,
        eligibleUsers: [],
        onDelete: vi.fn(),
        onLeave: vi.fn().mockResolvedValue(undefined),
      });
    });

    const {getByTestId, queryByTestId} = renderModalWithRootProvider();

    expect(getByTestId('leave-group-admin-modal-message')).toHaveTextContent(
      'leaveGroupAdminModalMessageNoEligibleFirstPart',
    );
    expect(getByTestId('leave-group-admin-modal-message')).toHaveTextContent(
      'leaveGroupAdminModalMessageNoEligibleSecondPart',
    );
    expect(queryByTestId('do-leave-group-and-promote-admin')).toBeNull();
    expect(getByTestId('do-delete-group-from-leave-modal')).toBeInTheDocument();
  });

  it('keeps leave blocked when role assignment fails and resets loading state', async () => {
    const conversation = generateConversation({name: 'Team Group'});
    const selectedUser = createEligibleUser('selected-user');
    const onDelete = vi.fn();
    const onLeave = vi.fn().mockRejectedValue(new Error('Role assignment failed'));

    act(() => {
      useLeaveGroupAdminModalStore.getState().show({
        conversation,
        eligibleUsers: [selectedUser],
        onDelete,
        onLeave,
      });
      useLeaveGroupAdminModalStore.getState().setSelectedUser(selectedUser);
    });

    const {getByTestId} = renderModalWithRootProvider();
    const leaveButton = getByTestId('do-leave-group-and-promote-admin') as HTMLButtonElement;

    expect(leaveButton).not.toBeDisabled();

    fireEvent.click(leaveButton);

    await waitFor(() => {
      expect(onLeave).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(useLeaveGroupAdminModalStore.getState().isLoading).toBe(false);
    });

    expect(leaveButton).not.toBeDisabled();
    expect(useLeaveGroupAdminModalStore.getState().isOpen).toBe(true);
  });
});
