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

import {
  ChangeEvent,
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FunctionComponent,
  ReactNode,
} from 'react';

import {isEmptyArray, isNonEmptyArray, isNonEmptyString, isUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {container} from 'tsyringe';

import {UserListItem} from './components/userListItem/userListItem';
import {collapseButton, collapseIcon} from './userList.styles';

import {useApplicationContext} from '../../page/rootProvider';
import type {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {ConversationState} from '../../repositories/conversation/conversationState';
import type {Conversation} from '../../repositories/entity/conversation';
import type {User} from '../../repositories/entity/user/user';
import {TeamState} from '../../repositories/team/teamState';
import {ChevronDownIcon} from '../../uiKit/dataDisplay/icon/chevronDownIcon';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {isEnterKey, isSpaceKey} from '../../util/keyboardUtil';
import {InViewport} from '../inViewport/inViewport';

export enum UserlistMode {
  COMPACT = 'UserlistMode.COMPACT',
  DEFAULT = 'UserlistMode.DEFAULT',
  OTHERS = 'UserlistMode.OTHERS',
  CONNECT = 'UserlistMode.CONNECT',
}

const USER_CHUNK_SIZE = 64;

interface UserListProps {
  conversation?: Conversation;
  conversationRepository?: ConversationRepository;
  conversationState?: ConversationState;
  highlightedUsers?: User[];
  infos?: Record<string, string>;
  maxVisibleUsers?: number;
  mode?: UserlistMode;
  noSelfInteraction?: boolean;
  noUnderline?: boolean;
  showArrow?: boolean;
  /** Show a profile arrow for individual users whose row opens their profile. */
  showTeamProfileArrows?: boolean;
  showPendingOnboarding?: boolean;
  onClick?: (userEntity: User, event: MouseEvent | KeyboardEvent | ChangeEvent) => void;
  onSelectUser?: (user: User) => void;
  reducedUserCount?: number;
  selectedUsers?: User[];
  selectedExtraItems?: ReactNode[];
  showEmptyAdmin?: boolean;
  teamState?: TeamState;
  truncate?: boolean;
  users: User[];
  isSelectable?: boolean;
  selfUser: User;
  filterDeletedUsers?: boolean;
  isContactsOpen?: boolean;
  onContactsOpenChange?: (isOpen: boolean) => void;
}

export const UserList: FunctionComponent<UserListProps> = ({
  onClick,
  conversationRepository,
  users,
  infos,
  highlightedUsers = [],
  noUnderline = false,
  mode = UserlistMode.DEFAULT,
  conversation,
  truncate = false,
  selectedUsers = [],
  selectedExtraItems = [],
  maxVisibleUsers = 7,
  reducedUserCount = 5,
  showEmptyAdmin = false,
  noSelfInteraction = false,
  showArrow = false,
  showTeamProfileArrows = false,
  conversationState,
  showPendingOnboarding = false,
  teamState = container.resolve(TeamState),
  isSelectable = false,
  onSelectUser,
  selfUser,
  filterDeletedUsers = true,
  isContactsOpen: controlledContactsOpen,
  onContactsOpenChange,
}: UserListProps) => {
  const {translate} = useApplicationContext();
  const [maxShownUsers, setMaxShownUsers] = useState(USER_CHUNK_SIZE);

  // filter out deleted users
  const filteredUsers = useMemo(() => {
    return filterDeletedUsers
      ? users.filter(user => {
          return !user.isDeleted;
        })
      : users;
  }, [users, filterDeletedUsers]);

  const [isSelectedContactsOpen, setIsSelectedContactsOpen] = useState(false);
  const previousSelectedExtraCount = useRef(0);
  useEffect(() => {
    if (selectedExtraItems.length > previousSelectedExtraCount.current) {
      setIsSelectedContactsOpen(true);
    }
    previousSelectedExtraCount.current = selectedExtraItems.length;
  }, [selectedExtraItems.length]);
  const [internalContactsOpen, setInternalContactsOpen] = useState(true);

  const hasMoreUsers = !truncate && filteredUsers.length > maxShownUsers;

  const highlightedUserIds = highlightedUsers.map(user => {
    return user.id;
  });
  const {is_verified: isSelfVerified} = useKoSubscribableChildren(selfUser, ['is_verified']);

  const isCompactMode = mode === UserlistMode.COMPACT;
  const cssClasses = isCompactMode ? 'search-list-sm' : 'search-list-lg';

  const onClickOrKeyPressed = useCallback(
    (userEntity: User, event: MouseEvent | KeyboardEvent | ChangeEvent) => {
      onSelectUser?.(userEntity);
      onClick?.(userEntity, event);
    },
    [onClick, onSelectUser],
  );

  const onUserKeyPressed = useCallback(
    (userEntity: User, event: KeyboardEvent) => {
      if (isSpaceKey(event) || isEnterKey(event)) {
        onClickOrKeyPressed(userEntity, event);
      }
      return true;
    },
    [onClickOrKeyPressed],
  );

  const renderListItem = useCallback(
    (user: User, isLastItem: boolean = false) => {
      const isSelected = (userEntity: User): boolean => {
        return (
          isSelectable &&
          selectedUsers.some(user => {
            return user.id === userEntity.id;
          })
        );
      };

      const shouldShowProfileArrow =
        showTeamProfileArrows &&
        isNonEmptyString(selfUser.teamId) &&
        user.teamId === selfUser.teamId &&
        !(conversationState ?? container.resolve(ConversationState)).has1to1ConversationWithUser(user.qualifiedId);

      return (
        <li key={user.id}>
          <UserListItem
            groupId={conversation?.groupId}
            noInteraction={noSelfInteraction && user.isMe}
            user={user}
            noUnderline={isLastItem || noUnderline}
            isHighlighted={highlightedUserIds.includes(user.id)}
            customInfo={infos?.[user.id]}
            canSelect={isSelectable}
            isSelected={isSelected(user)}
            mode={mode}
            external={teamState.isExternal(user.id)}
            isSelfVerified={isSelfVerified}
            onClick={onClickOrKeyPressed}
            onKeyDown={onUserKeyPressed}
            showArrow={showArrow || shouldShowProfileArrow}
            showPendingOnboarding={showPendingOnboarding}
          />
        </li>
      );
    },
    [
      conversation?.groupId,
      highlightedUserIds,
      infos,
      isSelectable,
      isSelfVerified,
      mode,
      noSelfInteraction,
      noUnderline,
      onClickOrKeyPressed,
      onUserKeyPressed,
      selectedUsers,
      showArrow,
      showTeamProfileArrows,
      selfUser.teamId,
      conversationState,
      showPendingOnboarding,
      teamState,
    ],
  );

  let content;

  const showRoles = !isUndefined(conversation);
  if (showRoles) {
    content = (
      <ConversationUserList
        conversation={conversation}
        conversationRepository={conversationRepository}
        filteredUsers={filteredUsers}
        maxShownUsers={maxShownUsers}
        maxVisibleUsers={maxVisibleUsers}
        mode={mode}
        reducedUserCount={reducedUserCount}
        renderListItem={renderListItem}
        showEmptyAdmin={showEmptyAdmin}
        truncate={truncate}
      />
    );
  } else {
    const truncatedUsers = truncate ? filteredUsers.slice(0, reducedUserCount) : filteredUsers;
    const isSelected = (userEntity: User): boolean => {
      return (
        isSelectable &&
        !!selectedUsers?.some(user => {
          return user.id === userEntity.id;
        })
      );
    };

    const selectedUsersCount = selectedUsers.length + selectedExtraItems.length;
    const hasSelectedUsers = selectedUsersCount > 0;

    const isContactsOpen = controlledContactsOpen ?? internalContactsOpen;
    const handleContactsOpenChange = (open: boolean): void => {
      if (controlledContactsOpen === undefined) {
        setInternalContactsOpen(open);
      }
      onContactsOpenChange?.(open);
    };
    const unselectedUsers = truncatedUsers.filter(user => {
      return !isSelected(user);
    });
    const visibleUnselectedUsers = unselectedUsers.slice(0, maxShownUsers);

    content = (
      <Fragment>
        {isSelectable && hasSelectedUsers && (
          <Fragment>
            <button
              onClick={() => {
                return setIsSelectedContactsOpen(prevState => {
                  return !prevState;
                });
              }}
              css={collapseButton}
              data-uie-name="do-toggle-selected-search-list"
              aria-expanded={isSelectedContactsOpen}
            >
              <span css={collapseIcon(isSelectedContactsOpen)} aria-hidden="true">
                <ChevronDownIcon width={16} height={16} />
              </span>

              {translate('userListSelectedContacts', {selectedContacts: selectedUsersCount})}
            </button>

            <ul
              data-uie-name="selected-search-list"
              data-uie-value={selectedUsersCount}
              className={cx('search-list', cssClasses)}
            >
              {isSelectedContactsOpen &&
                selectedUsers.map((user, index) => {
                  const isLastItem = index === selectedUsers.length - 1 && selectedExtraItems.length === 0;

                  return renderListItem(user, isLastItem);
                })}
              {isSelectedContactsOpen && selectedExtraItems}
            </ul>
          </Fragment>
        )}

        {isSelectable && (
          <button
            onClick={() => {
              return handleContactsOpenChange(!isContactsOpen);
            }}
            css={collapseButton}
            data-uie-name="do-toggle-search-list"
            aria-expanded={isContactsOpen}
          >
            <span css={collapseIcon(isContactsOpen)} aria-hidden="true">
              <ChevronDownIcon width={16} height={16} />
            </span>

            {translate('userListContactsWithCount', {count: unselectedUsers.length})}
          </button>
        )}

        <ul className={cx('search-list', cssClasses)} data-uie-name="search-list">
          {isContactsOpen &&
            visibleUnselectedUsers.map((user, index) => {
              const isLastItem = index === visibleUnselectedUsers.length - 1;

              return renderListItem(user, isLastItem);
            })}
        </ul>
      </Fragment>
    );
  }

  return (
    <Fragment>
      {content}

      {hasMoreUsers && (
        <InViewport
          onVisible={() => {
            return setMaxShownUsers(maxShownUsers + USER_CHUNK_SIZE);
          }}
          key={`in-viewport-${Math.random()}`}
          style={{height: 10, transform: 'translateY(-60px)', width: 10}}
        />
      )}
    </Fragment>
  );
};

interface ConversationUserListProps {
  conversation: Conversation;
  conversationRepository?: ConversationRepository;
  filteredUsers: User[];
  maxShownUsers: number;
  maxVisibleUsers: number;
  mode: UserlistMode;
  reducedUserCount: number;
  renderListItem: (user: User) => ReactNode;
  showEmptyAdmin: boolean;
  truncate: boolean;
}

function ConversationUserList({
  conversation,
  conversationRepository,
  filteredUsers,
  maxShownUsers,
  maxVisibleUsers,
  mode,
  reducedUserCount,
  renderListItem,
  showEmptyAdmin,
  truncate,
}: ConversationUserListProps): ReactNode {
  const {translate} = useApplicationContext();
  const adminsHeaderId = useId();
  const membersHeaderId = useId();
  useKoSubscribableChildren(conversation, ['roles']);

  const isCompactMode = mode === UserlistMode.COMPACT;
  const cssClasses = isCompactMode ? 'search-list-sm' : 'search-list-lg';

  let members: User[] = [];
  let admins: User[] = [];
  let adminCount = 0;
  let memberCount = 0;

  filteredUsers.forEach((userEntity: User) => {
    if (userEntity.isService) {
      return;
    }
    if (conversationRepository?.conversationRoleRepository.isUserGroupAdmin(conversation, userEntity) === true) {
      admins.push(userEntity);
    } else {
      members.push(userEntity);
    }
  });
  adminCount = admins.length;
  memberCount = members.length;

  if (truncate && admins.length + members.length > maxVisibleUsers) {
    admins = admins.slice(0, reducedUserCount);
    members = members.slice(0, reducedUserCount - admins.length);
  }

  const hasAdmins = isNonEmptyArray(admins);
  const hasMembers = isNonEmptyArray(members);

  return (
    <Fragment>
      {(hasAdmins || showEmptyAdmin) && (
        <Fragment>
          <h3 id={adminsHeaderId} className="user-list__header" data-uie-name="label-conversation-admins">
            {translate('searchListAdmins', {count: adminCount})}
          </h3>

          {hasAdmins && (
            <ul className={cx('search-list', cssClasses)} data-uie-name="list-admins" aria-labelledby={adminsHeaderId}>
              {admins.slice(0, maxShownUsers).map(user => {
                return renderListItem(user);
              })}
            </ul>
          )}

          {isEmptyArray(admins) && (
            <div className="user-list__no-admin" data-uie-name="status-no-admins">
              {translate('searchListNoAdmins')}
            </div>
          )}
        </Fragment>
      )}

      {hasMembers && maxShownUsers > admins.length && (
        <Fragment>
          <h3 id={membersHeaderId} className="user-list__header" data-uie-name="label-conversation-members">
            {translate('searchListMembers', {count: memberCount})}
          </h3>

          <ul className={cx('search-list', cssClasses)} data-uie-name="list-members" aria-labelledby={membersHeaderId}>
            {members.slice(0, maxShownUsers - admins.length).map(user => {
              return renderListItem(user);
            })}
          </ul>
        </Fragment>
      )}
    </Fragment>
  );
}
