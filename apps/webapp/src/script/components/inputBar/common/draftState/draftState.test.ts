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

import '../../../../util/test/mock/wireEnvMock';

import type {MessageRepository} from '../../../../repositories/conversation/messageRepository';
import type {Conversation} from '../../../../repositories/entity/conversation';
import type {StorageRepository} from '../../../../repositories/storage/storageRepository';

import {loadDraftState} from './draftState';
import {describe, expect, it} from 'vitest';

describe('loadDraftState', () => {
  it('returns undefined when a stored draft has no edited message', async () => {
    const conversation = {id: 'conversation-id'} as Conversation;
    const storageRepository = {
      storageService: {
        loadFromSimpleStorage: async (storageKey: string) => {
          if (storageKey === 'z.storage.StorageKey.CONVERSATION.INPUT|conversation-id') {
            return {editorState: '{}', plainMessage: 'draft message'};
          }

          return undefined;
        },
      },
    } as unknown as StorageRepository;
    const messageRepository = {} as MessageRepository;

    const draftState = await loadDraftState(conversation, storageRepository, messageRepository);

    expect(draftState.editedMessage).toBeUndefined();
    expect(draftState.plainMessage).toBe('draft message');
  });
});
