/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {result, task} from 'true-myth';

import {MixedConversation} from '../../../../repositories/conversation/conversationSelectors';
import {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {Core} from '../../../../service/coreSingleton';
import {requireValueForTest} from '../../../../page/testSupport/rootContextTestSupport';
import {TestFactory} from '../../../../../../test/helper/testFactory';
import {createUuid} from '../../../../util/uuid';

import {joinUnestablishedMixedConversations} from './joinUnestablishedMixedConversations';
import {translateForTest} from '../../../../util/test/translateForTest';
import {container} from 'tsyringe';
import {createCoreTestFixture} from '../../../../util/test/createCoreTestFixture';

function getConversationServiceForTest(core: Core): NonNullable<NonNullable<Core['service']>['conversation']> {
  const service = requireValueForTest(core.service);

  return requireValueForTest(service.conversation);
}

const createMixedConversation = (mockGroupId: string, epoch = 5): MixedConversation => {
  const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MIXED, translateForTest);
  conversation.groupId = mockGroupId;
  conversation.type(CONVERSATION_TYPE.REGULAR);
  conversation.epoch = epoch;
  return conversation as MixedConversation;
};

describe('joinUnestablishedMixedConversations', () => {
  afterEach(() => {
    testFactory.dispose();
  });

  let testFactory: TestFactory;

  beforeEach(() => {
    testFactory = new TestFactory(
      createCoreTestFixture({
        backendFeatures: {isFederated: false},
        service: {
          mls: {getSafeEpoch: vi.fn()},
          conversation: {
            mlsGroupExistsLocally: vi.fn(),
            joinByExternalCommit: vi.fn(),
            tryEstablishingMLSGroup: vi.fn(),
          },
        },
      }),
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
    container.clearInstances();
  });

  it('Should join known "mixed" conversations with unestablished MLS groups', async () => {
    const mixedConversation1 = createMixedConversation('groupId1');
    const mixedConversation2 = createMixedConversation('groupId2');
    const mixedConversation3 = createMixedConversation('unestablishedGroup3');
    const mixedConversation4 = createMixedConversation('unestablishedGroup4');

    const selfUser = new User(createUuid(), 'domain', translateForTest);
    const mockedConversationRepository = await testFactory.exposeConversationActors();

    // Use the exact same core instance the repository was constructed with to avoid mismatched spies
    const repositoryCore = (mockedConversationRepository as any).core as Core; // core is a private ctor arg

    vi.spyOn(getConversationServiceForTest(repositoryCore), 'mlsGroupExistsLocally').mockImplementation(groupId => {
      return Promise.resolve(!groupId.includes('unestablished'));
    });

    (repositoryCore.service?.mls as unknown as {getSafeEpoch: Mock}).getSafeEpoch = vi
      .fn()
      .mockResolvedValue(task.fromResult(result.ok(1)));

    // Spy on joinByExternalCommit of the repository's core instance
    const joinSpy = vi.spyOn(getConversationServiceForTest(repositoryCore), 'joinByExternalCommit');
    vi.spyOn(
      (mockedConversationRepository as unknown as {conversationService: {getSafeConversationById: Mock}})
        .conversationService,
      'getSafeConversationById',
    ).mockReturnValue(task.fromResult(result.ok({epoch: 1})));

    await joinUnestablishedMixedConversations(
      [mixedConversation1, mixedConversation2, mixedConversation3, mixedConversation4],
      mockedConversationRepository,
      selfUser.qualifiedId,
      {
        core: repositoryCore,
      },
    );
    expect(repositoryCore.service?.conversation?.mlsGroupExistsLocally).toHaveBeenCalledTimes(6);
    expect(joinSpy).toHaveBeenCalledTimes(2);
    expect(joinSpy).toHaveBeenCalledWith(mixedConversation3.qualifiedId);
    expect(joinSpy).toHaveBeenCalledWith(mixedConversation4.qualifiedId);
  });

  it('Should establish not initialised (epoch 0) mls groups for known "mixed" conversations', async () => {
    const mixedConversation1 = createMixedConversation('groupId1');
    const mixedConversation2 = createMixedConversation('groupId2');
    const mixedConversation3 = createMixedConversation('unestablishedGroup3', 0);
    const mixedConversation4 = createMixedConversation('unestablishedGroup4', 0);

    const selfUser = new User(createUuid(), 'domain', translateForTest);
    const mockedConversationRepository = await testFactory.exposeConversationActors();
    const repositoryCore = (mockedConversationRepository as any).core as Core;
    vi.spyOn(getConversationServiceForTest(repositoryCore), 'mlsGroupExistsLocally').mockImplementation(groupId => {
      return Promise.resolve(!groupId.includes('unestablished'));
    });
    vi.spyOn(mockedConversationRepository, 'tryEstablishingMLSGroup');

    await joinUnestablishedMixedConversations(
      [mixedConversation1, mixedConversation2, mixedConversation3, mixedConversation4],
      mockedConversationRepository,
      selfUser.qualifiedId,
      {
        core: repositoryCore,
      },
    );
    expect(repositoryCore.service?.conversation?.mlsGroupExistsLocally).toHaveBeenCalledTimes(2);
    expect(repositoryCore.service?.conversation?.joinByExternalCommit).not.toHaveBeenCalled();
    expect(mockedConversationRepository.tryEstablishingMLSGroup).toHaveBeenCalledTimes(2);
  });
});
