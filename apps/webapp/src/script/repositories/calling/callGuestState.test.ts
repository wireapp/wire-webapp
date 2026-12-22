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

import {describe, expect, it} from 'vitest';

import {createCallGuestState} from './callGuestState';

import type {CallGuest} from '../../apiClient/conversation/callGuest';

const conversationId = {domain: 'wire.example', id: 'conversation-id'};
const otherConversationId = {domain: 'wire.example', id: 'other-conversation-id'};

function createCallGuest(id: string, expiresAt = '2026-12-22T11:00:00.000Z'): CallGuest {
  return {
    qualified_id: {domain: 'wire.example', id},
    inviter: {domain: 'wire.example', id: 'inviter-id'},
    created_at: '2026-12-22T10:00:00.000Z',
    expires_at: expiresAt,
  };
}

describe('CallGuestState', () => {
  it('keeps the guests of each conversation apart', () => {
    const state = createCallGuestState();

    state.addGuests(conversationId, [createCallGuest('alice')]);
    state.addGuests(otherConversationId, [createCallGuest('bob')]);

    expect(state.isGuest(conversationId, {domain: 'wire.example', id: 'alice'})).toBe(true);
    expect(state.isGuest(conversationId, {domain: 'wire.example', id: 'bob'})).toBe(false);
  });

  it('updates a guest that is added again', () => {
    const state = createCallGuestState();
    state.addGuests(conversationId, [createCallGuest('alice')]);

    state.addGuests(conversationId, [createCallGuest('alice', '2026-12-22T12:00:00.000Z')]);

    expect(state.getGuests(conversationId)).toEqual([createCallGuest('alice', '2026-12-22T12:00:00.000Z')]);
  });

  it('tells apart guests whose invitation expired', () => {
    const state = createCallGuestState();
    const now = Date.parse('2026-12-22T10:30:00.000Z');
    state.addGuests(conversationId, [
      createCallGuest('alice'),
      createCallGuest('bob', '2026-12-22T10:00:00.000Z'),
      createCallGuest('carol', 'not a date'),
    ]);

    expect(state.isGuest(conversationId, {domain: 'wire.example', id: 'alice'}, now)).toBe(true);
    expect(state.isGuest(conversationId, {domain: 'wire.example', id: 'bob'}, now)).toBe(false);
    expect(state.isGuest(conversationId, {domain: 'wire.example', id: 'bob'})).toBe(true);
    expect(
      state.getActiveGuests(conversationId, now).map(guest => {
        return guest.qualified_id.id;
      }),
    ).toEqual(['alice']);
  });

  it('finds the guests of a conversation named without its domain, as AVS does without federation', () => {
    const state = createCallGuestState();
    state.addGuests(conversationId, [createCallGuest('alice')]);

    expect(state.isGuest({id: conversationId.id, domain: ''}, {domain: 'wire.example', id: 'alice'})).toBe(true);
    expect(state.getGuests({id: otherConversationId.id, domain: ''})).toEqual([]);
  });

  it('drops the conversation once its last guest is removed', () => {
    const state = createCallGuestState();
    state.addGuests(conversationId, [createCallGuest('alice')]);

    state.removeGuests(conversationId, [{domain: 'wire.example', id: 'alice'}]);

    expect(state.guestsByConversation()).toEqual({});
  });
});
