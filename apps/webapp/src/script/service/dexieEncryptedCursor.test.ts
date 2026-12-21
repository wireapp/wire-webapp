/** @vitest-environment node */
// TweetNaCl requires cursor typed arrays to use the Node realm's Uint8Array constructor.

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

import {NON_INDEXED_FIELDS} from 'dexie-encrypted';
import {decryptWithNacl, encryptWithNacl} from 'dexie-encrypted/dist/encryptionMethods.js';
import {installHooks} from 'dexie-encrypted/dist/installHooks.js';
import {Dexie, Table} from 'dexie';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';
import {describe, expect, it} from 'vitest';

type EncryptedEvent = {
  readonly id?: number;
  readonly message: string;
};

type EncryptedEventDatabase = Dexie & {
  events: Table<EncryptedEvent, number>;
};

describe('dexie-encrypted cursor patch', () => {
  it('decrypts records returned through Dexie cursor iteration', async () => {
    const databaseName = 'dexie-encrypted-cursor-test';
    const indexedDBFactory = new IDBFactory();
    const database = new Dexie(databaseName, {indexedDB: indexedDBFactory, IDBKeyRange}) as EncryptedEventDatabase;
    const encryptionKey = new Uint8Array(32).fill(7);
    const encryptionConfig = {events: NON_INDEXED_FIELDS};

    try {
      // The public initializer also opens an unconfigured Dexie connection while migrating encryption settings.
      // These are the production encryption hooks it installs for record writes and cursor reads.
      installHooks(
        database,
        encryptionConfig,
        Promise.resolve(encryptionKey),
        encryptWithNacl,
        decryptWithNacl,
        undefined,
      );
      database.version(1).stores({events: '++id'});
      await database.open();
      await database.table<EncryptedEvent>('events').add({message: 'cursor value'});

      const actualEvents: EncryptedEvent[] = [];
      await database
        .table<EncryptedEvent>('events')
        .toCollection()
        .each(event => {
          actualEvents.push(event);
        });

      expect(actualEvents).toEqual([{id: 1, message: 'cursor value'}]);
    } finally {
      await database.delete();
    }
  });
});
