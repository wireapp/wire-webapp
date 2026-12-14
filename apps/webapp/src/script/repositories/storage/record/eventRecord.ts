/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import type {QualifiedUserClients} from '../../../apiClient/conversation/qualifiedUserClients';
import type {ConversationEvent} from '../../../apiClient/event/conversationEvent';
import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import type {ReactionType} from '../../../core/conversation/reactionType';
import {StatusType} from '../../../message/statusType';
import type {ClientConversationEvent} from '../../conversation/eventBuilder/eventBuilder';
import type {FailedReason} from '../../conversation/outbox/failedReason';
import type {StoredFile} from '../../conversation/storedFile';

export interface ReadReceipt {
  domain?: string;
  time: string;
  userId: string;
}

export interface AssetRecord {
  domain?: string;
  key?: string;
  otr_key: Uint8Array;
  sha256: Uint8Array;
  token?: string;
}

/** @deprecated as of Oct 2023, this is the old format we stored reactions in */
export type UserReactionMap = {[userId: string]: ReactionType};
export type ReactionMap = [reaction: string, userIds: QualifiedId[]][];

/**
 * Represent an event that has been sent by the current device
 */
type SentEvent = {
  /** sending status of the event*/
  status: StatusType;
  /** Set together with a failed status; a `declined` message is never sent again until it is queued anew */
  failed_reason?: FailedReason;
  /** The time the message was written at, kept when the send replaces `time` with the server's; never sent over the wire */
  written_time?: string;
  /**
   * The file of an asset that is not sent yet, read with `fromStoredFile`; undefined once the message is sent.
   * Records written before kept the Blob itself, which the encryption at rest turned into `{}`.
   */
  fileData?: StoredFile | Blob;
  failedToSend?: {
    queue?: QualifiedUserClients | QualifiedId[];
    failed?: QualifiedId[];
  };
};

/** represents an event that was saved to the DB */
export type StoredEvent<T> = {
  /** Only used with IndexedDB table 'event' */
  primary_key: string;
  category: number;
  id?: string;
  /** if the message is ephemeral, that's the amount of time it should be displayed to the user
   * the different types are
   *  - string: a datestring
   *  - number: a timestamp
   *  - boolean: indicate it has been consumed
   */
  ephemeral_expires?: number | boolean | string;
  ephemeral_started?: number;
  ephemeral_time?: string;
  /** some events are updated sequentially and we keep track of a version */
  version?: number;
} & Partial<SentEvent> & {
    [K in keyof T]: T[K];
  };

export type EventRecord = StoredEvent<ConversationEvent | ClientConversationEvent>;

/** @deprecated This is the old swallow-all type. Use the EventRecord Discriminated Union Type instead */
export type LegacyEventRecord<T = any> = {
  client?: {time: string};
  connection?: {lastUpdate: string};
  content?: string;
  conversation: string;
  data?: T;
  edited_time?: string;
  error_code?: number | string;
  error?: string;
  from: string;
  from_client_id?: string;
  mentions?: string[];
  message?: string;
  previews?: string[];
  qualified_conversation?: QualifiedId;
  qualified_from?: QualifiedId;
  reactions?: ReactionMap | UserReactionMap;
  read_receipts?: ReadReceipt[];
  selected_button_id?: string;
  server_time?: string;
  /** The time as ISO date string */
  time: string;
  timestamp?: number;
  type: string;
  waiting_button_id?: string;
  senderClientId?: string;
} & Partial<StoredEvent<{}>>;

/**
 * Narrows `from` to a required `string`. Some conversation events (e.g. system-initiated deletions
 * and adminless-delete reminders) have no sender, but content-message flows that reuse
 * `EventRecord`/`ClientConversationEvent` generically always have one.
 */
export type WithSender<T extends {from?: string}> = Omit<T, 'from'> & {from: string};
