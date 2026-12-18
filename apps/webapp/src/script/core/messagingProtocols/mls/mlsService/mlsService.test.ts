/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {afterEach, assert, beforeEach, describe, expect, it, type Mocked, type MockInstance, vi} from 'vitest';

import {asyncNoop, noop} from 'noop-esm';

import {nodePlatform} from '../../../../apiClient/shims/node/platform';

import {ClientType} from '../../../../apiClient/client/clientType';
import {MLSPublicKeyAlgorithmKeys} from '../../../../apiClient/client/clientApi';
import {RegisteredClient} from '../../../../apiClient/client/registeredClient';
import {
  MLSGroupOutOfSyncError,
  MLSInvalidLeafNodeIndexError,
  MLSInvalidLeafNodeSignatureError,
  MLSStaleMessageError,
} from '../../../../apiClient/conversation/conversationError';
import {
  CONVERSATION_EVENT,
  ConversationMLSMessageAddEvent,
  ConversationMLSWelcomeEvent,
} from '../../../../apiClient/event/conversationEvent';
import {BackendError} from '../../../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../../../apiClient/http/backendErrorLabel';
import {StatusCodes as StatusCode} from 'http-status-codes';
import {TimeInMillis} from '../../../../commons/util/timeUtil';
import {Decoder} from '../../../../commons/base64/decoder';

import {randomUUID, UUID} from 'crypto';

import {APIClient} from '../../../../apiClient/apiClient';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../../../commons/util/testUtils';
import {
  CipherSuite as Ciphersuite,
  ClientId,
  CommitBundle,
  ConversationId,
  CoreCrypto,
  CoreCryptoError,
  CoreCryptoContext,
  Credential,
  CredentialRef,
  CredentialType,
  DecryptedMessage,
  DeviceStatus,
  ExternalSender,
  KeyPackage,
  KeyPackageRef,
  MlsTransportError,
  MlsError,
  MlsError_Tags,
  SignatureScheme,
  WireIdentity,
} from '@wireapp/core-crypto';

import {UPLOAD_COMMIT_BUNDLE_ABORT_REASONS, serializeAbortReason} from './coreCryptoMlsError';
import {InitClientOptions, MLSService, MLSServiceEvents} from './mlsService';
import {
  pauseProposalProcessing,
  resumeProposalProcessing,
} from '../eventHandler/events/messageAdd/incomingProposalsQueue/incomingProposalsQueue';

import {E2EIServiceInternal} from '../e2eIdentityService/e2eiServiceInternal';

import {MlsBufferedMessageRecoveryRequiredError} from '../recovery/mlsBufferedMessageRecoveryRequiredError';

import {
  type AddUsersFailure,
  AddUsersFailureReasons,
} from '../../../conversation/conversationService/conversationService.types';
import {CoreDatabase, deleteDB, openDB} from '../../../storage/coreDb';
import {RecurringTaskScheduler} from '../../../util/recurringTaskScheduler/recurringTaskScheduler';
import {TaskScheduler} from '../../../util/taskScheduler/taskScheduler';
type MLSServiceTestSetup = readonly [
  MLSService,
  {
    readonly apiClient: APIClient;
    readonly coreCrypto: Mocked<CoreCrypto>;
    readonly recurringTaskScheduler: RecurringTaskScheduler;
    readonly transactionContext: Mocked<CoreCryptoContext>;
    readonly coreDatabase: CoreDatabase;
  },
];

function createUserId(): {id: UUID; domain: string} {
  return {id: randomUUID(), domain: ''};
}

const defaultMLSInitConfig: InitClientOptions = {
  ciphersuites: [Ciphersuite.Mls128Dhkemx25519Aes128gcmSha256Ed25519],
  defaultCiphersuite: Ciphersuite.Mls128Dhkemx25519Aes128gcmSha256Ed25519,
};

const registeredClientPublicKey = new TextEncoder().encode('registered-client-key');
const registeredClientSignature = btoa('registered-client-key');

function createRegisteredMLSClient(clientId: string): RegisteredClient {
  return {
    id: clientId,
    mls_public_keys: {ed25519: registeredClientSignature},
  } as RegisteredClient;
}

// Needs to be divisible by 4 to be a valid base64 string
const mockGroupId = 'Z3JvdXAtdGVzdC0x';
const mockedMLSWelcomeEventData = '';

const apiClients: APIClient[] = [];
const openedCoreDatabases: CoreDatabase[] = [];

const mockWireIdentity: WireIdentity = {
  credentialType: CredentialType.Basic,
  status: DeviceStatus.Valid,
  thumbprint: 'mock-thumbprint',
};

const createCredentialRef = (credentialType: CredentialType, earliestValidity = 0n): CredentialRef => {
  return {
    cipherSuite: vi.fn(() => {
      return defaultMLSInitConfig.defaultCiphersuite;
    }),
    earliestValidity: vi.fn(() => {
      return earliestValidity;
    }),
    signatureScheme: vi.fn(() => {
      return SignatureScheme.Ed25519;
    }),
    type: vi.fn(() => {
      return credentialType;
    }),
  } as unknown as CredentialRef;
};

const useMigratedCredentialFixture = (coreCrypto: Mocked<CoreCrypto>, credentials: CredentialRef[]): void => {
  // CoreCrypto owns the legacy IndexedDB import. These fixtures pin the WebApp's behavior after that migration.
  coreCrypto.findCredentials.mockImplementation(async ({credentialType}) => {
    return credentials.filter(credential => {
      return credential.type() === credentialType;
    });
  });
};

const createKeyPackage = (bytes = new Uint8Array()): KeyPackage => {
  return {
    serialize: vi.fn(() => {
      return bytes;
    }),
  } as unknown as KeyPackage;
};

const createKeyPackageRef = ({
  cipherSuite = defaultMLSInitConfig.defaultCiphersuite,
  credentialType = CredentialType.Basic,
  isValid = true,
}: {
  cipherSuite?: Ciphersuite;
  credentialType?: CredentialType;
  isValid?: boolean;
} = {}): KeyPackageRef => {
  return {
    cipherSuite: vi.fn(() => {
      return cipherSuite;
    }),
    credentialType: vi.fn(() => {
      return credentialType;
    }),
    isValid: vi.fn(() => {
      return isValid;
    }),
  } as unknown as KeyPackageRef;
};

const createMLSService = async (): Promise<MLSServiceTestSetup> => {
  const apiClient = new APIClient({
    platform: nodePlatform,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
  });
  apiClients.push(apiClient);
  const basicCredentialRef = createCredentialRef(CredentialType.Basic);
  const transactionContext = {
    addCredential: vi.fn().mockResolvedValue(basicCredentialRef),
    addClientsToConversation: vi.fn().mockResolvedValue([]),
    mlsInit: vi.fn(),
    wipeConversation: vi.fn(),
    generateKeyPackage: vi.fn().mockResolvedValue(createKeyPackage()),
    getKeyPackages: vi.fn().mockResolvedValue([]),
    createConversation: vi.fn(),
    conversationExists: vi.fn(),
    processWelcomeMessage: vi.fn(),
    commitPendingProposals: vi.fn(),
    decryptMessage: vi.fn(),
    updateKeyingMaterial: vi.fn(),
  } as unknown as Mocked<CoreCryptoContext>;

  const mockCoreCrypto = {
    transaction: vi.fn(fn => {
      return fn(transactionContext);
    }),
    registerEpochObserver: vi.fn(),
    version: vi.fn(),
    conversationExists: vi.fn(),
    findCredentials: vi.fn(({credentialType}: {credentialType?: CredentialType}) => {
      return Promise.resolve(credentialType === CredentialType.X509 ? [] : [basicCredentialRef]);
    }),
    publicKey: vi.fn().mockResolvedValue(new Uint8Array()),
    conversationEpoch: vi.fn(),
  } as unknown as Mocked<CoreCrypto>;

  const mockedDb = await openDB('core-test-db');
  openedCoreDatabases.push(mockedDb);
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForCoreTest();
  const recurringTaskScheduler = new RecurringTaskScheduler(
    {
      delete: key => {
        return mockedDb.delete('recurringTasks', key);
      },
      get: async key => {
        return (await mockedDb.get('recurringTasks', key))?.firingDate;
      },
      set: async (key, timestamp) => {
        await mockedDb.put('recurringTasks', {key, firingDate: timestamp}, key);
      },
    },
    fireAndForgetInvoker,
  );

  const mlsService = new MLSService(apiClient, mockCoreCrypto, mockedDb, recurringTaskScheduler, fireAndForgetInvoker);

  mlsService['_config'] = {
    ...defaultMLSInitConfig,
    nbKeyPackages: 100,
    keyingMaterialUpdateThreshold: 1,
    signatureAlgorithm: MLSPublicKeyAlgorithmKeys.ED25519,
  };
  mlsService['clientInitialized'] = true;
  return [
    mlsService,
    {apiClient, coreCrypto: mockCoreCrypto, recurringTaskScheduler, transactionContext, coreDatabase: mockedDb},
  ] as const;
};

describe('MLSService', () => {
  afterEach(async () => {
    apiClients.forEach(client => {
      client.dispose();
    });
    apiClients.length = 0;

    const databasesToDelete = new Map<string, CoreDatabase>();
    openedCoreDatabases.forEach(database => {
      database.close();
      databasesToDelete.set(database.name, database);
    });
    openedCoreDatabases.length = 0;

    for (const database of databasesToDelete.values()) {
      await deleteDB(database);
    }
  });

  describe('MLS transport', () => {
    const welcomeBytes = new Uint8Array([3]);
    const commitBundle = {
      commit: new Uint8Array([1]),
      groupInfo: {payload: new Uint8Array([2])},
      welcome: {
        serialize: vi.fn(() => {
          return welcomeBytes;
        }),
      } as unknown as NonNullable<CommitBundle['welcome']>,
    } as CommitBundle;

    it('uploads a commit bundle and emits the distributed events', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      const response = {events: [], time: '2026-10-27T10:00:00.000Z'};
      const onDistributed = vi.fn();

      vi.spyOn(apiClient.api.conversation, 'postMlsCommitBundle').mockResolvedValueOnce(response);
      mlsService.on(MLSServiceEvents.MLS_EVENT_DISTRIBUTED, onDistributed);

      await expect(mlsService['mlsTransport'].sendCommitBundle(commitBundle)).resolves.toBeUndefined();

      expect(apiClient.api.conversation.postMlsCommitBundle).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]));
      expect(onDistributed).toHaveBeenCalledWith(response);
    });

    it('rejects a partially delivered commit bundle with the V11 transport error', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      vi.spyOn(apiClient.api.conversation, 'postMlsCommitBundle').mockResolvedValueOnce({
        events: [],
        failed_to_send: [{id: randomUUID(), domain: 'example.com'}],
        time: '2026-10-27T10:00:00.000Z',
      });

      await expect(mlsService['mlsTransport'].sendCommitBundle(commitBundle)).rejects.toMatchObject({
        inner: {
          reason: serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.OTHER}),
        },
      } satisfies Partial<MlsTransportError>);
    });

    it.each([
      [
        new MLSInvalidLeafNodeSignatureError('invalid signature'),
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.BROKEN_MLS_CONVERSATION}),
      ],
      [
        new MLSInvalidLeafNodeIndexError('invalid index'),
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.BROKEN_MLS_CONVERSATION}),
      ],
      [
        new BackendError('missing proposals', BackendErrorLabel.MLS_COMMIT_MISSING_REFERENCES, StatusCode.BAD_REQUEST),
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_COMMIT_MISSING_REFERENCES}),
      ],
      [
        new MLSStaleMessageError('stale message'),
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
      ],
      [
        new MLSGroupOutOfSyncError(StatusCode.CONFLICT, [{id: 'user-id', domain: 'example.com'}], 'out of sync'),
        serializeAbortReason({
          message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_GROUP_OUT_OF_SYNC,
          missing_users: [{id: 'user-id', domain: 'example.com'}],
        }),
      ],
    ])('maps backend rejection %s to a V11 transport rejection', async (backendError, reason) => {
      const [mlsService, {apiClient}] = await createMLSService();
      vi.spyOn(apiClient.api.conversation, 'postMlsCommitBundle').mockRejectedValueOnce(backendError);

      await expect(mlsService['mlsTransport'].sendCommitBundle(commitBundle)).rejects.toMatchObject({
        inner: {reason},
      } satisfies Partial<MlsTransportError>);
    });

    it('forwards opaque history secret data unchanged', async () => {
      const [mlsService] = await createMLSService();
      const data = new Uint8Array([4, 5, 6]);

      await expect(mlsService['mlsTransport'].prepareForTransport({clientId: {} as ClientId, data})).resolves.toBe(
        data,
      );
    });
  });

  describe('registerConversation', () => {
    let mlsService: MLSService;
    let apiClient: APIClient;

    beforeEach(async () => {
      const [mockedMLSService, {apiClient: mockApiClient}] = await createMLSService();
      mlsService = mockedMLSService;
      apiClient = mockApiClient;
      vi.spyOn(apiClient.api.client, 'getPublicKeys').mockResolvedValue({
        removal: {ed25519: 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc='},
      });

      vi.spyOn(apiClient.api.client, 'claimMLSKeyPackages').mockResolvedValue({key_packages: []});
      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockImplementation(asyncNoop);
      vi.spyOn(mlsService as any, 'cancelKeyMaterialRenewal').mockImplementation(vi.fn());
    });

    it('creates a new mls conversation and avoid adding the selfUser', async () => {
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';
      const selfUser = createUserId();
      const creator = {user: selfUser, client: 'client-1'};
      const users = [createUserId(), createUserId()];

      await mlsService.registerConversation(groupId, [...users, selfUser], {creator});

      expect(apiClient.api.client.claimMLSKeyPackages).toHaveBeenCalledTimes(3);
      expect(apiClient.api.client.claimMLSKeyPackages).toHaveBeenCalledWith(
        selfUser.id,
        selfUser.domain,
        '0x1',
        creator.client,
      );
      expect(mlsService.scheduleKeyMaterialRenewal).toHaveBeenCalledWith(groupId);
    });

    it('creates a new mls conversation without any creator', async () => {
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';

      await mlsService.registerConversation(groupId, [createUserId(), createUserId()]);

      expect(mlsService.scheduleKeyMaterialRenewal).toHaveBeenCalledWith(groupId);
    });

    it('returns a list of failure reasons if it was not possible to claim keys for intended users', async () => {
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';
      const selfUser = createUserId();
      const creator = {user: selfUser, client: 'client-1'};
      const users = [createUserId(), createUserId()];

      const failure: AddUsersFailure = {reason: AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG, users};

      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({
        keyPackages: [],
        failures: [failure],
      });

      const failures = await mlsService.registerConversation(groupId, [...users, selfUser], {creator});

      expect(failures).toEqual([failure]);
      expect(mlsService.scheduleKeyMaterialRenewal).toHaveBeenCalledWith(groupId);
    });

    it('establishes an empty group with one single transaction', async () => {
      const [mlsService, {apiClient, coreCrypto, transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const externalSender = {} as ExternalSender;

      vi.spyOn(apiClient.api.client, 'getPublicKeys').mockResolvedValue({
        removal: {ed25519: 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc='},
      });
      vi.spyOn(ExternalSender, 'parse').mockReturnValueOnce(externalSender);
      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({keyPackages: [], failures: []});
      vi.spyOn(mlsService, 'addUsersToExistingConversation').mockResolvedValueOnce(undefined);
      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockResolvedValueOnce(undefined);

      await mlsService.registerConversation(groupId, []);

      expect(coreCrypto.transaction).toHaveBeenCalledTimes(1);
      expect(transactionContext.createConversation).toHaveBeenCalledWith(
        expect.any(ConversationId),
        expect.anything(),
        externalSender,
      );
      expect(mlsService.addUsersToExistingConversation).not.toHaveBeenCalled();
    });

    it('fails to establish an empty group when the keying material commit is rejected', async () => {
      const [mlsService, {apiClient, transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const staleCommit = new Error('mls-stale-message');

      vi.spyOn(apiClient.api.client, 'getPublicKeys').mockResolvedValue({
        removal: {ed25519: 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc='},
      });
      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({keyPackages: [], failures: []});
      const scheduleRenewalSpy = vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockResolvedValue(undefined);

      // Losing the race against another client rejects our commit at the now stale epoch
      vi.spyOn(transactionContext, 'updateKeyingMaterial').mockRejectedValue(staleCommit);

      await expect(mlsService.registerConversation(groupId, [])).rejects.toThrow(staleCommit);

      // Reporting success here is what left the client behind the group's epoch with no way back
      expect(scheduleRenewalSpy).not.toHaveBeenCalled();
    });

    it('adds users to a group with one single transaction', async () => {
      const [mlsService, {apiClient, coreCrypto, transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFd=';
      const keyPackages = [new Uint8Array([1, 2, 3])];

      vi.spyOn(apiClient.api.client, 'getPublicKeys').mockResolvedValue({
        removal: {ed25519: 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc='},
      });
      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({keyPackages, failures: []});
      vi.spyOn(mlsService, 'addUsersToExistingConversation').mockResolvedValueOnce(undefined);
      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockResolvedValueOnce(undefined);

      await mlsService.registerConversation(groupId, []);

      expect(coreCrypto.transaction).toHaveBeenCalledTimes(1);
      expect(transactionContext.createConversation).toHaveBeenCalledTimes(1);
      expect(mlsService.addUsersToExistingConversation).toHaveBeenCalledWith(groupId, keyPackages, transactionContext);
    });
  });

  describe('migrated credential selection', () => {
    const removalKeys = {ed25519: 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc='};

    it('uses the newest credential when migration restored multiple basic credentials', async () => {
      const [mlsService, {coreCrypto, transactionContext}] = await createMLSService();
      const olderBasicCredential = createCredentialRef(CredentialType.Basic, 10n);
      const newestBasicCredential = createCredentialRef(CredentialType.Basic, 20n);
      useMigratedCredentialFixture(coreCrypto, [newestBasicCredential, olderBasicCredential]);

      await mlsService.registerEmptyConversation(mockGroupId, transactionContext, removalKeys);

      expect(transactionContext.createConversation).toHaveBeenCalledWith(
        expect.any(ConversationId),
        newestBasicCredential,
        expect.any(ExternalSender),
      );
    });

    it('prefers the newest X509 credential when migration restored basic and X509 credentials', async () => {
      const [mlsService, {coreCrypto, transactionContext}] = await createMLSService();
      const newestBasicCredential = createCredentialRef(CredentialType.Basic, 30n);
      const olderX509Credential = createCredentialRef(CredentialType.X509, 10n);
      const newestX509Credential = createCredentialRef(CredentialType.X509, 20n);
      useMigratedCredentialFixture(coreCrypto, [newestBasicCredential, olderX509Credential, newestX509Credential]);

      await mlsService.registerEmptyConversation(mockGroupId, transactionContext, removalKeys);

      expect(transactionContext.createConversation).toHaveBeenCalledWith(
        expect.any(ConversationId),
        newestX509Credential,
        expect.any(ExternalSender),
      );
    });
  });

  it('does not query CoreCrypto conversations before the MLS client is initialized', async () => {
    const [mlsService, {coreCrypto}] = await createMLSService();
    mlsService['clientInitialized'] = false;

    await expect(mlsService.conversationExists(mockGroupId)).resolves.toBe(false);

    expect(coreCrypto.registerEpochObserver).not.toHaveBeenCalled();
    expect(coreCrypto.conversationExists).not.toHaveBeenCalled();
  });

  describe('getKeyPackagesPayload', () => {
    it('returns decoded key packages from successful claims for all users', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      const users = [createUserId(), createUserId()];

      vi.spyOn(apiClient.api.client, 'claimMLSKeyPackages').mockImplementation(async userId => {
        return {
          key_packages: [
            {client: 'client-1', domain: 'domain-1', key_package: 'AQID', key_package_ref: '', user: userId},
          ],
        };
      });

      const {failures, keyPackages} = await mlsService.getKeyPackagesPayload(users);

      expect(failures).toEqual([]);
      expect(keyPackages).toEqual([new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])]);
    });

    it('returns not-MLS-capable when a successful claim has no key packages', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      const user = createUserId();

      vi.spyOn(apiClient.api.client, 'claimMLSKeyPackages').mockResolvedValue({key_packages: []});

      const {failures, keyPackages} = await mlsService.getKeyPackagesPayload([user]);

      expect(failures).toEqual([{reason: AddUsersFailureReasons.NOT_MLS_CAPABLE, users: [user]}]);
      expect(keyPackages).toEqual([]);
    });

    it('returns a generic failure when a key-package claim is rejected for another reason', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      const user = createUserId();

      vi.spyOn(apiClient.api.client, 'claimMLSKeyPackages').mockRejectedValue(
        new BackendError('claim failed', BackendErrorLabel.CLIENT_ERROR, StatusCode.BAD_REQUEST),
      );

      const {failures} = await mlsService.getKeyPackagesPayload([user]);

      expect(failures).toEqual([{reason: AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED, users: [user]}]);
      expect(failures).not.toContainEqual(
        expect.objectContaining({reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS}),
      );
    });

    it('groups multiple rejected claims under the generic failure reason', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      const users = [createUserId(), createUserId()];

      vi.spyOn(apiClient.api.client, 'claimMLSKeyPackages').mockRejectedValue(new Error('claim failed'));

      const {failures, keyPackages} = await mlsService.getKeyPackagesPayload(users);

      expect(failures).toEqual([{reason: AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED, users}]);
      expect(keyPackages).toEqual([]);
    });

    it('processes successful claims when another user claim rejects', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      const failedUser = createUserId();
      const successfulUser = createUserId();

      vi.spyOn(apiClient.api.client, 'claimMLSKeyPackages')
        .mockRejectedValueOnce(new Error('claim failed'))
        .mockResolvedValueOnce({
          key_packages: [
            {
              client: 'client-1',
              domain: successfulUser.domain,
              key_package: 'AQID',
              key_package_ref: '',
              user: successfulUser.id,
            },
          ],
        });

      const {failures, keyPackages} = await mlsService.getKeyPackagesPayload([failedUser, successfulUser]);

      expect(failures).toEqual([{reason: AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED, users: [failedUser]}]);
      expect(keyPackages).toEqual([new Uint8Array([1, 2, 3])]);
    });
  });

  describe('isConversationEstablished', () => {
    it('returns false if conversation does not exist locally', async () => {
      const [mlsService, {coreCrypto}] = await createMLSService();

      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';

      vi.spyOn(coreCrypto, 'conversationExists').mockResolvedValueOnce(false);

      const isEstablshed = await mlsService.isConversationEstablished(groupId);

      expect(isEstablshed).toBe(false);
    });

    it('returns false if epoch number is 0', async () => {
      const [mlsService, {coreCrypto}] = await createMLSService();

      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';

      vi.spyOn(coreCrypto, 'conversationExists').mockResolvedValueOnce(true);
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValueOnce(0n);

      const isEstablshed = await mlsService.isConversationEstablished(groupId);

      expect(isEstablshed).toBe(false);
    });

    it.each([1n, 2n, 100n])('returns false if epoch number is 1 or more', async epoch => {
      const [mlsService, {coreCrypto}] = await createMLSService();

      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';

      vi.spyOn(coreCrypto, 'conversationExists').mockResolvedValueOnce(true);
      vi.spyOn(mlsService, 'getEpoch').mockResolvedValueOnce(epoch);

      const isEstablshed = await mlsService.isConversationEstablished(groupId);

      expect(isEstablshed).toBe(true);
    });
  });

  describe('isInitializedMLSClient', () => {
    it.each([
      [Ciphersuite.Mls128Dhkemx25519Aes128gcmSha256Ed25519, MLSPublicKeyAlgorithmKeys.ED25519],
      [Ciphersuite.Mls128Dhkemp256Aes128gcmSha256P256, MLSPublicKeyAlgorithmKeys.ECDSA_SECP256R1_SHA256],
      [Ciphersuite.Mls128Dhkemx25519Chacha20poly1305Sha256Ed25519, MLSPublicKeyAlgorithmKeys.ED25519],
      [Ciphersuite.Mls256Dhkemx448Aes256gcmSha512Ed448, MLSPublicKeyAlgorithmKeys.ED448],
      [Ciphersuite.Mls256Dhkemp521Aes256gcmSha512P521, MLSPublicKeyAlgorithmKeys.ECDSA_SECP521R1_SHA512],
      [Ciphersuite.Mls256Dhkemx448Chacha20poly1305Sha512Ed448, MLSPublicKeyAlgorithmKeys.ED448],
      [Ciphersuite.Mls256Dhkemp384Aes256gcmSha384P384, MLSPublicKeyAlgorithmKeys.ECDSA_SECP384R1_SHA384],
    ])('always return false for empty mls_public_keys (%d)', async (ciphersuite, signatureAlgorithm) => {
      const [mlsService] = await createMLSService();

      const mockClient = {mls_public_keys: {}} as unknown as RegisteredClient;

      mlsService['_config'] = {
        ...defaultMLSInitConfig,
        defaultCiphersuite: ciphersuite,
        nbKeyPackages: 100,
        keyingMaterialUpdateThreshold: 1,
        signatureAlgorithm,
      };

      const isInitialized = mlsService.isInitializedMLSClient(mockClient);

      expect(isInitialized).toBe(false);
    });

    it.each([
      [Ciphersuite.Mls128Dhkemx25519Aes128gcmSha256Ed25519, MLSPublicKeyAlgorithmKeys.ED25519],
      [Ciphersuite.Mls128Dhkemp256Aes128gcmSha256P256, MLSPublicKeyAlgorithmKeys.ECDSA_SECP256R1_SHA256],
      [Ciphersuite.Mls128Dhkemx25519Chacha20poly1305Sha256Ed25519, MLSPublicKeyAlgorithmKeys.ED25519],
      [Ciphersuite.Mls256Dhkemx448Aes256gcmSha512Ed448, MLSPublicKeyAlgorithmKeys.ED448],
      [Ciphersuite.Mls256Dhkemp521Aes256gcmSha512P521, MLSPublicKeyAlgorithmKeys.ECDSA_SECP521R1_SHA512],
      [Ciphersuite.Mls256Dhkemx448Chacha20poly1305Sha512Ed448, MLSPublicKeyAlgorithmKeys.ED448],
      [Ciphersuite.Mls256Dhkemp384Aes256gcmSha384P384, MLSPublicKeyAlgorithmKeys.ECDSA_SECP384R1_SHA384],
    ])(
      'returns true if there is a signature corresponding to the ciphersuite used (%d, %s)',
      async (ciphersuite, signatureAlgo) => {
        const [mlsService] = await createMLSService();

        const mockClient = {mls_public_keys: {[signatureAlgo]: 'signature'}} as unknown as RegisteredClient;

        mlsService['_config'] = {
          ...defaultMLSInitConfig,
          defaultCiphersuite: ciphersuite,
          nbKeyPackages: 100,
          keyingMaterialUpdateThreshold: 1,
          signatureAlgorithm: signatureAlgo,
        };

        const isInitialized = mlsService.isInitializedMLSClient(mockClient);

        expect(isInitialized).toBe(true);
      },
    );

    it.each([
      [Ciphersuite.Mls128Dhkemx25519Aes128gcmSha256Ed25519, 'p256', MLSPublicKeyAlgorithmKeys.ED25519],
      [Ciphersuite.Mls128Dhkemp256Aes128gcmSha256P256, 'ed25519', MLSPublicKeyAlgorithmKeys.ECDSA_SECP256R1_SHA256],
      [Ciphersuite.Mls128Dhkemx25519Chacha20poly1305Sha256Ed25519, 'p256', MLSPublicKeyAlgorithmKeys.ED25519],
      [Ciphersuite.Mls256Dhkemx448Aes256gcmSha512Ed448, 'p384', MLSPublicKeyAlgorithmKeys.ED448],
      [Ciphersuite.Mls256Dhkemp521Aes256gcmSha512P521, 'ed448', MLSPublicKeyAlgorithmKeys.ECDSA_SECP521R1_SHA512],
      [Ciphersuite.Mls256Dhkemx448Chacha20poly1305Sha512Ed448, 'p256', MLSPublicKeyAlgorithmKeys.ED448],
      [Ciphersuite.Mls256Dhkemp384Aes256gcmSha384P384, 'p256', MLSPublicKeyAlgorithmKeys.ECDSA_SECP384R1_SHA384],
    ])(
      'returns false if there is a signature not corresponding to the ciphersuite used (%d, %s)',
      async (ciphersuite, signatureAlgo, expectedSignatureAlgorithm) => {
        const [mlsService] = await createMLSService();

        const mockClient = {mls_public_keys: {[signatureAlgo]: 'signature'}} as unknown as RegisteredClient;

        mlsService['_config'] = {
          ...defaultMLSInitConfig,
          defaultCiphersuite: ciphersuite,
          nbKeyPackages: 100,
          keyingMaterialUpdateThreshold: 1,
          signatureAlgorithm: expectedSignatureAlgorithm,
        };

        const isInitialized = mlsService.isInitializedMLSClient(mockClient);

        expect(isInitialized).toBe(false);
      },
    );
  });

  describe('initClient', () => {
    const validClientId = '0000000000000001';
    const expectedMlsTransport = expect.objectContaining({
      prepareForTransport: expect.any(Function),
      sendCommitBundle: expect.any(Function),
    });

    it('registers a basic credential when the database does not contain one', async () => {
      const [mlsService, {apiClient, coreCrypto, transactionContext}] = await createMLSService();
      const basicCredential = {} as Credential;
      const basicCredentialRef = createCredentialRef(CredentialType.Basic);
      let credentialAdded = false;

      vi.spyOn(Credential, 'basic').mockReturnValue(basicCredential);
      vi.spyOn(coreCrypto, 'findCredentials').mockImplementation(async ({credentialType}) => {
        if (credentialType === CredentialType.X509) {
          return [];
        }
        return credentialAdded ? [basicCredentialRef] : [];
      });
      transactionContext.addCredential.mockImplementation(async () => {
        credentialAdded = true;
        return basicCredentialRef;
      });
      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValue(registeredClientPublicKey);
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(100);

      await mlsService.initClient(
        {...createUserId(), domain: 'local.zinfra.io'},
        createRegisteredMLSClient(validClientId),
        defaultMLSInitConfig,
      );

      expect(Credential.basic).toHaveBeenCalledWith(defaultMLSInitConfig.defaultCiphersuite, expect.any(ClientId));
      expect(transactionContext.addCredential).toHaveBeenCalledWith(basicCredential);
    });

    it('uses the default config if config is not provided by the consumer', async () => {
      const [mlsService, {apiClient, coreCrypto, transactionContext}] = await createMLSService();

      const mockUserId = {...createUserId(), domain: 'local.zinfra.io'};
      const mockClientId = validClientId;
      const mockClient = {
        mls_public_keys: {ed25519: 'previous-signature'},
        id: mockClientId,
      } as unknown as RegisteredClient;

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      const mockedClientPublicKey = registeredClientPublicKey;

      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValueOnce(mockedClientPublicKey);
      vi.spyOn(apiClient.api.client, 'putClient').mockResolvedValueOnce(undefined);
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(mlsService.config.nbKeyPackages);

      const config = {...defaultMLSInitConfig};

      await mlsService.initClient(mockUserId, mockClient, config);

      expect(transactionContext.mlsInit).toHaveBeenCalledWith(expect.any(ClientId), expectedMlsTransport);
      expect(coreCrypto.registerEpochObserver).toHaveBeenCalledTimes(1);
      expect(transactionContext.mlsInit.mock.invocationCallOrder[0]).toBeLessThan(
        coreCrypto.registerEpochObserver.mock.invocationCallOrder[0],
      );

      expect(mlsService.config.nbKeyPackages).toEqual(100);
    });

    it('uses the config provided by the consumer', async () => {
      const [mlsService, {apiClient, coreCrypto, transactionContext}] = await createMLSService();

      const mockUserId = {...createUserId(), domain: 'local.zinfra.io'};
      const mockClientId = validClientId;
      const mockClient = {
        mls_public_keys: {ed25519: 'previous-signature'},
        id: mockClientId,
      } as unknown as RegisteredClient;

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      const mockedClientPublicKey = registeredClientPublicKey;

      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValueOnce(mockedClientPublicKey);
      vi.spyOn(apiClient.api.client, 'putClient').mockResolvedValueOnce(undefined);
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(mlsService.config.nbKeyPackages);

      const config = {...defaultMLSInitConfig, nbKeyPackages: 40, keyingMaterialUpdateThreshold: TimeInMillis.DAY};

      await mlsService.initClient(mockUserId, mockClient, config);

      expect(transactionContext.mlsInit).toHaveBeenCalledWith(expect.any(ClientId), expectedMlsTransport);

      expect(mlsService.config).toEqual({...config, signatureAlgorithm: MLSPublicKeyAlgorithmKeys.ED25519});
    });

    it('uses the default config value when provided with undefined by the consumer', async () => {
      const [mlsService, {apiClient, transactionContext, coreCrypto}] = await createMLSService();

      const mockUserId = {...createUserId(), domain: 'local.zinfra.io'};
      const mockClientId = validClientId;
      const mockClient = {
        mls_public_keys: {ed25519: 'previous-signature'},
        id: mockClientId,
      } as unknown as RegisteredClient;

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      const mockedClientPublicKey = registeredClientPublicKey;

      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValueOnce(mockedClientPublicKey);
      vi.spyOn(apiClient.api.client, 'putClient').mockResolvedValueOnce(undefined);
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(mlsService.config.nbKeyPackages);

      const config = {
        ...defaultMLSInitConfig,
        nbKeyPackages: undefined,
        keyingMaterialUpdateThreshold: TimeInMillis.DAY,
      };

      await mlsService.initClient(mockUserId, mockClient, config);

      expect(transactionContext.mlsInit).toHaveBeenCalledWith(expect.any(ClientId), expectedMlsTransport);

      expect(mlsService.config).toEqual({
        ...config,
        nbKeyPackages: 100,
        signatureAlgorithm: MLSPublicKeyAlgorithmKeys.ED25519,
      });
    });

    it.each([100, 1000])(
      'uploads %s initial key packages after registering the public key without requiring recovery',
      async amount => {
        const [mlsService, {apiClient, transactionContext, coreCrypto, coreDatabase}] = await createMLSService();
        await coreDatabase.clear('mlsConversationRecovery');
        const onRecoveryRequired = vi.fn();
        mlsService.on(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED, onRecoveryRequired);

        const mockUserId = {...createUserId(), domain: 'local.zinfra.io'};
        const mockClientId = validClientId;
        const mockClient = {mls_public_keys: {}, id: mockClientId} as unknown as RegisteredClient;

        apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

        let publicKeyRegistered = false;
        vi.spyOn(apiClient.api.client, 'putClient').mockImplementationOnce(async () => {
          publicKeyRegistered = true;
        });
        const generateKeyPackagesSpy = vi.spyOn(mlsService, 'generateKeyPackages').mockImplementation(async size => {
          return Array.from({length: size}, () => {
            return new Uint8Array([1, 2, 3]);
          });
        });
        vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockImplementation(async () => {
          expect(publicKeyRegistered).toBe(true);
        });
        vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValue(0);
        vi.spyOn(coreCrypto, 'publicKey').mockResolvedValue(new Uint8Array());

        await mlsService.initClient(mockUserId, mockClient, {
          ...defaultMLSInitConfig,
          getNbKeyPackages: () => {
            return amount;
          },
        });

        expect(transactionContext.mlsInit).toHaveBeenCalled();
        expect(apiClient.api.client.putClient).toHaveBeenCalledWith(mockClientId, expect.anything());
        expect(generateKeyPackagesSpy).toHaveBeenCalledTimes(amount / 100);
        expect(generateKeyPackagesSpy).toHaveBeenCalledWith(100);
        expect(apiClient.api.client.uploadMLSKeyPackages).toHaveBeenCalledTimes(amount / 100);
        expect(apiClient.api.client.uploadMLSKeyPackages).toHaveBeenCalledWith(mockClientId, Array(100).fill('AQID'));
        expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(false);
        expect(onRecoveryRequired).not.toHaveBeenCalled();
      },
    );

    it('defers fresh client registration and key package upload when E2EI enrollment is required', async () => {
      const [mlsService, {apiClient, coreCrypto}] = await createMLSService();
      const mockClient = {mls_public_keys: {}, id: validClientId} as RegisteredClient;
      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValue(new Uint8Array());
      const putClient = vi.spyOn(apiClient.api.client, 'putClient');
      const uploadKeyPackages = vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages');

      await mlsService.initClient(createUserId(), mockClient, {...defaultMLSInitConfig, skipInitIdentity: true});

      expect(putClient).not.toHaveBeenCalled();
      expect(uploadKeyPackages).not.toHaveBeenCalled();
    });

    it('uploads key packages if there are not enough keys on backend', async () => {
      const [mlsService, {apiClient, transactionContext, coreCrypto}] = await createMLSService();

      const mockUserId = {...createUserId(), domain: 'local.zinfra.io'};
      const mockClientId = validClientId;

      const mockClient = createRegisteredMLSClient(mockClientId);

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);
      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValueOnce(registeredClientPublicKey);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValueOnce(undefined);

      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(
        mlsService['minRequiredKeyPackages'] - 1,
      );

      await mlsService.initClient(mockUserId, mockClient, defaultMLSInitConfig);

      expect(transactionContext.mlsInit).toHaveBeenCalled();
      expect(apiClient.api.client.uploadMLSKeyPackages).toHaveBeenCalledWith(mockClientId, expect.anything());
    });

    it('does not upload public key or key packages if both are already uploaded', async () => {
      const [mlsService, {apiClient, transactionContext, coreCrypto}] = await createMLSService();

      const mockUserId = {...createUserId(), domain: 'local.zinfra.io'};
      const mockClientId = validClientId;
      const mockClient = createRegisteredMLSClient(mockClientId);

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      vi.spyOn(apiClient.api.client, 'getClient').mockResolvedValueOnce(mockClient);

      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(mlsService.config.nbKeyPackages);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages');
      vi.spyOn(apiClient.api.client, 'putClient');

      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValueOnce(registeredClientPublicKey);

      await mlsService.initClient(mockUserId, mockClient, defaultMLSInitConfig);

      expect(transactionContext.mlsInit).toHaveBeenCalled();
      expect(apiClient.api.client.uploadMLSKeyPackages).not.toHaveBeenCalled();
      expect(apiClient.api.client.putClient).not.toHaveBeenCalled();
    });
  });

  describe('CoreCrypto key package APIs', () => {
    it('generates and serializes the requested number of key packages', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      transactionContext.generateKeyPackage
        .mockResolvedValueOnce(createKeyPackage(new Uint8Array([1])))
        .mockResolvedValueOnce(createKeyPackage(new Uint8Array([2])));

      await expect(mlsService.generateKeyPackages(2)).resolves.toEqual([new Uint8Array([1]), new Uint8Array([2])]);
      expect(transactionContext.generateKeyPackage).toHaveBeenCalledTimes(2);
      expect(transactionContext.generateKeyPackage).toHaveBeenCalledWith(expect.anything());
    });

    it('counts only valid key packages for the active credential type and cipher suite', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      transactionContext.getKeyPackages.mockResolvedValue([
        createKeyPackageRef(),
        createKeyPackageRef({isValid: false}),
        createKeyPackageRef({credentialType: CredentialType.X509}),
        createKeyPackageRef({cipherSuite: Ciphersuite.Mls128Dhkemp256Aes128gcmSha256P256}),
      ]);

      await expect(mlsService.countValidKeyPackages()).resolves.toBe(1);
    });
  });

  describe('migration key package allowance', () => {
    it.each([
      [true, 999, true],
      [false, 999, true],
      [false, 1000, false],
      [false, 1100, false],
      [true, 1000, false],
      [false, 499, true],
      [false, 500, true],
      [false, 501, true],
    ])('startup=%s, backend count=%s, uploads=%s', async (startup, count, uploads) => {
      const [mlsService, {apiClient, coreCrypto}] = await createMLSService();
      mlsService.config.getNbKeyPackages = () => {
        return 1000;
      };
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValue(count);
      const generateKeyPackagesSpy = vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValue([new Uint8Array()]);
      const upload = vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValue(undefined);

      if (startup) {
        vi.spyOn(coreCrypto, 'publicKey').mockResolvedValue(registeredClientPublicKey);
        await mlsService.initClient(createUserId(), createRegisteredMLSClient('0000000000000001'), {
          ...defaultMLSInitConfig,
          getNbKeyPackages: () => {
            return 1000;
          },
        });
      } else {
        await mlsService['verifyRemoteMLSKeyPackagesAmount']('client-1');
      }

      expect(upload).toHaveBeenCalledTimes(uploads ? Math.ceil((1000 - count) / 100) : 0);
      if (uploads) {
        const sizes = generateKeyPackagesSpy.mock.calls.map(([size]) => {
          return size;
        });
        expect(
          sizes.reduce((total, size) => {
            return total + size;
          }, 0),
        ).toBe(1000 - count);
        expect(
          sizes.every(size => {
            return size <= 100;
          }),
        ).toBe(true);
      }
    });

    async function setupBatchUpload(initialCount: number): Promise<{
      service: MLSService;
      setup: MLSServiceTestSetup[1];
      count: MockInstance<APIClient['api']['client']['getMLSKeyPackageCount']>;
      upload: MockInstance<APIClient['api']['client']['uploadMLSKeyPackages']>;
      replace: MockInstance<APIClient['api']['client']['replaceMLSKeyPackages']>;
      accept: (clientId: string, packages: string[]) => Promise<void>;
      claim: (amount: number) => void;
      getCount: () => number;
    }> {
      const [service, setup] = await createMLSService();
      service.config.getNbKeyPackages = () => {
        return 1000;
      };
      let backendCount = initialCount;
      const count = vi.spyOn(setup.apiClient.api.client, 'getMLSKeyPackageCount').mockImplementation(async () => {
        return backendCount;
      });
      vi.spyOn(service, 'generateKeyPackages').mockImplementation(async size => {
        return Array.from({length: size}, () => {
          return new Uint8Array([1]);
        });
      });
      const accept = async (_clientId: string, packages: string[]): Promise<void> => {
        backendCount += packages.length;
      };
      const upload = vi.spyOn(setup.apiClient.api.client, 'uploadMLSKeyPackages').mockImplementation(accept);
      const replace = vi
        .spyOn(setup.apiClient.api.client, 'replaceMLSKeyPackages')
        .mockImplementation(async (_clientId, packages) => {
          backendCount = packages.length;
        });
      return {
        service,
        setup,
        count,
        upload,
        replace,
        accept,
        claim: amount => {
          backendCount -= amount;
        },
        getCount: () => {
          return backendCount;
        },
      };
    }

    it.each([
      [0, Array(10).fill(100)],
      [400, Array(6).fill(100)],
      [755, [100, 100, 45]],
      [1000, []],
      [1100, []],
    ])('refills backend count %s with only the shortfall in batches', async (initialCount, expectedSizes) => {
      const {service, upload, getCount} = await setupBatchUpload(initialCount);
      await service.refreshKeyPackages('client-1');
      expect(
        upload.mock.calls.map(([, packages]) => {
          return packages.length;
        }),
      ).toEqual(expectedSizes);
      expect(getCount()).toBe(Math.max(1000, initialCount));
    });

    it.each([false, true])('resumes on startup after a failed batch (accepted=%s)', async accepted => {
      const {service, setup, upload, accept, getCount, count} = await setupBatchUpload(0);
      await setup.coreDatabase.clear('mlsConversationRecovery');
      let requests = 0;
      upload.mockImplementation(async (clientId, packages) => {
        requests++;
        if (requests === 5) {
          if (accepted) {
            await accept(clientId, packages);
          }
          return Promise.reject(new Error('Connection lost'));
        }
        await accept(clientId, packages);
      });
      await expect(service.refreshKeyPackages('0000000000000001')).rejects.toThrow('Connection lost');
      expect(getCount()).toBe(accepted ? 500 : 400);
      expect(upload).toHaveBeenCalledTimes(5);
      // Recovery must survive even if later batches fail after refilling an exhausted pool.
      expect(await service.isMLSConversationRecoveryRequired()).toBe(true);
      upload.mockImplementation(accept);
      upload.mockClear();
      vi.spyOn(setup.coreCrypto, 'publicKey').mockResolvedValue(registeredClientPublicKey);
      await service.initClient(createUserId(), createRegisteredMLSClient('0000000000000001'), {
        ...defaultMLSInitConfig,
        getNbKeyPackages: () => {
          return 1000;
        },
      });
      expect(count).toHaveBeenCalledTimes(2);
      expect(upload).toHaveBeenCalledTimes(accepted ? 5 : 6);
      expect(getCount()).toBe(1000);
    });

    it('serializes batches and checks the backend again for a concurrent trigger', async () => {
      const {service, upload, accept, count, getCount} = await setupBatchUpload(0);
      let releaseFirstBatch: () => void = noop;
      const firstBatchGate = new Promise<void>(resolve => {
        releaseFirstBatch = resolve;
      });
      let firstBatchStarted: () => void = noop;
      const started = new Promise<void>(resolve => {
        firstBatchStarted = resolve;
      });
      upload.mockImplementationOnce(async (clientId, packages) => {
        firstBatchStarted();
        await firstBatchGate;
        await accept(clientId, packages);
      });
      const firstCheck = service.refreshKeyPackages('client-1');
      await started;
      const overlappingCheck = service.refreshKeyPackages('client-1');
      expect(upload).toHaveBeenCalledTimes(1);
      releaseFirstBatch();
      await Promise.all([firstCheck, overlappingCheck]);
      expect(count).toHaveBeenCalledTimes(2);
      expect(upload).toHaveBeenCalledTimes(10);
      expect(getCount()).toBe(1000);
    });

    it('rechecks the backend when a Welcome consumes a package during a refill', async () => {
      const {service, setup, upload, accept, claim, count, getCount} = await setupBatchUpload(900);
      const started = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();
      upload.mockImplementationOnce(async (clientId, packages) => {
        started.resolve();
        await gate.promise;
        await accept(clientId, packages);
      });
      setup.transactionContext.processWelcomeMessage.mockResolvedValue(new ConversationId(new Uint8Array()));
      vi.spyOn(service, 'scheduleKeyMaterialRenewal').mockImplementation(asyncNoop);
      const refill = service.refreshKeyPackages('client-1');
      await started.promise;
      claim(1);
      const welcome = service.handleMLSWelcomeMessageEvent(
        {
          type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
          conversation: '',
          data: mockedMLSWelcomeEventData,
          from: '',
          time: '',
        },
        'client-1',
      );
      gate.resolve();
      await Promise.all([refill, welcome]);
      expect(getCount()).toBe(1000);
      expect(count).toHaveBeenCalledTimes(2);
      expect(
        upload.mock.calls.map(([, packages]) => {
          return packages.length;
        }),
      ).toEqual([100, 1]);
    });

    it('waits for a running refill before replacing the E2EI pool', async () => {
      const {service, upload, replace, accept, count, getCount} = await setupBatchUpload(900);
      const started = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();
      const enrollmentReady = Promise.withResolvers<void>();
      upload.mockImplementationOnce(async (clientId, packages) => {
        started.resolve();
        await gate.promise;
        await accept(clientId, packages);
      });
      vi.spyOn(E2EIServiceInternal.prototype, 'generateCertificate').mockResolvedValue({
        keyPackages: Array.from({length: 100}, () => {
          return new Uint8Array([1]);
        }),
      });
      vi.spyOn(service, 'isInitializedMLSClient').mockImplementation(() => {
        enrollmentReady.resolve();
        return true;
      });
      const refill = service.refreshKeyPackages('client-1');
      await started.promise;
      const enrollment = service.enrollE2EI(
        'https://example.com/discovery',
        {id: 'self', domain: 'example.com', displayName: 'Self', handle: 'self', teamId: 'team'},
        createRegisteredMLSClient('client-1'),
        100,
        86400,
        async () => {
          return [];
        },
      );
      await enrollmentReady.promise;
      const replacementsWhileUploading = replace.mock.calls.length;
      gate.resolve();
      await Promise.all([refill, enrollment]);
      expect(getCount()).toBe(1000);
      expect(replacementsWhileUploading).toBe(0);
      expect(replace).toHaveBeenCalledTimes(1);
      expect(count).toHaveBeenCalledTimes(2);
      expect(upload).toHaveBeenCalledTimes(10);
    });

    it('queues runtime checks behind an E2EI replacement already in progress', async () => {
      const {service, upload, replace, accept, count, getCount} = await setupBatchUpload(900);
      const started = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();
      const events: string[] = [];
      const replaceBackendPool = replace.getMockImplementation();
      assert(replaceBackendPool);
      replace.mockImplementationOnce(async (...args) => {
        events.push('replacement started');
        started.resolve();
        await gate.promise;
        await replaceBackendPool(...args);
        events.push('replacement finished');
      });
      upload.mockImplementation(async (clientId, packages) => {
        events.push('upload');
        await accept(clientId, packages);
      });
      vi.spyOn(E2EIServiceInternal.prototype, 'generateCertificate').mockResolvedValue({
        keyPackages: Array.from({length: 100}, () => {
          return new Uint8Array([1]);
        }),
      });
      const enrollment = service.enrollE2EI(
        'https://example.com/discovery',
        {id: 'self', domain: 'example.com', displayName: 'Self', handle: 'self', teamId: 'team'},
        createRegisteredMLSClient('client-1'),
        100,
        86400,
        async () => {
          return [];
        },
      );
      await started.promise;
      const firstCheck = service.refreshKeyPackages('client-1');
      const secondCheck = service.refreshKeyPackages('client-1');
      gate.resolve();
      await Promise.all([enrollment, firstCheck, secondCheck]);
      expect(events).toEqual(['replacement started', 'replacement finished', ...Array(9).fill('upload')]);
      expect(count).toHaveBeenCalledTimes(3);
      expect(getCount()).toBe(1000);
    });

    it('resumes through the scheduled backend sync after a failed upload', async () => {
      const {service, setup, upload, count, getCount} = await setupBatchUpload(0);
      const register = vi.spyOn(setup.recurringTaskScheduler, 'registerTask').mockResolvedValue(undefined);
      await service.schedulePeriodicKeyPackagesBackendSync('client-1');
      const scheduledSync = register.mock.calls[0][0];
      expect(scheduledSync.every).toBe(TimeInMillis.DAY);
      expect(scheduledSync.addTaskOnWindowFocusEvent).toBe(true);
      upload.mockRejectedValueOnce(new Error('Connection lost'));
      await expect(scheduledSync.task()).rejects.toThrow('Connection lost');
      await scheduledSync.task();
      expect(count).toHaveBeenCalledTimes(2);
      expect(upload).toHaveBeenCalledTimes(11);
      expect(getCount()).toBe(1000);
    });

    it('reports a failed operation while preserving the next queued check', async () => {
      const {service, upload, count, getCount} = await setupBatchUpload(0);
      let releaseBatch: () => void = noop;
      const gate = new Promise<void>(resolve => {
        releaseBatch = resolve;
      });
      let batchStarted: () => void = noop;
      const started = new Promise<void>(resolve => {
        batchStarted = resolve;
      });
      const failure = new Error('Connection lost');
      upload.mockImplementationOnce(async () => {
        batchStarted();
        await gate;
        return Promise.reject(failure);
      });
      const firstCheck = service.refreshKeyPackages('client-1');
      await started;
      const overlappingCheck = service.refreshKeyPackages('client-1');
      releaseBatch();
      await Promise.all([expect(firstCheck).rejects.toBe(failure), expect(overlappingCheck).resolves.toBeUndefined()]);
      expect(count).toHaveBeenCalledTimes(2);
      await service.refreshKeyPackages('client-1');
      expect(count).toHaveBeenCalledTimes(3);
      expect(getCount()).toBe(1000);
    });

    it('stops migration batches when the policy returns to the regular allowance', async () => {
      const {service, upload, accept, getCount} = await setupBatchUpload(100);
      upload.mockImplementationOnce(async (clientId, packages) => {
        await accept(clientId, packages);
        service.config.getNbKeyPackages = () => {
          return 100;
        };
      });
      await service.refreshKeyPackages('client-1');
      expect(upload).toHaveBeenCalledTimes(1);
      expect(getCount()).toBe(200);
    });

    it.each([0, 900])(
      'replaces an E2EI pool of %s packages and refills the migration shortfall',
      async initialCount => {
        const {service, upload, getCount, replace} = await setupBatchUpload(initialCount);
        vi.spyOn(E2EIServiceInternal.prototype, 'generateCertificate').mockImplementation(async function (
          this: E2EIServiceInternal,
        ) {
          const amount = this['keyPackagesAmount'];
          expect(amount).toBe(100);
          return {
            keyPackages: Array.from({length: amount}, () => {
              return new Uint8Array([1]);
            }),
          };
        });
        await service.enrollE2EI(
          'https://example.com/discovery',
          {id: 'self', domain: 'example.com', displayName: 'Self', handle: 'self', teamId: 'team'},
          createRegisteredMLSClient('client-1'),
          100,
          86400,
          async () => {
            return [];
          },
        );
        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace.mock.calls[0][1]).toHaveLength(100);
        expect(upload).toHaveBeenCalledTimes(9);
        expect(
          upload.mock.calls.every(([, packages]) => {
            return packages.length === 100;
          }),
        ).toBe(true);
        expect(getCount()).toBe(1000);
      },
    );

    it('rechecks the migration target if activation overlaps a regular refill', async () => {
      const {service, upload, accept, getCount, count} = await setupBatchUpload(49);
      service.config.getNbKeyPackages = () => {
        return 100;
      };
      let activateMigration: () => void = noop;
      const regularBatchStarted = new Promise<void>(resolve => {
        activateMigration = resolve;
      });
      let releaseBatch: () => void = noop;
      const gate = new Promise<void>(resolve => {
        releaseBatch = resolve;
      });
      upload.mockImplementationOnce(async (clientId, packages) => {
        activateMigration();
        await gate;
        await accept(clientId, packages);
      });
      const regularCheck = service.refreshKeyPackages('client-1');
      await regularBatchStarted;
      service.config.getNbKeyPackages = () => {
        return 1000;
      };
      const migrationCheck = service.refreshKeyPackages('client-1');
      releaseBatch();
      await Promise.all([regularCheck, migrationCheck]);
      expect(count).toHaveBeenCalledTimes(2);
      expect(getCount()).toBe(1000);
      expect(upload.mock.calls.at(-1)?.[1]).toHaveLength(51);
    });

    it('uses the latest allowance on subsequent checks', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      let allowance = 1000;
      mlsService.config.getNbKeyPackages = () => {
        return allowance;
      };
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(999).mockResolvedValue(49);
      const generateKeyPackagesSpy = vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValue([new Uint8Array()]);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValue(undefined);
      await mlsService.refreshKeyPackages('client-1');
      allowance = 100;
      await mlsService.refreshKeyPackages('client-1');
      expect(
        generateKeyPackagesSpy.mock.calls.map(call => {
          return call[0];
        }),
      ).toEqual([1, 100]);
    });

    it('checks enrolled E2EI clients at startup even when identity initialization is skipped', async () => {
      const [mlsService, {apiClient, coreCrypto}] = await createMLSService();
      vi.spyOn(coreCrypto, 'publicKey').mockResolvedValue(registeredClientPublicKey);
      vi.spyOn(coreCrypto, 'findCredentials').mockImplementation(async ({credentialType}) => {
        return credentialType === CredentialType.X509
          ? [createCredentialRef(CredentialType.X509)]
          : [createCredentialRef(CredentialType.Basic)];
      });
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValue(999);
      const generateKeyPackagesSpy = vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValue([new Uint8Array()]);
      const upload = vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValue(undefined);

      await mlsService.initClient(createUserId(), createRegisteredMLSClient('0000000000000001'), {
        ...defaultMLSInitConfig,
        getNbKeyPackages: () => {
          return 1000;
        },
        skipInitIdentity: true,
      });

      expect(upload).toHaveBeenCalledTimes(1);
      expect(generateKeyPackagesSpy).toHaveBeenCalledWith(1);
    });

    it('defers policy-change uploads until identity enrollment completes', async () => {
      const [mlsService, {apiClient}] = await createMLSService();
      mlsService['initialKeyPackageUploadDeferred'] = true;
      const count = vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount');
      await mlsService.refreshKeyPackages('client-1');
      expect(count).not.toHaveBeenCalled();
    });
  });

  describe('MLS conversation recovery after key-package exhaustion', () => {
    it('persists recovery after uploading when the backend count is zero', async () => {
      const [mlsService, {apiClient, coreDatabase}] = await createMLSService();
      await coreDatabase.clear('mlsConversationRecovery');
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(0);
      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockImplementationOnce(async () => {
        expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(false);
      });
      const emitSpy = vi.spyOn(mlsService, 'emit');

      await mlsService['verifyRemoteMLSKeyPackagesAmount']('client-1');

      expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(true);
      expect(emitSpy).toHaveBeenCalledWith(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
    });

    it('does not schedule recovery for a normal low-count refill', async () => {
      const [mlsService, {apiClient, coreDatabase}] = await createMLSService();
      await coreDatabase.clear('mlsConversationRecovery');
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(1);
      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValueOnce(undefined);
      const emitSpy = vi.spyOn(mlsService, 'emit');

      await mlsService['verifyRemoteMLSKeyPackagesAmount']('client-1');

      expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(false);
      expect(emitSpy).not.toHaveBeenCalledWith(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
    });

    it('does not persist recovery and does not emit when the zero-count refill fails', async () => {
      const [mlsService, {apiClient, coreDatabase}] = await createMLSService();
      await coreDatabase.clear('mlsConversationRecovery');
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(0);
      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockRejectedValueOnce(new Error('upload failed'));
      const emitSpy = vi.spyOn(mlsService, 'emit');

      await expect(mlsService['verifyRemoteMLSKeyPackagesAmount']('client-1')).rejects.toThrow('upload failed');

      expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(false);
      expect(emitSpy).not.toHaveBeenCalledWith(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
    });

    it('does not fail refill when recovery marker persistence fails', async () => {
      const [mlsService, {apiClient, coreDatabase}] = await createMLSService();
      await coreDatabase.clear('mlsConversationRecovery');
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(0);
      const generateKeyPackagesSpy = vi
        .spyOn(mlsService, 'generateKeyPackages')
        .mockResolvedValueOnce([new Uint8Array()]);
      coreDatabase.put = vi.fn().mockRejectedValueOnce(new Error('DB write failed')) as typeof coreDatabase.put;
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValueOnce(undefined);
      const emitSpy = vi.spyOn(mlsService, 'emit');

      await expect(mlsService['verifyRemoteMLSKeyPackagesAmount']('client-1')).resolves.toBeUndefined();

      expect(generateKeyPackagesSpy).toHaveBeenCalled();
      expect(apiClient.api.client.uploadMLSKeyPackages).toHaveBeenCalled();
      expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(false);
      expect(emitSpy).not.toHaveBeenCalledWith(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
    });

    it('resumes persisted recovery after restart when packages are already available', async () => {
      const [mlsService, {apiClient, coreDatabase}] = await createMLSService();
      await coreDatabase.put('mlsConversationRecovery', {required: true}, 'required');
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(mlsService.config.nbKeyPackages);
      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages');
      const emitSpy = vi.spyOn(mlsService, 'emit');

      expect(await mlsService.prepareMLSConversationRecovery('client-1')).toBe(true);

      expect(apiClient.api.client.uploadMLSKeyPackages).not.toHaveBeenCalled();
      expect(emitSpy).toHaveBeenCalledWith(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
    });

    it('clears recovery only when explicitly completed', async () => {
      const [mlsService, {coreDatabase}] = await createMLSService();
      await coreDatabase.put('mlsConversationRecovery', {required: true}, 'required');

      await mlsService.completeMLSConversationRecovery();

      expect(await mlsService.isMLSConversationRecoveryRequired()).toBe(false);
    });

    it('tracks pending conversation IDs during recovery', async () => {
      const [mlsService, {coreDatabase}] = await createMLSService();
      await coreDatabase.put('mlsConversationRecovery', {required: true}, 'required');

      const pendingIds = [
        {id: 'conv1', domain: 'domain.com'},
        {id: 'conv2', domain: 'domain.com'},
        {id: 'conv3', domain: 'domain.com'},
      ];
      await mlsService.updatePendingRecoveryConversationIds(pendingIds);

      expect(await mlsService.getPendingRecoveryConversationIds()).toEqual(pendingIds);
    });

    it('removes conversations from pending list as they are recovered', async () => {
      const [mlsService, {coreDatabase}] = await createMLSService();
      await coreDatabase.put('mlsConversationRecovery', {required: true}, 'required');
      const initialPendingIds = [
        {id: 'conv1', domain: 'domain.com'},
        {id: 'conv2', domain: 'domain.com'},
        {id: 'conv3', domain: 'domain.com'},
      ];
      await mlsService.updatePendingRecoveryConversationIds(initialPendingIds);

      const updatedPendingIds = initialPendingIds.filter(({id}) => {
        return id !== 'conv2';
      });
      await mlsService.updatePendingRecoveryConversationIds(updatedPendingIds);

      expect(await mlsService.getPendingRecoveryConversationIds()).toEqual([
        {id: 'conv1', domain: 'domain.com'},
        {id: 'conv3', domain: 'domain.com'},
      ]);
    });
  });

  describe('wipeConversation', () => {
    it('wipes a group and cancels its timers', async () => {
      const [mlsService, {recurringTaskScheduler, coreCrypto, transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';

      coreCrypto.conversationExists = vi.fn().mockResolvedValue(true);
      transactionContext.wipeConversation = vi.fn().mockResolvedValue(undefined);

      vi.spyOn(recurringTaskScheduler, 'cancelTask');
      vi.spyOn(TaskScheduler, 'cancelTask');

      await mlsService.wipeConversation(groupId);

      expect(recurringTaskScheduler.cancelTask).toHaveBeenCalledWith(expect.stringContaining(groupId));
      expect(TaskScheduler.cancelTask).toHaveBeenCalledWith(expect.stringContaining(groupId));
      expect(transactionContext.wipeConversation).toHaveBeenCalled();
    });

    it('does not try to wipe a group if it does not exist already', async () => {
      const [mlsService, {recurringTaskScheduler, transactionContext, coreCrypto}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';

      coreCrypto.conversationExists = vi.fn().mockResolvedValue(false);
      transactionContext.wipeConversation = vi.fn().mockResolvedValue(undefined);

      vi.spyOn(recurringTaskScheduler, 'cancelTask');
      vi.spyOn(TaskScheduler, 'cancelTask');

      await mlsService.wipeConversation(groupId);

      expect(recurringTaskScheduler.cancelTask).toHaveBeenCalledWith(expect.stringContaining(groupId));
      expect(TaskScheduler.cancelTask).toHaveBeenCalledWith(expect.stringContaining(groupId));
      expect(transactionContext.wipeConversation).not.toHaveBeenCalled();
    });
  });

  describe('pending proposals lifecycle', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('commits pending proposals once and clears the persisted task', async () => {
      const [mlsService, {coreCrypto, transactionContext, coreDatabase}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const firingDate = 1_798_000_000_000;

      await coreDatabase.put('pendingProposals', {groupId, firingDate}, groupId);
      coreCrypto.conversationExists.mockResolvedValue(true);

      await mlsService.commitPendingProposals(groupId);

      expect(coreCrypto.transaction).toHaveBeenCalledTimes(1);
      expect(transactionContext.commitPendingProposals).toHaveBeenCalledTimes(1);
      await expect(coreDatabase.get('pendingProposals', groupId)).resolves.toBeUndefined();
    });

    it('leaves replay to the recovery orchestrator after a rejected transaction', async () => {
      const [mlsService, {coreCrypto, transactionContext, coreDatabase}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const firingDate = 1_798_000_000_000;
      const rejection = CoreCryptoError.Mls.new({
        mlsError: MlsError.MessageRejected.new({
          reason: serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
        }),
      });

      await coreDatabase.put('pendingProposals', {groupId, firingDate}, groupId);
      coreCrypto.conversationExists.mockResolvedValue(true);
      transactionContext.commitPendingProposals.mockRejectedValue(rejection);

      await expect(mlsService.commitPendingProposals(groupId)).rejects.toBe(rejection);

      expect(coreCrypto.transaction).toHaveBeenCalledTimes(1);
      expect(transactionContext.commitPendingProposals).toHaveBeenCalledTimes(1);
      await expect(coreDatabase.get('pendingProposals', groupId)).resolves.toEqual({groupId, firingDate});
    });

    it('retries a failed immediate proposal commit only after processing incoming MLS state', async () => {
      const [mlsService, {coreCrypto, transactionContext, coreDatabase}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const firingDate = 1_798_000_000_000;
      const scheduledTasks: Array<() => Promise<void> | void> = [];
      const rejection = CoreCryptoError.Mls.new({
        mlsError: MlsError.MessageRejected.new({
          reason: serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
        }),
      });

      vi.spyOn(TaskScheduler, 'addTask').mockImplementation(({task}) => {
        scheduledTasks.push(task);
      });
      coreCrypto.conversationExists.mockResolvedValue(true);
      transactionContext.commitPendingProposals.mockRejectedValueOnce(rejection);

      await mlsService.handlePendingProposals({
        delayInMs: 0,
        eventTime: new Date(firingDate).toISOString(),
        groupId,
      });

      expect(scheduledTasks).toHaveLength(1);
      await scheduledTasks[0]?.();
      expect(transactionContext.commitPendingProposals).toHaveBeenCalledTimes(1);
      await expect(coreDatabase.get('pendingProposals', groupId)).resolves.toEqual({groupId, firingDate});

      transactionContext.decryptMessage.mockResolvedValue(
        DecryptedMessage.Commit.new({identity: mockWireIdentity, isActive: true}),
      );
      await mlsService.decryptMessage(new ConversationId(Decoder.fromBase64(groupId).asBytes), new Uint8Array(), {
        domain: 'example.com',
        id: randomUUID(),
      });

      expect(scheduledTasks).toHaveLength(2);
      expect(TaskScheduler.addTask).toHaveBeenLastCalledWith(expect.objectContaining({firingDate}));

      await scheduledTasks[1]?.();
      expect(transactionContext.commitPendingProposals).toHaveBeenCalledTimes(2);
      await expect(coreDatabase.get('pendingProposals', groupId)).resolves.toBeUndefined();
    });

    it('skips commit and clears pending task when local conversation is missing', async () => {
      const [mlsService, {coreCrypto, transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';

      coreCrypto.conversationExists = vi.fn().mockResolvedValue(false);

      vi.spyOn(TaskScheduler, 'cancelTask');

      await mlsService.commitPendingProposals(groupId);

      expect(coreCrypto.transaction).not.toHaveBeenCalled();
      expect(transactionContext.commitPendingProposals).not.toHaveBeenCalled();
      expect(TaskScheduler.cancelTask).toHaveBeenCalledWith(expect.stringContaining(groupId));
    });

    it('prunes stale pending proposal tasks on startup rehydration', async () => {
      const [mlsService, {coreCrypto, coreDatabase}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';

      await coreDatabase.put('pendingProposals', {groupId, firingDate: Date.now() - 1_000}, groupId);
      coreCrypto.conversationExists = vi.fn().mockResolvedValue(false);

      vi.spyOn(TaskScheduler, 'addTask');

      await mlsService.initialisePendingProposalsTasks();

      expect(TaskScheduler.addTask).not.toHaveBeenCalled();
      await expect(coreDatabase.get('pendingProposals', groupId)).resolves.toBeUndefined();
    });

    it('rehydrates pending proposal task when local conversation exists', async () => {
      const [mlsService, {coreCrypto, coreDatabase}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const firingDate = Date.now() + 5_000;

      await coreDatabase.put('pendingProposals', {groupId, firingDate}, groupId);
      coreCrypto.conversationExists = vi.fn().mockResolvedValue(true);

      vi.spyOn(TaskScheduler, 'addTask');

      try {
        await mlsService.initialisePendingProposalsTasks();

        expect(TaskScheduler.addTask).toHaveBeenCalledWith(
          expect.objectContaining({
            firingDate,
            key: expect.stringContaining(groupId),
          }),
        );
      } finally {
        TaskScheduler.cancelTask(`pending-proposals-${groupId}`);
      }
    });
  });

  describe('handleMLSMessageAddEvent', () => {
    it('decrypts a message', async () => {
      const [mlsService, {transactionContext, coreCrypto}] = await createMLSService();

      const mockGroupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';
      const mockedNewEpoch = 3n;

      const getGroupIdFromConversationId = (): Promise<string> => {
        return Promise.resolve(mockGroupId);
      };

      const mockedDecryptoedMessage = DecryptedMessage.Commit.new({identity: mockWireIdentity, isActive: false});

      vi.spyOn(transactionContext, 'decryptMessage').mockResolvedValueOnce(mockedDecryptoedMessage);
      vi.spyOn(coreCrypto, 'conversationEpoch').mockResolvedValueOnce(mockedNewEpoch);

      const mockedMLSWelcomeEvent: ConversationMLSMessageAddEvent = {
        type: CONVERSATION_EVENT.MLS_MESSAGE_ADD,
        senderClientId: '',
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: '',
      };

      await mlsService.handleMLSMessageAddEvent(mockedMLSWelcomeEvent, getGroupIdFromConversationId);
      expect(transactionContext.decryptMessage).toHaveBeenCalled();
    });

    it('handles pending propoals with a delay after decrypting a message', async () => {
      const [mlsService, {transactionContext, coreCrypto}] = await createMLSService();

      const mockGroupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';
      const mockedNewEpoch = 3n;
      const commitDelay = 1n;
      const eventTime = '2026-01-01T00:00:00.000Z';
      const proposalHandlingCompleted = Promise.withResolvers<void>();
      const pendingProposalOptions: Parameters<typeof mlsService.handlePendingProposals>[0][] = [];

      const getGroupIdFromConversationId = (): Promise<string> => {
        return Promise.resolve(mockGroupId);
      };

      const mockedDecryptoedMessage = DecryptedMessage.Proposal.new({
        delay: commitDelay,
        identity: mockWireIdentity,
      });

      vi.spyOn(transactionContext, 'decryptMessage').mockResolvedValueOnce(mockedDecryptoedMessage);
      vi.spyOn(coreCrypto, 'conversationEpoch').mockResolvedValueOnce(mockedNewEpoch);

      vi.spyOn(mlsService, 'commitPendingProposals');
      const handlePendingProposalsSpy = vi.spyOn(mlsService, 'handlePendingProposals').mockImplementation(options => {
        pendingProposalOptions.push(options);
        proposalHandlingCompleted.resolve();
        return Promise.resolve();
      });

      const mockedMLSWelcomeEvent: ConversationMLSMessageAddEvent = {
        type: CONVERSATION_EVENT.MLS_MESSAGE_ADD,
        senderClientId: '',
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: eventTime,
      };

      pauseProposalProcessing();
      resumeProposalProcessing();
      try {
        await mlsService.handleMLSMessageAddEvent(mockedMLSWelcomeEvent, getGroupIdFromConversationId);
        await proposalHandlingCompleted.promise;
      } finally {
        pauseProposalProcessing();
        handlePendingProposalsSpy.mockRestore();
      }

      expect(transactionContext.decryptMessage).toHaveBeenCalled();
      expect(pendingProposalOptions).toEqual([
        {
          groupId: mockGroupId,
          delayInMs: Number(commitDelay) * TimeInMillis.SECOND,
          eventTime,
        },
      ]);
    });

    it('Throws if decryption fails', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();

      const mockGroupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm3OQFc=';
      const getGroupIdFromConversationId = (): Promise<string> => {
        return Promise.resolve(mockGroupId);
      };
      const wrongEpochError = CoreCryptoError.Mls.new({mlsError: MlsError.WrongEpoch.new()});
      vi.spyOn(transactionContext, 'decryptMessage').mockRejectedValueOnce(wrongEpochError);

      const mockedMLSMessageAddEvent: ConversationMLSMessageAddEvent = {
        type: CONVERSATION_EVENT.MLS_MESSAGE_ADD,
        senderClientId: '',
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: '',
      };

      await expect(
        mlsService.handleMLSMessageAddEvent(mockedMLSMessageAddEvent, getGroupIdFromConversationId),
      ).rejects.toBe(wrongEpochError);

      expect(transactionContext.decryptMessage).toHaveBeenCalled();
    });
  });

  describe('decryptMessage buffered message recovery', () => {
    const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
    const conversationId = new ConversationId(Decoder.fromBase64(groupId).asBytes);
    const qualifiedConversationId = {domain: 'example.com', id: 'conversation-id'};
    const start = Date.parse('2026-01-01T12:00:00.000Z');
    const at = (offsetMs: number): string => {
      return new Date(start + offsetMs).toISOString();
    };
    const bufferedFutureMessageError = (): CoreCryptoError => {
      return CoreCryptoError.Mls.new({mlsError: MlsError.BufferedFutureMessage.new()});
    };
    const bufferedCommitError = (): CoreCryptoError => {
      return CoreCryptoError.Mls.new({mlsError: MlsError.BufferedCommit.new()});
    };

    it('ignores buffered messages while the buffered span is within the threshold', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      transactionContext.decryptMessage
        .mockRejectedValueOnce(bufferedFutureMessageError())
        .mockRejectedValueOnce(bufferedCommitError());

      await expect(
        mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, at(0)),
      ).resolves.toBeUndefined();
      await expect(
        mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, at(TimeInMillis.MINUTE)),
      ).resolves.toBeUndefined();
    });

    it('requires recovery once messages have been buffered for longer than the threshold', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      const lastError = bufferedCommitError();
      transactionContext.decryptMessage
        .mockRejectedValueOnce(bufferedFutureMessageError())
        .mockRejectedValueOnce(lastError);

      await mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, at(0));
      const result = mlsService.decryptMessage(
        conversationId,
        new Uint8Array(),
        qualifiedConversationId,
        at(TimeInMillis.MINUTE + 1),
      );

      await expect(result).rejects.toBeInstanceOf(MlsBufferedMessageRecoveryRequiredError);
      await expect(result).rejects.toMatchObject({
        groupId,
        bufferedErrorType: MlsError_Tags.BufferedCommit,
        cause: lastError,
      });
    });

    it('restarts tracking after a message was decrypted successfully', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      transactionContext.decryptMessage
        .mockRejectedValueOnce(bufferedFutureMessageError())
        .mockResolvedValueOnce(DecryptedMessage.Commit.new({identity: mockWireIdentity, isActive: true}))
        .mockRejectedValueOnce(bufferedFutureMessageError());

      await mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, at(0));
      await mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, at(1));

      await expect(
        mlsService.decryptMessage(
          conversationId,
          new Uint8Array(),
          qualifiedConversationId,
          at(TimeInMillis.MINUTE + 1),
        ),
      ).resolves.toBeUndefined();
    });

    it('restarts tracking after recovery tracking was cleared', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      transactionContext.decryptMessage.mockRejectedValue(bufferedFutureMessageError());

      await mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, at(0));
      mlsService.clearBufferedMessageRecoveryTracking(groupId);

      await expect(
        mlsService.decryptMessage(
          conversationId,
          new Uint8Array(),
          qualifiedConversationId,
          at(TimeInMillis.MINUTE + 1),
        ),
      ).resolves.toBeUndefined();
    });

    it('does not track buffered messages without a valid event time', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      transactionContext.decryptMessage.mockRejectedValue(bufferedFutureMessageError());

      await mlsService.decryptMessage(conversationId, new Uint8Array(), qualifiedConversationId, '');

      await expect(
        mlsService.decryptMessage(
          conversationId,
          new Uint8Array(),
          qualifiedConversationId,
          at(TimeInMillis.MINUTE + 1),
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('updateKeyingMaterialForConversation', () => {
    it('updates keying material in a core crypto transaction', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';

      await mlsService.updateKeyingMaterialForConversation(groupId);

      expect(transactionContext.updateKeyingMaterial).toHaveBeenCalledWith(expect.any(ConversationId));
    });

    it('propagates the failure to the caller instead of retrying internally', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const error = new Error('commit rejected');

      vi.spyOn(transactionContext, 'updateKeyingMaterial').mockRejectedValue(error);

      const addTaskSpy = vi.spyOn(TaskScheduler, 'addTask');

      try {
        await expect(mlsService.updateKeyingMaterialForConversation(groupId)).rejects.toThrow(error);

        expect(transactionContext.updateKeyingMaterial).toHaveBeenCalledTimes(1);
        expect(addTaskSpy).not.toHaveBeenCalled();
      } finally {
        addTaskSpy.mockRestore();
      }
    });

    it('does not emit a key material update failure event, so the error is handled by the caller', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const onFailure = vi.fn();

      mlsService.on(MLSServiceEvents.KEY_MATERIAL_UPDATE_FAILURE, onFailure);
      vi.spyOn(transactionContext, 'updateKeyingMaterial').mockRejectedValue(new Error('commit rejected'));

      await expect(mlsService.updateKeyingMaterialForConversation(groupId)).rejects.toThrow('commit rejected');

      expect(onFailure).not.toHaveBeenCalled();
    });
  });

  describe('renewKeyMaterial', () => {
    it('emits a key material update failure event when the renewal fails', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();
      const groupId = 'mXOagqRIX/RFd7QyXJA8/Ed8X+hvQgLXIiwYHm4OQFc=';
      const error = new Error('commit rejected');
      const onFailure = vi.fn();

      mlsService.on(MLSServiceEvents.KEY_MATERIAL_UPDATE_FAILURE, onFailure);
      vi.spyOn(mlsService, 'conversationExists').mockResolvedValue(true);
      vi.spyOn(transactionContext, 'updateKeyingMaterial').mockRejectedValue(error);

      // The renewal runs from a scheduled task, so it must not reject
      await expect(mlsService.renewKeyMaterial(groupId)).resolves.toBeUndefined();

      expect(onFailure).toHaveBeenCalledWith({error, groupId});
    });
  });

  describe('handleMLSWelcomeMessageEvent', () => {
    it.each([
      [499, true, true],
      [500, true, true],
      [501, true, true],
    ])(
      'checks the migration allowance on welcome: local=%s, checks backend=%s, uploads=%s',
      async (count, checksBackend, uploads) => {
        const [mlsService, {apiClient, transactionContext}] = await createMLSService();
        mlsService.config.getNbKeyPackages = () => {
          return 1000;
        };
        vi.spyOn(mlsService, 'countValidKeyPackages').mockResolvedValue(count);
        const generateKeyPackagesSpy = vi
          .spyOn(mlsService, 'generateKeyPackages')
          .mockResolvedValue([new Uint8Array()]);
        transactionContext.processWelcomeMessage.mockResolvedValue(new ConversationId(new Uint8Array()));
        vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockImplementation(vi.fn());
        const getRemoteCount = vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValue(count);
        const upload = vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValue(undefined);

        await mlsService.handleMLSWelcomeMessageEvent(
          {
            type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
            conversation: '',
            data: mockedMLSWelcomeEventData,
            from: '',
            time: '',
          },
          'client-1',
        );

        expect(getRemoteCount).toHaveBeenCalledTimes(checksBackend ? 1 : 0);
        expect(upload).toHaveBeenCalledTimes(uploads ? Math.ceil((1000 - count) / 100) : 0);
        if (uploads) {
          expect(generateKeyPackagesSpy).toHaveBeenCalledWith(100);
        }
        expect(transactionContext.processWelcomeMessage).toHaveBeenCalled();
      },
    );

    it('uses allowance changes for local welcome checks without reinitializing', async () => {
      const [mlsService, {apiClient, transactionContext}] = await createMLSService();
      let allowance = 100;
      mlsService.config.getNbKeyPackages = () => {
        return allowance;
      };
      vi.spyOn(mlsService, 'countValidKeyPackages').mockResolvedValue(200);
      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValue([new Uint8Array()]);
      transactionContext.processWelcomeMessage.mockResolvedValue(new ConversationId(new Uint8Array()));
      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockImplementation(vi.fn());
      const getRemoteCount = vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValue(200);
      const upload = vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValue(undefined);
      const event: ConversationMLSWelcomeEvent = {
        type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: '',
      };

      await mlsService.handleMLSWelcomeMessageEvent(event, 'client-1');
      expect(getRemoteCount).not.toHaveBeenCalled();
      allowance = 1000;
      await mlsService.handleMLSWelcomeMessageEvent(event, 'client-1');
      expect(getRemoteCount).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledTimes(8);
      allowance = 100;
      await mlsService.handleMLSWelcomeMessageEvent(event, 'client-1');
      expect(getRemoteCount).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledTimes(8);
    });

    it("before processing welcome it verifies that there's enough key packages locally", async () => {
      const [mlsService, {apiClient, transactionContext}] = await createMLSService();

      const mockClientId = 'client-1';
      const mockClient = {mls_public_keys: {ed25519: 'key'}, id: mockClientId} as unknown as RegisteredClient;

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);

      const numberOfKeysBelowThreshold = mlsService['minRequiredKeyPackages'] - 1;
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(numberOfKeysBelowThreshold);
      vi.spyOn(mlsService, 'countValidKeyPackages').mockResolvedValue(numberOfKeysBelowThreshold);

      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValueOnce(undefined);
      vi.spyOn(transactionContext, 'processWelcomeMessage').mockResolvedValue(new ConversationId(new Uint8Array()));

      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockImplementation(vi.fn());

      const mockedMLSWelcomeEvent: ConversationMLSWelcomeEvent = {
        type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: '',
      };

      await mlsService.handleMLSWelcomeMessageEvent(mockedMLSWelcomeEvent, mockClient.id);

      expect(transactionContext.processWelcomeMessage).toHaveBeenCalled();
      expect(apiClient.api.client.uploadMLSKeyPackages).toHaveBeenCalledWith(mockClientId, expect.anything());
    });

    it('before processing welcome it does not generate new keys if there is enough key packages locally', async () => {
      const [mlsService, {apiClient, transactionContext}] = await createMLSService();

      const mockClientId = 'client-1';
      const mockClient = {mls_public_keys: {ed25519: 'key'}, id: mockClientId} as unknown as RegisteredClient;

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);

      const numberOfKeysAboveThreshold = mlsService['minRequiredKeyPackages'] + 1;
      vi.spyOn(mlsService, 'countValidKeyPackages').mockResolvedValue(numberOfKeysAboveThreshold);
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(numberOfKeysAboveThreshold);

      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValueOnce(undefined);
      vi.spyOn(transactionContext, 'processWelcomeMessage').mockResolvedValue(new ConversationId(new Uint8Array()));

      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockImplementation(vi.fn());

      const mockedMLSWelcomeEvent: ConversationMLSWelcomeEvent = {
        type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: '',
      };

      await mlsService.handleMLSWelcomeMessageEvent(mockedMLSWelcomeEvent, mockClient.id);

      expect(transactionContext.processWelcomeMessage).toHaveBeenCalled();
      expect(apiClient.api.client.uploadMLSKeyPackages).not.toHaveBeenCalled();
    });

    it('before processing welcome it does not generate new keys if there is enough key packages uploaded to backend', async () => {
      const [mlsService, {apiClient, transactionContext}] = await createMLSService();

      const mockClientId = 'client-1';
      const mockClient = {mls_public_keys: {ed25519: 'key'}, id: mockClientId} as unknown as RegisteredClient;

      apiClient.context = {clientType: ClientType.PERMANENT, clientId: mockClientId, userId: ''};

      vi.spyOn(mlsService, 'generateKeyPackages').mockResolvedValueOnce([new Uint8Array()]);

      const numberOfKeysBelowThreshold = mlsService['minRequiredKeyPackages'] - 1;
      const numberOfKeysAboveThreshold = mlsService['minRequiredKeyPackages'] + 1;

      vi.spyOn(mlsService, 'countValidKeyPackages').mockResolvedValue(numberOfKeysBelowThreshold);
      vi.spyOn(apiClient.api.client, 'getMLSKeyPackageCount').mockResolvedValueOnce(numberOfKeysAboveThreshold);

      vi.spyOn(apiClient.api.client, 'uploadMLSKeyPackages').mockResolvedValueOnce(undefined);
      vi.spyOn(transactionContext, 'processWelcomeMessage').mockResolvedValue(new ConversationId(new Uint8Array()));

      vi.spyOn(mlsService, 'scheduleKeyMaterialRenewal').mockImplementation(vi.fn());

      const mockedMLSWelcomeEvent: ConversationMLSWelcomeEvent = {
        type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
        conversation: '',
        data: mockedMLSWelcomeEventData,
        from: '',
        time: '',
      };

      await mlsService.handleMLSWelcomeMessageEvent(mockedMLSWelcomeEvent, mockClient.id);

      expect(transactionContext.processWelcomeMessage).toHaveBeenCalled();
      expect(apiClient.api.client.uploadMLSKeyPackages).not.toHaveBeenCalled();
    });
  });

  describe('tryEstablishingMLSGroup', () => {
    it('returns false if group did already exist locally', async () => {
      const [mlsService, {coreCrypto}] = await createMLSService();

      vi.spyOn(coreCrypto, 'conversationExists').mockResolvedValueOnce(true);
      vi.spyOn(mlsService, 'registerConversation').mockImplementation(vi.fn());

      const wasConversationEstablished = await mlsService.tryEstablishingMLSGroup(mockGroupId);

      expect(mlsService.registerConversation).not.toHaveBeenCalled();
      expect(wasConversationEstablished).toBe(false);
    });

    it('returns false if corecrypto has thrown an error when trying to register group locally', async () => {
      const [mlsService, {coreCrypto}] = await createMLSService();

      vi.spyOn(coreCrypto, 'conversationExists').mockResolvedValueOnce(false);

      const conversationAlreadyExistsError = CoreCryptoError.Mls.new({
        mlsError: MlsError.ConversationAlreadyExists.new({conversationId: new Uint8Array()}),
      });

      vi.spyOn(mlsService, 'registerConversation').mockRejectedValueOnce(conversationAlreadyExistsError);

      const wasConversationEstablished = await mlsService.tryEstablishingMLSGroup(mockGroupId);

      expect(mlsService.registerConversation).toHaveBeenCalledWith(mockGroupId, []);
      expect(wasConversationEstablished).toBe(false);
    });

    it('returns false and wipes group locally if any backend error was thrown', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();

      vi.spyOn(transactionContext, 'conversationExists').mockResolvedValueOnce(false);
      vi.spyOn(mlsService, 'registerConversation').mockRejectedValueOnce(
        new BackendError('', BackendErrorLabel.MLS_STALE_MESSAGE, StatusCode.CONFLICT),
      );
      vi.spyOn(mlsService, 'wipeConversation').mockImplementation(vi.fn());

      const wasConversationEstablished = await mlsService.tryEstablishingMLSGroup(mockGroupId);

      expect(mlsService.registerConversation).toHaveBeenCalledWith(mockGroupId, []);
      expect(mlsService.wipeConversation).toHaveBeenCalledWith(mockGroupId);
      expect(wasConversationEstablished).toBe(false);
    });

    it('returns true after MLS group was etablished successfully', async () => {
      const [mlsService, {transactionContext}] = await createMLSService();

      vi.spyOn(transactionContext, 'conversationExists').mockResolvedValueOnce(false);
      vi.spyOn(mlsService, 'registerConversation').mockResolvedValueOnce([]);
      vi.spyOn(mlsService, 'wipeConversation').mockImplementation(vi.fn());

      const wasConversationEstablished = await mlsService.tryEstablishingMLSGroup(mockGroupId);

      expect(mlsService.registerConversation).toHaveBeenCalledWith(mockGroupId, []);
      expect(mlsService.wipeConversation).not.toHaveBeenCalled();
      expect(wasConversationEstablished).toBe(true);
    });
  });
});
