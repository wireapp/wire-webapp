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

import {isNan, isNonEmptyArray, isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import cx from 'classnames';

import {UsersReactions} from './userReactions';

import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import * as Icon from '../../../components/icon';
import {UserList} from '../../../components/userList/userList';
import {SuperType} from '../../../message/superType';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {User} from '../../../repositories/entity/user/user';
import {UserRepository} from '../../../repositories/user/userRepository';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {formatLocale} from '../../../util/timeUtil';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';
import {PanelEntity, PanelState} from '../rightSidebar';

const MESSAGE_STATES = {
  REACTIONS: 'reactions',
  NO_REACTIONS: 'no-reactions',
  NO_RECEIPTS: 'no-receipts',
  RECEIPTS: 'receipts',
  RECEIPTS_OFF: 'receipts-off',
};

const formatUserCount = (users: User[]): string => {
  return isNonEmptyArray(users) ? ` (${users.length})` : '';
};

const sortUsers = (userA: User, userB: User): number => {
  return userA.name().localeCompare(userB.name(), undefined, {sensitivity: 'base'});
};

const formatTime = (time: string | number | Date): string => {
  return formatLocale(time, 'P, p');
};

interface MessageDetailsProps {
  activeConversation: Conversation;
  onClose: () => void;
  conversationRepository: ConversationRepository;
  messageEntity: ContentMessage;
  userRepository: UserRepository;
  showReactions?: boolean;
  selfUser: User;
  togglePanel: (state: PanelState, entity: PanelEntity, addMode?: boolean) => void;
}

const MessageDetails: FC<MessageDetailsProps> = ({
  activeConversation,
  conversationRepository,
  messageEntity,
  showReactions = false,
  userRepository,
  selfUser,
  onClose,
  togglePanel,
}) => {
  const {translate} = useApplicationContext();
  const [isReceiptsOpen, setIsReceiptsOpen] = useState<boolean>(!showReactions);

  const {
    timestamp,
    user: messageSender,
    reactions,
    readReceipts,
    edited_timestamp: editedTimestamp,
  } = useKoSubscribableChildren(messageEntity, ['timestamp', 'user', 'reactions', 'readReceipts', 'edited_timestamp']);
  const totalNbReactions = reactions.reduce((acc, [, users]) => {
    return acc + users.length;
  }, 0);

  const teamId = activeConversation.teamId;
  const supportsReceipts = messageSender.isMe && teamId;

  const receiptUsers = userRepository
    .findUsersByIds(
      readReceipts.map(({userId, domain}) => {
        return {domain: isNonEmptyString(domain) ? domain : '', id: userId};
      }),
    )
    .toSorted(sortUsers);

  const supportsReactions = useMemo(() => {
    const isPing = messageEntity.super_type === SuperType.PING;
    const isEphemeral = messageEntity?.isEphemeral();

    return !isPing && !isEphemeral;
  }, [messageEntity]);

  const messageState = useMemo(() => {
    if (isNonEmptyString(supportsReceipts) && isReceiptsOpen) {
      if (!messageEntity.expectsReadConfirmation) {
        return MESSAGE_STATES.RECEIPTS_OFF;
      }

      return isNonEmptyArray(receiptUsers) ? MESSAGE_STATES.RECEIPTS : MESSAGE_STATES.NO_RECEIPTS;
    }

    return reactions.length > 0 ? MESSAGE_STATES.REACTIONS : MESSAGE_STATES.NO_REACTIONS;
  }, [supportsReceipts, isReceiptsOpen, reactions.length, messageEntity.expectsReadConfirmation, receiptUsers.length]);

  const receiptTimes = useMemo(() => {
    return readReceipts.reduce<Record<string, string>>((times, {userId, time}) => {
      times[userId] = formatTime(time);
      return times;
    }, {});
  }, [readReceipts]);

  const sentFooter = !isNullOrUndefined(timestamp) && timestamp !== 0 && !isNan(timestamp) ? formatTime(timestamp) : '';

  const receiptsTitle = translate('messageDetailsTitleReceipts', {
    count: messageEntity?.expectsReadConfirmation ? formatUserCount(receiptUsers) : '',
  });
  const reactionsTitle = translate('messageDetailsTitleReactions', {
    count: totalNbReactions > 0 ? ` (${totalNbReactions})` : '',
  });

  const panelTitle = useMemo(() => {
    if (!isNonEmptyString(supportsReceipts)) {
      return reactionsTitle;
    }

    if (!supportsReactions) {
      return receiptsTitle;
    }

    return translate('messageDetailsTitle');
  }, [supportsReceipts, supportsReactions, reactionsTitle, receiptsTitle, translate]);

  const showTabs = isNonEmptyString(supportsReceipts) && supportsReactions;

  const editedFooter =
    !isNullOrUndefined(editedTimestamp) && editedTimestamp !== 0 && !isNan(editedTimestamp)
      ? formatTime(editedTimestamp)
      : '';

  const onReceipts = (): void => {
    return setIsReceiptsOpen(true);
  };

  const onReactions = (): void => {
    return setIsReceiptsOpen(false);
  };

  const onParticipantClick = (userEntity: User): void => {
    return togglePanel(PanelState.GROUP_PARTICIPANT_USER, userEntity);
  };

  return (
    <div id="message-details" className="panel__page panel__message-details">
      <PanelHeader
        onClose={onClose}
        title={panelTitle}
        showBackArrow={false}
        titleDataUieName="message-details-title"
      />

      {showTabs && (
        <div className="panel__tabs">
          <button
            className={cx('panel__tab button-reset-default', {'panel__tab--active': !isReceiptsOpen})}
            onClick={onReactions}
            data-uie-name="message-details-reaction-tab"
          >
            {reactionsTitle}
          </button>
          <button
            className={cx('panel__tab button-reset-default', {'panel__tab--active': isReceiptsOpen})}
            onClick={onReceipts}
            data-uie-name="message-details-read-tab"
          >
            {receiptsTitle}
          </button>
        </div>
      )}

      <FadingScrollbar className="panel__content" style={{flexGrow: 1}}>
        {messageState === MESSAGE_STATES.RECEIPTS && (
          <div data-uie-name="read-list">
            <UserList
              selfUser={selfUser}
              users={receiptUsers}
              infos={receiptTimes}
              noUnderline
              conversationRepository={conversationRepository}
              onClick={onParticipantClick}
              filterDeletedUsers={false}
            />
          </div>
        )}

        {messageState === MESSAGE_STATES.REACTIONS && (
          <UsersReactions
            reactions={reactions}
            selfUser={selfUser}
            findUsers={ids => {
              return userRepository.findUsersByIds(ids);
            }}
            onParticipantClick={onParticipantClick}
          />
        )}

        {messageState === MESSAGE_STATES.NO_RECEIPTS && (
          <div className="panel__message-details__empty" data-uie-name="message-details-no-receipts-placeholder">
            <Icon.ReadIcon className="panel__message-details__empty__icon" />
            <p className="panel__message-details__empty__text">{translate('messageDetailsNoReceipts')}</p>
          </div>
        )}

        {messageState === MESSAGE_STATES.NO_REACTIONS && (
          <div className="panel__message-details__empty" data-uie-name="message-details-no-reactions-placeholder">
            <Icon.LikeIcon className="panel__message-details__empty__icon" />
            <p className="panel__message-details__empty__text">{translate('messageDetailsNoReactions')}</p>
          </div>
        )}

        {messageState === MESSAGE_STATES.RECEIPTS_OFF && (
          <div className="panel__message-details__empty" data-uie-name="message-details-receipts-off-placeholder">
            <Icon.ReadIcon className="panel__message-details__empty__icon" />
            <p className="panel__message-details__empty__text">{translate('messageDetailsReceiptsOff')}</p>
          </div>
        )}
      </FadingScrollbar>

      <div className="panel__footer">
        <p className="panel__footer__info" data-uie-name="status-message-details-sent">
          {translate('messageDetailsSent', {sent: sentFooter})}
        </p>

        {isNonEmptyString(editedFooter) ? (
          <p className="panel__footer__info" data-uie-name="status-message-details-edited">
            {translate('messageDetailsEdited', {edited: editedFooter})}
          </p>
        ) : (
          editedFooter
        )}
      </div>
    </div>
  );
};

export {MessageDetails};
