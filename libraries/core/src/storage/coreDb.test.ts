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

import {deleteDB as deleteIndexedDb, openDB as openIndexedDb} from 'idb';

import {openDB} from './coreDb';

describe('openDB', () => {
  it('queues existing blacklist entries for metadata-based recovery without removing them during upgrade', async () => {
    const dbName = 'core-db-mls-team-group-blacklist-recovery';
    const conversation = {id: 'legacy-team-group', domain: 'test-domain'};
    const previousVersion = await openIndexedDb(dbName, 7, {
      upgrade(db) {
        db.createObjectStore('conversationBlacklist');
      },
    });
    await previousVersion.put('conversationBlacklist', conversation, conversation.id);
    previousVersion.close();

    const upgraded = await openDB(dbName);
    expect(await upgraded.getAll('mlsTeamGroupBlacklistRecovery')).toEqual([conversation]);
    expect(await upgraded.getAll('conversationBlacklist')).toEqual([conversation]);

    const newEntry = {id: 'new-blacklist-entry', domain: 'test-domain'};
    await upgraded.put('conversationBlacklist', newEntry, newEntry.id);
    upgraded.close();

    const reopened = await openDB(dbName);
    expect(await reopened.getAll('mlsTeamGroupBlacklistRecovery')).toEqual([conversation]);
    reopened.close();
    await deleteIndexedDb(dbName);
  });
});
