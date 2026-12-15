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

import type {FunctionComponent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isDefined} from 'ts-extras';

import {EmojiPill} from './emojiPill';
import {messageReactionWrapper} from './messageReactions.styles';

import type {QualifiedId} from '../../../../../../apiClient/user/qualifiedId';
import {User} from '../../../../../../repositories/entity/user/user';
import type {ReactionMap} from '../../../../../../repositories/storage/record/eventRecord';
import {getEmojiUnicode} from '../../../../../../util/emojiUtil';
import type {Translate} from '../../../../../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../../../../../util/qualifiedId';

export interface MessageReactionsListProps {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  translate: Translate;
  reactions: ReactionMap;
  handleReactionClick: (emoji: string) => void;
  selfUserId: QualifiedId;
  isMessageFocused: boolean;
  onTooltipReactionCountClick: () => void;
  onLastReactionKeyEvent: () => void;
  isRemovedFromConversation: boolean;
  users: User[];
  loadUsersByIdsFromDb: (userIds: QualifiedId[]) => Promise<User[]>;
  /** Toggling a reaction is refused */
  isChangeRefused?: boolean;
}

const MessageReactionsList: FunctionComponent<MessageReactionsListProps> = ({
  reactions,
  ...props
}: MessageReactionsListProps) => {
  const {selfUserId, users: conversationUsers, ...emojiPillProps} = props;

  return (
    <div css={messageReactionWrapper} data-uie-name="message-reactions">
      {reactions.map(([emoji, users], index) => {
        const emojiUnicode = getEmojiUnicode(emoji);
        const emojiListCount = users.length;
        const hasUserReacted = users.some(user => {
          return matchQualifiedIds(selfUserId, user);
        });

        const reactingUsers = users
          .map(qualifiedId => {
            return conversationUsers.find(user => {
              return matchQualifiedIds(qualifiedId, user.qualifiedId);
            });
          })
          .filter(isDefined);

        return (
          <EmojiPill
            reactingUsers={reactingUsers}
            reactorIds={users}
            emojiCount={users.length}
            hasUserReacted={hasUserReacted}
            emojiUnicode={emojiUnicode}
            emoji={emoji}
            index={index}
            emojiListCount={emojiListCount}
            {...emojiPillProps}
            key={emojiUnicode + index}
          />
        );
      })}
    </div>
  );
};

export {MessageReactionsList};
