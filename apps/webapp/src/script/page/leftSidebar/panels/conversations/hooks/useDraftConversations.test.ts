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

import '../../../../../../../test/vitest/reactTestSetup';

import {act, renderHook, waitFor} from '@testing-library/react';
import {amplify} from 'amplify';

import {DRAFT_STATE_CHANGED_EVENT} from '../../../../../components/inputBar/common/draftState/draftState';
import type {Conversation} from '../../../../../repositories/entity/conversation';
import {StorageKey} from '../../../../../repositories/storage/storageKey';

import {useDraftConversations} from './useDraftConversations';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

describe('useDraftConversations', () => {
  const draftConversation = {id: 'draft-conversation'} as Conversation;
  const otherConversation = {id: 'other-conversation'} as Conversation;
  const draftKey = `__amplify__${StorageKey.CONVERSATION.INPUT}|${draftConversation.id}`;
  let originalDraft: string | null;

  afterEach(() => {
    if (originalDraft === null) {
      localStorage.removeItem(draftKey);

      return;
    }

    localStorage.setItem(draftKey, originalDraft);
  });

  beforeEach(() => {
    originalDraft = localStorage.getItem(draftKey);
    localStorage.removeItem(draftKey);
  });

  it('returns conversations with drafts on initial check', async () => {
    const draftData = JSON.stringify({data: {plainMessage: 'Hello'}});
    localStorage.setItem(draftKey, draftData);

    const {result, unmount} = renderHook(() => {
      return useDraftConversations([draftConversation, otherConversation]);
    });

    try {
      await waitFor(() => {
        expect(result.current).toEqual([draftConversation]);
      });
    } finally {
      unmount();
    }
  });

  it('updates when a draft change event is published', async () => {
    const {result, unmount} = renderHook(() => {
      return useDraftConversations([draftConversation]);
    });

    try {
      await waitFor(() => {
        expect(result.current).toEqual([]);
      });
      localStorage.setItem(draftKey, JSON.stringify({data: {plainMessage: 'Later'}}));
      act(() => {
        amplify.publish(DRAFT_STATE_CHANGED_EVENT, draftConversation.id);
      });
      await waitFor(() => {
        expect(result.current).toEqual([draftConversation]);
      });
    } finally {
      unmount();
    }
  });
});
