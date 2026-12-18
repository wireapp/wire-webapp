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

import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {translateForTest} from '../../../util/test/translateForTest';
import {createUuid} from '../../../util/uuid';
import {Conversation} from '../conversation';
import {User} from '../user/user';

type CreateConversationForTestOptions = {
  readonly conversationType?: CONVERSATION_TYPE;
  readonly protocol?: CONVERSATION_PROTOCOL;
  readonly conversationId?: QualifiedId;
  readonly groupId?: string;
};

export function createConversationForTest(options: CreateConversationForTestOptions = {}): Conversation {
  const {
    conversationType = CONVERSATION_TYPE.ONE_TO_ONE,
    protocol = CONVERSATION_PROTOCOL.PROTEUS,
    conversationId = {id: createUuid(), domain: ''},
    groupId = 'group-id',
  } = options;
  const conversation = new Conversation(conversationId.id, conversationId.domain, protocol, translateForTest);
  conversation.participating_user_ets.push(new User(createUuid(), '', translateForTest));
  conversation.type(conversationType);
  if (protocol === CONVERSATION_PROTOCOL.MLS) {
    conversation.groupId = groupId;
  }

  return conversation;
}
