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

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import type {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {ROLE} from '../../../../repositories/user/userPermission';
import {translateForTest} from '../../../../util/test/translateForTest';
import type {ActionsViewModel} from '../../../../viewModel/actionsViewModel';

import {getConversationActions} from './getConversationActions';

const getActionIdentifiers = (groupConversationType: GROUP_CONVERSATION_TYPE): (string | undefined)[] => {
  const conversation = new Conversation('conversation-id', 'example.com', CONVERSATION_PROTOCOL.MLS, translateForTest);
  conversation.type(CONVERSATION_TYPE.REGULAR);
  conversation.groupConversationType(groupConversationType);
  conversation.teamId = 'team-id';
  const selfUser = new User('self-id', 'example.com', translateForTest);
  selfUser.teamId = 'team-id';
  conversation.selfUser(selfUser);

  return getConversationActions({
    conversationEntity: conversation,
    actionsViewModel: {} as ActionsViewModel,
    conversationRepository: {
      conversationRoleRepository: {
        canDeleteGroup: vi.fn(() => {
          return true;
        }),
        canLeaveGroup: vi.fn(() => {
          return true;
        }),
      },
    } as unknown as ConversationRepository,
    teamRole: ROLE.OWNER,
    isTeam: true,
    translate: translateForTest,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
  }).map(({identifier}) => {
    return identifier;
  });
};

describe('getConversationActions', () => {
  it('offers archive and delete for groups', () => {
    expect(getActionIdentifiers(GROUP_CONVERSATION_TYPE.GROUP_CONVERSATION)).toEqual(
      expect.arrayContaining(['do-archive', 'do-delete']),
    );
  });

  it('offers no list-management actions for meetings', () => {
    expect(getActionIdentifiers(GROUP_CONVERSATION_TYPE.MEETING)).toEqual([]);
  });
});
