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

import '../../../../../test/vitest/webappLegacyTestSetup';

import {afterAll, describe, expect, it, vi} from 'vitest';

import {RegisteredClient} from '../../../apiClient/client/registeredClient';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS, FeatureList} from '../../../apiClient/team/feature/featureList.types';

import {MLSMigrationStatus} from '../../../mls/mlsMigration/migrationStatus';
import {TestFactory} from '../../../../../test/helper/testFactory';
import {TIME_IN_MILLIS} from '../../../util/timeUtil';

import {evaluateSelfSupportedProtocols} from './selfSupportedProtocols';

import * as mlsSupport from '../../../mls/isMlsSupportedByEnvironment';

const testFactory = new TestFactory();

vi.spyOn(mlsSupport, 'isMLSSupportedByEnvironment').mockResolvedValue(true);

type MLSFeaturesConfig = {
  mls: {status: FEATURE_STATUS; config: {supportedProtocols: CONVERSATION_PROTOCOL[]}};
  mlsMigration: {
    status: FEATURE_STATUS;
    config: {startTime?: string; finaliseRegardlessAfter?: string};
  };
};

const generateMLSFeaturesConfig = (
  migrationStatus: MLSMigrationStatus,
  supportedProtocols: CONVERSATION_PROTOCOL[],
): MLSFeaturesConfig => {
  const now = Date.now();

  switch (migrationStatus) {
    case MLSMigrationStatus.DISABLED:
      return {
        mls: {
          status: FEATURE_STATUS.ENABLED,
          config: {supportedProtocols},
        },
        mlsMigration: {status: FEATURE_STATUS.DISABLED, config: {}},
      };
    case MLSMigrationStatus.NOT_STARTED:
      return {
        mls: {
          status: FEATURE_STATUS.ENABLED,
          config: {supportedProtocols},
        },
        mlsMigration: {
          status: FEATURE_STATUS.ENABLED,
          config: {
            startTime: new Date(now + 1 * TIME_IN_MILLIS.DAY).toISOString(),
            finaliseRegardlessAfter: new Date(now + 2 * TIME_IN_MILLIS.DAY).toISOString(),
          },
        },
      };
    case MLSMigrationStatus.ONGOING:
      return {
        mls: {
          status: FEATURE_STATUS.ENABLED,
          config: {supportedProtocols},
        },
        mlsMigration: {
          status: FEATURE_STATUS.ENABLED,
          config: {
            startTime: new Date(now - 1 * TIME_IN_MILLIS.DAY).toISOString(),
            finaliseRegardlessAfter: new Date(now + 1 * TIME_IN_MILLIS.DAY).toISOString(),
          },
        },
      };
    case MLSMigrationStatus.FINALISED:
      return {
        mls: {
          status: FEATURE_STATUS.ENABLED,
          config: {supportedProtocols},
        },
        mlsMigration: {
          status: FEATURE_STATUS.ENABLED,
          config: {
            startTime: new Date(now - 2 * TIME_IN_MILLIS.DAY).toISOString(),
            finaliseRegardlessAfter: new Date(now - 1 * TIME_IN_MILLIS.DAY).toISOString(),
          },
        },
      };
  }
};

const createMockClientResponse = (doesSupportMLS = false, wasActiveWithinLast4Weeks = false): RegisteredClient => {
  return {
    mls_public_keys: doesSupportMLS ? {ed25519: 'key'} : {},
    last_active: wasActiveWithinLast4Weeks
      ? new Date().toISOString()
      : new Date(Date.now() - 5 * 7 * 24 * 60 * 60 * 1000).toISOString(),
  } as unknown as RegisteredClient;
};

const generateListOfSelfClients = ({
  allActiveClientsMLSCapable,
}: {
  allActiveClientsMLSCapable: boolean;
}): RegisteredClient[] => {
  const clients: RegisteredClient[] = [];

  new Array(4).fill(0).forEach(() => {
    clients.push(createMockClientResponse(true, true));
  });
  if (!allActiveClientsMLSCapable) {
    new Array(2).fill(0).forEach(() => {
      clients.push(createMockClientResponse(false, true));
    });
  }

  return clients;
};

const evaluateProtocolsScenarios = [
  [
    //with given config
    generateMLSFeaturesConfig(MLSMigrationStatus.DISABLED, [CONVERSATION_PROTOCOL.PROTEUS]),

    //we expect the following result based on whether all active clients are MLS capable or not
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.DISABLED, [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.DISABLED, [CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.MLS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.NOT_STARTED, [
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_PROTOCOL.MLS,
    ]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.NOT_STARTED, [CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.ONGOING, [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.ONGOING, [CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.FINALISED, [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
    },
  ],
  [
    generateMLSFeaturesConfig(MLSMigrationStatus.FINALISED, [CONVERSATION_PROTOCOL.MLS]),
    {
      allActiveClientsMLSCapable: [CONVERSATION_PROTOCOL.MLS],
      someActiveClientsNotMLSCapable: [CONVERSATION_PROTOCOL.MLS],
    },
  ],
] as const;

describe('evaluateSelfSupportedProtocols', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  describe.each([{allActiveClientsMLSCapable: true}, {allActiveClientsMLSCapable: false}])(
    '%o',
    ({allActiveClientsMLSCapable}) => {
      const selfClients = generateListOfSelfClients({allActiveClientsMLSCapable});

      it.each(evaluateProtocolsScenarios)(
        'evaluates self supported protocols',
        async ({mls, mlsMigration}, expected) => {
          const selfRepository = await testFactory.exposeSelfActors();

          vi.spyOn(selfRepository['clientRepository'], 'getAllSelfClients').mockResolvedValue(selfClients);

          const teamFeatureList = {
            mlsMigration,
            mls,
          } as unknown as FeatureList;

          vi.spyOn(selfRepository['teamRepository']['teamState'], 'teamFeatures').mockReturnValue(teamFeatureList);

          const supportedProtocols = await evaluateSelfSupportedProtocols(
            selfRepository['teamRepository'],
            selfRepository['clientRepository'],
          );

          expect(supportedProtocols).toEqual(
            allActiveClientsMLSCapable ? expected.allActiveClientsMLSCapable : expected.someActiveClientsNotMLSCapable,
          );
        },
      );
    },
  );
});
