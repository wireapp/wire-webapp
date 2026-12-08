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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {vi} from 'vitest';
import {amplify} from 'amplify';
import {FeatureList} from '../../apiClient/team/feature/featureList.types';
import {CONVERSATION_PROTOCOL, FEATURE_KEY, FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';
import {UserType} from '../../apiClient/user/user';
import {container} from 'tsyringe';

import {ClientEntity} from '../client/clientEntity';
import {TestFactory} from '../../../../test/helper/testFactory';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../commons/util/testUtils';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {WebAppEvents} from '../../webAppEvents';

import {SelfRepository} from './selfRepository';
import * as SelfSupportedProtocols from './selfSupportedProtocols/selfSupportedProtocols';

import {Core} from '../../service/coreSingleton';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

let testFactory: TestFactory;
let selfRepositoryForSubscriptionCleanup: SelfRepository | undefined;

async function exposeSelfRepositoryForTest(fireAndForgetInvoker?: FireAndForgetInvoker): Promise<SelfRepository> {
  const selfRepository = await testFactory.exposeSelfActors(fireAndForgetInvoker);
  selfRepositoryForSubscriptionCleanup = selfRepository;

  return selfRepository;
}

type MLSFeatureConfig = {
  allowedCipherSuites: number[];
  defaultCipherSuite: number;
  defaultProtocol: CONVERSATION_PROTOCOL;
  protocolToggleUsers: string[];
  supportedProtocols: CONVERSATION_PROTOCOL[];
};

const generateMLSFeatureConfig = (supportedProtocols: CONVERSATION_PROTOCOL[]): MLSFeatureConfig => {
  return {
    allowedCipherSuites: [1],
    defaultCipherSuite: 1,
    defaultProtocol: CONVERSATION_PROTOCOL.PROTEUS,
    protocolToggleUsers: [] as string[],
    supportedProtocols,
  };
};

describe('SelfRepository', () => {
  afterEach(() => {
    if (selfRepositoryForSubscriptionCleanup !== undefined) {
      const userRepositories = [
        selfRepositoryForSubscriptionCleanup['userRepository'],
        selfRepositoryForSubscriptionCleanup['teamRepository']['userRepository'],
      ];
      userRepositories.forEach(userRepository => {
        amplify.unsubscribe(WebAppEvents.CLIENT.REMOVE, userRepository['removeClientFromUser']);
      });
      amplify.unsubscribe(WebAppEvents.CLIENT.REMOVE, selfRepositoryForSubscriptionCleanup['onSelfClientRemoved']);
      const teamRepository = selfRepositoryForSubscriptionCleanup['teamRepository'];
      amplify.unsubscribe(WebAppEvents.TEAM.EVENT_FROM_BACKEND, teamRepository['onBackendTeamEvent']);
      amplify.unsubscribe(
        WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE,
        teamRepository['onNotificationHandlingState'],
      );
      amplify.unsubscribe(WebAppEvents.TEAM.UPDATE_INFO, teamRepository['onTeamUpdateInfo']);
      selfRepositoryForSubscriptionCleanup = undefined;
    }

    testFactory.dispose();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    testFactory = new TestFactory(
      createCoreTestFixture({
        recurringTaskScheduler: {registerTask: vi.fn(), cancelTask: vi.fn()},
        service: {client: {deleteClient: vi.fn()}, self: {putSupportedProtocols: vi.fn()}},
      }),
    );
  });

  it('reports rejected team feature listeners through the injected invoker', async () => {
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const selfRepository = await exposeSelfRepositoryForTest(fireAndForgetInvoker);
    const error = new Error('Self supported protocol refresh failed');
    vi.spyOn(selfRepository, 'refreshSelfSupportedProtocols').mockRejectedValue(error);

    selfRepository['teamRepository'].emit('featureConfigUpdated', {
      prevFeatureList: {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig([CONVERSATION_PROTOCOL.PROTEUS]),
          status: FEATURE_STATUS.ENABLED,
        },
      },
      newFeatureList: {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]),
          status: FEATURE_STATUS.ENABLED,
        },
      },
    });

    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [error]);
  });

  afterEach(() => {
    container.clearInstances();
  });
  describe('initialisePeriodicSelfSupportedProtocolsCheck', () => {
    beforeAll(() => {
      testTimerApi.useFakeTimers();
    });

    afterAll(() => {
      testTimerApi.useRealTimers();
    });

    it.each([
      [[CONVERSATION_PROTOCOL.PROTEUS], [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]],
      [[CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS], [CONVERSATION_PROTOCOL.PROTEUS]],
      [[CONVERSATION_PROTOCOL.PROTEUS], [CONVERSATION_PROTOCOL.MLS]],
    ])('Updates the list of supported protocols', async (initialProtocols, evaluatedProtocols) => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const selfUser = requireValueForTest(selfRepository['userState'].self());

      selfUser.supportedProtocols(initialProtocols);

      vi.spyOn(SelfSupportedProtocols, 'evaluateSelfSupportedProtocols').mockResolvedValueOnce(evaluatedProtocols);
      vi.spyOn(selfRepository['selfService'], 'putSupportedProtocols');
      vi.spyOn(selfRepository['selfService'], 'getSelf').mockResolvedValueOnce({
        locale: 'test',
        qualified_id: {domain: 'test-domain', id: 'test-id'},
        id: 'test-id',
        name: 'test-name',
        type: UserType.REGULAR,
      });
      vi.spyOn(selfRepository['userRepository']['userService'], 'updateUser').mockResolvedValue(undefined);
      vi.spyOn(container.resolve(Core).recurringTaskScheduler, 'registerTask').mockResolvedValue(undefined);

      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
      fireAndForgetInvoker.fireAndForget(() => {
        return selfRepository.initialisePeriodicSelfSupportedProtocolsCheck();
      });

      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
      expect(selfUser.supportedProtocols()).toEqual(evaluatedProtocols);
      expect(selfRepository['selfService'].putSupportedProtocols).toHaveBeenCalledWith(evaluatedProtocols);
    });

    it("Does not update supported protocols if they didn't change", async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const selfUser = requireValueForTest(selfRepository['userState'].self());

      const initialProtocols = [CONVERSATION_PROTOCOL.PROTEUS];
      selfUser.supportedProtocols(initialProtocols);

      const evaluatedProtocols = [CONVERSATION_PROTOCOL.PROTEUS];

      vi.spyOn(SelfSupportedProtocols, 'evaluateSelfSupportedProtocols').mockResolvedValueOnce(evaluatedProtocols);
      vi.spyOn(selfRepository['selfService'], 'putSupportedProtocols');
      vi.spyOn(selfRepository['selfService'], 'getSelf').mockResolvedValueOnce({
        locale: 'test',
        qualified_id: {domain: 'test-domain', id: 'test-id'},
        id: 'test-id',
        name: 'test-name',
        type: UserType.REGULAR,
      });

      await selfRepository.initialisePeriodicSelfSupportedProtocolsCheck();

      expect(selfUser.supportedProtocols()).toEqual(evaluatedProtocols);
      expect(selfRepository['selfService'].putSupportedProtocols).not.toHaveBeenCalled();
    });

    it('registers periodic supported protocols refresh task to be called every 24h', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();
      const core = container.resolve(Core);

      const selfUser = requireValueForTest(selfRepository['userState'].self());

      const initialProtocols = [CONVERSATION_PROTOCOL.PROTEUS];
      selfUser.supportedProtocols(initialProtocols);

      const evaluatedProtocols = [CONVERSATION_PROTOCOL.PROTEUS];

      vi.spyOn(SelfSupportedProtocols, 'evaluateSelfSupportedProtocols').mockResolvedValueOnce(evaluatedProtocols);
      vi.spyOn(core.recurringTaskScheduler, 'registerTask');
      vi.spyOn(selfRepository['selfService'], 'getSelf').mockResolvedValueOnce({
        locale: 'test',
        qualified_id: {domain: 'test-domain', id: 'test-id'},
        id: 'test-id',
        name: 'test-name',
        type: UserType.REGULAR,
      });

      await selfRepository.initialisePeriodicSelfSupportedProtocolsCheck();

      expect(core.recurringTaskScheduler.registerTask).toHaveBeenCalledWith({
        every: TIME_IN_MILLIS.DAY,
        key: SelfRepository.SELF_SUPPORTED_PROTOCOLS_CHECK_KEY,
        task: expect.anything(),
      });

      expect(selfUser.supportedProtocols()).toEqual(evaluatedProtocols);
    });
  });

  describe('deleteSelfUserClient', () => {
    it('deletes the self user client and refreshes self supported protocols', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const selfUser = requireValueForTest(selfRepository['userState'].self());

      selfRepository['clientRepository'].init(selfUser);

      const client1 = new ClientEntity(true, null, 'client1');
      const client2 = new ClientEntity(true, null, 'client2');

      const initialClients = [client1, client2];
      selfUser.devices(initialClients);

      const clientToDelete = initialClients[0];

      vi.spyOn(requireValueForTest(container.resolve(Core).service?.client), 'deleteClient');
      vi.spyOn(selfRepository, 'refreshSelfSupportedProtocols').mockImplementationOnce(vi.fn());

      const expectedClients = [...initialClients].filter(client => {
        return client.id !== clientToDelete.id;
      });

      await selfRepository.deleteSelfUserClient(clientToDelete.id);

      expect(selfUser.devices()).toEqual(expectedClients);
      expect(selfRepository.refreshSelfSupportedProtocols).toHaveBeenCalled();
    });
  });

  describe('refreshSelfSupportedProtocols', () => {
    it('refreshes self supported protocols and updates backend with the new list', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const selfUser = requireValueForTest(selfRepository['userState'].self());

      const initialProtocols = [CONVERSATION_PROTOCOL.PROTEUS];
      selfUser.supportedProtocols(initialProtocols);

      const evaluatedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      vi.spyOn(SelfSupportedProtocols, 'evaluateSelfSupportedProtocols').mockResolvedValueOnce(evaluatedProtocols);
      vi.spyOn(selfRepository['selfService'], 'putSupportedProtocols');
      vi.spyOn(selfRepository['selfService'], 'getSelf').mockResolvedValueOnce({
        locale: 'test',
        qualified_id: {domain: 'test-domain', id: 'test-id'},
        id: 'test-id',
        name: 'test-name',
        type: UserType.REGULAR,
      });

      await selfRepository.refreshSelfSupportedProtocols();

      expect(selfUser.supportedProtocols()).toEqual(evaluatedProtocols);
      expect(selfRepository['selfService'].putSupportedProtocols).toHaveBeenCalledWith(evaluatedProtocols);
    });

    it('does not update backend with supported protocols when not changed', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const selfUser = requireValueForTest(selfRepository['userState'].self());

      const initialProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];
      selfUser.supportedProtocols(initialProtocols);

      const evaluatedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      vi.spyOn(SelfSupportedProtocols, 'evaluateSelfSupportedProtocols').mockResolvedValueOnce(evaluatedProtocols);
      vi.spyOn(selfRepository['selfService'], 'putSupportedProtocols');
      vi.spyOn(selfRepository['selfService'], 'getSelf').mockResolvedValueOnce({
        locale: 'test',
        qualified_id: {domain: 'test-domain', id: 'test-id'},
        id: 'test-id',
        name: 'test-name',
        type: UserType.REGULAR,
      });

      await selfRepository.refreshSelfSupportedProtocols();

      expect(selfUser.supportedProtocols()).toEqual(evaluatedProtocols);
      expect(selfRepository['selfService'].putSupportedProtocols).not.toHaveBeenCalled();
    });

    it('refreshes self supported protocols on team supported protocols update', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const currentSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS];
      const newSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      const mockedFeatureList: FeatureList = {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig(currentSupportedProtocols),
          status: FEATURE_STATUS.ENABLED,
        },
      };

      const mockedNewFeatureList: FeatureList = {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig(newSupportedProtocols),
          status: FEATURE_STATUS.ENABLED,
        },
      };

      vi.spyOn(selfRepository, 'refreshSelfSupportedProtocols').mockImplementationOnce(vi.fn());

      selfRepository['teamRepository'].emit('featureConfigUpdated', {
        prevFeatureList: mockedFeatureList,
        newFeatureList: mockedNewFeatureList,
      });

      expect(selfRepository.refreshSelfSupportedProtocols).toHaveBeenCalled();
    });

    it('refreshes self supported protocols after mls feature is enabled', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const currentSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];
      const currentFeatureStatus = FEATURE_STATUS.DISABLED;

      const newSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];
      const newFeatureStatus = FEATURE_STATUS.ENABLED;

      const mockedFeatureList: FeatureList = {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig(currentSupportedProtocols),
          status: currentFeatureStatus,
        },
      };

      const mockedNewFeatureList: FeatureList = {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig(newSupportedProtocols),
          status: newFeatureStatus,
        },
      };

      vi.spyOn(selfRepository, 'refreshSelfSupportedProtocols').mockImplementationOnce(vi.fn());

      selfRepository['teamRepository'].emit('featureConfigUpdated', {
        prevFeatureList: mockedFeatureList,
        newFeatureList: mockedNewFeatureList,
      });

      // Await for async work caused by event emitter to finish
      await Promise.resolve();
      expect(selfRepository.refreshSelfSupportedProtocols).toHaveBeenCalled();
    });

    it('does not refresh self supported protocols if mls feature is updated without supported protocols change', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const currentSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];
      const newSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      const mockedFeatureList: FeatureList = {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig(currentSupportedProtocols),
          status: FEATURE_STATUS.ENABLED,
        },
      };

      const mockedNewFeatureList: FeatureList = {
        [FEATURE_KEY.MLS]: {
          config: generateMLSFeatureConfig(newSupportedProtocols),
          status: FEATURE_STATUS.ENABLED,
        },
      };

      vi.spyOn(selfRepository, 'refreshSelfSupportedProtocols').mockImplementationOnce(vi.fn());

      selfRepository['teamRepository'].emit('featureConfigUpdated', {
        prevFeatureList: mockedFeatureList,
        newFeatureList: mockedNewFeatureList,
      });

      await Promise.resolve();
      expect(selfRepository.refreshSelfSupportedProtocols).not.toHaveBeenCalled();
    });

    it('refreshes self supported protocols on mls migration feature config update', async () => {
      const selfRepository = await exposeSelfRepositoryForTest();

      const mockedFeatureList: FeatureList = {
        [FEATURE_KEY.MLS_MIGRATION]: {
          config: {},
          status: FEATURE_STATUS.DISABLED,
        },
      };

      const mockedNewFeatureList: FeatureList = {
        [FEATURE_KEY.MLS_MIGRATION]: {
          config: {},
          status: FEATURE_STATUS.ENABLED,
        },
      };

      vi.spyOn(selfRepository, 'refreshSelfSupportedProtocols').mockImplementationOnce(vi.fn());

      selfRepository['teamRepository'].emit('featureConfigUpdated', {
        prevFeatureList: mockedFeatureList,
        newFeatureList: mockedNewFeatureList,
      });

      await Promise.resolve();
      expect(selfRepository.refreshSelfSupportedProtocols).toHaveBeenCalled();
    });
  });
});
