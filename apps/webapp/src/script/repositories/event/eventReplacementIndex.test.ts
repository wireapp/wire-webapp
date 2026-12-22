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
 */

import {Dexie} from 'dexie';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {EventReplacementIndex} from './eventReplacementIndex';

type SyntheticEvent = {
  primary_key?: number;
  id: string;
  conversation: string;
  data?: {replacing_message_id?: string};
};

describe('EventReplacementIndex', () => {
  const databases: Dexie[] = [];
  async function fixture(): Promise<{
    db: Dexie;
    table: Dexie.Table<SyntheticEvent, number>;
    index: EventReplacementIndex;
  }> {
    const db = new Dexie('event-replacement-index-test', {indexedDB: new IDBFactory(), IDBKeyRange});
    db.version(1).stores({events: '++primary_key,id,conversation'});
    await db.open();
    databases.push(db);
    return {db, table: db.table<SyntheticEvent, number>('events'), index: new EventReplacementIndex(db)};
  }
  afterEach(async () => {
    for (const db of databases.splice(0)) {
      await db.delete();
    }
  });

  it('keeps replacement IDs scoped to their conversation', async () => {
    const {table, index} = await fixture();
    await table.add({id: 'edit', conversation: 'a', data: {replacing_message_id: 'original'}});
    expect((await index.load('a', 'original'))?.id).toBe('edit');
    expect(await index.load('b', 'original')).toBeUndefined();
  });

  it('does not scan historical events again for new IDs', async () => {
    const {table, index} = await fixture();
    await table.bulkAdd(
      Array.from({length: 2000}, (_, i) => {
        return {id: `event-${i}`, conversation: 'a'};
      }),
    );
    await index.load('a', 'first-miss');
    const reading = vi.fn(record => {
      return record;
    });
    table.hook('reading', reading);
    await index.load('a', 'second-miss');
    expect(reading).not.toHaveBeenCalled();
  });

  it('refreshes only changed primary keys after edits and deletions', async () => {
    const {table, index} = await fixture();
    const key = await table.add({id: 'original', conversation: 'a'});
    await index.load('a', 'warm');
    await table.update(key, {id: 'edit', data: {replacing_message_id: 'original'}});
    expect((await index.load('a', 'original'))?.id).toBe('edit');
    await table.delete(key);
    expect(await index.load('a', 'original')).toBeUndefined();
  });

  it('does not publish aliases from an aborted transaction', async () => {
    const {db, table, index} = await fixture();
    await index.load('a', 'warm');
    await expect(
      db.transaction('rw', table, async transaction => {
        await table.add({id: 'edit', conversation: 'a', data: {replacing_message_id: 'original'}});
        transaction.abort();
      }),
    ).rejects.toBeDefined();
    expect(await index.load('a', 'original')).toBeUndefined();
  });

  it('reads uncommitted replacements inside the caller transaction', async () => {
    const {db, table, index} = await fixture();
    await index.load('a', 'warm');
    await db.transaction('rw', table, async () => {
      await table.add({id: 'edit', conversation: 'a', data: {replacing_message_id: 'original'}});
      expect((await index.load('a', 'original'))?.id).toBe('edit');
    });
  });
});
