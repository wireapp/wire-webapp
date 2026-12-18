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
import '../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {act, render, screen, waitFor} from '@testing-library/react';

import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import type {ConversationState} from '../../repositories/conversation/conversationState';
import {User} from '../../repositories/entity/user/user';
import type {SearchRepository} from '../../repositories/search/searchRepository';
import type {TeamRepository} from '../../repositories/team/teamRepository';
import type {TeamState} from '../../repositories/team/teamState';
import {translateForTest} from '../../util/test/translateForTest';

import {UserSearchableList, UserListProps} from './userSearchableList';
import {describe, expect, it} from 'vitest';

type UserDefinition = {
  id: string;
  name: string;
  username: string;
};
type MinimalSearchRepository = Pick<SearchRepository, 'normalizeQuery' | 'searchByName' | 'searchUserInSet'>;
type MinimalTeamRepository = Pick<TeamRepository, 'filterExternals' | 'filterRemoteDomainUsers' | 'isSelfConnectedTo'>;
type MinimalTeamState = Pick<TeamState, 'isInTeam'>;
type MinimalConversationState = Pick<ConversationState, 'hasConversationWith'>;

function createUser(userDefinition: UserDefinition): User {
  const {id, name, username} = userDefinition;
  const user = new User(id, 'example.com', translateForTest);
  user.name(name);
  user.username(username);

  return user;
}

function searchUsersByQuery(query: string, users: User[]): User[] {
  const normalizedQuery = query.trim().toLowerCase();

  return users.filter(user => {
    return (
      user.name().toLowerCase().includes(normalizedQuery) || user.username().toLowerCase().includes(normalizedQuery)
    );
  });
}

describe('UserSearchableList', () => {
  it('updates the visible add participants list when the filter changes', async () => {
    const aliceExample = createUser({
      id: 'alice-id',
      name: 'Alice Example',
      username: 'aliceexample',
    });
    const bobTest = createUser({
      id: 'bob-id',
      name: 'Bob Test',
      username: 'bobtest',
    });
    const charlieExample = createUser({
      id: 'charlie-id',
      name: 'Charlie Example',
      username: 'charlieexample',
    });
    const selfUser = createUser({
      id: 'self-id',
      name: 'Self User',
      username: 'selfuser',
    });
    const candidateUsers = [aliceExample, bobTest, charlieExample];
    const remoteSearch = Promise.withResolvers<void>();
    const searchRepositoryDouble = {
      normalizeQuery: (query: string) => {
        return {query: query.trim().toLowerCase(), isHandleQuery: false};
      },
      searchByName: async () => {
        remoteSearch.resolve();

        return [];
      },
      searchUserInSet: (query: string, users: User[]) => {
        return searchUsersByQuery(query, users);
      },
    } satisfies MinimalSearchRepository;
    const teamRepositoryDouble = {
      filterExternals: async (users: User[]) => {
        return users;
      },
      filterRemoteDomainUsers: async (users: User[]) => {
        return users;
      },
      isSelfConnectedTo: () => {
        return false;
      },
    } satisfies MinimalTeamRepository;
    const teamStateDouble = {
      isInTeam: () => {
        return true;
      },
    } satisfies MinimalTeamState;
    const conversationStateDouble = {
      hasConversationWith: () => {
        return true;
      },
    } satisfies MinimalConversationState;
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker,
        translate: translateForTest,
      }),
    );
    const properties: Omit<UserListProps, 'filter'> = {
      allowRemoteSearch: true,
      conversationState: conversationStateDouble,
      filterRemoteTeamUsers: true,
      isSelectable: true,
      searchRepository: searchRepositoryDouble,
      selfUser,
      teamRepository: teamRepositoryDouble,
      teamState: teamStateDouble,
      users: candidateUsers,
    };

    const {rerender} = render(
      <ThemeProvider>
        {rootProviderWrapper({children: <UserSearchableList {...properties} filter="" />})}
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Alice Example')).toBeInTheDocument();
      expect(screen.getByText('Bob Test')).toBeInTheDocument();
      expect(screen.getByText('Charlie Example')).toBeInTheDocument();
    });

    rerender(
      <ThemeProvider>
        {rootProviderWrapper({children: <UserSearchableList {...properties} filter="test" />})}
      </ThemeProvider>,
    );

    await act(async () => {
      await remoteSearch.promise;
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    await waitFor(() => {
      expect(screen.getByText('Bob Test')).toBeInTheDocument();
      expect(screen.queryByText('Alice Example')).toBeNull();
      expect(screen.queryByText('Charlie Example')).toBeNull();
    });
  });
});
