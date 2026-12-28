/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import type {ConversationCallGuestAddData, ConversationCallGuestRemoveData} from '../conversation/callGuest';
import type {ConversationAccessUpdateData} from '../conversation/data/conversationAccessUpdateData';
import {ConversationAddPermissionUpdateData} from '../conversation/data/conversationAddPermissionUpdateData';
import {ConversationAdminlessDeleteReminderData} from '../conversation/data/conversationAdminlessDeleteReminderData';
import type {ConversationCodeUpdateData} from '../conversation/data/conversationCodeUpdateData';
import type {ConversationConnectRequestData} from '../conversation/data/conversationConnectRequestData';
import type {ConversationCreateData} from '../conversation/data/conversationCreateData';
import type {ConversationMemberJoinData} from '../conversation/data/conversationMemberJoinData';
import type {ConversationMemberLeaveData} from '../conversation/data/conversationMemberLeaveData';
import type {ConversationMemberUpdateData} from '../conversation/data/conversationMemberUpdateData';
import type {ConversationMessageTimerUpdateData} from '../conversation/data/conversationMessageTimerUpdateData';
import type {ConversationMLSMessageAddData} from '../conversation/data/conversationMlsMessageAddData';
import {ConversationMLSResetData} from '../conversation/data/conversationMlsResetData';
import type {ConversationMLSWelcomeData} from '../conversation/data/conversationMlsWelcomeData';
import type {ConversationOtrMessageAddData} from '../conversation/data/conversationOtrMessageAddData';
import {ConversationProtocolUpdateData} from '../conversation/data/conversationProtocolUpdateData';
import type {ConversationReceiptModeUpdateData} from '../conversation/data/conversationReceiptModeUpdateData';
import type {ConversationRenameData} from '../conversation/data/conversationRenameData';
import type {ConversationTypingData} from '../conversation/data/conversationTypingData';
import {SUBCONVERSATION_ID} from '../conversation/subconversation';
import type {QualifiedId} from '../user/qualifiedId';

export enum CONVERSATION_EVENT {
  ACCESS_UPDATE = 'conversation.access-update',
  CALL_GUEST_ADD = 'conversation.call-guest-add',
  CALL_GUEST_REMOVE = 'conversation.call-guest-remove',
  PROTOCOL_UPDATE = 'conversation.protocol-update',
  CODE_DELETE = 'conversation.code-delete',
  CODE_UPDATE = 'conversation.code-update',
  CONNECT_REQUEST = 'conversation.connect-request',
  CREATE = 'conversation.create',
  CREATE_MEETING = 'conversation.create-meeting',
  DELETE = 'conversation.delete',
  DELETE_MEETING = 'conversation.delete-meeting',
  SYSTEM_DELETE = 'conversation.system.delete',
  ADMINLESS_DELETE_REMINDER = 'conversation.adminless-reminder',
  SYSTEM_ADMINLESS_DELETE_REMINDER = 'conversation.system.adminless-reminder',
  MEMBER_JOIN = 'conversation.member-join',
  MEMBER_LEAVE = 'conversation.member-leave',
  MEMBER_UPDATE = 'conversation.member-update',
  SYSTEM_MEMBER_UPDATE = 'conversation.system.member-update',
  MESSAGE_TIMER_UPDATE = 'conversation.message-timer-update',
  OTR_MESSAGE_ADD = 'conversation.otr-message-add',
  MLS_MESSAGE_ADD = 'conversation.mls-message-add',
  MLS_WELCOME_MESSAGE = 'conversation.mls-welcome',
  MLS_RESET = 'conversation.mls-reset',
  RECEIPT_MODE_UPDATE = 'conversation.receipt-mode-update',
  ADD_PERMISSION_UPDATE = 'conversation.add-permission-update',
  RENAME = 'conversation.rename',
  TYPING = 'conversation.typing',
}

export type ConversationEventData =
  | ConversationAccessUpdateData
  | ConversationCallGuestAddData
  | ConversationCallGuestRemoveData
  | ConversationProtocolUpdateData
  | ConversationCodeUpdateData
  | ConversationConnectRequestData
  | ConversationCreateData
  | ConversationMemberJoinData
  | ConversationMemberLeaveData
  | ConversationMemberUpdateData
  | ConversationMessageTimerUpdateData
  | ConversationOtrMessageAddData
  | ConversationMLSWelcomeData
  | ConversationMLSMessageAddData
  | ConversationMLSResetData
  | ConversationReceiptModeUpdateData
  | ConversationRenameData
  | ConversationTypingData
  | ConversationAddPermissionUpdateData
  | ConversationAdminlessDeleteReminderData
  | null;

export type ConversationEvent =
  | ConversationAccessUpdateEvent
  | ConversationCallGuestAddEvent
  | ConversationCallGuestRemoveEvent
  | ConversationProtocolUpdateEvent
  | ConversationCodeDeleteEvent
  | ConversationConnectRequestEvent
  | ConversationCreateEvent
  | ConversationCreateMeetingEvent
  | ConversationDeleteEvent
  | ConversationDeleteMeetingEvent
  | ConversationAdminlessDeleteReminderEvent
  | ConversationMemberJoinEvent
  | ConversationMemberLeaveEvent
  | ConversationMemberUpdateEvent
  | ConversationMessageTimerUpdateEvent
  | ConversationOtrMessageAddEvent
  | ConversationMLSMessageAddEvent
  | ConversationMLSResetEvent
  | ConversationMLSWelcomeEvent
  | ConversationReceiptModeUpdateEvent
  | ConversationRenameEvent
  | ConversationTypingEvent
  | ConversationAddPermissionUpdateEvent;

export interface BaseConversationEvent {
  conversation: string;
  data: ConversationEventData;
  from: string;
  qualified_conversation?: QualifiedId;
  qualified_from?: QualifiedId;
  time: string;
  server_time?: string;
  type: CONVERSATION_EVENT;
}

export interface ConversationAccessUpdateEvent extends BaseConversationEvent {
  data: ConversationAccessUpdateData;
  type: CONVERSATION_EVENT.ACCESS_UPDATE;
}

/** Users were invited into the call of a 1:1 conversation. Sent to the conversation members and to the guests. */
export interface ConversationCallGuestAddEvent extends BaseConversationEvent {
  data: ConversationCallGuestAddData;
  type: CONVERSATION_EVENT.CALL_GUEST_ADD;
}

/** Call guests were removed from the call of a 1:1 conversation. Sent to the conversation members and to the guests. */
export interface ConversationCallGuestRemoveEvent extends BaseConversationEvent {
  data: ConversationCallGuestRemoveData;
  type: CONVERSATION_EVENT.CALL_GUEST_REMOVE;
}

export interface ConversationProtocolUpdateEvent extends BaseConversationEvent {
  data: ConversationProtocolUpdateData;
  type: CONVERSATION_EVENT.PROTOCOL_UPDATE;
}

export interface ConversationCodeDeleteEvent extends BaseConversationEvent {
  data: null;
  type: CONVERSATION_EVENT.CODE_DELETE;
}

export interface ConversationCodeUpdateEvent extends BaseConversationEvent {
  data: ConversationCodeUpdateData;
  type: CONVERSATION_EVENT.CODE_UPDATE;
}

export interface ConversationConnectRequestEvent extends BaseConversationEvent {
  data: ConversationConnectRequestData;
  type: CONVERSATION_EVENT.CONNECT_REQUEST;
}

export interface ConversationCreateEvent extends BaseConversationEvent {
  data: ConversationCreateData;
  type: CONVERSATION_EVENT.CREATE;
}

export interface ConversationCreateMeetingEvent extends BaseConversationEvent {
  data: ConversationCreateData;
  type: CONVERSATION_EVENT.CREATE_MEETING;
}

export interface ConversationDeleteEvent extends Omit<BaseConversationEvent, 'from'> {
  data: null;
  /** Not present for backend/system-initiated deletions, e.g. `conversation.system.delete`. */
  from?: string;
  type: CONVERSATION_EVENT.DELETE | CONVERSATION_EVENT.SYSTEM_DELETE;
}

export interface ConversationDeleteMeetingEvent extends Omit<BaseConversationEvent, 'from'> {
  data: null;
  /** Not present for backend/system-initiated deletions. */
  from?: string;
  type: CONVERSATION_EVENT.DELETE_MEETING;
}

export interface ConversationAdminlessDeleteReminderEvent extends Omit<BaseConversationEvent, 'from'> {
  data: ConversationAdminlessDeleteReminderData;
  /** Not present for backend/system-initiated reminders, e.g. `conversation.system.adminless-reminder`. */
  from?: string;
  type: CONVERSATION_EVENT.ADMINLESS_DELETE_REMINDER | CONVERSATION_EVENT.SYSTEM_ADMINLESS_DELETE_REMINDER;
}

export interface ConversationMemberJoinEvent extends BaseConversationEvent {
  data: ConversationMemberJoinData;
  type: CONVERSATION_EVENT.MEMBER_JOIN;
}

export interface ConversationMemberLeaveEvent extends BaseConversationEvent {
  data: ConversationMemberLeaveData;
  type: CONVERSATION_EVENT.MEMBER_LEAVE;
}

export interface ConversationMemberUpdateEvent extends Omit<BaseConversationEvent, 'from'> {
  data: ConversationMemberUpdateData;
  /** Not present for backend/system-initiated updates, e.g. `conversation.system.member-update`. */
  from?: string;
  type: CONVERSATION_EVENT.MEMBER_UPDATE | CONVERSATION_EVENT.SYSTEM_MEMBER_UPDATE;
}

export interface ConversationMessageTimerUpdateEvent extends BaseConversationEvent {
  data: ConversationMessageTimerUpdateData;
  type: CONVERSATION_EVENT.MESSAGE_TIMER_UPDATE;
}

export interface ConversationOtrMessageAddEvent extends BaseConversationEvent {
  data: ConversationOtrMessageAddData;
  type: CONVERSATION_EVENT.OTR_MESSAGE_ADD;
}

export interface ConversationMLSMessageAddEvent extends BaseConversationEvent {
  data: ConversationMLSMessageAddData;
  type: CONVERSATION_EVENT.MLS_MESSAGE_ADD;
  /** if the message is sent in a subconversation, there is the identifier of the subconversation */
  subconv?: SUBCONVERSATION_ID;
  senderClientId: string;
}

export interface ConversationMLSWelcomeEvent extends BaseConversationEvent {
  data: ConversationMLSWelcomeData;
  type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE;
}

export interface ConversationMLSResetEvent extends BaseConversationEvent {
  data: ConversationMLSResetData;
  type: CONVERSATION_EVENT.MLS_RESET;
}

export interface ConversationReceiptModeUpdateEvent extends BaseConversationEvent {
  data: ConversationReceiptModeUpdateData;
  type: CONVERSATION_EVENT.RECEIPT_MODE_UPDATE;
}

export interface ConversationRenameEvent extends BaseConversationEvent {
  data: ConversationRenameData;
  type: CONVERSATION_EVENT.RENAME;
}

export interface ConversationTypingEvent extends BaseConversationEvent {
  data: ConversationTypingData;
  type: CONVERSATION_EVENT.TYPING;
}

export interface ConversationAddPermissionUpdateEvent extends BaseConversationEvent {
  data: ConversationAddPermissionUpdateData;
  type: CONVERSATION_EVENT.ADD_PERMISSION_UPDATE;
}
