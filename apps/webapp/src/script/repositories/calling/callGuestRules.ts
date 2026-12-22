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

import {isUndefined} from '@sindresorhus/is';

import {CONV_TYPE} from '@wireapp/avs';

import {CALL_MESSAGE_TYPE} from './enum/callMessageType';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {matchQualifiedIds} from '../../util/qualifiedId';

/** Call guests (users invited into the call of a 1:1 conversation) are supported from this API version on */
const MIN_CALL_GUESTS_API_VERSION = 20;

/** Calling message types announcing an ongoing conference, they let a newly joined client ring and join */
const CONFERENCE_SETUP_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  CALL_MESSAGE_TYPE.CONF_START,
  CALL_MESSAGE_TYPE.CONF_CHECK,
]);

/**
 * Calling message types a member accepts from a call guest, through the conference subconversation.
 * - CONFSTART/CONFCHECK: in a conference, AVS lets any participant announce the call (e.g. the client that becomes
 *   the key generator, or the one checking that the call is still going on), a guest included.
 * - EMOJIS/HANDRAISED: reactions and raised hands of the guest.
 * Anything else is refused: CONFEND (a guest does not end the call of the members), moderation (REMOTEKICK,
 * REMOTEMUTE), Proteus key exchange (CONFKEY) and the messages of direct calls, which could make a member ring again.
 */
const MESSAGE_TYPES_FROM_CALL_GUESTS: ReadonlySet<string> = new Set([
  CALL_MESSAGE_TYPE.CONF_START,
  CALL_MESSAGE_TYPE.CONF_CHECK,
  CALL_MESSAGE_TYPE.EMOJIS,
  CALL_MESSAGE_TYPE.HAND_RAISED,
]);

/**
 * Calling message types a call guest accepts through the conference subconversation, and the only ones the members
 * copy there: the announcements of the conference, its end, reactions and raised hands. Never moderation nor key
 * exchange: guests are not moderated by the members.
 */
const MESSAGE_TYPES_FOR_CALL_GUESTS: ReadonlySet<string> = new Set([
  ...MESSAGE_TYPES_FROM_CALL_GUESTS,
  CALL_MESSAGE_TYPE.CONF_END,
]);

/** Whether a member processes a calling message of this type sent by a call guest */
export const isMessageTypeAcceptedFromCallGuest = (type: string | undefined): boolean => {
  return typeof type === 'string' && MESSAGE_TYPES_FROM_CALL_GUESTS.has(type);
};

/** Whether a calling message of this type may be sent to, and processed by, a call guest */
export const isMessageTypeForCallGuests = (type: string | undefined): boolean => {
  return typeof type === 'string' && MESSAGE_TYPES_FOR_CALL_GUESTS.has(type);
};

export const isCallGuestsApiSupported = (apiVersion: number): boolean => {
  return apiVersion >= MIN_CALL_GUESTS_API_VERSION;
};

/** Whether the self user may add or remove guests of the given call */
export const canManageCallGuests = (input: {
  readonly conversationType: CONV_TYPE;
  readonly isOneToOneConversation: boolean;
  readonly isSelfCallGuest: boolean;
  readonly isCallInvitationsEnabled: boolean;
  readonly isSupportedByBackend: boolean;
}): boolean => {
  return (
    input.conversationType === CONV_TYPE.CONFERENCE_MLS &&
    input.isOneToOneConversation &&
    !input.isSelfCallGuest &&
    input.isCallInvitationsEnabled &&
    input.isSupportedByBackend
  );
};

export const isConferenceSetupMessageType = (type: unknown): boolean => {
  return typeof type === 'string' && CONFERENCE_SETUP_MESSAGE_TYPES.has(type);
};

/** Reads the type of a serialized calling message, `undefined` if it is not a calling message */
export const getCallingMessageType = (payload: string): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== 'object' || parsed === null || !('type' in parsed)) {
      return undefined;
    }
    return typeof parsed.type === 'string' ? parsed.type : undefined;
  } catch {
    return undefined;
  }
};

/** Number of guests that can still be invited */
export const getRemainingCallGuestSlots = (maxGuests: number, currentGuestsCount: number): number => {
  return Math.max(0, maxGuests - currentGuestsCount);
};

type CallGuestInvitation = {
  readonly inviter: QualifiedId;
  readonly created_at: string;
};

/** Oldest first, invitations with an unreadable creation time last; ties are broken by inviter so every client agrees */
const compareInvitations = (first: CallGuestInvitation, second: CallGuestInvitation): number => {
  const toTime = (invitation: CallGuestInvitation): number => {
    const time = Date.parse(invitation.created_at);
    return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
  };
  const timeDifference = toTime(first) - toTime(second);
  if (timeDifference !== 0 && !Number.isNaN(timeDifference)) {
    return timeDifference;
  }
  const toKey = ({inviter}: CallGuestInvitation): string => {
    return `${inviter.id}@${inviter.domain}`;
  };
  return toKey(first).localeCompare(toKey(second));
};

type CallClient = {
  readonly userId: QualifiedId;
  readonly clientId: string;
};

const compareClients = (first: CallClient, second: CallClient): number => {
  const toKey = ({userId, clientId}: CallClient): string => {
    return `${clientId}:${userId.id}@${userId.domain}`;
  };
  return toKey(first).localeCompare(toKey(second));
};

/**
 * Whether the self client forwards the calling messages of a 1:1 call to its guests (and removes the clients that
 * must not be in the call). Exactly one member client forwards, so that guests get no duplicates:
 * - the clients considered are those of the inviter of the oldest guest among the inviters still in the call,
 *   or those of every member in the call when no inviter is in it (e.g. there is no guest);
 * - among them, the one with the lowest client id forwards.
 */
export const isCallGuestForwarder = (input: {
  readonly self: CallClient;
  readonly guests: readonly CallGuestInvitation[];
  /** The clients of the members of the conversation in the call, the self client is always considered */
  readonly memberClientsInCall: readonly CallClient[];
}): boolean => {
  const candidates = [
    input.self,
    ...input.memberClientsInCall.filter(client => {
      return !(matchQualifiedIds(client.userId, input.self.userId) && client.clientId === input.self.clientId);
    }),
  ];
  const [forwardingInvitation] = input.guests
    .filter(guest => {
      return candidates.some(client => {
        return matchQualifiedIds(client.userId, guest.inviter);
      });
    })
    .toSorted(compareInvitations);
  const pool = isUndefined(forwardingInvitation)
    ? candidates
    : candidates.filter(client => {
        return matchQualifiedIds(client.userId, forwardingInvitation.inviter);
      });
  const [forwarder] = pool.toSorted(compareClients);
  return (
    !isUndefined(forwarder) &&
    matchQualifiedIds(forwarder.userId, input.self.userId) &&
    forwarder.clientId === input.self.clientId
  );
};

/** How much earlier than the start of the call an invitation may have been created and still be about that call */
const callGuestInvitationClockSkewInMilliseconds = 60_000;

/**
 * Whether an invitation was created for the current call rather than for an earlier one (invitations last longer
 * than a call). Without a known start of the call, every invitation is considered.
 */
export const isInvitationOfCall = (invitation: {readonly created_at: string}, callStartedAt?: number): boolean => {
  if (isUndefined(callStartedAt)) {
    return true;
  }
  const createdAt = Date.parse(invitation.created_at);
  return Number.isFinite(createdAt) && createdAt >= callStartedAt - callGuestInvitationClockSkewInMilliseconds;
};
