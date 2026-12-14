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

import 'core-js/stable/structured-clone';
import 'fake-indexeddb/auto';

import {v4 as uuidv4} from 'uuid';
import {afterEach, describe, expect, it} from 'vitest';

import {fromStoredFile, toStoredFile} from './storedFile';

import {loadFileBuffer} from '../../util/util';
import {EventService} from '../event/eventService';
import type {DexieDatabase} from '../storage/dexieDatabase';
import type {EventRecord} from '../storage/record/eventRecord';
import {StorageService} from '../storage/storageService';
import {createStorageEngine, DatabaseTypes} from '../../service/storeEngineProvider';

/** The event storage of the app, on the storage engine that the app creates with encryption at rest on or off */
async function openEventService(isEncrypted: boolean): Promise<{db: DexieDatabase; eventService: EventService}> {
  const key = isEncrypted ? new Uint8Array(32).fill(7) : undefined;
  const engine = await createStorageEngine(`stored-file-${uuidv4()}`, DatabaseTypes.PERMANENT, {key});
  const storageService = new StorageService();
  storageService.init(engine);
  return {db: storageService.db as DexieDatabase, eventService: new EventService(storageService)};
}

async function textOf(file: Blob | undefined): Promise<string> {
  return new TextDecoder().decode(await loadFileBuffer(file as Blob));
}

describe('storedFile', () => {
  let db: DexieDatabase | undefined;

  afterEach(async () => {
    await db?.delete();
  });

  async function storeAndLoad(isEncrypted: boolean, fileData: unknown): Promise<unknown> {
    const opened = await openEventService(isEncrypted);
    db = opened.db;
    const primaryKey = await db.events.add({conversation: 'conversation-1', id: 'asset-1'} as EventRecord);
    await opened.eventService.updateEvent(primaryKey as unknown as string, {fileData} as object);
    return (await opened.eventService.loadEvent('conversation-1', 'asset-1'))?.fileData;
  }

  it.each([
    ['with', true],
    ['without', false],
  ])('keeps the bytes, name and type of a file readable %s encryption at rest', async (_name, isEncrypted) => {
    const file = new File(['hello bytes'], 'notes.txt', {type: 'text/plain', lastModified: 42});

    const loaded = fromStoredFile(await storeAndLoad(isEncrypted, await toStoredFile(file)));

    expect(loaded).toBeInstanceOf(File);
    expect(loaded).toMatchObject({name: 'notes.txt', type: 'text/plain', lastModified: 42, size: 11});
    expect(await textOf(loaded)).toBe('hello bytes');
  });

  it('keeps a Blob without a name as a Blob', async () => {
    const loaded = fromStoredFile(await storeAndLoad(true, await toStoredFile(new Blob(['blob'], {type: 'a/b'}))));

    expect(loaded).not.toBeInstanceOf(File);
    expect(loaded?.type).toBe('a/b');
    expect(await textOf(loaded)).toBe('blob');
  });

  it('finds no file in a Blob that the encryption at rest kept before', async () => {
    const stored = await storeAndLoad(true, new File(['hello bytes'], 'notes.txt'));

    expect(stored).toEqual({});
    expect(fromStoredFile(stored)).toBeUndefined();
  });

  it('still reads a Blob that a database without encryption kept before', () => {
    const file = new File(['hello bytes'], 'notes.txt');

    expect(fromStoredFile(file)).toBe(file);
  });

  it.each([undefined, null, {}, {bytes: [1, 2]}, {bytes: new Uint8Array([1])}])('finds no file in %j', fileData => {
    expect(fromStoredFile(fileData)).toBeUndefined();
  });
});
