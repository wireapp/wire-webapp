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

import {Conversation} from './conversation';
import {DefaultConversationRoleName} from './conversationRole';
import {RECEIPT_MODE} from './data/conversationReceiptModeUpdateData';

import {CONVERSATION_PROTOCOL} from '../team/feature/featureList.types';
import type {TeamInfo} from '../team/team/teamInfo';
import type {QualifiedId} from '../user/qualifiedId';

export interface NewConversation extends Partial<
  Pick<
    Conversation,
    'access' | 'access_role' | 'access_role_v2' | 'message_timer' | 'name' | 'group_conv_type' | 'add_permission'
  >
> {
  conversation_role?: DefaultConversationRoleName;
  qualified_users?: QualifiedId[];
  receipt_mode: RECEIPT_MODE | null;
  protocol?: CONVERSATION_PROTOCOL;
  team?: TeamInfo;
  /** users must be empty for creating MLS conversations */
  users?: string[];
  cells?: boolean;
  /** When set to true on a channel creation request, the creator will not be a member of the conversation. */
  skip_creator?: boolean;
}
