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

/** @vitest-environment jsdom */

import '../../../../test/vitest/webappLegacyTestSetup';

import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {task} from 'true-myth';

import {Conversation} from '../../repositories/entity/conversation';
import type {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {User} from '../../repositories/entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';
import {unwrapErr} from '../../util/test/resultTestSupport';

import {meetingConversationSyncErrors, syncMeetingConversationParticipants} from './meetingConversationSync';

const qualifiedConversationId: QualifiedId = {id: 'conversation-id', domain: 'example.com'};
const groupId = 'group-id';

const createUser = (id: string): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name(`User ${id}`);
  return user;
};

const createConversation = (epoch = 0): Conversation => {
  const conversation = new Conversation(
    qualifiedConversationId.id,
    qualifiedConversationId.domain,
    CONVERSATION_PROTOCOL.MLS,
    translateForTest,
  );
  conversation.groupId = groupId;
  conversation.epoch = epoch;
  return conversation;
};

describe('syncMeetingConversationParticipants', () => {
  const createRepository = ({
    conversation = createConversation(),
    establishMeetingConversation = vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
    safeAddUsers = vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
    safeRemoveMembers = vi.fn().mockReturnValue(task.resolve(undefined)),
    safeGetConversationById = vi.fn().mockReturnValue(task.resolve(conversation)),
  }: {
    conversation?: Conversation;
    establishMeetingConversation?: Mock;
    safeAddUsers?: Mock;
    safeRemoveMembers?: Mock;
    safeGetConversationById?: Mock;
  } = {}): ConversationRepository => {
    return {
      safeGetConversationById,
      establishMeetingConversation,
      safeAddUsers,
      safeRemoveMembers,
    } as unknown as ConversationRepository;
  };

  it('establishes the meeting conversation on create even with zero participants', async () => {
    const establishMeetingConversation = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const safeAddUsers = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const conversationRepository = createRepository({establishMeetingConversation, safeAddUsers});

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [],
      usersToAdd: [],
      userIdsToRemove: [],
      isCreate: true,
    });

    expect(result.isOk).toBe(true);
    expect(establishMeetingConversation).toHaveBeenCalledWith({
      groupId,
      userIdsToAdd: [],
      conversationQualifiedId: qualifiedConversationId,
    });
    expect(safeAddUsers).not.toHaveBeenCalled();
  });

  it('establishes with selected users on create without calling safeAddUsers', async () => {
    const alice = createUser('1');
    const bob = createUser('2');
    const establishMeetingConversation = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const safeAddUsers = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const conversationRepository = createRepository({establishMeetingConversation, safeAddUsers});

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [alice, bob],
      usersToAdd: [alice, bob],
      userIdsToRemove: [],
      isCreate: true,
    });

    expect(result.isOk).toBe(true);
    expect(establishMeetingConversation).toHaveBeenCalledWith({
      groupId,
      userIdsToAdd: [alice.qualifiedId, bob.qualifiedId],
      conversationQualifiedId: qualifiedConversationId,
    });
    expect(safeAddUsers).not.toHaveBeenCalled();
  });

  it('returns partial failedToAdd from establish on create', async () => {
    const alice = createUser('1');
    const failedToAdd = [{users: [alice.qualifiedId], backends: [], reason: 'UNREACHABLE_BACKENDS'}];
    const conversationRepository = createRepository({
      establishMeetingConversation: vi.fn().mockReturnValue(task.resolve({failedToAdd})),
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [alice],
      usersToAdd: [alice],
      userIdsToRemove: [],
      isCreate: true,
    });

    expect(result.isOk).toBe(true);
    expect(
      result.match({
        Ok: value => {
          return value.failedToAdd;
        },
        Err: () => {
          return null;
        },
      }),
    ).toEqual(failedToAdd);
  });

  it('adds members before removing on update', async () => {
    const alice = createUser('1');
    const charlie = createUser('3');
    const establishedConversation = createConversation(1);
    const safeRemoveMembers = vi.fn().mockReturnValue(task.resolve(undefined));
    const safeAddUsers = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const establishMeetingConversation = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const conversationRepository = createRepository({
      conversation: establishedConversation,
      safeRemoveMembers,
      safeAddUsers,
      establishMeetingConversation,
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [charlie],
      usersToAdd: [charlie],
      userIdsToRemove: [alice.qualifiedId],
      isCreate: false,
    });

    expect(result.isOk).toBe(true);
    expect(safeAddUsers).toHaveBeenCalledWith(establishedConversation, [charlie]);
    expect(safeRemoveMembers).toHaveBeenCalledWith(establishedConversation, [alice.qualifiedId]);
    expect(establishMeetingConversation).not.toHaveBeenCalled();
  });

  it('adds users via safeAddUsers on update without establishing the conversation', async () => {
    const charlie = createUser('3');
    const unestablishedConversation = createConversation(0);
    const establishMeetingConversation = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const safeAddUsers = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const conversationRepository = createRepository({
      conversation: unestablishedConversation,
      establishMeetingConversation,
      safeAddUsers,
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [charlie],
      usersToAdd: [charlie],
      userIdsToRemove: [],
      isCreate: false,
    });

    expect(result.isOk).toBe(true);
    expect(safeAddUsers).toHaveBeenCalledWith(unestablishedConversation, [charlie]);
    expect(establishMeetingConversation).not.toHaveBeenCalled();
  });

  it('returns partial failedToAdd from safeAddUsers on update', async () => {
    const charlie = createUser('3');
    const failedToAdd = [{users: [charlie.qualifiedId], backends: [], reason: 'UNREACHABLE_BACKENDS'}];
    const conversationRepository = createRepository({
      safeAddUsers: vi.fn().mockReturnValue(task.resolve({failedToAdd})),
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [charlie],
      usersToAdd: [charlie],
      userIdsToRemove: [],
      isCreate: false,
    });

    expect(result.isOk).toBe(true);
    expect(
      result.match({
        Ok: value => {
          return value.failedToAdd;
        },
        Err: () => {
          return null;
        },
      }),
    ).toEqual(failedToAdd);
  });

  it('returns addFailed when safeAddUsers rejects on update', async () => {
    const charlie = createUser('3');
    const conversationRepository = createRepository({
      safeAddUsers: vi.fn().mockReturnValue(task.reject(new Error('add failed'))),
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [charlie],
      usersToAdd: [charlie],
      userIdsToRemove: [],
      isCreate: false,
    });

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(meetingConversationSyncErrors.addFailed);
  });

  it('returns removeFailed when safeRemoveMembers rejects', async () => {
    const alice = createUser('1');
    const conversationRepository = createRepository({
      safeRemoveMembers: vi.fn().mockReturnValue(task.reject(new Error('remove failed'))),
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [],
      usersToAdd: [],
      userIdsToRemove: [alice.qualifiedId],
      isCreate: false,
    });

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(meetingConversationSyncErrors.removeFailed);
  });

  it('returns conversationNotFound when safeGetConversationById rejects', async () => {
    const conversationRepository = createRepository({
      safeGetConversationById: vi.fn().mockReturnValue(task.reject(new Error('not found'))),
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [],
      usersToAdd: [],
      userIdsToRemove: [],
      isCreate: true,
    });

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(meetingConversationSyncErrors.conversationNotFound);
  });

  it('returns groupIdMissing when the conversation has no group id', async () => {
    const conversationWithoutGroup = createConversation();
    conversationWithoutGroup.groupId = undefined;
    const conversationRepository = createRepository({
      conversation: conversationWithoutGroup,
    });

    const result = await syncMeetingConversationParticipants(conversationRepository, {
      qualifiedConversationId,
      selectedUsers: [],
      usersToAdd: [],
      userIdsToRemove: [],
      isCreate: true,
    });

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(meetingConversationSyncErrors.groupIdMissing);
  });
});
