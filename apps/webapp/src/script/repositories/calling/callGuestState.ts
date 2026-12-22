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
import ko from 'knockout';

import type {CallGuest} from '../../apiClient/conversation/callGuest';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {matchQualifiedIds} from '../../util/qualifiedId';

type CallGuestsByConversation = Readonly<Record<string, readonly CallGuest[]>>;

const noGuests: readonly CallGuest[] = [];

/** An invitation with an unreadable expiry is considered expired */
const isActive = (guest: CallGuest, now: number): boolean => {
  const expiresAt = Date.parse(guest.expires_at);
  return Number.isFinite(expiresAt) && expiresAt > now;
};

export const serializeCallGuestConversationId = ({id, domain}: QualifiedId): string => {
  return `${id}@${domain}`;
};

/**
 * State of the call guests: users invited into the call of a 1:1 conversation without joining the conversation.
 *
 * - On the side of the conversation members, it holds the current guests of every 1:1 conversation.
 * - A guest knows nothing here: whether the self user is a guest of a call is told by the call itself.
 *
 * It depends on nothing of the app on purpose: both the calling repository and the call controls use it.
 */
export type CallGuestState = {
  readonly guestsByConversation: ko.Observable<CallGuestsByConversation>;
  readonly getGuests: (conversationId: QualifiedId) => readonly CallGuest[];
  readonly setGuests: (conversationId: QualifiedId, guests: readonly CallGuest[]) => readonly CallGuest[];
  /** Whether the user is a guest of the call, and the invitation did not expire yet when `now` is given */
  readonly isGuest: (conversationId: QualifiedId, userId: QualifiedId, now?: number) => boolean;
  /** The guests whose invitation did not expire at `now` */
  readonly getActiveGuests: (conversationId: QualifiedId, now: number) => readonly CallGuest[];
  readonly addGuests: (conversationId: QualifiedId, guests: readonly CallGuest[]) => readonly CallGuest[];
  readonly removeGuests: (conversationId: QualifiedId, userIds: readonly QualifiedId[]) => readonly CallGuest[];
  /** Whether the backend supports call guests, set once the backend API version is known */
  readonly isSupportedByBackend: ko.Observable<boolean>;
};

export const createCallGuestState = (): CallGuestState => {
  const guestsByConversation = ko.observable<CallGuestsByConversation>({});

  /** Without federation, AVS names conversations without their domain: such an id matches the conversation by id */
  const getGuests = (conversationId: QualifiedId): readonly CallGuest[] => {
    const guests = guestsByConversation();
    const exactGuests = guests[serializeCallGuestConversationId(conversationId)];
    if (!isUndefined(exactGuests) || conversationId.domain !== '') {
      return exactGuests ?? noGuests;
    }
    const keyPrefix = `${conversationId.id}@`;
    const entry = Object.entries(guests).find(([key]) => {
      return key.startsWith(keyPrefix);
    });
    return entry?.[1] ?? noGuests;
  };

  /** Replaces the guests of a conversation, e.g. with the full list returned by the backend */
  const setGuests = (conversationId: QualifiedId, guests: readonly CallGuest[]): readonly CallGuest[] => {
    const key = serializeCallGuestConversationId(conversationId);
    const {[key]: _previousGuests, ...otherConversations} = guestsByConversation();
    guestsByConversation(guests.length > 0 ? {...otherConversations, [key]: [...guests]} : otherConversations);
    return getGuests(conversationId);
  };

  const withoutUsers = (guests: readonly CallGuest[], userIds: readonly QualifiedId[]): CallGuest[] => {
    return guests.filter(guest => {
      return !userIds.some(userId => {
        return matchQualifiedIds(guest.qualified_id, userId);
      });
    });
  };

  return {
    guestsByConversation,
    getGuests,
    setGuests,

    isGuest(conversationId: QualifiedId, userId: QualifiedId, now?: number): boolean {
      return getGuests(conversationId).some(guest => {
        return matchQualifiedIds(guest.qualified_id, userId) && (now === undefined || isActive(guest, now));
      });
    },

    getActiveGuests(conversationId: QualifiedId, now: number): readonly CallGuest[] {
      return getGuests(conversationId).filter(guest => {
        return isActive(guest, now);
      });
    },

    /** Adds guests to a conversation, a guest that is already known is updated */
    addGuests(conversationId: QualifiedId, guests: readonly CallGuest[]): readonly CallGuest[] {
      const remainingGuests = withoutUsers(
        getGuests(conversationId),
        guests.map(guest => {
          return guest.qualified_id;
        }),
      );
      return setGuests(conversationId, [...remainingGuests, ...guests]);
    },

    removeGuests(conversationId: QualifiedId, userIds: readonly QualifiedId[]): readonly CallGuest[] {
      return setGuests(conversationId, withoutUsers(getGuests(conversationId), userIds));
    },

    isSupportedByBackend: ko.observable(false),
  };
};

/** The call guests of the running app, shared by the calling repository and the call controls */
export const appCallGuestState: CallGuestState = createCallGuestState();
