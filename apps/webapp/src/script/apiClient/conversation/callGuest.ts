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

import {z} from 'zod';

import {SUBCONVERSATION_ID} from './subconversation';

import type {QualifiedId} from '../user/qualifiedId';

/** Call guests come with API versions where ids are always qualified: an empty domain would match any domain */
const qualifiedIdSchema = z.object({
  id: z.string().min(1),
  domain: z.string().min(1),
});

/** Upper bound of the lists of a single event or response, far above any configured guest limit */
const maxCallGuestsPerList = 128;

/**
 * A user invited into the call of a 1:1 conversation without joining the conversation itself.
 * Guests are only ever members of the conference subconversation.
 */
const callGuestSchema = z.object({
  qualified_id: qualifiedIdSchema,
  inviter: qualifiedIdSchema,
  created_at: z.string(),
  expires_at: z.string(),
});

export type CallGuest = z.infer<typeof callGuestSchema>;

export const callGuestListSchema = z.object({
  guests: z.array(callGuestSchema).max(maxCallGuestsPerList),
});

export type CallGuestList = z.infer<typeof callGuestListSchema>;

export type CallGuestsAddPayload = {
  qualified_users: QualifiedId[];
};

export const conversationCallGuestAddDataSchema = z.object({
  subconv: z.enum(SUBCONVERSATION_ID),
  guests: z.array(callGuestSchema).max(maxCallGuestsPerList),
});

export type ConversationCallGuestAddData = z.infer<typeof conversationCallGuestAddDataSchema>;

export const conversationCallGuestRemoveDataSchema = z.object({
  subconv: z.enum(SUBCONVERSATION_ID),
  qualified_users: z.array(qualifiedIdSchema).max(maxCallGuestsPerList),
});

export type ConversationCallGuestRemoveData = z.infer<typeof conversationCallGuestRemoveDataSchema>;
