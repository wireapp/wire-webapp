/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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
import '../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../util/localizerUtil/translate';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import React from 'react';

import {DefaultConversationRoleName} from '../../apiClient/conversation/conversationRole';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {act, fireEvent, render, waitFor} from '@testing-library/react';

import {UserList} from './userList';
import {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import {TestFactory} from '../../../../test/helper/testFactory';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const testFactory = new TestFactory();
let conversationRepository: ConversationRepository;
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('UserList', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    conversationRepository = await testFactory.exposeConversationActors();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists all selected users', () => {
    const user = new User('test-id', '', translateForTest);
    user.isMe = true;

    const users = ['1', '2', '3', '4'].map(id => {
      return new User(id, '', translateForTest);
    });
    const props = {
      conversationRepository,
      onSelectUser: () => {
        return vi.fn();
      },
      selfUser: user,
      selectedUsers: users,
      users,
      isSelectable: true,
    };

    const {getByRole, getByTestId} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <UserList {...props} />})}</ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );
    const selectedSearchList = getByTestId('selected-search-list');
    expect(selectedSearchList.getAttribute('data-uie-value')).toEqual('4');
    const selectedToggle = getByRole('button', {name: 'userListSelectedContacts'});
    expect(selectedToggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(selectedToggle);

    expect(selectedToggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('counts all unselected users before the contact list is expanded', () => {
    const selfUser = new User('self-id', '', translateForTest);
    selfUser.isMe = true;
    const users = Array.from({length: 70}, (_, index) => {
      return new User(`user-${index}`, '', translateForTest);
    });

    const translateWithCount: Translate = (key, substitutions) => {
      return `${key}:${substitutions?.count ?? ''}`;
    };
    const {getByRole} = render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateWithCount}))({
          children: (
            <UserList conversationRepository={conversationRepository} isSelectable selfUser={selfUser} users={users} />
          ),
        })}
      </ThemeProvider>,
    );

    expect(getByRole('button', {name: 'userListContactsWithCount:70'})).toBeInTheDocument();
  });

  it('select user', async () => {
    const user = new User('test-id', '', translateForTest);
    user.isMe = true;

    const setStateMock = vi.fn();
    const useStateMock: any = (useState: any) => {
      return [useState, setStateMock];
    };
    vi.spyOn(React, 'useState').mockImplementation(useStateMock);

    const [selectedUsers, setSelectedUsers] = useStateMock([]);

    const mockOnSelectUser = vi.fn((user: User) => {
      return setSelectedUsers(user);
    });

    const users = ['1', '2', '3', '4'].map(id => {
      return new User(id, '', translateForTest);
    });
    const props = {
      conversationRepository,
      onSelectUser: mockOnSelectUser,
      selfUser: user,
      selectedUsers,
      users,
      isSelectable: true,
    };

    const {getAllByTestId} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <UserList {...props} />})}</ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );
    const contactsList = getAllByTestId('item-user');

    expect(contactsList).toHaveLength(4);
    fireEvent.click(contactsList[0]);
    expect(mockOnSelectUser).toHaveBeenCalledWith(users[0]);
  });

  it('moves a user to the admins list when their conversation role changes', async () => {
    const selfUser = new User('self-id', '', translateForTest);
    selfUser.isMe = true;

    const user = new User('member-id', '', translateForTest);
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const userListProperties = {
      conversation,
      conversationRepository,
      selfUser,
      users: [user],
    };

    const {getByTestId, queryByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({children: <UserList {...userListProperties} />})}
      </ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );
    const membersList = getByTestId('list-members');
    expect(membersList).toContainElement(getByTestId('item-user'));

    act(() => {
      conversation.roles({
        [user.id]: DefaultConversationRoleName.WIRE_ADMIN,
      });
    });

    await waitFor(() => {
      const adminsList = getByTestId('list-admins');
      expect(adminsList).toContainElement(getByTestId('item-user'));
      expect(queryByTestId('list-members')).not.toBeInTheDocument();
    });
  });
});
