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

import '../../../../test/vitest/webappLegacyTestSetup';

import {describe, expect, it, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {asyncNoop} from 'noop-esm';

import {generateConversation} from '../../../../test/helper/conversationGenerator';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../util/test/translateForTest';
import {TIME_IN_MILLIS} from '../../util/timeUtil';

import {Conversation} from '../../repositories/entity/conversation';
import {ConversationStatus} from '../../repositories/conversation/conversationStatus';
import {User} from '../../repositories/entity/user/user';

import {MLSMigrationStatus} from './migrationStatus';
import {initialiseMLSMigrationFlow, type MLSMigrationFlowDependencies} from './mlsMigration';

function createGroupConversation(teamId: string, protocol: CONVERSATION_PROTOCOL): Conversation {
  const conversation = generateConversation({protocol});
  conversation.teamId = teamId;

  return conversation;
}

function createSelfUser(teamId?: string): User {
  const selfUser = new User('self', 'wire.test', translateForTest);
  selfUser.teamId = teamId;
  selfUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);

  return selfUser;
}

type MigrationGateCase = {
  readonly description: string;
  readonly selfUser: User;
  readonly environmentSupportsMLS: boolean;
  readonly migrationStatus: MLSMigrationStatus;
};

type MigrationFlowTestDependencies = MLSMigrationFlowDependencies & {
  readonly registerTask: ReturnType<typeof vi.fn<MLSMigrationFlowDependencies['registerTask']>>;
};

function createMigrationFlowDependencies(): MigrationFlowTestDependencies {
  return {
    isMLSSupportedByEnvironment: vi.fn(async (): Promise<boolean> => {
      return true;
    }),
    registerTask: vi.fn<MLSMigrationFlowDependencies['registerTask']>(asyncNoop),
    initialiseMigrationOfProteusConversations: vi.fn(asyncNoop),
    joinUnestablishedMixedConversations: vi.fn(asyncNoop),
    finaliseMigrationOfMixedConversations: vi.fn(asyncNoop),
  };
}

function expectMigrationOperationsNotCalled(dependencies: MLSMigrationFlowDependencies): void {
  expect(dependencies.initialiseMigrationOfProteusConversations).not.toHaveBeenCalled();
  expect(dependencies.joinUnestablishedMixedConversations).not.toHaveBeenCalled();
  expect(dependencies.finaliseMigrationOfMixedConversations).not.toHaveBeenCalled();
}

function expectDailyMigrationCheckRegistered(dependencies: MLSMigrationFlowDependencies): void {
  expect(dependencies.registerTask).toHaveBeenCalledWith({
    every: TIME_IN_MILLIS.DAY,
    task: expect.any(Function),
    key: 'mls-migration',
  });
}

describe('initialiseMLSMigrationFlow', () => {
  const selfTeamId = 'self-team';

  const selfUserWithoutMLS = createSelfUser(selfTeamId);
  selfUserWithoutMLS.supportedProtocols([]);

  const migrationGateCases: MigrationGateCase[] = [
    {
      description: 'environment does not support MLS',
      selfUser: createSelfUser(selfTeamId),
      environmentSupportsMLS: false,
      migrationStatus: MLSMigrationStatus.ONGOING,
    },
    {
      description: 'current user does not support MLS',
      selfUser: selfUserWithoutMLS,
      environmentSupportsMLS: true,
      migrationStatus: MLSMigrationStatus.ONGOING,
    },
    {
      description: 'migration status is disabled',
      selfUser: createSelfUser(selfTeamId),
      environmentSupportsMLS: true,
      migrationStatus: MLSMigrationStatus.DISABLED,
    },
    {
      description: 'migration has not started',
      selfUser: createSelfUser(selfTeamId),
      environmentSupportsMLS: true,
      migrationStatus: MLSMigrationStatus.NOT_STARTED,
    },
  ];

  it('initialises and finalises self-team conversations while joining mixed conversations from every team', async () => {
    const selfUser = createSelfUser(selfTeamId);
    const ownTeamProteusConversation = createGroupConversation(selfTeamId, CONVERSATION_PROTOCOL.PROTEUS);
    const ownTeamMixedConversation = createGroupConversation(selfTeamId, CONVERSATION_PROTOCOL.MIXED);
    const otherTeamMixedConversation = createGroupConversation('other-team', CONVERSATION_PROTOCOL.MIXED);
    const noTeamMixedConversation = createGroupConversation('', CONVERSATION_PROTOCOL.MIXED);
    const selfTeamGroupConversations = [ownTeamProteusConversation, ownTeamMixedConversation];
    const allGroupConversations = [...selfTeamGroupConversations, otherTeamMixedConversation, noTeamMixedConversation];
    const conversationRepository = {
      getAllTeamGroupConversations: vi.fn(() => {
        return selfTeamGroupConversations;
      }),
      getAllGroupConversations: vi.fn(() => {
        return allGroupConversations;
      }),
    };
    const dependencies = createMigrationFlowDependencies();

    await initialiseMLSMigrationFlow({
      selfUser,
      conversationRepository,
      getTeamMLSMigrationStatus: () => {
        return MLSMigrationStatus.ONGOING;
      },
      refreshAllKnownUsers: vi.fn(asyncNoop),
      dependencies,
    });

    expect(conversationRepository.getAllTeamGroupConversations).toHaveBeenCalledTimes(1);
    expect(dependencies.initialiseMigrationOfProteusConversations).toHaveBeenCalledWith(
      selfTeamGroupConversations,
      selfUser.qualifiedId,
    );
    expect(dependencies.finaliseMigrationOfMixedConversations).toHaveBeenCalledWith(selfTeamGroupConversations);
    expect(dependencies.joinUnestablishedMixedConversations).toHaveBeenCalledWith(
      allGroupConversations,
      selfUser.qualifiedId,
    );
  });

  it('skips past-member conversations in every migration stage on startup and subsequent checks', async () => {
    const selfUser = createSelfUser(selfTeamId);
    const activeProteusConversation = createGroupConversation(selfTeamId, CONVERSATION_PROTOCOL.PROTEUS);
    const activeMixedConversation = createGroupConversation(selfTeamId, CONVERSATION_PROTOCOL.MIXED);
    const otherTeamMixedConversation = createGroupConversation('other-team', CONVERSATION_PROTOCOL.MIXED);
    const removedProteusConversation = createGroupConversation(selfTeamId, CONVERSATION_PROTOCOL.PROTEUS);
    const removedMixedConversation = createGroupConversation(selfTeamId, CONVERSATION_PROTOCOL.MIXED);
    const removedOtherTeamConversation = createGroupConversation('other-team', CONVERSATION_PROTOCOL.MIXED);
    const removedConversations = [removedProteusConversation, removedMixedConversation, removedOtherTeamConversation];
    removedConversations.forEach(conversation => {
      conversation.status(ConversationStatus.PAST_MEMBER);
    });
    const selfTeamGroupConversations = [
      activeProteusConversation,
      activeMixedConversation,
      removedProteusConversation,
      removedMixedConversation,
    ];
    const conversationRepository = {
      getAllTeamGroupConversations: () => {
        return selfTeamGroupConversations;
      },
      getAllGroupConversations: () => {
        return [...selfTeamGroupConversations, otherTeamMixedConversation, removedOtherTeamConversation];
      },
    };
    const dependencies = createMigrationFlowDependencies();

    await initialiseMLSMigrationFlow({
      selfUser,
      conversationRepository,
      getTeamMLSMigrationStatus: () => {
        return MLSMigrationStatus.ONGOING;
      },
      refreshAllKnownUsers: vi.fn(asyncNoop),
      dependencies,
    });

    expect(dependencies.initialiseMigrationOfProteusConversations).toHaveBeenLastCalledWith(
      [activeProteusConversation, activeMixedConversation],
      selfUser.qualifiedId,
    );
    expect(dependencies.finaliseMigrationOfMixedConversations).toHaveBeenLastCalledWith([
      activeProteusConversation,
      activeMixedConversation,
    ]);
    expect(dependencies.joinUnestablishedMixedConversations).toHaveBeenLastCalledWith(
      [activeProteusConversation, activeMixedConversation, otherTeamMixedConversation],
      selfUser.qualifiedId,
    );

    activeMixedConversation.status(ConversationStatus.PAST_MEMBER);
    const [{task}] = requireValueForTest(dependencies.registerTask.mock.calls.at(0));
    await task();

    expect(dependencies.initialiseMigrationOfProteusConversations).toHaveBeenLastCalledWith(
      [activeProteusConversation],
      selfUser.qualifiedId,
    );
    expect(dependencies.finaliseMigrationOfMixedConversations).toHaveBeenLastCalledWith([activeProteusConversation]);
    expect(dependencies.joinUnestablishedMixedConversations).toHaveBeenLastCalledWith(
      [activeProteusConversation, otherTeamMixedConversation],
      selfUser.qualifiedId,
    );
    expect(removedProteusConversation.protocol).toBe(CONVERSATION_PROTOCOL.PROTEUS);
    expect(removedMixedConversation.protocol).toBe(CONVERSATION_PROTOCOL.MIXED);
    expect(selfTeamGroupConversations).toContain(removedProteusConversation);
    expect(selfTeamGroupConversations).toContain(removedMixedConversation);
  });

  it('does not initialise or finalise automatic migration for a user without a team', async () => {
    const selfUser = createSelfUser();
    const otherTeamMixedConversation = createGroupConversation('other-team', CONVERSATION_PROTOCOL.MIXED);
    const allGroupConversations = [otherTeamMixedConversation];
    const conversationRepository = {
      getAllTeamGroupConversations: vi.fn(() => {
        return [];
      }),
      getAllGroupConversations: vi.fn(() => {
        return allGroupConversations;
      }),
    };
    const dependencies = createMigrationFlowDependencies();

    await initialiseMLSMigrationFlow({
      selfUser,
      conversationRepository,
      getTeamMLSMigrationStatus: () => {
        return MLSMigrationStatus.ONGOING;
      },
      refreshAllKnownUsers: vi.fn(asyncNoop),
      dependencies,
    });

    expect(conversationRepository.getAllTeamGroupConversations).not.toHaveBeenCalled();
    expect(dependencies.initialiseMigrationOfProteusConversations).not.toHaveBeenCalled();
    expect(dependencies.finaliseMigrationOfMixedConversations).not.toHaveBeenCalled();
    expect(dependencies.joinUnestablishedMixedConversations).toHaveBeenCalledWith(
      allGroupConversations,
      selfUser.qualifiedId,
    );
  });

  it.each(migrationGateCases)(
    'skips migration operations and registers the daily check when $description',
    async gate => {
      const {selfUser, environmentSupportsMLS, migrationStatus} = gate;
      const conversationRepository = {
        getAllTeamGroupConversations: vi.fn(() => {
          return [];
        }),
        getAllGroupConversations: vi.fn(() => {
          return [];
        }),
      };
      const dependencies: MLSMigrationFlowDependencies = {
        ...createMigrationFlowDependencies(),
        isMLSSupportedByEnvironment: vi.fn(async (): Promise<boolean> => {
          return environmentSupportsMLS;
        }),
      };

      await initialiseMLSMigrationFlow({
        selfUser,
        conversationRepository,
        getTeamMLSMigrationStatus: () => {
          return migrationStatus;
        },
        refreshAllKnownUsers: vi.fn(asyncNoop),
        dependencies,
      });

      expectMigrationOperationsNotCalled(dependencies);
      expectDailyMigrationCheckRegistered(dependencies);
    },
  );
});
