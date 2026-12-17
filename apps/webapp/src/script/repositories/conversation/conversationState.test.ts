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

/** @vitest-environment jsdom */

import '../../../../test/vitest/intersectionObserverTestSetup';

import 'core-js/full/reflect';

import '../../util/test/mock/wireEnvMock';

import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

import {randomUUID} from 'crypto';

import {Conversation} from '../entity/conversation';
import {ConnectionEntity} from '../connection/connectionEntity';
import {TeamState} from '../team/teamState';
import {UserState} from '../user/userState';

import {ConversationState} from './conversationState';
import {translateForTest} from '../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

function createConversationState(): ConversationState {
  return new ConversationState(new UserState(), new TeamState());
}

function createConversation(
  protocol: CONVERSATION_PROTOCOL = CONVERSATION_PROTOCOL.PROTEUS,
  type?: CONVERSATION_TYPE,
): Conversation {
  const conversation = new Conversation(randomUUID(), '', protocol, translateForTest);
  if (protocol === CONVERSATION_PROTOCOL.MLS) {
    conversation.groupId = `groupid-${randomUUID()}`;
    conversation.epoch = 0;
  }
  if (type) {
    conversation.type(type);
  }
  return conversation;
}

describe('ConversationState', () => {
  const selfProteusConversation = createConversation(CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.SELF);
  const selfMLSConversation = createConversation(CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.SELF);
  const regularConversation = createConversation();

  describe('findMLS1to1Conversation with a migrated legacy team conversation', () => {
    const otherUserId = {id: 'other-user', domain: 'test-domain'};

    function createCandidates(): {legacy: Conversation; canonical: Conversation} {
      const legacy = createConversation(CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR);
      legacy.teamId = 'team-id';
      legacy.name('');
      legacy.participating_user_ids([otherUserId]);

      const canonical = createConversation(CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.ONE_TO_ONE);
      canonical.participating_user_ids([otherUserId]);

      return {legacy, canonical};
    }

    it('selects the canonical MLS 1:1 when the migrated team conversation comes first', () => {
      const state = createConversationState();
      const {legacy, canonical} = createCandidates();
      state.conversations([legacy, canonical]);

      expect(state.findMLS1to1Conversation(otherUserId)).toBe(canonical);
    });

    it('selects the canonical MLS 1:1 when it comes first', () => {
      const state = createConversationState();
      const {legacy, canonical} = createCandidates();
      state.conversations([canonical, legacy]);

      expect(state.findMLS1to1Conversation(otherUserId)).toBe(canonical);
    });

    it('returns null when only the migrated team conversation is locally known', () => {
      const state = createConversationState();
      const {legacy} = createCandidates();
      state.conversations([legacy]);

      expect(state.findMLS1to1Conversation(otherUserId)).toBeNull();
    });

    it('rejects a migrated team conversation even if a connection was previously attached', () => {
      const state = createConversationState();
      const {legacy, canonical} = createCandidates();
      const connection = new ConnectionEntity();
      connection.userId = otherUserId;
      legacy.connection(connection);
      state.conversations([legacy, canonical]);

      expect(state.findMLS1to1Conversation(otherUserId)).toBe(canonical);
    });

    it('classifies the migrated team conversation as a group', () => {
      const {legacy} = createCandidates();

      expect(legacy.is1to1()).toBe(false);
      expect(legacy.isGroup()).toBe(true);
    });

    it('rejects a team-owned MLS candidate even if its type and connection identify it as a 1:1', () => {
      const state = createConversationState();
      const {legacy, canonical} = createCandidates();
      const connection = new ConnectionEntity();
      connection.userId = otherUserId;
      legacy.type(CONVERSATION_TYPE.ONE_TO_ONE);
      legacy.connection(connection);
      state.conversations([legacy, canonical]);

      expect(state.findMLS1to1Conversation(otherUserId)).toBe(canonical);
    });

    it('still finds an unnamed Proteus team 1:1', () => {
      const state = createConversationState();
      const legacy = createConversation(CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.REGULAR);
      legacy.teamId = 'team-id';
      legacy.participating_user_ids([otherUserId]);
      state.conversations([legacy]);

      expect(state.findProteus1to1Conversations(otherUserId)).toEqual([legacy]);
    });
  });

  describe('getSelfProteusConversation', () => {
    it('throws if no self conversation are set', () => {
      const conversationState = createConversationState();
      expect(() => {
        return conversationState.getSelfProteusConversation();
      }).toThrow('proteus');
    });

    it('finds the MLS and proteus self conversations', () => {
      const conversationState = createConversationState();
      conversationState.conversations([selfProteusConversation, selfMLSConversation, regularConversation]);
      expect(conversationState.getSelfProteusConversation()).toBe(selfProteusConversation);
    });
  });

  describe('getSelfConversations', () => {
    it('returns empty array if there are no self conversations', () => {
      const conversationState = createConversationState();
      expect(conversationState.getSelfConversations(true)).toEqual([]);
      conversationState.conversations([selfProteusConversation, selfMLSConversation, regularConversation]);
    });

    it('returns only proteus self conversation', () => {
      const conversationState = createConversationState();
      conversationState.conversations([selfProteusConversation, regularConversation]);
      expect(conversationState.getSelfConversations(true)).toEqual([selfProteusConversation]);
    });

    it('returns only mls self conversation', () => {
      const conversationState = createConversationState();
      conversationState.conversations([selfMLSConversation, regularConversation]);
      expect(conversationState.getSelfConversations(true)).toEqual([selfMLSConversation]);
    });

    it('returns both the self MLS and proteus conversations', () => {
      const conversationState = createConversationState();
      conversationState.conversations([selfProteusConversation, selfMLSConversation, regularConversation]);
      expect(conversationState.getSelfConversations(true)).toEqual([selfProteusConversation, selfMLSConversation]);
    });

    it('filters out mls conversation if not supported', () => {
      const conversationState = createConversationState();
      conversationState.conversations([selfProteusConversation, selfMLSConversation, regularConversation]);
      expect(conversationState.getSelfConversations(false)).toEqual([selfProteusConversation]);
    });
  });

  describe('visibleConversations', () => {
    it('excludes meeting conversations from the sidebar list', () => {
      const conversationState = createConversationState();
      const meetingConversation = createConversation(CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR);
      meetingConversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);

      conversationState.conversations([regularConversation, meetingConversation]);

      expect(conversationState.conversations()).toHaveLength(2);
      expect(conversationState.visibleConversations()).toEqual([regularConversation]);
      expect(conversationState.findConversation(meetingConversation.qualifiedId)).toBe(meetingConversation);
    });

    it('includes a manually unread conversation without incoming unread messages', () => {
      const conversationState = createConversationState();
      const conversation = createConversation();
      conversationState.conversations([conversation]);

      expect(conversationState.unreadConversations()).toEqual([]);

      conversation.manualUnreadTimestamp(123);

      expect(conversation.unreadState().allMessages).toEqual([]);
      expect(conversationState.unreadConversations()).toEqual([conversation]);
    });
  });

  describe('isSelfConversation', () => {
    it('returns false if not self conversations are set', () => {
      const conversationState = createConversationState();
      expect(conversationState.isSelfConversation(regularConversation.qualifiedId)).toBeFalsy();
      expect(conversationState.isSelfConversation(selfMLSConversation.qualifiedId)).toBeFalsy();
      expect(conversationState.isSelfConversation(selfProteusConversation.qualifiedId)).toBeFalsy();
    });

    it('detects self proteus and mls conversations', () => {
      const conversationState = createConversationState();

      const conversations = [
        createConversation(CONVERSATION_PROTOCOL.MLS),
        regularConversation,
        selfProteusConversation,
        selfMLSConversation,
      ];

      conversationState.conversations(conversations);

      expect(conversationState.isSelfConversation(regularConversation.qualifiedId)).toBeFalsy();
      expect(conversationState.isSelfConversation(selfMLSConversation.qualifiedId)).toBeTruthy();
      expect(conversationState.isSelfConversation(selfProteusConversation.qualifiedId)).toBeTruthy();
    });
  });
});
