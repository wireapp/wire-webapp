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

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {container} from 'tsyringe';
import {AddUsersFailureReasons} from '../../core/conversation/conversationService/conversationService.types';

import {generateConversation as _generateConversation} from '../../../../test/helper/conversationGenerator';
import {TestFactory} from '../../../../test/helper/testFactory';
import {generateUser} from '../../../../test/helper/userGenerator';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {Core} from '../../service/coreSingleton';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';

import {ConversationRepository} from './conversationRepository';

function getConversationServiceForTest(
  conversationRepository: ConversationRepository,
): NonNullable<NonNullable<Core['service']>['conversation']> {
  const service = requireValueForTest(conversationRepository['core'].service);

  return requireValueForTest(service.conversation);
}

describe('ConversationRepository safe* wrappers', () => {
  afterEach(() => {
    testFactory.dispose();
  });

  let testFactory: TestFactory;

  beforeEach(async () => {
    testFactory = new TestFactory(
      createCoreTestFixture({backendFeatures: {isFederated: false}, service: {conversation: {}}}),
    );
    await testFactory.exposeConversationActors();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.clearInstances();
  });

  describe('safeGetConversationById', () => {
    it('resolves to Ok when getConversationById succeeds', async () => {
      const conversation = _generateConversation();
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      vi.spyOn(conversationRepository, 'getConversationById').mockResolvedValue(conversation);

      const settled = await conversationRepository.safeGetConversationById(conversation.qualifiedId);

      expect(settled.isOk).toBe(true);
      expect(
        settled.match({
          Ok: value => {
            return value;
          },
          Err: () => {
            return null;
          },
        }),
      ).toBe(conversation);
    });

    it('resolves to Err when getConversationById throws', async () => {
      const conversationId: QualifiedId = {id: 'missing', domain: 'wire.com'};
      const error = new Error('not found');
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      vi.spyOn(conversationRepository, 'getConversationById').mockRejectedValue(error);

      const settled = await conversationRepository.safeGetConversationById(conversationId);

      expect(settled.isErr).toBe(true);
      expect(
        settled.match({
          Ok: () => {
            return null;
          },
          Err: value => {
            return value;
          },
        }),
      ).toBe(error);
    });
  });

  describe('establishMeetingConversation', () => {
    it('resolves to Ok with failedToAdd when establishment succeeds', async () => {
      const conversation = _generateConversation();
      const selfUser = generateUser(undefined, {assets: []});
      const failedToAdd = [{users: [], backends: [], reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS}];
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);
      getConversationServiceForTest(conversationRepository).establishMLSGroupConversation = vi.fn().mockResolvedValue({
        failedToAdd,
      });

      const settled = await conversationRepository.establishMeetingConversation({
        groupId: 'group-id',
        userIdsToAdd: [generateUser(undefined, {assets: []}).qualifiedId],
        conversationQualifiedId: conversation.qualifiedId,
      });

      expect(settled.isOk).toBe(true);
      expect(
        settled.match({
          Ok: value => {
            return value.failedToAdd;
          },
          Err: () => {
            return null;
          },
        }),
      ).toEqual(failedToAdd);
    });

    it('resolves to Err when establishment throws', async () => {
      const conversation = _generateConversation();
      const selfUser = generateUser(undefined, {assets: []});
      const error = new Error('MLS commit failed');
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);
      getConversationServiceForTest(conversationRepository).establishMLSGroupConversation = vi
        .fn()
        .mockRejectedValue(error);

      const settled = await conversationRepository.establishMeetingConversation({
        groupId: 'group-id',
        userIdsToAdd: [],
        conversationQualifiedId: conversation.qualifiedId,
      });

      expect(settled.isErr).toBe(true);
      expect(
        settled.match({
          Ok: () => {
            return null;
          },
          Err: value => {
            return value;
          },
        }),
      ).toBe(error);
    });
  });

  describe('safeAddUsers', () => {
    it('resolves to Ok with failedToAdd when adding users succeeds', async () => {
      const conversation = _generateConversation();
      conversation.groupId = 'group-id';
      const user = generateUser(undefined, {assets: []});
      const failedToAdd = [{users: [], backends: [], reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS}];
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      getConversationServiceForTest(conversationRepository).addUsersToMLSConversation = vi.fn().mockResolvedValue({
        failedToAdd,
      });

      const settled = await conversationRepository.safeAddUsers(conversation, [user]);

      expect(settled.isOk).toBe(true);
      expect(
        settled.match({
          Ok: value => {
            return value.failedToAdd;
          },
          Err: () => {
            return null;
          },
        }),
      ).toEqual(failedToAdd);
      expect(getConversationServiceForTest(conversationRepository).addUsersToMLSConversation).toHaveBeenCalledWith({
        conversationId: conversation.qualifiedId,
        groupId: conversation.groupId,
        qualifiedUsers: [user.qualifiedId],
      });
    });

    it('resolves to Ok with empty failedToAdd when no users are provided', async () => {
      const conversation = _generateConversation();
      conversation.groupId = 'group-id';
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      getConversationServiceForTest(conversationRepository).addUsersToMLSConversation = vi.fn();

      const settled = await conversationRepository.safeAddUsers(conversation, []);

      expect(settled.isOk).toBe(true);
      expect(
        settled.match({
          Ok: value => {
            return value.failedToAdd;
          },
          Err: () => {
            return null;
          },
        }),
      ).toEqual([]);
      expect(getConversationServiceForTest(conversationRepository).addUsersToMLSConversation).not.toHaveBeenCalled();
    });

    it('resolves to Err when adding users throws', async () => {
      const conversation = _generateConversation();
      conversation.groupId = 'group-id';
      const user = generateUser(undefined, {assets: []});
      const error = new Error('MLS commit failed');
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      getConversationServiceForTest(conversationRepository).addUsersToMLSConversation = vi
        .fn()
        .mockRejectedValue(error);

      const settled = await conversationRepository.safeAddUsers(conversation, [user]);

      expect(settled.isErr).toBe(true);
      expect(
        settled.match({
          Ok: () => {
            return null;
          },
          Err: value => {
            return value;
          },
        }),
      ).toBe(error);
    });

    it('resolves to Err when the conversation has no group id', async () => {
      const conversation = _generateConversation();
      conversation.groupId = undefined;
      const user = generateUser(undefined, {assets: []});
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);

      const settled = await conversationRepository.safeAddUsers(conversation, [user]);

      expect(settled.isErr).toBe(true);
      expect(
        settled.match({
          Ok: () => {
            return null;
          },
          Err: value => {
            return (value as Error).message;
          },
        }),
      ).toBe('Cannot add users to MLS conversation without group id');
    });
  });
});
