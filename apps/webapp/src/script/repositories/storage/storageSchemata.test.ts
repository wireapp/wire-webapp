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

import {assertNotNullOrUndefined} from '@sindresorhus/is';
import {Dexie, type Transaction} from 'dexie';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';

import {StorageSchemata} from './storageSchemata';
import {describe, expect, it} from 'vitest';

type StorageSchema = (typeof StorageSchemata.SCHEMATA)[number];

function getStorageSchemaForVersion(versionNumber: number): StorageSchema {
  const storageSchema = StorageSchemata.SCHEMATA.filter(schema => {
    return schema.version === versionNumber;
  }).at(0);
  assertNotNullOrUndefined(storageSchema);

  return storageSchema;
}

describe('historical storage schema version six', () => {
  it('backfills conversation, session, and pre-key record IDs before opening completes', async () => {
    const databaseName = 'schema-six-record-id-backfill-test';
    const versionFiveSchema = getStorageSchemaForVersion(5);
    const versionSixSchema = getStorageSchemaForVersion(6);
    const indexedDBFactory = new IDBFactory();
    const oldDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const upgradedDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const conversationPrimaryKey = 'conversation-primary-key';
    const sessionPrimaryKey = 'session-primary-key';
    const preKeyPrimaryKey = 'pre-key-primary-key';

    try {
      oldDatabase.version(versionFiveSchema.version).stores(versionFiveSchema.schema);
      await oldDatabase.open();
      await oldDatabase
        .table(StorageSchemata.OBJECT_STORE.CONVERSATIONS)
        .put({last_event_timestamp: 123}, conversationPrimaryKey);
      await oldDatabase.table(StorageSchemata.OBJECT_STORE.SESSIONS).put({serialised: 'session'}, sessionPrimaryKey);
      await oldDatabase.table(StorageSchemata.OBJECT_STORE.PRE_KEYS).put({serialised: 'pre-key'}, preKeyPrimaryKey);
      oldDatabase.close();

      const upgrade = versionSixSchema.upgrade;
      assertNotNullOrUndefined(upgrade);
      upgradedDatabase.version(versionFiveSchema.version).stores(versionFiveSchema.schema);
      upgradedDatabase
        .version(versionSixSchema.version)
        .stores(versionSixSchema.schema)
        .upgrade(transaction => {
          return upgrade(transaction, upgradedDatabase);
        });

      await upgradedDatabase.open();

      const conversation = await upgradedDatabase
        .table(StorageSchemata.OBJECT_STORE.CONVERSATIONS)
        .get(conversationPrimaryKey);
      const session = await upgradedDatabase.table(StorageSchemata.OBJECT_STORE.SESSIONS).get(sessionPrimaryKey);
      const preKey = await upgradedDatabase.table(StorageSchemata.OBJECT_STORE.PRE_KEYS).get(preKeyPrimaryKey);

      expect(conversation).toEqual({id: conversationPrimaryKey, last_event_timestamp: 123});
      expect(session).toEqual({id: sessionPrimaryKey, serialised: 'session'});
      expect(preKey).toEqual({id: preKeyPrimaryKey, serialised: 'pre-key'});
    } finally {
      oldDatabase.close();
      await upgradedDatabase.delete();
    }
  });

  it('rejects when a conversation, session, or pre-key ID backfill write fails', async () => {
    const versionSixSchema = getStorageSchemaForVersion(6);
    const upgrade = versionSixSchema.upgrade;
    const writeError = new Error('record ID write failed');
    assertNotNullOrUndefined(upgrade);
    const table = {
      toCollection: () => {
        return {
          eachKey: async (callback: (primaryKey: string) => void) => {
            callback('record-primary-key');
          },
        };
      },
      update: async () => {
        throw writeError;
      },
    };
    const transaction = {
      table: () => {
        return table;
      },
    } as unknown as Transaction;

    await expect(upgrade(transaction)).rejects.toBe(writeError);
  });
});

describe('historical storage schema version eleven', () => {
  it('moves the legacy local client to its reserved key and preserves other clients', async () => {
    const databaseName = 'schema-eleven-local-client-rekey-test';
    const versionTenSchema = getStorageSchemaForVersion(10);
    const versionElevenSchema = getStorageSchemaForVersion(11);
    const indexedDBFactory = new IDBFactory();
    const oldDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const upgradedDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const legacyLocalClientKey = 'legacy-local-client-key';
    const otherClientKey = 'other-client-key';
    const localClient = {
      class: 'permanent',
      id: 'local-client-id',
      primary_key: 'local_identity',
      meta: {is_verified: true, primary_key: 'local_identity'},
    };
    const otherClient = {
      class: 'permanent',
      id: 'other-client-id',
      primary_key: otherClientKey,
      meta: {is_verified: true, primary_key: otherClientKey},
    };

    try {
      oldDatabase.version(versionTenSchema.version).stores(versionTenSchema.schema);
      await oldDatabase.open();
      await oldDatabase.table(StorageSchemata.OBJECT_STORE.CLIENTS).put(localClient, legacyLocalClientKey);
      await oldDatabase.table(StorageSchemata.OBJECT_STORE.CLIENTS).put(otherClient, otherClientKey);
      oldDatabase.close();

      const upgrade = versionElevenSchema.upgrade;
      assertNotNullOrUndefined(upgrade);
      upgradedDatabase.version(versionTenSchema.version).stores(versionTenSchema.schema);
      upgradedDatabase
        .version(versionElevenSchema.version)
        .stores(versionElevenSchema.schema)
        .upgrade(transaction => {
          return upgrade(transaction, upgradedDatabase);
        });

      await upgradedDatabase.open();

      const clients = upgradedDatabase.table(StorageSchemata.OBJECT_STORE.CLIENTS);
      const rekeyedLocalClient = await clients.get('local_identity');
      const oldLocalClient = await clients.get(legacyLocalClientKey);
      const retainedOtherClient = await clients.get(otherClientKey);

      expect(rekeyedLocalClient).toEqual(localClient);
      expect(oldLocalClient).toBeUndefined();
      expect(retainedOtherClient).toEqual(otherClient);
    } finally {
      oldDatabase.close();
      await upgradedDatabase.delete();
    }
  });

  it('deletes the legacy key before writing the reserved key and rejects failed writes', async () => {
    const versionElevenSchema = getStorageSchemaForVersion(11);
    const upgrade = versionElevenSchema.upgrade;
    const writeError = new Error('reserved client write failed');
    const deleteCompletion = Promise.withResolvers<void>();
    const writeOrder: string[] = [];
    assertNotNullOrUndefined(upgrade);
    const client = {
      meta: {primary_key: 'local_identity'},
      primary_key: 'local_identity',
    };
    const clientTable = {
      toCollection: () => {
        return {
          each: async (callback: (clientRecord: unknown, cursor: {primaryKey: string}) => void) => {
            callback(client, {primaryKey: 'legacy-local-client-key'});
          },
        };
      },
      delete: async (primaryKey: string) => {
        writeOrder.push(`delete:${primaryKey}`);
        await deleteCompletion.promise;
      },
      put: async (clientRecord: unknown, primaryKey: string) => {
        expect(clientRecord).toEqual(client);
        writeOrder.push(`put:${primaryKey}`);
        throw writeError;
      },
    };
    const transaction = {
      table: () => {
        return clientTable;
      },
    } as unknown as Transaction;

    const upgradeCompletion = upgrade(transaction);
    try {
      expect(writeOrder).toEqual(['delete:legacy-local-client-key', 'put:local_identity']);
    } finally {
      deleteCompletion.resolve();
      await Promise.allSettled([upgradeCompletion]);
    }
    await expect(upgradeCompletion).rejects.toBe(writeError);
  });

  it('preserves the first matching local client encountered by the cursor', async () => {
    const databaseName = 'schema-eleven-local-client-cursor-order-test';
    const versionTenSchema = getStorageSchemaForVersion(10);
    const versionElevenSchema = getStorageSchemaForVersion(11);
    const indexedDBFactory = new IDBFactory();
    const oldDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const upgradedDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const legacyLocalClient = {
      class: 'permanent',
      id: 'earlier-legacy-client',
      primary_key: 'local_identity',
      meta: {is_verified: true, primary_key: 'local_identity'},
    };
    const existingReservedClient = {
      class: 'permanent',
      id: 'existing-reserved-client',
      primary_key: 'local_identity',
      meta: {is_verified: true, primary_key: 'local_identity'},
    };

    try {
      oldDatabase.version(versionTenSchema.version).stores(versionTenSchema.schema);
      await oldDatabase.open();
      await oldDatabase.table(StorageSchemata.OBJECT_STORE.CLIENTS).put(legacyLocalClient, 'a-legacy');
      await oldDatabase.table(StorageSchemata.OBJECT_STORE.CLIENTS).put(existingReservedClient, 'local_identity');
      oldDatabase.close();

      const upgrade = versionElevenSchema.upgrade;
      assertNotNullOrUndefined(upgrade);
      upgradedDatabase.version(versionTenSchema.version).stores(versionTenSchema.schema);
      upgradedDatabase
        .version(versionElevenSchema.version)
        .stores(versionElevenSchema.schema)
        .upgrade(transaction => {
          return upgrade(transaction, upgradedDatabase);
        });

      await upgradedDatabase.open();

      const clients = upgradedDatabase.table(StorageSchemata.OBJECT_STORE.CLIENTS);
      const rekeyedLocalClient = await clients.get('local_identity');
      const deletedLegacyClient = await clients.get('a-legacy');

      expect(rekeyedLocalClient).toEqual(legacyLocalClient);
      expect(deletedLegacyClient).toBeUndefined();
    } finally {
      oldDatabase.close();
      await upgradedDatabase.delete();
    }
  });
});

describe('historical storage schema version seven', () => {
  it.each<[string, unknown]>([
    ['null', null],
    ['false', false],
    ['0', 0],
    ['NaN', NaN],
    ['""', ''],
    ['undefined', undefined],
    ['{}', {}],
    ['{"content": "mapped-content"}', {content: 'mapped-content'}],
  ])('preserves upgrade output for legacy mapped value %s', async (_mappedValueLabel, mapped) => {
    const databaseName = 'schema-seven-truthiness-test';
    const storeName = StorageSchemata.OBJECT_STORE.CONVERSATION_EVENTS;
    const historicalSchema = ', conversation, time, type';
    const indexedDBFactory = new IDBFactory();
    const oldDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    const upgradedDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
    try {
      const migration = StorageSchemata.SCHEMATA.filter(schema => {
        return schema.version === 7;
      }).at(0);
      assertNotNullOrUndefined(migration);
      const upgrade = migration.upgrade;
      assertNotNullOrUndefined(upgrade);

      oldDatabase.version(6).stores({[storeName]: historicalSchema});
      await oldDatabase.open();
      await oldDatabase.table(storeName).put(
        {
          conversation: 'conversation-id',
          time: '2026-09-30T10:00:00.000Z',
          type: 'conversation.message-add',
          mapped,
          raw: {content: 'raw-content'},
          meta: {timestamp: 1},
          retained: 'original-content',
        },
        'event-key',
      );
      oldDatabase.close();

      upgradedDatabase.version(6).stores({[storeName]: historicalSchema});
      upgradedDatabase
        .version(7)
        .stores(migration.schema)
        .upgrade(transaction => {
          return upgrade(transaction);
        });
      await upgradedDatabase.open();
      const actualRecord = await upgradedDatabase.table(storeName).get('event-key');

      expect(actualRecord).toEqual({
        conversation: 'conversation-id',
        time: '2026-09-30T10:00:00.000Z',
        type: 'conversation.message-add',
        retained: 'original-content',
      });
    } finally {
      oldDatabase.close();
      await upgradedDatabase.delete();
    }
  });
});

describe('storage schema version twenty-two', () => {
  it.each(['database upgrade', 'backup import'] as const)(
    'deletes stored migration notices during %s and preserves actionable warnings and conversation state',
    async mode => {
      const indexedDBFactory = new IDBFactory();
      const databaseName = `schema-twenty-two-${mode}`;
      const oldDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
      const upgradedDatabase = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange});
      const migration = getStorageSchemaForVersion(22);
      const upgrade = migration.upgrade;
      assertNotNullOrUndefined(upgrade);
      const removedEvents = [
        {id: 'mixed', type: 'conversation.protocol-update', data: {protocol: 'mixed'}},
        {id: 'mls', type: 'conversation.protocol-update', data: {protocol: 'mls'}},
        {id: 'one-to-one', type: 'conversation.one2one-migrated-to-mls'},
      ];
      const retainedEvents = [
        {id: 'message', type: 'conversation.message-add', data: {content: 'Hello'}},
        {id: 'missed-migration', type: 'conversation.joined-after-mls-migration'},
        {id: 'ongoing-call', type: 'conversation.mls-migration-ongoing-call'},
        {id: 'recovery', type: 'conversation.mls-conversation-recovered'},
      ];
      const conversation = {id: 'conversation-id', last_event_timestamp: 123, archived_state: true};
      const stores = [StorageSchemata.OBJECT_STORE.EVENTS, StorageSchemata.OBJECT_STORE.CONVERSATION_EVENTS];

      try {
        for (const {version, schema} of StorageSchemata.SCHEMATA.filter(schema => {
          return schema.version <= 21;
        })) {
          oldDatabase.version(version).stores(schema);
          upgradedDatabase.version(version).stores(schema);
        }
        await oldDatabase.open();
        for (const store of stores) {
          for (const event of [...retainedEvents, ...removedEvents]) {
            const record = {...event, conversation: conversation.id, time: '2026-11-01T10:00:00.000Z'};
            if (store === StorageSchemata.OBJECT_STORE.EVENTS) {
              await oldDatabase.table(store).add(record);
            } else {
              await oldDatabase.table(store).put(record, event.id);
            }
          }
        }
        await oldDatabase.table(StorageSchemata.OBJECT_STORE.CONVERSATIONS).put(conversation, conversation.id);
        oldDatabase.close();

        if (mode === 'database upgrade') {
          upgradedDatabase.version(22).stores(migration.schema).upgrade(upgrade);
        }
        await upgradedDatabase.open();
        if (mode === 'backup import') {
          await upgradedDatabase.transaction('rw', upgradedDatabase.tables, upgrade);
        }
        // Re-running the cleanup after a backup import is safe.
        await upgradedDatabase.transaction('rw', upgradedDatabase.tables, upgrade);

        for (const store of stores) {
          const events = await upgradedDatabase.table(store).toArray();
          expect(
            events
              .map(event => {
                return event.id;
              })
              .toSorted(),
          ).toEqual(
            retainedEvents
              .map(event => {
                return event.id;
              })
              .toSorted(),
          );
          expect(
            events.find(event => {
              return event.id === 'message';
            })?.data,
          ).toEqual({content: 'Hello'});
        }
        expect(await upgradedDatabase.table(StorageSchemata.OBJECT_STORE.CONVERSATIONS).get(conversation.id)).toEqual(
          conversation,
        );
      } finally {
        oldDatabase.close();
        await upgradedDatabase.delete();
      }
    },
  );
});
