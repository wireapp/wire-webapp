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

import {cmp, Dexie, RangeSet, type IndexableType, type ObservabilitySet} from 'dexie';

import type {EventRecord} from '../storage/record/eventRecord';
import {StorageSchemata} from '../storage/storageSchemata';

type Replacement = {conversation: string; id: string};

/**
 * Session-only index of replacement IDs. Never persists decrypted fields or
 * changes IndexedDB/encryption schemas. Each conversation is scanned once on
 * its first fallback. Later commits refresh only affected primary-key ranges.
 * Writes must use Dexie so its mutation notifications can invalidate the index.
 */
export class EventReplacementIndex {
  private readonly conversations = new Set<string>();
  private readonly aliases = new Map<string, Map<string, Set<number>>>();
  private readonly records = new Map<number, Replacement>();
  private dirty = new RangeSet();
  private subscribed = false;
  private work: Promise<void> = Promise.resolve();

  constructor(readonly db: Dexie) {
    db.on('close', this.dispose);
  }

  readonly dispose = (): void => {
    Dexie.on.storagemutated.unsubscribe(this.onMutation);
    this.subscribed = false;
    this.conversations.clear();
    this.aliases.clear();
    this.records.clear();
    this.dirty = new RangeSet();
  };

  private readonly onMutation = (parts: ObservabilitySet): void => {
    const prefix = `idb://${this.db.name}/${StorageSchemata.OBJECT_STORE.EVENTS}/`;
    for (const part of [prefix, `${prefix}:dels`]) {
      const changed = parts[part] as ObservabilitySet[string] | undefined;
      if (changed !== undefined) {
        this.dirty.add(changed);
      }
    }
    if ((parts.all as ObservabilitySet[string] | undefined) !== undefined) {
      this.dirty.add({from: Dexie.minKey, to: Dexie.maxKey});
    }
  };

  private forget(key: number): void {
    const old = this.records.get(key);
    if (old === undefined) {
      return;
    }
    this.records.delete(key);
    const byId = this.aliases.get(old.conversation);
    const keys = byId?.get(old.id);
    if (byId === undefined || keys === undefined) {
      return;
    }
    keys.delete(key);
    if (keys.size === 0) {
      byId.delete(old.id);
    }
  }

  private remember(event: EventRecord): void {
    // The persisted events store has an auto-incrementing numeric primary key.
    const key = event.primary_key as unknown as number;
    this.forget(key);
    const data = event.data as {replacing_message_id?: unknown} | undefined;
    const id = data?.replacing_message_id;
    if (!this.conversations.has(event.conversation) || typeof id !== 'string' || id.length === 0) {
      return;
    }
    let byId = this.aliases.get(event.conversation);
    if (byId === undefined) {
      byId = new Map();
      this.aliases.set(event.conversation, byId);
    }
    let keys = byId.get(id);
    if (keys === undefined) {
      keys = new Set();
      byId.set(id, keys);
    }
    keys.add(key);
    this.records.set(key, {conversation: event.conversation, id});
  }

  load(conversation: string, id: string): Promise<EventRecord | undefined> {
    if (Dexie.currentTransaction?.db === this.db) {
      // An uncommitted write has not emitted a mutation notification yet.
      return this.db
        .table<EventRecord, number>(StorageSchemata.OBJECT_STORE.EVENTS)
        .where('conversation')
        .equals(conversation)
        .filter(event => {
          return (event.data as {replacing_message_id?: string} | undefined)?.replacing_message_id === id;
        })
        .first();
    }
    const result = this.work.then(async () => {
      if (!this.subscribed) {
        Dexie.on.storagemutated.subscribe(this.onMutation);
        this.subscribed = true;
      }
      const table = this.db.table<EventRecord, number>(StorageSchemata.OBJECT_STORE.EVENTS);
      if (!this.conversations.has(conversation)) {
        this.conversations.add(conversation);
        const events = await table.where('conversation').equals(conversation).toArray();
        for (const event of events) {
          this.remember(event);
        }
      }
      while (this.dirty.d > 0) {
        const changed = this.dirty;
        this.dirty = new RangeSet();
        for (const range of changed) {
          if (cmp(range.from, range.to) === 0) {
            this.forget(range.from as number);
          } else {
            for (const key of this.records.keys()) {
              if (cmp(key, range.from) >= 0 && cmp(key, range.to) <= 0) {
                this.forget(key);
              }
            }
          }
        }
        const ranges = Array.from(changed, (range): [IndexableType, IndexableType] => {
          return [range.from, range.to];
        });
        const events = await table
          .where(':id')
          .inAnyRange(ranges, {includeLowers: true, includeUppers: true})
          .toArray();
        for (const event of events) {
          this.remember(event);
        }
      }
      const keys = this.aliases.get(conversation)?.get(id);
      if (keys === undefined || keys.size === 0) {
        return undefined;
      }
      // Match the original conversation-index cursor's primary-key ordering.
      let first = Infinity;
      for (const key of keys) {
        first = Math.min(first, key);
      }
      return table.get(first);
    });
    this.work = result.then(
      () => {
        return undefined;
      },
      () => {
        return this.dispose();
      },
    );
    return result;
  }
}
