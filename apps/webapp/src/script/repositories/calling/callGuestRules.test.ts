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

import {CONV_TYPE} from '@wireapp/avs';

import {
  canManageCallGuests,
  getCallingMessageType,
  getRemainingCallGuestSlots,
  isCallGuestForwarder,
  isConferenceSetupMessageType,
  isInvitationOfCall,
  isMessageTypeAcceptedFromCallGuest,
  isMessageTypeForCallGuests,
} from './callGuestRules';

const manageableCall = {
  conversationType: CONV_TYPE.CONFERENCE_MLS,
  isOneToOneConversation: true,
  isSelfCallGuest: false,
  isCallInvitationsEnabled: true,
  isSupportedByBackend: true,
};

describe('callGuestRules', () => {
  describe('canManageCallGuests', () => {
    it('allows the members of a 1:1 conference to manage guests', () => {
      expect(canManageCallGuests(manageableCall)).toBe(true);
    });

    it.each([
      ['the call is not a conference', {conversationType: CONV_TYPE.ONEONONE}],
      ['the conversation is a group', {isOneToOneConversation: false}],
      ['the self user is a guest', {isSelfCallGuest: true}],
      ['the feature is disabled', {isCallInvitationsEnabled: false}],
      ['the backend does not support call guests', {isSupportedByBackend: false}],
    ])('refuses when %s', (_reason, override) => {
      expect(canManageCallGuests({...manageableCall, ...override})).toBe(false);
    });
  });

  describe('getCallingMessageType', () => {
    it('reads the type of a calling message', () => {
      expect(getCallingMessageType('{"type":"CONFSTART","version":"3.0"}')).toBe('CONFSTART');
    });

    it.each(['not json', 'null', '[]', '{"type":1}', '{}'])('ignores the malformed payload %s', payload => {
      expect(getCallingMessageType(payload)).toBeUndefined();
    });
  });

  it('recognizes conference announcements only', () => {
    expect(isConferenceSetupMessageType('CONFSTART')).toBe(true);
    expect(isConferenceSetupMessageType('CONFCHECK')).toBe(true);
    expect(isConferenceSetupMessageType('CONFKEY')).toBe(false);
    expect(isConferenceSetupMessageType(undefined)).toBe(false);
  });

  it.each(['CONFSTART', 'CONFCHECK', 'EMOJIS', 'HANDRAISED'])('accepts %s from call guests', type => {
    expect(isMessageTypeAcceptedFromCallGuest(type)).toBe(true);
    expect(isMessageTypeForCallGuests(type)).toBe(true);
  });

  it.each(['CONFEND', 'REMOTEKICK', 'REMOTEMUTE', 'CONFKEY', 'SETUP', 'HANGUP', 'REJECT', 'GROUPSTART', undefined])(
    'refuses %s from call guests',
    type => {
      expect(isMessageTypeAcceptedFromCallGuest(type)).toBe(false);
    },
  );

  it('lets members end the call of their guests, never moderate them', () => {
    expect(isMessageTypeForCallGuests('CONFEND')).toBe(true);
    expect(isMessageTypeForCallGuests('REMOTEKICK')).toBe(false);
    expect(isMessageTypeForCallGuests('REMOTEMUTE')).toBe(false);
    expect(isMessageTypeForCallGuests('CONFKEY')).toBe(false);
    expect(isMessageTypeForCallGuests('SETUP')).toBe(false);
  });

  describe('isInvitationOfCall', () => {
    const callStartedAt = Date.parse('2026-12-22T14:00:00Z');

    it('accepts invitations created during the call, or slightly before because of clock skew', () => {
      expect(isInvitationOfCall({created_at: '2026-12-22T14:10:00Z'}, callStartedAt)).toBe(true);
      expect(isInvitationOfCall({created_at: '2026-12-22T13:59:30Z'}, callStartedAt)).toBe(true);
    });

    it('refuses invitations of an earlier call, and unreadable ones', () => {
      expect(isInvitationOfCall({created_at: '2026-12-22T09:00:00Z'}, callStartedAt)).toBe(false);
      expect(isInvitationOfCall({created_at: 'not a date'}, callStartedAt)).toBe(false);
    });

    it('accepts every invitation when the start of the call is unknown', () => {
      expect(isInvitationOfCall({created_at: '2026-12-22T09:00:00Z'})).toBe(true);
    });
  });

  it('never reports a negative number of remaining guest slots', () => {
    expect(getRemainingCallGuestSlots(3, 1)).toBe(2);
    expect(getRemainingCallGuestSlots(1, 3)).toBe(0);
  });

  describe('isCallGuestForwarder', () => {
    const alice = {id: 'alice', domain: 'example.com'};
    const bob = {id: 'bob', domain: 'example.com'};
    const aliceClient = {userId: alice, clientId: 'alice-1'};
    const aliceOtherClient = {userId: alice, clientId: 'alice-2'};
    const bobClient = {userId: bob, clientId: 'bob-1'};
    const invitedBy = (inviter: typeof alice, createdAt: string): {inviter: typeof alice; created_at: string} => {
      return {inviter, created_at: createdAt};
    };

    it('lets only the inviter forward when both members are in the call', () => {
      const guests = [invitedBy(alice, '2026-12-22T10:00:00Z')];
      expect(isCallGuestForwarder({self: aliceClient, guests, memberClientsInCall: [bobClient]})).toBe(true);
      expect(isCallGuestForwarder({self: bobClient, guests, memberClientsInCall: [aliceClient]})).toBe(false);
    });

    it('picks the inviter of the oldest guest when both members invited someone', () => {
      const guests = [invitedBy(bob, '2026-12-22T10:05:00Z'), invitedBy(alice, '2026-12-22T10:00:00Z')];
      expect(isCallGuestForwarder({self: aliceClient, guests, memberClientsInCall: [bobClient]})).toBe(true);
      expect(isCallGuestForwarder({self: bobClient, guests, memberClientsInCall: [aliceClient]})).toBe(false);
    });

    it('agrees on one forwarder when the invitations have the same creation time', () => {
      const guests = [invitedBy(bob, '2026-12-22T10:00:00Z'), invitedBy(alice, '2026-12-22T10:00:00Z')];
      const aliceForwards = isCallGuestForwarder({self: aliceClient, guests, memberClientsInCall: [bobClient]});
      const bobForwards = isCallGuestForwarder({self: bobClient, guests, memberClientsInCall: [aliceClient]});
      expect(aliceForwards).not.toBe(bobForwards);
    });

    it('hands forwarding over to the remaining member when the inviter left the call', () => {
      const guests = [invitedBy(alice, '2026-12-22T10:00:00Z')];
      expect(isCallGuestForwarder({self: bobClient, guests, memberClientsInCall: []})).toBe(true);
    });

    it('prefers an inviter still in the call over an older invitation whose inviter left', () => {
      const guests = [invitedBy(alice, '2026-12-22T10:00:00Z'), invitedBy(bob, '2026-12-22T10:05:00Z')];
      expect(isCallGuestForwarder({self: bobClient, guests, memberClientsInCall: []})).toBe(true);
    });

    it('lets one client only forward when the inviter is in the call on two devices', () => {
      const guests = [invitedBy(alice, '2026-12-22T10:00:00Z')];
      const memberClientsInCall = [aliceClient, aliceOtherClient, bobClient];
      expect(isCallGuestForwarder({self: aliceClient, guests, memberClientsInCall})).toBe(true);
      expect(isCallGuestForwarder({self: aliceOtherClient, guests, memberClientsInCall})).toBe(false);
      expect(isCallGuestForwarder({self: bobClient, guests, memberClientsInCall})).toBe(false);
    });

    it('lets one member client only act when there is no guest', () => {
      const memberClientsInCall = [aliceClient, bobClient];
      expect(isCallGuestForwarder({self: aliceClient, guests: [], memberClientsInCall})).toBe(true);
      expect(isCallGuestForwarder({self: bobClient, guests: [], memberClientsInCall})).toBe(false);
    });
  });
});
