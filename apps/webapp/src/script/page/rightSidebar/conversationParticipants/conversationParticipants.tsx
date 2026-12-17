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

import {FC, useMemo, useState} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';

import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import {SearchInput} from '../../../components/searchInput/searchInput';
import {UserSearchableList} from '../../../components/userSearchableList/userSearchableList';
import {isServiceEntity} from '../../../guards/service';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {SearchRepository} from '../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {sortUsersByPriority} from '../../../util/stringUtil';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';
import {PanelEntity, PanelState} from '../rightSidebar';

interface ConversationParticipantsProps {
  activeConversation: Conversation;
  conversationRepository: ConversationRepository;
  searchRepository: SearchRepository;
  teamRepository: TeamRepository;
  togglePanel: (state: PanelState, entity: PanelEntity, addMode?: boolean) => void;
  highlightedUsers: User[];
  onClose: () => void;
  onBack: () => void;
}

const ConversationParticipants: FC<ConversationParticipantsProps> = ({
  activeConversation,
  conversationRepository,
  searchRepository,
  teamRepository,
  togglePanel,
  onClose,
  onBack,
  highlightedUsers,
}) => {
  const {translate} = useApplicationContext();
  const [searchInput, setSearchInput] = useState<string>('');
  const {
    participating_user_ets: participatingUserEts,
    isSelfUserRemoved,
    selfUser,
  } = useKoSubscribableChildren(activeConversation, ['participating_user_ets', 'isSelfUserRemoved', 'selfUser']);

  const showUser = (userEntity: User): void => {
    return togglePanel(PanelState.GROUP_PARTICIPANT_USER, userEntity);
  };

  const participants = useMemo(() => {
    const users: User[] = participatingUserEts.flatMap(user => {
      const isUser = !isServiceEntity(user);
      return isUser ? [user] : [];
    });

    if (!isSelfUserRemoved && !isNullOrUndefined(selfUser)) {
      return [...users, selfUser].toSorted(sortUsersByPriority);
    }

    return users;
  }, [participatingUserEts, isSelfUserRemoved, selfUser]);

  if (selfUser === undefined) {
    return null;
  }

  return (
    <div id="conversation-participants" className="panel__page conversation-participants">
      <PanelHeader
        onGoBack={onBack}
        onClose={onClose}
        goBackUie="go-back-conversation-participants"
        title={translate('conversationParticipantsTitle')}
        shouldFocusFirstButton={false}
      />

      <div className="panel__content conversation-participants__content">
        <div style={{padding: '0 12px'}}>
          <SearchInput
            input={searchInput}
            setInput={setSearchInput}
            placeholder={translate('conversationParticipantsSearchPlaceholder')}
            forceDark
          />
        </div>

        <FadingScrollbar className="conversation-participants__list panel__content">
          <UserSearchableList
            dataUieName="list-conversation-participants"
            users={participants}
            filter={searchInput}
            highlightedUsers={highlightedUsers}
            onClick={showUser}
            noUnderline
            searchRepository={searchRepository}
            teamRepository={teamRepository}
            conversationRepository={conversationRepository}
            conversation={activeConversation}
            selfFirst={false}
            selfUser={selfUser}
            noSelfInteraction
          />
        </FadingScrollbar>
      </div>
    </div>
  );
};

export {ConversationParticipants};
