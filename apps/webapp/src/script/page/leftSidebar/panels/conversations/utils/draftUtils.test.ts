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

/** @vitest-environment jsdom */

import '../../../../../util/test/mock/wireEnvMock';

import type {Conversation} from '../../../../../repositories/entity/conversation';
import {StorageKey} from '../../../../../repositories/storage/storageKey';

import {conversationHasDraft} from './draftUtils';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

const conversation = {id: 'draft-conversation'} as Conversation;
const storageKey = `__amplify__${StorageKey.CONVERSATION.INPUT}|${conversation.id}`;

describe('conversationHasDraft', () => {
  let originalDraftData: string | null;

  beforeEach(() => {
    originalDraftData = localStorage.getItem(storageKey);
    localStorage.removeItem(storageKey);
  });

  afterEach(() => {
    if (originalDraftData === null) {
      localStorage.removeItem(storageKey);

      return;
    }

    localStorage.setItem(storageKey, originalDraftData);
  });

  it('returns false when no draft data exists', () => {
    expect(conversationHasDraft(conversation)).toBe(false);
  });

  it('returns false when draft data has no content', () => {
    const draftData = JSON.stringify({data: {plainMessage: '   '}});

    localStorage.setItem(storageKey, draftData);

    expect(conversationHasDraft(conversation)).toBe(false);
  });

  it('returns true when draft data has content', () => {
    const draftData = JSON.stringify({data: {plainMessage: 'Hello'}});

    localStorage.setItem(storageKey, draftData);

    expect(conversationHasDraft(conversation)).toBe(true);
  });

  it('returns false when draft data is malformed', () => {
    localStorage.setItem(storageKey, 'not-json');

    expect(conversationHasDraft(conversation)).toBe(false);
  });
});
