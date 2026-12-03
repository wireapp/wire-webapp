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
import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {container} from 'tsyringe';
import {omit} from 'underscore';

import {generateConversation} from '../../../../test/helper/conversationGenerator';
import {TestFactory} from '../../../../test/helper/testFactory';
import {generateAPIUser} from '../../../../test/helper/userGenerator';

import {User} from '../entity/user';
import type {ConversationRepository} from '../conversation/conversationRepository';
import {ClientEvent} from '../event/client';
import {StorageService} from '../storage';
import {StorageSchemata} from '../storage/storageSchemata';
import {noop} from '../../util/util';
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
import {DatabaseTypes, createStorageEngine} from '../../service/storeEngineProvider';
import {translateForTest} from '../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../page/testSupport/rootContextTestSupport';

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

async function buildBackupRepository(testFactory: TestFactory): Promise<BackupRepositoryTestFixture> {
  const storageService = container.resolve(StorageService);
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const engine = await createStorageEngine('test', DatabaseTypes.PERMANENT);
  storageService.init(engine);

  const backupService = new BackupService(storageService);

  const conversationRepository = await testFactory.exposeConversationActors();

  jest.spyOn(conversationRepository, 'mapConversations').mockImplementation(conversations => {
    return conversations.map(c => {
      return generateConversation({type: c.type, overwites: c});
    });
  });
  jest.spyOn(conversationRepository, 'updateConversationStates');
  jest.spyOn(conversationRepository, 'updateConversations');
  jest.spyOn(conversationRepository, 'syncDeletedConversations').mockResolvedValue(undefined);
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

  afterEach(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    jest.spyOn(WebWorker.prototype, 'post').mockImplementation(handleZipEvent as any);
  });

  beforeEach(() => {
    testFactory = new TestFactory();
    jest.spyOn(Config, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_CROSS_PLATFORM_BACKUP_EXPORT: false,
      },
    } as ReturnType<typeof Config.getConfig>);
  });

  describe('createMetaData', () => {
    it('creates backup metadata', async () => {
      const [, {backupService}] = await buildBackupRepository(testFactory);
      jest.useFakeTimers();
      const freezedTime = new Date();
      jest.setSystemTime(freezedTime);
      const userId = createUuid();
      const clientId = createUuid();

      const metaDescription = createMetaData(new User(userId, '', translateForTest), clientId, backupService);

      expect(metaDescription.client_id).toBe(clientId);
      expect(metaDescription.creation_time).toBe(freezedTime.toISOString());
      expect(metaDescription.platform).toBe('Web');
      expect(metaDescription.user_id).toBe(userId);
      expect(metaDescription.version).toBe(backupService.getDatabaseVersion());
      jest.useRealTimers();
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
      const importEntities = jest.spyOn(backupService, 'importEntities').mockResolvedValue(1);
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
      jest.spyOn(backupService, 'getDatabaseVersion').mockReturnValue(mockedDBVersion);
      const importSpy = jest.spyOn(backupService, 'importEntities').mockResolvedValue(1);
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
      const mockEncodeHeader = jest.fn().mockResolvedValue(new Uint8Array(63));
      const mockGenerateChaCha20Key = jest.fn().mockImplementation(() => {
        return new Uint8Array(32);
      });
      const mockSalt = new Uint8Array(16);
      const mockReadBackupHeader = jest.fn().mockReturnValue({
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
      jest.spyOn(BackUpHeader.prototype, 'encodeHeader').mockImplementation(mockEncodeHeader);
      jest.spyOn(BackUpHeader.prototype, 'generateChaCha20Key').mockImplementation(mockGenerateChaCha20Key);
      jest.spyOn(BackUpHeader.prototype, 'readBackupHeader').mockImplementation(mockReadBackupHeader);
      jest.spyOn(WebWorker.prototype, 'post').mockResolvedValue(new Uint8Array([1, 2, 3]));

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
      const mockEncodeHeader = jest.fn().mockResolvedValue(new Uint8Array(63));
      const mockGenerateChaCha20Key = jest.fn().mockImplementation(() => {
        return new Uint8Array(32);
      });

      // Mock the behavior of BackUpHeader methods
      jest.spyOn(BackUpHeader.prototype, 'encodeHeader').mockImplementation(mockEncodeHeader);
      jest.spyOn(BackUpHeader.prototype, 'generateChaCha20Key').mockImplementation(mockGenerateChaCha20Key);
      jest.spyOn(WebWorker.prototype, 'post').mockResolvedValue(new Uint8Array([1, 2, 3]));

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
      jest.spyOn(WebWorker.prototype, 'post').mockResolvedValue(new Uint8Array([1, 2, 3]));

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
