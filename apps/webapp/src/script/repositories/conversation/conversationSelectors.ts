/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {isNonEmptyString, isNull, isNullOrUndefined, isUndefined} from '@sindresorhus/is';

import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import {
  Conversation as BackendConversation,
  CONVERSATION_TYPE,
  GROUP_CONVERSATION_TYPE,
} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {Conversation} from '../entity/conversation';

export type ProteusConversation = Conversation & {protocol: CONVERSATION_PROTOCOL.PROTEUS};
export type MixedConversation = Conversation & {groupId: string; protocol: CONVERSATION_PROTOCOL.MIXED};
export type MLSConversation = Conversation & {groupId: string; protocol: CONVERSATION_PROTOCOL.MLS};
export type MLSCapableConversation = MixedConversation | MLSConversation;

export function isProteusConversation(conversation: Conversation): conversation is ProteusConversation {
  return !isNonEmptyString(conversation.groupId) && conversation.protocol === CONVERSATION_PROTOCOL.PROTEUS;
}

export function isMixedConversation(conversation: Conversation): conversation is MixedConversation {
  return isNonEmptyString(conversation.groupId) && conversation.protocol === CONVERSATION_PROTOCOL.MIXED;
}

export function isMLSConversation(conversation: Conversation): conversation is MLSConversation {
  return isNonEmptyString(conversation.groupId) && conversation.protocol === CONVERSATION_PROTOCOL.MLS;
}

export function isMLSCapableConversation(conversation: Conversation): conversation is MLSCapableConversation {
  return isMixedConversation(conversation) || isMLSConversation(conversation);
}

export function isGroupMLSConversation(conversation: Conversation): conversation is MLSConversation {
  return isMLSConversation(conversation) && conversation.isGroupOrChannel();
}

/** Keep MLS group, channel and meeting read receipts disabled until targeted MLS messages are supported. */
export function supportsReadReceipts(conversation: Conversation): boolean {
  return (
    conversation.protocol !== CONVERSATION_PROTOCOL.MLS ||
    !(conversation.isGroupOrChannel() || conversation.isMeeting())
  );
}

export function isSelfConversation(conversation: Conversation): boolean {
  return conversation.type() === CONVERSATION_TYPE.SELF;
}

export function isTeamConversation(conversation: Conversation): boolean {
  return conversation.type() === CONVERSATION_TYPE.GLOBAL_TEAM;
}

export function isProteusTeam1to1Conversation({
  name,
  protocol,
  type,
  inTeam,
  otherMembersLength,
}: {
  name: string | undefined;
  protocol: CONVERSATION_PROTOCOL;
  type: CONVERSATION_TYPE;
  inTeam: boolean;
  otherMembersLength: number;
}): boolean {
  const isGroupConversation = type === CONVERSATION_TYPE.REGULAR;
  const hasOneParticipant = otherMembersLength === 1;
  return (
    protocol === CONVERSATION_PROTOCOL.PROTEUS &&
    isGroupConversation &&
    hasOneParticipant &&
    inTeam &&
    !isNonEmptyString(name)
  );
}

export function isBackendProteus1to1Conversation(conversation: BackendConversation): boolean {
  const isProteus1to1 =
    conversation.protocol === CONVERSATION_PROTOCOL.PROTEUS && conversation.type === CONVERSATION_TYPE.ONE_TO_ONE;

  const {name, type, team, members} = conversation;

  return (
    isProteusTeam1to1Conversation({
      name,
      protocol: conversation.protocol,
      type,
      inTeam: isNonEmptyString(team),
      otherMembersLength: members.others.length,
    }) || isProteus1to1
  );
}

export function isConnectionRequestConversation(conversation: Conversation): boolean {
  return conversation.type() === CONVERSATION_TYPE.CONNECT;
}

interface ProtocolToConversationType {
  [CONVERSATION_PROTOCOL.PROTEUS]: ProteusConversation;
  [CONVERSATION_PROTOCOL.MLS]: MLSConversation;
}

const is1to1ConversationWithUser = <Protocol extends CONVERSATION_PROTOCOL.PROTEUS | CONVERSATION_PROTOCOL.MLS>(
  userId: QualifiedId,
  protocol: Protocol,
) => {
  return (conversation: Conversation): conversation is ProtocolToConversationType[Protocol] => {
    const doesProtocolMatch =
      protocol === CONVERSATION_PROTOCOL.PROTEUS
        ? isProteusConversation(conversation)
        : isMLSConversation(conversation);

    if (!doesProtocolMatch) {
      return false;
    }

    // A migrated legacy team group must never replace the backend's canonical MLS 1:1,
    // even if an earlier resolution incorrectly attached the contact's connection to it.
    if (
      protocol === CONVERSATION_PROTOCOL.MLS &&
      (conversation.type() !== CONVERSATION_TYPE.ONE_TO_ONE || isNonEmptyString(conversation.teamId))
    ) {
      return false;
    }

    const connection = conversation.connection();
    if (!isUndefined(connection?.userId)) {
      return matchQualifiedIds(connection.userId, userId);
    }

    const isProteusConnectType =
      protocol === CONVERSATION_PROTOCOL.PROTEUS && isConnectionRequestConversation(conversation);

    if (!conversation.is1to1() && !isProteusConnectType) {
      return false;
    }

    const conversationMembersIds = conversation.participating_user_ids();
    const otherUserQualifiedId = conversationMembersIds.length === 1 ? conversationMembersIds[0] : null;
    const doesUserIdMatch = !isNullOrUndefined(otherUserQualifiedId) && matchQualifiedIds(otherUserQualifiedId, userId);

    return doesUserIdMatch;
  };
};

export const isProteus1to1ConversationWithUser = (
  userId: QualifiedId,
): ((conversation: Conversation) => conversation is ProtocolToConversationType[CONVERSATION_PROTOCOL.PROTEUS]) => {
  return is1to1ConversationWithUser(userId, CONVERSATION_PROTOCOL.PROTEUS);
};

export const isMLS1to1ConversationWithUser = (
  userId: QualifiedId,
): ((conversation: Conversation) => conversation is ProtocolToConversationType[CONVERSATION_PROTOCOL.MLS]) => {
  return is1to1ConversationWithUser(userId, CONVERSATION_PROTOCOL.MLS);
};

export const isMeetingConversation = (conversation: Conversation): boolean => {
  return conversation.groupConversationType() === GROUP_CONVERSATION_TYPE.MEETING;
};

export const isReadableConversation = (conversation: Conversation): boolean => {
  const states_to_filter = [
    ConnectionStatus.MISSING_LEGAL_HOLD_CONSENT,
    ConnectionStatus.CANCELLED,
    ConnectionStatus.PENDING,
  ];

  const connection = conversation.connection();

  return !(isSelfConversation(conversation) || (!isNull(connection) && states_to_filter.includes(connection.status())));
};
