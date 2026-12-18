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

import 'core-js/full/reflect';
import 'core-js/stable/structured-clone';
import 'fake-indexeddb/auto';

import '../../../util/test/mock/wireEnvMock';

import {maybe as Maybe} from 'true-myth';

import {User} from '../../entity/user/user';
import {ClientEvent} from '../../event/client';
import {DatabaseTypes, createStorageEngine} from '../../../service/storeEngineProvider';
import {StorageService} from '../../storage/storageService';
import {StorageSchemata} from '../../storage/storageSchemata';
import {createUuid} from '../../../util/uuid';
import {translateForTest} from '../../../util/test/translateForTest';
import {noop} from 'noop-esm';

import {BackupService} from '../backupService';
import {Filename} from '../backup.types';

import {exportCPBHistoryFromDatabase} from './cpb.export';
import {importCPBHistoryToDatabase} from './cpb.import';
import {EventTableEntrySchema} from './data.schema';
import {describe, expect, it} from 'vitest';

describe('cross-platform backup asset export', () => {
  it('exports and decodes asset encryption keys and hashes without changing their bytes', async () => {
    const storageService = new StorageService();
    const databaseEngine = await createStorageEngine(createUuid(), DatabaseTypes.PERMANENT);
    storageService.init(databaseEngine);

    try {
      const backupService = new BackupService(storageService);
      const user = new User('backup-owner-id', 'wire.example', translateForTest);
      const expectedOtrKeyBytes = [
        0, 127, 128, 255, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
        29, 30, 31,
      ];
      const expectedSha256Bytes = [
        255, 0, 128, 127, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54,
        55, 56, 57, 58, 59,
      ];
      const assetEvent = EventTableEntrySchema.parse({
        conversation: 'backup-conversation-id',
        data: {
          content_length: '4',
          content_type: 'application/octet-stream',
          key: 'encrypted-asset-id',
          otr_key: new Uint8Array(expectedOtrKeyBytes),
          sha256: new Uint8Array(expectedSha256Bytes),
        },
        from: user.id,
        id: 'asset-message-id',
        primary_key: 1,
        qualified_conversation: {domain: user.domain, id: 'backup-conversation-id'},
        time: '2026-10-28T10:00:00.000Z',
        type: ClientEvent.CONVERSATION.ASSET_ADD,
      });
      await backupService.importEntities(StorageSchemata.OBJECT_STORE.EVENTS, [assetEvent]);

      const exportedBytes = await exportCPBHistoryFromDatabase({
        backupService,
        checkCancelStatus: () => {
          return false;
        },
        password: '',
        progressCallback: noop,
        user,
      });
      const importedBackup = await importCPBHistoryToDatabase({
        backupService,
        fileBytes: new Uint8Array(exportedBytes).buffer,
        password: '',
        progressCallback: noop,
        user,
      });
      const eventDescriptor = Maybe.find(descriptor => {
        return descriptor.filename === Filename.EVENTS;
      }, importedBackup.fileDescriptors).unwrapOr(undefined);

      if (eventDescriptor === undefined) {
        throw new Error('The imported backup did not contain an event file');
      }

      const assetEventRecord = Maybe.find(event => {
        return event.type === ClientEvent.CONVERSATION.ASSET_ADD;
      }, eventDescriptor.entities).unwrapOr(undefined);

      if (assetEventRecord === undefined) {
        throw new Error('The imported backup did not contain the exported asset message');
      }

      const actualDecodedAssetData = assetEventRecord.data;
      const expectedDecodedAssetData = expect.objectContaining({
        key: 'encrypted-asset-id',
        otr_key: Object.fromEntries(Int8Array.from(expectedOtrKeyBytes).entries()),
        sha256: Object.fromEntries(Int8Array.from(expectedSha256Bytes).entries()),
      });

      expect(actualDecodedAssetData).toEqual(expectedDecodedAssetData);
    } finally {
      storageService.terminate('cross-platform backup test cleanup');
      await storageService.deleteDatabase();
    }
  });
});
