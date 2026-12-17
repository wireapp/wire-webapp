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

import type {FunctionComponent} from 'react';

import {
  conversationsSidebarHandleIconStyles,
  conversationsSidebarHandleStyles,
  conversationsSidebarStyles,
} from './conversationSidebar.styles';

import {FadingScrollbar} from '../../../../../components/fadingScrollbar/fadingScrollbar';
import {ConversationRepository} from '../../../../../repositories/conversation/conversationRepository';
import {ConversationState} from '../../../../../repositories/conversation/conversationState';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {ChevronIcon} from '../../../../../uiKit/dataDisplay/icon/chevronIcon';
import {IconButton} from '../../../../../uiKit/inputs/iconButton/iconButton';
import {ContentState} from '../../../../useAppState';
import {UserDetails} from '../../../userDetails/userDetails';
import {ConversationTabs} from '../conversationTabs/conversationTabs';
import {SidebarTabs} from '../useSidebarStore';

type ConversationSidebarProps = {
  isOpen: boolean;
  toggleOpen: () => void;
  isScreenLessThanMdBreakpoint: boolean;
  selfUser: User;
  conversationState: ConversationState;
  isTeam: boolean;
  changeTab: (nextTab: SidebarTabs, folderId?: string) => void;
  currentTab: SidebarTabs;
  groupConversations: Conversation[];
  channelConversations: Conversation[];
  directConversations: Conversation[];
  unreadConversations: Conversation[];
  favoriteConversations: Conversation[];
  archivedConversations: Conversation[];
  draftConversations: Conversation[];
  conversationRepository: ConversationRepository;
  onClickPreferences: (contentState: ContentState) => void;
  showNotificationsBadge: boolean;
};

export const ConversationSidebar: FunctionComponent<ConversationSidebarProps> = ({
  isOpen,
  toggleOpen,
  isScreenLessThanMdBreakpoint,
  selfUser,
  conversationState,
  isTeam,
  changeTab,
  currentTab,
  groupConversations,
  directConversations,
  unreadConversations,
  favoriteConversations,
  archivedConversations,
  draftConversations,
  conversationRepository,
  onClickPreferences,
  showNotificationsBadge,
  channelConversations,
}: ConversationSidebarProps) => {
  return (
    <nav className="conversations-sidebar" css={conversationsSidebarStyles(isScreenLessThanMdBreakpoint)}>
      <FadingScrollbar className="conversations-sidebar-items" data-is-collapsed={!isOpen}>
        <UserDetails
          user={selfUser}
          groupId={conversationState.selfMLSConversation()?.groupId}
          isTeam={isTeam}
          isSideBarOpen={isOpen}
        />

        <ConversationTabs
          onChangeTab={changeTab}
          currentTab={currentTab}
          groupConversations={groupConversations}
          directConversations={directConversations}
          unreadConversations={unreadConversations}
          favoriteConversations={favoriteConversations}
          archivedConversations={archivedConversations}
          draftConversations={draftConversations}
          conversationRepository={conversationRepository}
          onClickPreferences={onClickPreferences}
          showNotificationsBadge={showNotificationsBadge}
          selfUser={selfUser}
          channelConversations={channelConversations}
        />
      </FadingScrollbar>

      <IconButton
        css={conversationsSidebarHandleStyles(isOpen)}
        className="conversations-sidebar-handle"
        onClick={toggleOpen}
      >
        <ChevronIcon css={conversationsSidebarHandleIconStyles} />
      </IconButton>
    </nav>
  );
};
