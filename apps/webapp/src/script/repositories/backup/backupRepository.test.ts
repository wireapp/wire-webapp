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

import {isUint8Array, isUndefined} from '@sindresorhus/is';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {omit} from 'underscore';
import {amplify} from 'amplify';

import {generateConversation} from '../../../../test/helper/conversationGenerator';
import {TestFactory} from '../../../../test/helper/testFactory';
import {generateAPIUser} from '../../../../test/helper/userGenerator';

import {User} from '../entity/user/user';
import type {ConversationRepository} from '../conversation/conversationRepository';
import {ClientEvent} from '../event/client';
import type {StorageService} from '../storage/storageService';
import {StorageSchemata} from '../storage/storageSchemata';
import {noop} from 'noop-esm';
import {createUuid} from '../../util/uuid';
import {WebWorker} from '../../util/worker';

import {Filename} from './backup.types';
import {BackUpHeader, ENCRYPTED_BACKUP_FORMAT, ENCRYPTED_BACKUP_VERSION} from './backUpHeader';
import {BackupRepository} from './backupRepository';
import {BackupService} from './backupService';
import {CancelError, DifferentAccountError, IncompatiblePlatformError} from './error';
import {createMetaData} from './legacyBackup.helper';
import {preprocessEvents} from './recordPreprocessors';
import {handleZipEvent} from './zipWorker';

import {Config} from '../../config';
import {translateForTest} from '../../util/test/translateForTest';
import {
  assertNoUnexpectedDetachedErrorsForTest,
  createExecutingFireAndForgetInvokerForTest,
} from '../../commons/util/testUtils';

const conversationId = '35a9a89d-70dc-4d9e-88a2-4d8758458a6a';

const conversation = generateConversation({
  id: {id: conversationId, domain: 'test.wire.link'},
  overwites: {
    status: 0,
    type: 2,
  },
}).serialize();

const messages = [
  {
    conversation: conversationId,
    data: {content: 'First message', nonce: '68a28ab1-d7f8-4014-8b52-5e99a05ea3b1', previews: [] as any},
    from: '8b497692-7a38-4a5d-8287-e3d1006577d6',
    id: '68a28ab1-d7f8-4014-8b52-5e99a05ea3b1',
    time: '2016-08-04T13:27:55.182Z',
    type: 'conversation.message-add',
  },
  {
    conversation: conversationId,
    data: {content: 'Second message', nonce: '4af67f76-09f9-4831-b3a4-9df877b8c29a', previews: [] as any},
    from: '8b497692-7a38-4a5d-8287-e3d1006577d6',
    id: '4af67f76-09f9-4831-b3a4-9df877b8c29a',
    time: '2016-08-04T13:27:58.993Z',
    type: 'conversation.message-add',
  },
];

type BackupRepositoryTestDependencies = {
  readonly backupService: BackupService;
  readonly conversationRepository: ConversationRepository;
  readonly storageService: StorageService;
};
type BackupRepositoryTestFixture = readonly [BackupRepository, BackupRepositoryTestDependencies];
type AmplifySubscriptionForTest = readonly [string, Function];
type AmplifySubscribeCallForTest = readonly [string, unknown, Function?];
type WindowListenerInvocationForTest = readonly [
  string,
  EventListenerOrEventListenerObject,
  boolean | AddEventListenerOptions | undefined,
];
type WindowListenerRegistrationForTest = readonly [string, EventListenerOrEventListenerObject, boolean];

const backupStorageServicesForCleanup = new Set<BackupRepositoryTestDependencies['storageService']>();
const amplifySubscriptionsForCleanup = new Set<AmplifySubscriptionForTest>();
const windowListenersForCleanup = new Set<WindowListenerRegistrationForTest>();

function getWindowListenerCaptureFlag(options: boolean | AddEventListenerOptions | undefined): boolean {
  if (typeof options === 'boolean') {
    return options;
  }
  if (options === undefined) {
    return false;
  }

  return options.capture === true;
}

async function buildBackupRepository(testFactory: TestFactory): Promise<BackupRepositoryTestFixture> {
  const storageRepository = await testFactory.exposeStorageActors();
  backupStorageServicesForCleanup.add(testFactory.storage_service);
  vi.spyOn(testFactory, 'exposeStorageActors').mockResolvedValue(storageRepository);
  const amplifySubscribeSpy = vi.spyOn(amplify, 'subscribe');
  const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
  let conversationRepository: ConversationRepository | undefined;
  try {
    conversationRepository = await testFactory.exposeConversationActors();
  } finally {
    amplifySubscribeSpy.mock.calls.forEach(subscriptionCall => {
      const [topic, contextOrCallback, callback] = subscriptionCall as unknown as AmplifySubscribeCallForTest;
      const subscriptionCallback = typeof contextOrCallback === 'function' ? contextOrCallback : callback;
      if (subscriptionCallback !== undefined) {
        amplifySubscriptionsForCleanup.add([topic, subscriptionCallback]);
      }
    });
    addEventListenerSpy.mock.calls.forEach(registration => {
      const [eventType, listener, options] = registration as unknown as WindowListenerInvocationForTest;
      windowListenersForCleanup.add([eventType, listener, getWindowListenerCaptureFlag(options)]);
    });
    amplifySubscribeSpy.mockRestore();
    addEventListenerSpy.mockRestore();
  }
  if (conversationRepository === undefined) {
    throw new Error('Expected TestFactory to create a ConversationRepository');
  }

  const storageService = testFactory.storage_service;
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const backupService = new BackupService(storageService);
  vi.spyOn(conversationRepository, 'mapConversations').mockImplementation(conversations => {
    return conversations.map(conversation => {
      return generateConversation({type: conversation.type, overwites: conversation});
    });
  });
  vi.spyOn(conversationRepository, 'updateConversationStates');
  vi.spyOn(conversationRepository, 'updateConversations');
  vi.spyOn(conversationRepository, 'syncDeletedConversations').mockResolvedValue(undefined);
  return [
    new BackupRepository(backupService, conversationRepository, fireAndForgetInvoker),
    {backupService, conversationRepository, storageService},
  ] as const;
}

function createBlobFromUint8Array(zipData: Uint8Array<ArrayBufferLike>): Blob {
  const normalizedZipData = new Uint8Array(zipData.byteLength);
  normalizedZipData.set(zipData);
  return new Blob([normalizedZipData.buffer]);
}

describe('BackupRepository', () => {
  let testFactory: TestFactory;

  afterEach(async () => {
    try {
      await assertNoUnexpectedDetachedErrorsForTest();
    } finally {
      try {
        const amplifySubscriptions = [...amplifySubscriptionsForCleanup];
        amplifySubscriptions.forEach(([topic, callback]) => {
          amplify.unsubscribe(topic, callback);
        });
        amplifySubscriptionsForCleanup.clear();

        const windowListeners = [...windowListenersForCleanup];
        windowListeners.forEach(([eventType, listener, capture]) => {
          window.removeEventListener(eventType, listener, capture);
        });
        windowListenersForCleanup.clear();

        const storageServices = [...backupStorageServicesForCleanup];
        for (const storageService of storageServices) {
          await storageService.deleteDatabase();
        }
      } finally {
        backupStorageServicesForCleanup.clear();
        testFactory.dispose();
        vi.restoreAllMocks();
      }
    }
  });

  beforeEach(() => {
    testFactory = new TestFactory();
    vi.spyOn(WebWorker.prototype, 'post').mockImplementation(handleZipEvent as any);
    vi.spyOn(Config, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_CROSS_PLATFORM_BACKUP_EXPORT: false,
      },
    } as ReturnType<typeof Config.getConfig>);
  });

  describe('createMetaData', () => {
    it('creates backup metadata', async () => {
      const [, {backupService}] = await buildBackupRepository(testFactory);
      vi.useFakeTimers();
      try {
        const freezedTime = new Date();
        vi.setSystemTime(freezedTime);
        const userId = createUuid();
        const clientId = createUuid();

        const metaDescription = createMetaData(new User(userId, '', translateForTest), clientId, backupService);

        expect(metaDescription.client_id).toBe(clientId);
        expect(metaDescription.creation_time).toBe(freezedTime.toISOString());
        expect(metaDescription.platform).toBe('Web');
        expect(metaDescription.user_id).toBe(userId);
        expect(metaDescription.version).toBe(backupService.getDatabaseVersion());
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('generateHistory', () => {
    const eventStoreName = StorageSchemata.OBJECT_STORE.EVENTS;

    it('ignores verification events in the backup', async () => {
      const verificationEvent = {
        conversation: conversationId,
        type: ClientEvent.CONVERSATION.VERIFICATION,
      };
      const textEvent = {
        conversation: conversationId,
        type: ClientEvent.CONVERSATION.MESSAGE_ADD,
      };

      expect(preprocessEvents([verificationEvent, textEvent] as any)).toEqual([textEvent]);
    });

    it('restores a message whose file was waiting to be sent, without the file', async () => {
      const [backupRepository, {backupService, storageService}] = await buildBackupRepository(testFactory);
      const user = new User('user1', '', translateForTest);
      const pendingAsset = {
        conversation: conversationId,
        data: {content_length: 3, content_type: 'image/png', info: {name: 'image.png'}, status: 'uploading'},
        from: '8b497692-7a38-4a5d-8287-e3d1006577d6',
        id: 'pending-asset',
        status: 0,
        time: '2016-08-04T13:28:00.000Z',
        type: ClientEvent.CONVERSATION.ASSET_ADD,
        fileData: {bytes: new Uint8Array([1, 2, 3]), type: 'image/png', name: 'image.png'},
      };
      await storageService.save(eventStoreName, '', {...pendingAsset});

      const backup = await backupRepository.generateHistory(user, 'client1', noop, '');
      const importEntities = vi.spyOn(backupService, 'importEntities').mockResolvedValue(1);
      await backupRepository.importHistory(user, backup, noop, noop, '');

      const {fileData, ...expectedEvent} = pendingAsset;
      expect(importEntities).toHaveBeenCalledWith(eventStoreName, [expectedEvent], {
        generateId: expect.any(Function),
      });
    });

    it('cancels export', async () => {
      const [backupRepository, {storageService}] = await buildBackupRepository(testFactory);
      const password = '';
      await Promise.all([
        ...messages.map(message => {
          return storageService.save(eventStoreName, '', message);
        }),
        storageService.save('conversations', conversationId, conversation),
        storageService.save(StorageSchemata.OBJECT_STORE.USERS, 'user-1', generateAPIUser()),
      ]);

      const exportPromise = backupRepository.generateHistory(
        new User('', '', translateForTest),
        'client1',
        noop,
        password,
      );
      backupRepository.cancelAction();

      await expect(exportPromise).rejects.toThrow(CancelError);
    });
  });

  describe('importHistory', () => {
    it.each([
      [undefined, undefined],
      [null, null],
      [false, false],
      [0, 0],
      ['', ''],
      [[], []],
      [{}, {}],
      [
        {otr_key: null, sha256: ''},
        {otr_key: null, sha256: ''},
      ],
      [
        {otr_key: false, sha256: 0},
        {otr_key: false, sha256: 0},
      ],
      [
        {otr_key: {}, sha256: []},
        {otr_key: new Uint8Array(0), sha256: new Uint8Array(0)},
      ],
      [{otr_key: {'0': 1, '1': 2}}, {otr_key: new Uint8Array([1, 2])}],
    ])('preserves legacy JSON record truthiness for %p', async (eventContent, expectedEventContent) => {
      const [backupRepository, {backupService}] = await buildBackupRepository(testFactory);
      const user = new User('user1', '', translateForTest);
      const importEntities = vi.spyOn(backupService, 'importEntities').mockResolvedValue(1);
      const restoredEvent = {
        conversation: conversationId,
        from: 'sender',
        id: 'runtime-characterization',
        time: '2016-08-04T13:27:55.182Z',
        type: ClientEvent.CONVERSATION.MESSAGE_ADD,
        data: eventContent,
      };
      const files = {
        [Filename.METADATA]: JSON.stringify(createMetaData(user, 'client1', backupService)),
        [Filename.EVENTS]: JSON.stringify([restoredEvent]),
      };
      const archive = await handleZipEvent({type: 'zip', files});
      if (!isUint8Array(archive)) {
        throw new Error('Expected ZIP bytes for the legacy backup fixture');
      }

      await backupRepository.importHistory(user, createBlobFromUint8Array(archive), noop, noop, '');

      const expectedEvent = {...restoredEvent, data: expectedEventContent};
      if (isUndefined(expectedEventContent)) {
        delete expectedEvent.data;
      }
      expect(importEntities).toHaveBeenCalledWith(StorageSchemata.OBJECT_STORE.EVENTS, [expectedEvent], {
        generateId: expect.any(Function),
      });
    });

    it.each([
      [
        {
          expectedError: DifferentAccountError,
          metaChanges: {user_id: 'fail'},
        },
      ],
      [
        {
          expectedError: IncompatiblePlatformError,
          metaChanges: {platform: 'random'},
        },
      ],
    ])(`fails if metadata doesn't match`, async ({metaChanges, expectedError}) => {
      const [backupRepository, {backupService}] = await buildBackupRepository(testFactory);

      const meta = {
        ...createMetaData(new User('user1', '', translateForTest), 'client1', backupService),
        ...metaChanges,
      };

      const files = {
        [Filename.METADATA]: JSON.stringify(meta),
      };
      const zip = (await handleZipEvent({type: 'zip', files})) as Uint8Array;
      const zipBlob = createBlobFromUint8Array(zip);

      await expect(
        backupRepository.importHistory(new User('user1', '', translateForTest), zipBlob, noop, noop),
      ).rejects.toThrow(expectedError);
    });

    it('successfully imports a backup', async () => {
      const [backupRepository, {backupService, conversationRepository}] = await buildBackupRepository(testFactory);
      const user = new User('user1', '', translateForTest);
      const mockedDBVersion = 20;
      vi.spyOn(backupService, 'getDatabaseVersion').mockReturnValue(mockedDBVersion);
      const importSpy = vi.spyOn(backupService, 'importEntities').mockResolvedValue(1);
      const users = [generateAPIUser(), generateAPIUser()];

      const metadata = {...createMetaData(user, 'client1', backupService), version: mockedDBVersion};

      const conversation = generateConversation({
        id: {id: 'conversation1', domain: 'staging2'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
      }).serialize();

      const selfConversation = generateConversation({
        id: {id: 'conversation2', domain: 'staging2'},
        type: CONVERSATION_TYPE.SELF,
      }).serialize();

      const files = {
        [Filename.METADATA]: JSON.stringify(metadata),
        [Filename.CONVERSATIONS]: JSON.stringify([conversation, selfConversation]),
        [Filename.EVENTS]: JSON.stringify(messages),
        [Filename.USERS]: JSON.stringify(users),
      };

      const zip = (await handleZipEvent({type: 'zip', files})) as Uint8Array;
      const zipBlob = createBlobFromUint8Array(zip);

      await backupRepository.importHistory(user, zipBlob, noop, noop);

      expect(conversationRepository.updateConversationStates).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({id: conversation.id})]),
      );

      expect(conversationRepository.updateConversations).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({id: conversation.id})]),
      );
      expect(conversationRepository.updateConversations).not.toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({id: selfConversation.id})]),
      );

      expect(importSpy).toHaveBeenCalledWith(
        StorageSchemata.OBJECT_STORE.EVENTS,
        messages.map(message => {
          return omit(message, 'primary_key');
        }),
        {generateId: expect.any(Function)},
      );

      expect(importSpy).toHaveBeenCalledWith(StorageSchemata.OBJECT_STORE.USERS, users, {
        generatePrimaryKey: expect.any(Function),
      });
    });
  });

  describe('Backup encrytion', () => {
    it('compressHistoryFiles calls the encryption function if password is provided', async () => {
      // Mocked values
      const password = 'Password';
      const clientId = 'ClientId';
      const user = new User('user1', '', translateForTest);
      const mockHashedUserId = new Uint8Array(32);
      const mockEncodeHeader = vi.fn().mockResolvedValue(new Uint8Array(63));
      const mockGenerateChaCha20Key = vi.fn().mockImplementation(() => {
        return new Uint8Array(32);
      });
      const mockSalt = new Uint8Array(16);
      const mockReadBackupHeader = vi.fn().mockReturnValue({
        decodedHeader: {
          format: ENCRYPTED_BACKUP_FORMAT,
          version: ENCRYPTED_BACKUP_VERSION,
          salt: mockSalt,
          hashedUserId: mockHashedUserId,
          opslimit: 4,
          memlimit: 33554432,
        },
        headerSize: 63,
      });

      // Mock the behavior of BackUpHeader methods
      vi.spyOn(BackUpHeader.prototype, 'encodeHeader').mockImplementation(mockEncodeHeader);
      vi.spyOn(BackUpHeader.prototype, 'generateChaCha20Key').mockImplementation(mockGenerateChaCha20Key);
      vi.spyOn(BackUpHeader.prototype, 'readBackupHeader').mockImplementation(mockReadBackupHeader);
      vi.spyOn(WebWorker.prototype, 'post').mockResolvedValue(new Uint8Array([1, 2, 3]));

      const [backupRepository] = await buildBackupRepository(testFactory);
      await (backupRepository as any).compressHistoryFiles(
        user,
        clientId,
        {
          [StorageSchemata.OBJECT_STORE.CONVERSATIONS]: [conversation],
          [StorageSchemata.OBJECT_STORE.EVENTS]: messages,
          [StorageSchemata.OBJECT_STORE.USERS]: [generateAPIUser()],
        },
        password,
      );

      // // Assert the expected function calls
      expect(mockEncodeHeader).toHaveBeenCalled();
      expect(mockReadBackupHeader).toHaveBeenCalled();
      expect(mockGenerateChaCha20Key).toHaveBeenCalled();

      const {decodedHeader} = mockReadBackupHeader();
      expect(mockGenerateChaCha20Key).toHaveBeenCalledWith(decodedHeader);
    });

    it('compressHistoryFiles does not call the encryption function if no password is provided', async () => {
      // Mocked values
      const password = '';
      const clientId = 'ClientId';
      const user = new User('user1', '', translateForTest);
      const mockEncodeHeader = vi.fn().mockResolvedValue(new Uint8Array(63));
      const mockGenerateChaCha20Key = vi.fn().mockImplementation(() => {
        return new Uint8Array(32);
      });

      // Mock the behavior of BackUpHeader methods
      vi.spyOn(BackUpHeader.prototype, 'encodeHeader').mockImplementation(mockEncodeHeader);
      vi.spyOn(BackUpHeader.prototype, 'generateChaCha20Key').mockImplementation(mockGenerateChaCha20Key);
      vi.spyOn(WebWorker.prototype, 'post').mockResolvedValue(new Uint8Array([1, 2, 3]));

      const [backupRepository] = await buildBackupRepository(testFactory);
      await (backupRepository as any).compressHistoryFiles(
        user,
        clientId,
        {
          [StorageSchemata.OBJECT_STORE.CONVERSATIONS]: [conversation],
          [StorageSchemata.OBJECT_STORE.EVENTS]: messages,
          [StorageSchemata.OBJECT_STORE.USERS]: [generateAPIUser()],
        },
        password,
      );

      // Assert the expected function calls
      expect(mockEncodeHeader).not.toHaveBeenCalled();
      expect(mockGenerateChaCha20Key).not.toHaveBeenCalled();
    });

    it('compressHistoryFiles returns a Blob object with the correct type', async () => {
      // Mocked values...
      const password = 'Password';
      const clientId = 'ClientId';
      const user = new User('user1', '', translateForTest);
      vi.spyOn(WebWorker.prototype, 'post').mockResolvedValue(new Uint8Array([1, 2, 3]));

      const [backupRepository] = await buildBackupRepository(testFactory);
      const result = await (backupRepository as any).compressHistoryFiles(
        user,
        clientId,
        {
          [StorageSchemata.OBJECT_STORE.CONVERSATIONS]: [conversation],
          [StorageSchemata.OBJECT_STORE.EVENTS]: messages,
          [StorageSchemata.OBJECT_STORE.USERS]: [generateAPIUser()],
        },
        password,
      );

      expect(result).toBeInstanceOf(Blob);
      expect(result.type).toBe('application/zip');
    });
  });
});
