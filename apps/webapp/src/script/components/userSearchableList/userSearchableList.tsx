/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import React, {useEffect, useRef, useState, type FunctionComponent} from 'react';

import {isEmptyArray, isNonEmptyString} from '@sindresorhus/is';
import {container} from 'tsyringe';
import {useDebouncedCallback} from 'use-debounce';

import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {UserType} from '../../apiClient/user/user';
import {useApplicationContext} from '../../page/rootProvider';
import {ConversationState} from '../../repositories/conversation/conversationState';
import type {User} from '../../repositories/entity/user/user';
import type {SearchRepository} from '../../repositories/search/searchRepository';
import type {TeamRepository} from '../../repositories/team/teamRepository';
import {TeamState} from '../../repositories/team/teamState';
import {partition} from '../../util/arrayUtil';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {sortByPriority} from '../../util/stringUtil';
import {UserList} from '../userList/userList';

export type UserListProps = Omit<React.ComponentProps<typeof UserList>, 'conversationState' | 'teamState'> & {
  conversationState?: Pick<ConversationState, 'hasConversationWith'>;
  highlightedUsers?: User[];
  users: User[];
  filter?: string;
  selected?: User[];
  onUpdateSelectedUsers?: (updatedUsers: User[]) => void;
  searchRepository: Pick<SearchRepository, 'normalizeQuery' | 'searchByName' | 'searchUserInSet'>;
  selfFirst?: boolean;
  teamRepository: Pick<TeamRepository, 'filterExternals' | 'filterRemoteDomainUsers' | 'isSelfConnectedTo'>;
  teamState?: Pick<TeamState, 'isInTeam'>;
  truncate?: boolean;
  selfUser: User;
  dataUieName?: string;
  /** will prevent showing those users in the list */
  excludeUsers?: QualifiedId[];
  /** will do an extra request to the server when user types in (otherwise will only lookup given local users) */
  allowRemoteSearch?: boolean;
  includeFederatedSearchResults?: boolean;
  filterRemoteTeamUsers?: boolean;
  /** When true, show every user from `users` after local search — skip conversation/connection visibility gate. */
  showAllProvidedUsers?: boolean;
  /** When true, suppress the "no matching results" empty state, e.g. when a sibling list already has matches. */
  hideEmptyState?: boolean;
  /** When true, keep selected users visible regardless of the current search text. */
  showSelectedUsersRegardlessOfFilter?: boolean;
};

const SEARCH_MEMBERS_DEBOUNCE_MILLISECONDS = 300;

export const UserSearchableList: FunctionComponent<UserListProps> = ({
  onUpdateSelectedUsers,
  filterRemoteTeamUsers = false,
  showAllProvidedUsers = false,
  hideEmptyState = false,
  showSelectedUsersRegardlessOfFilter = false,
  dataUieName = '',
  filter = '',
  highlightedUsers,
  selected: selectedUsers,
  allowRemoteSearch,
  includeFederatedSearchResults = false,
  selfUser,
  users,
  teamState = container.resolve(TeamState),
  ...props
}: UserListProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    searchRepository,
    teamRepository,
    selfFirst,
    conversationState = container.resolve(ConversationState),
    ...userListProps
  } = props;

  const [filteredUsers, setFilteredUsers] = useState<User[]>([]);
  const [remoteTeamMembers, setRemoteTeamMembers] = useState<User[]>([]);
  const currentFilter = useRef(filter);
  const remoteTeamMembersFilter = useRef(filter);
  currentFilter.current = filter;

  useEffect(() => {
    setRemoteTeamMembers([]);
  }, [filter]);

  let filteredSelectedUsers: User[] | undefined;
  if (showSelectedUsersRegardlessOfFilter) {
    filteredSelectedUsers = selectedUsers;
  } else if (selectedUsers !== undefined) {
    filteredSelectedUsers = searchRepository.searchUserInSet(filter, selectedUsers);
  }

  const selfInTeam = teamState.isInTeam(selfUser);

  /**
   * Try to load additional members from the backend.
   * This is needed for large teams (>= 2000 members)
   */
  const fetchMembersFromBackend = useDebouncedCallback(async (query: string, ignoreMembers: User[]) => {
    if (currentFilter.current !== query) {
      return;
    }
    let resultUsers: User[];
    try {
      resultUsers = await searchRepository.searchByName(
        query,
        includeFederatedSearchResults && query.includes('@') ? undefined : selfUser.teamId,
      );
    } catch {
      // A rejected federation lookup should leave the picker usable.
      return;
    }
    const selfTeamId = selfUser.teamId;
    const foundMembers =
      includeFederatedSearchResults && query.includes('@')
        ? resultUsers
        : resultUsers.filter(user => {
            return user.teamId === selfTeamId;
          });
    const ignoreIds = ignoreMembers.map(member => {
      return member.id;
    });
    const uniqueMembers = foundMembers.filter(member => {
      return !ignoreIds.includes(member.id);
    });

    // We shouldn't show any members that have the 'external' role and are not already locally known.
    const nonExternalMembers = await teamRepository.filterExternals(uniqueMembers);
    const nextRemoteTeamMembers = filterRemoteTeamUsers
      ? await teamRepository.filterRemoteDomainUsers(nonExternalMembers)
      : nonExternalMembers;

    if (currentFilter.current === query) {
      remoteTeamMembersFilter.current = query;
      setRemoteTeamMembers(nextRemoteTeamMembers);
    }
  }, SEARCH_MEMBERS_DEBOUNCE_MILLISECONDS);

  useEffect(() => {
    if (allowRemoteSearch !== true) {
      fetchMembersFromBackend.cancel();
    }
  }, [allowRemoteSearch, fetchMembersFromBackend]);

  // Filter all list items if a filter is provided

  useEffect(() => {
    const setUsers = async (users: User[]): Promise<void> => {
      setFilteredUsers(filterRemoteTeamUsers ? await teamRepository.filterRemoteDomainUsers(users) : users);
    };

    const {query: normalizedQuery} = searchRepository.normalizeQuery(filter);
    const searchResults = searchRepository.searchUserInSet(filter, users);
    const results = showAllProvidedUsers
      ? searchResults
      : searchResults.filter(user => {
          return (
            user.isMe ||
            conversationState.hasConversationWith(user) ||
            teamRepository.isSelfConnectedTo(user.id) ||
            user.username() === normalizedQuery
          );
        });

    if (isNonEmptyString(normalizedQuery) && selfInTeam && allowRemoteSearch === true) {
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await fetchMembersFromBackend(filter, results);
      });
    }

    if (selfFirst !== true) {
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await setUsers(results);
      });
      return;
    }

    // make sure the self user is the first one in the list
    const [selfUser, otherUsers] = partition(results, user => {
      return user.isMe;
    });

    const concatUsers = selfUser.concat(otherUsers);
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await setUsers(concatUsers);
    });
  }, [
    allowRemoteSearch,
    includeFederatedSearchResults,
    conversationState,
    fetchMembersFromBackend,
    filter,
    filterRemoteTeamUsers,
    fireAndForgetInvoker,
    searchRepository,
    selfFirst,
    selfInTeam,
    showAllProvidedUsers,
    teamRepository,
    users,
  ]);

  const foundUserEntities = (): User[] => {
    if (remoteTeamMembersFilter.current !== filter || isEmptyArray(remoteTeamMembers)) {
      return filteredUsers;
    }
    const {query: normalizedQuery} = searchRepository.normalizeQuery(filter);
    return [...filteredUsers, ...remoteTeamMembers].toSorted((userA, userB) => {
      return sortByPriority(userA.name(), userB.name(), normalizedQuery);
    });
  };

  const toggleUserSelection =
    selectedUsers !== undefined
      ? (user: User) => {
          if (
            selectedUsers.find(selectedUser => {
              return selectedUser.id === user.id;
            }) !== undefined
          ) {
            onUpdateSelectedUsers?.(
              [...selectedUsers].filter(selectedUser => {
                return selectedUser.id !== user.id;
              }),
            );
          } else {
            onUpdateSelectedUsers?.([...selectedUsers, user]);
          }
        }
      : undefined;

  const userList = foundUserEntities().filter(user => {
    return (
      props.excludeUsers?.some(excludeId => {
        return matchQualifiedIds(user.qualifiedId, excludeId);
      }) !== true && user.type === UserType.REGULAR
    );
  });
  const isEmptyUserList =
    userList.length === 0 &&
    (filteredSelectedUsers?.length ?? 0) === 0 &&
    (userListProps.selectedExtraItems?.length ?? 0) === 0;
  const isSearching = isNonEmptyString(filter);
  const noResultsDataUieName = !isSearching ? 'status-all-added' : 'status-no-matches';
  const noResultsTranslationText = !isSearching ? 'searchListEveryoneParticipates' : 'searchListNoMatches';
  let userListContent: React.ReactNode = null;
  if (isEmptyUserList && !hideEmptyState) {
    userListContent = (
      <p className="user-list__no-results" data-uie-name={noResultsDataUieName} role="status" aria-live="polite">
        {translate(noResultsTranslationText)}
      </p>
    );
  } else if (!isEmptyUserList) {
    userListContent = (
      <UserList
        {...userListProps}
        users={userList}
        selectedUsers={filteredSelectedUsers}
        highlightedUsers={highlightedUsers}
        onSelectUser={toggleUserSelection}
        selfUser={selfUser}
      />
    );
  }

  return (
    <div className="user-list-wrapper" data-uie-name={dataUieName} role="list">
      {userListContent}
    </div>
  );
};
