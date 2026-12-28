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

import {createDeterministicClock, type DeterministicClock} from '@enormora/clock/deterministic-clock';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {nodePlatform} from '../../../apiClient/shims/node/platform';

import {Subconversation, SUBCONVERSATION_ID} from '../../../apiClient/conversation/subconversation';
import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {StatusCodes as StatusCode} from 'http-status-codes';
import {QualifiedId} from '../../../apiClient/user/qualifiedId';

import {APIClient} from '../../../apiClient/apiClient';

import {SubconversationService} from './subconversationService';

import {MLSService, MLSServiceEvents} from '../../messagingProtocols/mls/mlsService/mlsService';
import {CoreDatabase, deleteDB, openDB} from '../../storage/coreDb';
import {constructFullyQualifiedClientId} from '../../util/fullyQualifiedClientIdUtils';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../../commons/util/testUtils';

type SubconversationServiceTestSetup = readonly [
  SubconversationService,
  {
    readonly apiClient: APIClient;
    readonly mlsService: MLSService;
    readonly coreDatabase: CoreDatabase;
    readonly clock: DeterministicClock;
  },
];

interface SubconversationMember {
  client_id: string;
  domain: string;
  user_id: string;
}

const getSubconversationResponse = ({
  epoch,
  epochTimestamp,
  parentConversationId,
  groupId,
  members = [],
  subconversationId = SUBCONVERSATION_ID.CONFERENCE,
}: {
  epoch: number;
  epochTimestamp: string;
  parentConversationId: QualifiedId;
  groupId: string;
  members?: SubconversationMember[];
  subconversationId?: SUBCONVERSATION_ID;
}): Subconversation => {
  return {
    cipher_suite: 1,
    epoch,
    parent_qualified_id: parentConversationId,
    group_id: groupId,
    members,
    subconv_id: subconversationId,
    epoch_timestamp: epochTimestamp,
  };
};

const apiClients: APIClient[] = [];
const coreDatabases: CoreDatabase[] = [];
const ASYNC_WORK_FLUSH_COUNT = 50;

const waitForAsyncWork = async (condition: () => boolean): Promise<void> => {
  for (let index = 0; index < ASYNC_WORK_FLUSH_COUNT && !condition(); index += 1) {
    await new Promise<void>(resolve => {
      setImmediate(resolve);
    });
  }
  expect(condition()).toBe(true);
};

const buildSubconversationService = async (
  isFederated = false,
  random: () => number = Math.random,
): Promise<SubconversationServiceTestSetup> => {
  const apiClient = new APIClient({
    platform: nodePlatform,
    urls: APIClient.BACKEND.STAGING,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
  });
  apiClients.push(apiClient);
  apiClient.backendFeatures.isFederated = isFederated;

  const mlsService = {
    conversationExists: vi.fn(),
    wipeConversation: vi.fn(),
    registerConversation: vi.fn(),
    getEpoch: vi.fn(),
    joinByExternalCommit: vi.fn(),
    getGroupIdFromConversationId: vi.fn(),
    exportSecretKey: vi.fn(),
    getClientIds: vi.fn(),
    renewKeyMaterial: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    removeClientsFromConversation: vi.fn(),
  } as unknown as MLSService;

  const coreDatabase = await openDB('core-test-db');
  coreDatabases.push(coreDatabase);
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});

  const subconversationService = new SubconversationService(
    apiClient,
    coreDatabase,
    clock,
    mlsService,
    createExecutingFireAndForgetInvokerForCoreTest(),
    random,
  );

  return [subconversationService, {apiClient, mlsService, coreDatabase, clock}] as const;
};

describe('SubconversationService', () => {
  afterEach(async () => {
    apiClients.forEach(client => {
      client.dispose();
    });
    apiClients.length = 0;
    coreDatabases.forEach(coreDatabase => {
      coreDatabase.close();
    });
    await Promise.all(coreDatabases.map(deleteDB));
    coreDatabases.length = 0;
  });

  describe('joinConferenceSubconversation', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.clearAllMocks();
    });

    it('wipes group locally (if it exists) before registering a group if remote epoch is equal 0', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationGroupId = 'subconversationGroupId';

      const subconversationResponse = getSubconversationResponse({
        epoch: 0,
        epochTimestamp: '',
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(subconversationResponse);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(true);

      await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(mlsService.wipeConversation).toHaveBeenCalledWith(subconversationGroupId);
      expect(mlsService.registerConversation).toHaveBeenCalledWith(subconversationGroupId, [], {parentGroupId});
    });

    it('registers a group if remote epoch is 0 and group does not exist locally', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationGroupId = 'subconversationGroupId';

      const subconversationResponse = getSubconversationResponse({
        epoch: 0,
        epochTimestamp: '',
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(subconversationResponse);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(false);

      await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
      expect(mlsService.registerConversation).toHaveBeenCalledWith(subconversationGroupId, [], {parentGroupId});
    });

    it('deletes conference subconversation from backend if group is already established and epoch is older than one day, then rejoins', async () => {
      const [subconversationService, {apiClient, mlsService, clock}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationGroupId = 'subconversationGroupId';
      const initialSubconversationEpoch = 1;

      const currentTimeISO = '2023-10-24T12:00:00.000Z';
      const currentUnixEpochMicroseconds = BigInt(Date.parse(currentTimeISO)) * 1_000n;
      clock.setCurrentUnixEpochMicroseconds(currentUnixEpochMicroseconds);

      vi.spyOn(apiClient.api.conversation, 'deleteSubconversation').mockResolvedValueOnce();

      // epoch time is older than 24h
      const epochTimestamp = '2023-10-23T11:00:00.000Z';

      const subconversationResponse = getSubconversationResponse({
        epoch: initialSubconversationEpoch,
        epochTimestamp: epochTimestamp,
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(subconversationResponse);

      // After deletion, epoch is 0
      const subconversationEpochAfterDeletion = 0;
      const subconversationResponse2 = getSubconversationResponse({
        epoch: subconversationEpochAfterDeletion,
        epochTimestamp: epochTimestamp,
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(subconversationResponse2);

      await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(apiClient.api.conversation.deleteSubconversation).toHaveBeenCalledWith(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        {
          groupId: subconversationGroupId,
          epoch: initialSubconversationEpoch,
        },
      );

      expect(mlsService.registerConversation).toHaveBeenCalledTimes(1);
      expect(mlsService.wipeConversation).toHaveBeenCalledWith(subconversationGroupId);
    });

    it('joins conference subconversation with external commit if group is already established and epoch is younger than one day', async () => {
      const [subconversationService, {apiClient, mlsService, clock}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const subconversationGroupId = 'subconversationGroupId';
      const parentGroupId = 'parentGroupId';
      const subconversationEpoch = 1;

      const currentTimeISO = '2023-10-24T12:00:00.000Z';
      const currentUnixEpochMicroseconds = BigInt(Date.parse(currentTimeISO)) * 1_000n;
      clock.setCurrentUnixEpochMicroseconds(currentUnixEpochMicroseconds);

      vi.spyOn(apiClient.api.conversation, 'deleteSubconversation').mockResolvedValueOnce();

      // epoch time is younger than 24h
      const epochTimestamp = '2023-10-23T13:00:00.000Z';

      const subconversationResponse = getSubconversationResponse({
        epoch: subconversationEpoch,
        epochTimestamp: epochTimestamp,
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(subconversationResponse);

      await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(apiClient.api.conversation.deleteSubconversation).not.toHaveBeenCalled();
      expect(mlsService.registerConversation).not.toHaveBeenCalled();
      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
      expect(mlsService.joinByExternalCommit).toHaveBeenCalled();
    });

    it('retries to join if registering a conversations throws an error', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationGroupId = 'subconversationGroupId';

      const subconversationResponse = getSubconversationResponse({
        epoch: 0,
        epochTimestamp: '',
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValue(subconversationResponse);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(false);

      vi.spyOn(mlsService, 'registerConversation').mockRejectedValueOnce(
        new BackendError('', BackendErrorLabel.MLS_STALE_MESSAGE, StatusCode.CONFLICT),
      );

      await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
      expect(mlsService.registerConversation).toHaveBeenCalledWith(subconversationGroupId, [], {parentGroupId});
      expect(mlsService.registerConversation).toHaveBeenCalledTimes(2);
    });

    it('joins by external commit when another client won the race to establish the subconversation', async () => {
      const [subconversationService, {apiClient, mlsService, clock}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationGroupId = 'subconversationGroupId';

      // The subconversation is not established yet, so this client tries to create it...
      const notEstablishedYet = getSubconversationResponse({
        epoch: 0,
        epochTimestamp: '',
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      // ...but by the time it commits, somebody else already did, so the epoch has moved on
      const establishedByOtherClient = getSubconversationResponse({
        epoch: 1,
        epochTimestamp: clock.currentDate.toISOString(),
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation')
        .mockResolvedValueOnce(notEstablishedYet)
        .mockResolvedValueOnce(establishedByOtherClient);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValue(false);

      // The rejected commit has to surface here, otherwise the join is considered successful while
      // this client stays behind the group's epoch and can never decrypt any media
      vi.spyOn(mlsService, 'registerConversation').mockRejectedValueOnce(
        new BackendError('', BackendErrorLabel.MLS_STALE_MESSAGE, StatusCode.CONFLICT),
      );

      await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(mlsService.registerConversation).toHaveBeenCalledTimes(1);
      expect(mlsService.joinByExternalCommit).toHaveBeenCalled();
    });

    it('retries stale external commits with bounded jittered backoff', async () => {
      const random = vi.fn<() => number>().mockReturnValueOnce(0).mockReturnValueOnce(1);
      const [subconversationService, {apiClient, mlsService, clock}] = await buildSubconversationService(false, random);
      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationResponse = getSubconversationResponse({
        epoch: 1,
        epochTimestamp: clock.currentDate.toISOString(),
        parentConversationId,
        groupId: 'subconversationGroupId',
      });
      const staleMessage = new BackendError('', BackendErrorLabel.MLS_STALE_MESSAGE, StatusCode.CONFLICT);

      const timeoutSpy = vi.spyOn(clock, 'setTimeout');
      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValue(subconversationResponse);
      const joinSpy = vi
        .spyOn(mlsService, 'joinByExternalCommit')
        .mockRejectedValueOnce(staleMessage)
        .mockRejectedValueOnce(staleMessage)
        .mockRejectedValueOnce(staleMessage);

      const join = subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);
      await waitForAsyncWork(() => {
        return joinSpy.mock.calls.length === 2;
      });
      expect(mlsService.joinByExternalCommit).toHaveBeenCalledTimes(2);
      clock.advanceByMilliseconds(799);
      expect(mlsService.joinByExternalCommit).toHaveBeenCalledTimes(2);
      clock.advanceByMilliseconds(1);
      await waitForAsyncWork(() => {
        return joinSpy.mock.calls.length === 3;
      });
      expect(mlsService.joinByExternalCommit).toHaveBeenCalledTimes(3);
      clock.advanceByMilliseconds(2400);
      await join;

      expect(mlsService.joinByExternalCommit).toHaveBeenCalledTimes(4);
      expect(apiClient.api.conversation.getSubconversation).toHaveBeenCalledTimes(4);
      expect(
        timeoutSpy.mock.calls.map(([, delay]) => {
          return delay;
        }),
      ).toEqual(expect.arrayContaining([800, 2400]));
    });

    it('stops after the fourth stale external commit failure', async () => {
      const [subconversationService, {apiClient, mlsService, clock}] = await buildSubconversationService(false, () => {
        return 0.5;
      });
      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const staleMessage = new BackendError('', BackendErrorLabel.MLS_STALE_MESSAGE, StatusCode.CONFLICT);

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValue(
        getSubconversationResponse({
          epoch: 1,
          epochTimestamp: clock.currentDate.toISOString(),
          parentConversationId,
          groupId: 'subconversationGroupId',
        }),
      );
      const joinSpy = vi.spyOn(mlsService, 'joinByExternalCommit').mockRejectedValue(staleMessage);

      const join = subconversationService.joinConferenceSubconversation(parentConversationId, 'parentGroupId');
      const rejection = expect(join).rejects.toBe(staleMessage);
      await waitForAsyncWork(() => {
        return joinSpy.mock.calls.length === 2;
      });
      clock.advanceByMilliseconds(1000);
      await waitForAsyncWork(() => {
        return joinSpy.mock.calls.length === 3;
      });
      clock.advanceByMilliseconds(2000);
      await rejection;

      expect(mlsService.joinByExternalCommit).toHaveBeenCalledTimes(4);
    });

    it('cancels a pending join when the conference is left during backoff', async () => {
      const [subconversationService, {apiClient, mlsService, clock}] = await buildSubconversationService();
      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const staleMessage = new BackendError('', BackendErrorLabel.MLS_STALE_MESSAGE, StatusCode.CONFLICT);
      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValue(
        getSubconversationResponse({
          epoch: 1,
          epochTimestamp: clock.currentDate.toISOString(),
          parentConversationId,
          groupId: 'subconversationGroupId',
        }),
      );
      const joinSpy = vi.spyOn(mlsService, 'joinByExternalCommit').mockRejectedValue(staleMessage);

      const subscription = subconversationService.subscribeToEpochUpdates(
        parentConversationId,
        'parentGroupId',
        vi.fn(),
        vi.fn(),
      );
      const rejection = expect(subscription).rejects.toMatchObject({name: 'AbortError'});
      await waitForAsyncWork(() => {
        return joinSpy.mock.calls.length === 2;
      });
      await subconversationService.leaveConferenceSubconversation(parentConversationId);
      await rejection;
      clock.advanceByMilliseconds(5000);

      expect(joinSpy).toHaveBeenCalledTimes(2);
      expect(mlsService.on).not.toHaveBeenCalled();
    });

    it('returns fresh epoch number after joining the group', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentGroupId = 'parentGroupId';
      const subconversationGroupId = 'subconversationGroupId';

      const subconversationResponse = getSubconversationResponse({
        epoch: 0,
        epochTimestamp: '',
        parentConversationId,
        groupId: subconversationGroupId,
        subconversationId: SUBCONVERSATION_ID.CONFERENCE,
      });

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(subconversationResponse);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(false);

      const updatedEpoch = 1n;
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValueOnce(updatedEpoch);

      const response = await subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);

      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
      expect(mlsService.registerConversation).toHaveBeenCalledWith(subconversationGroupId, [], {parentGroupId});
      expect(response).toEqual({epoch: Number(updatedEpoch), groupId: subconversationGroupId});
    });
  });

  describe('leaveConferenceSubconversation', () => {
    it('does nothing if subconversation id is not found in the store', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};

      await subconversationService.leaveConferenceSubconversation(parentConversationId);

      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
    });

    it('removes subconversation id from the store if conversations was known but not established locally', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const subconversationGroupId = 'subconversationGroupId';

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(false);

      await subconversationService.leaveConferenceSubconversation(parentConversationId);
      const groupId = await subconversationService.getSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
      );

      expect(groupId).toEqual(undefined);
      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
    });

    it('deletes self client from conference subconversation', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const subconversationGroupId = 'subconversationGroupId';

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      vi.spyOn(apiClient.api.conversation, 'deleteSubconversationSelf');
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(true);

      await subconversationService.leaveConferenceSubconversation(parentConversationId);
      const groupId = await subconversationService.getSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
      );

      expect(groupId).toEqual(undefined);
      expect(apiClient.api.conversation.deleteSubconversationSelf).toHaveBeenCalledWith(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
      );
      expect(mlsService.wipeConversation).toHaveBeenCalledWith(subconversationGroupId);
    });
  });

  describe('getSubconversationEpochInfo', () => {
    it('returns null if subconversation id is not known by a client', async () => {
      const [subconversationService] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentConversationGroupId = 'parentConversationGroupId';

      const response = await subconversationService.getSubconversationEpochInfo(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(response).toEqual(null);
    });

    it('returns null if MLS group for subconversation does not exist locally', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentConversationGroupId = 'parentConversationGroupId';

      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(false);

      const response = await subconversationService.getSubconversationEpochInfo(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(response).toEqual(null);
    });

    it.each([true, false])('returns epoch info and advances epoch number', async (isFederated: boolean) => {
      const [subconversationService, {mlsService}] = await buildSubconversationService(isFederated);

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentConversationGroupId = 'parentConversationGroupId';
      const subconversationGroupId = 'subconversationGroupId';

      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(true);

      const mockedEpoch = 2n;
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValueOnce(mockedEpoch);

      const mockedSecretKey = 'mockedSecretKey';
      vi.spyOn(mlsService, 'exportSecretKey').mockResolvedValueOnce(mockedSecretKey);

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      const subconversationMemberIds: {
        userId: string;
        clientId: string;
        domain: string;
      }[] = [{userId: 'userId1', clientId: 'clientId1', domain: 'domain'}];

      const parentConversationMemberIds: {
        userId: string;
        clientId: string;
        domain: string;
      }[] = [
        {userId: 'userId1', clientId: 'clientId1', domain: 'domain'},
        {userId: 'userId2', clientId: 'clientId2', domain: 'domain'},
      ];

      vi.spyOn(mlsService, 'getClientIds').mockImplementation(async groupId => {
        if (groupId === parentConversationGroupId) {
          return parentConversationMemberIds;
        }

        return subconversationMemberIds;
      });

      const response = await subconversationService.getSubconversationEpochInfo(
        parentConversationId,
        parentConversationGroupId,
        true,
      );

      const expected = {
        epoch: Number(mockedEpoch),
        keyLength: 32,
        members: [
          {clientid: 'clientId1', in_subconv: true, userid: isFederated ? 'userId1@domain' : 'userId1'},
          {clientid: 'clientId2', in_subconv: false, userid: isFederated ? 'userId2@domain' : 'userId2'},
        ],
        secretKey: mockedSecretKey,
      };

      expect(response).toEqual(expected);
      expect(mlsService.renewKeyMaterial).toHaveBeenCalledWith(subconversationGroupId);
    });
  });

  describe('getSubconversationEpochInfo with call guests', () => {
    const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
    const parentConversationGroupId = 'parentConversationGroupId';
    const subconversationGroupId = 'subconversationGroupId';
    const parentMembers = [
      {userId: 'alice', clientId: 'aliceClient', domain: 'domain'},
      {userId: 'bob', clientId: 'bobClient', domain: 'domain'},
    ];
    const subconversationMembers = [
      {userId: 'alice', clientId: 'aliceClient', domain: 'domain'},
      {userId: 'charlie', clientId: 'charlieClient', domain: 'domain'},
      {userId: 'mallory', clientId: 'malloryClient', domain: 'domain'},
    ];

    const prepare = async (): Promise<SubconversationServiceTestSetup> => {
      const setup = await buildSubconversationService();
      const [subconversationService, {mlsService}] = setup;
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValue(true);
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValue(3n);
      vi.spyOn(mlsService, 'exportSecretKey').mockResolvedValue('secret');
      vi.spyOn(mlsService, 'getClientIds').mockImplementation(async groupId => {
        return groupId === parentConversationGroupId ? parentMembers : subconversationMembers;
      });
      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );
      return setup;
    };

    it('adds the clients of invited call guests that joined the subconversation', async () => {
      const [subconversationService] = await prepare();
      subconversationService.setConferenceCallGuests(parentConversationId, [{id: 'charlie', domain: 'domain'}]);

      const response = await subconversationService.getSubconversationEpochInfo(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(response?.members).toEqual([
        {userid: 'alice', clientid: 'aliceClient', in_subconv: true},
        {userid: 'bob', clientid: 'bobClient', in_subconv: false},
        {userid: 'charlie', clientid: 'charlieClient', in_subconv: true},
      ]);
    });

    it('does not report subconversation members that are neither parent members nor call guests', async () => {
      const [subconversationService] = await prepare();

      const response = await subconversationService.getSubconversationEpochInfo(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(
        response?.members.map(({userid}) => {
          return userid;
        }),
      ).toEqual(['alice', 'bob']);
    });

    it('stops reporting a call guest once removed', async () => {
      const [subconversationService] = await prepare();
      subconversationService.setConferenceCallGuests(parentConversationId, [{id: 'charlie', domain: 'domain'}]);
      subconversationService.setConferenceCallGuests(parentConversationId, []);

      const response = await subconversationService.getSubconversationEpochInfo(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(
        response?.members.map(({userid}) => {
          return userid;
        }),
      ).toEqual(['alice', 'bob']);
    });

    it('lists only the subconversation members for a call guest without parent group', async () => {
      const [subconversationService, {mlsService}] = await prepare();

      const response = await subconversationService.getSubconversationEpochInfo(parentConversationId, undefined);

      expect(response?.members).toEqual([
        {userid: 'alice', clientid: 'aliceClient', in_subconv: true},
        {userid: 'charlie', clientid: 'charlieClient', in_subconv: true},
        {userid: 'mallory', clientid: 'malloryClient', in_subconv: true},
      ]);
      expect(mlsService.getClientIds).not.toHaveBeenCalledWith(parentConversationGroupId);
    });

    it('removes the clients of users that are neither parent members nor call guests', async () => {
      const [subconversationService, {mlsService}] = await prepare();
      const removeClients = vi.spyOn(mlsService, 'removeClientsFromConversation').mockResolvedValue(undefined);
      subconversationService.setConferenceCallGuests(parentConversationId, [{id: 'charlie', domain: 'domain'}]);

      await subconversationService.removeStrangersFromConferenceSubconversation(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(removeClients).toHaveBeenCalledWith(subconversationGroupId, ['mallory:malloryClient@domain']);
    });

    it('removes former call guests but never the members of the parent conversation', async () => {
      const [subconversationService, {mlsService}] = await prepare();
      const removeClients = vi.spyOn(mlsService, 'removeClientsFromConversation').mockResolvedValue(undefined);

      await subconversationService.removeStrangersFromConferenceSubconversation(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(removeClients).toHaveBeenCalledWith(subconversationGroupId, [
        'charlie:charlieClient@domain',
        'mallory:malloryClient@domain',
      ]);
    });

    it('removes nothing when every client of the subconversation is allowed', async () => {
      const [subconversationService, {mlsService}] = await prepare();
      const removeClients = vi.spyOn(mlsService, 'removeClientsFromConversation').mockResolvedValue(undefined);
      subconversationService.setConferenceCallGuests(parentConversationId, [
        {id: 'charlie', domain: 'domain'},
        {id: 'mallory', domain: 'domain'},
      ]);

      await subconversationService.removeStrangersFromConferenceSubconversation(
        parentConversationId,
        parentConversationGroupId,
      );

      expect(removeClients).not.toHaveBeenCalled();
    });
  });

  describe('joinConferenceSubconversation as call guest', () => {
    const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
    const subconversationGroupId = 'subconversationGroupId';

    it('joins an established subconversation by external commit and stores its group', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();
      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(
        getSubconversationResponse({
          epoch: 2,
          epochTimestamp: new Date(0).toISOString(),
          parentConversationId,
          groupId: subconversationGroupId,
        }),
      );
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValueOnce(3n);

      const result = await subconversationService.joinConferenceSubconversation(parentConversationId, undefined);

      expect(result).toEqual({groupId: subconversationGroupId, epoch: 3});
      expect(mlsService.joinByExternalCommit).toHaveBeenCalled();
      expect(mlsService.registerConversation).not.toHaveBeenCalled();
      expect(
        await subconversationService.getSubconversationGroupId(parentConversationId, SUBCONVERSATION_ID.CONFERENCE),
      ).toBe(subconversationGroupId);
    });

    it('refuses to create the subconversation when there is no ongoing call', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();
      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValue(
        getSubconversationResponse({
          epoch: 0,
          epochTimestamp: '',
          parentConversationId,
          groupId: subconversationGroupId,
        }),
      );

      await expect(
        subconversationService.joinConferenceSubconversation(parentConversationId, undefined),
      ).rejects.toThrow();
      expect(mlsService.registerConversation).not.toHaveBeenCalled();
      expect(mlsService.joinByExternalCommit).not.toHaveBeenCalled();
    });
  });

  describe('removeUsersFromConferenceSubconversation', () => {
    const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
    const subconversationGroupId = 'subconversationGroupId';

    it('removes all the clients of the given users only', async () => {
      const [subconversationService, {apiClient, mlsService}] = await buildSubconversationService();
      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(
        getSubconversationResponse({
          epoch: 2,
          epochTimestamp: new Date(0).toISOString(),
          parentConversationId,
          groupId: subconversationGroupId,
        }),
      );
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValueOnce(3n);
      await subconversationService.joinConferenceSubconversation(parentConversationId, undefined);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValueOnce(true);
      vi.spyOn(mlsService, 'getClientIds').mockResolvedValueOnce([
        {userId: 'guest', clientId: 'guest-client-1', domain: 'domain'},
        {userId: 'guest', clientId: 'guest-client-2', domain: 'domain'},
        {userId: 'member', clientId: 'member-client', domain: 'domain'},
      ]);

      await subconversationService.removeUsersFromConferenceSubconversation(parentConversationId, [
        {id: 'guest', domain: 'domain'},
      ]);

      expect(mlsService.removeClientsFromConversation).toHaveBeenCalledWith(subconversationGroupId, [
        'guest:guest-client-1@domain',
        'guest:guest-client-2@domain',
      ]);
    });

    it('does nothing when the subconversation is not joined', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      await subconversationService.removeUsersFromConferenceSubconversation(parentConversationId, [
        {id: 'guest', domain: 'domain'},
      ]);

      expect(mlsService.removeClientsFromConversation).not.toHaveBeenCalled();
    });
  });

  describe('subscribeToEpochUpdates', () => {
    it('should subscribe to newEpoch event', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const parentConversationGroupId = 'parentConversationGroupId';

      const subconversationGroupId = 'subconversationGroupId';
      const mockedInitialEpoch = 1n;

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      const mockedEpochInfo = {epoch: Number(mockedInitialEpoch), keyLength: 32, members: [], secretKey: ''};
      vi.spyOn(subconversationService, 'getSubconversationEpochInfo').mockResolvedValueOnce(mockedEpochInfo);
      vi.spyOn(subconversationService, 'joinConferenceSubconversation').mockResolvedValue({
        epoch: Number(mockedInitialEpoch),
        groupId: subconversationGroupId,
      });
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValue(mockedInitialEpoch);

      const findConversationByGroupId = (groupId: string): QualifiedId | undefined => {
        if (groupId === parentConversationGroupId) {
          return parentConversationId;
        }

        return undefined;
      };

      const onEpochUpdateCallback = vi.fn();

      const unsubscribe = await subconversationService.subscribeToEpochUpdates(
        parentConversationId,
        parentConversationGroupId,
        findConversationByGroupId,
        onEpochUpdateCallback,
      );

      expect(mlsService.getEpoch).toHaveBeenCalledWith(subconversationGroupId);
      expect(mlsService.on).toHaveBeenCalledWith(MLSServiceEvents.NEW_EPOCH, expect.any(Function));
      expect(subconversationService.getSubconversationEpochInfo).toHaveBeenCalledWith(
        parentConversationId,
        parentConversationGroupId,
      );
      expect(onEpochUpdateCallback).toHaveBeenCalledWith(mockedEpochInfo);

      unsubscribe();
      expect(mlsService.off).toHaveBeenCalledWith(MLSServiceEvents.NEW_EPOCH, expect.any(Function));
    });
  });

  describe('removeClientFromConferenceSubconversation', () => {
    it('does nothing if subconversation group is not known', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};

      const user = {id: 'userId', domain: 'domain'};
      const clientId = 'clientId';
      const clientToRemove = {user, clientId};

      await subconversationService.removeClientFromConferenceSubconversation(parentConversationId, clientToRemove);

      expect(mlsService.removeClientsFromConversation).not.toHaveBeenCalled();
    });

    it('does nothing if subconversation group is not established', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const subconversationGroupId = 'subconversationGroupId';

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      vi.spyOn(mlsService, 'conversationExists').mockResolvedValue(false);

      const user = {id: 'userId', domain: 'domain'};
      const clientId = 'clientId';
      const clientToRemove = {user, clientId};

      await subconversationService.removeClientFromConferenceSubconversation(parentConversationId, clientToRemove);

      expect(mlsService.removeClientsFromConversation).not.toHaveBeenCalled();
    });

    it('does nothing if client is not a subconversation group member', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const subconversationGroupId = 'subconversationGroupId';

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      vi.spyOn(mlsService, 'conversationExists').mockResolvedValue(true);

      const subconversationMemberIds: {
        userId: string;
        clientId: string;
        domain: string;
      }[] = [
        {userId: 'userId1', clientId: 'clientId1', domain: 'domain'},
        {userId: 'userId2', clientId: 'clientId2', domain: 'domain2'},
      ];

      vi.spyOn(mlsService, 'getClientIds').mockResolvedValueOnce(subconversationMemberIds);

      const user = {id: 'userId3', domain: 'domain3'};
      const clientId = 'clientId3';
      const clientToRemove = {user, clientId};

      await subconversationService.removeClientFromConferenceSubconversation(parentConversationId, clientToRemove);

      expect(mlsService.removeClientsFromConversation).not.toHaveBeenCalled();
    });

    it('removes client from subconversation group', async () => {
      const [subconversationService, {mlsService}] = await buildSubconversationService();

      const parentConversationId = {id: 'parentConversationId', domain: 'domain'};
      const subconversationGroupId = 'subconversationGroupId';

      await subconversationService.saveSubconversationGroupId(
        parentConversationId,
        SUBCONVERSATION_ID.CONFERENCE,
        subconversationGroupId,
      );

      vi.spyOn(mlsService, 'conversationExists').mockResolvedValue(true);

      const user = {id: 'userId3', domain: 'domain3'};
      const clientId = 'clientId3';
      const clientToRemove = {user, clientId};

      const subconversationMemberIds: {
        userId: string;
        clientId: string;
        domain: string;
      }[] = [
        {userId: 'userId1', clientId: 'clientId1', domain: 'domain'},
        {userId: 'userId2', clientId: 'clientId2', domain: 'domain2'},
        {userId: clientToRemove.user.id, clientId: clientToRemove.clientId, domain: clientToRemove.user.domain},
      ];

      vi.spyOn(mlsService, 'getClientIds').mockResolvedValueOnce(subconversationMemberIds);

      await subconversationService.removeClientFromConferenceSubconversation(parentConversationId, clientToRemove);

      expect(mlsService.removeClientsFromConversation).toHaveBeenCalledWith(subconversationGroupId, [
        constructFullyQualifiedClientId(clientToRemove.user.id, clientToRemove.clientId, clientToRemove.user.domain),
      ]);
    });
  });
});
