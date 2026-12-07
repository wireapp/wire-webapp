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

import type {QualifiedId} from '../../user/qualifiedId';

export enum MemberLeaveReason {
  LEGAL_HOLD_POLICY_CONFLICT = 'legalhold-policy-conflict',
  USER_DELETED = 'user-deleted',
}

/**
 * Member can be removed by users or by the system.
 * In case Legalhold is not supported a reason is set.
 */
export interface ConversationMemberLeaveData {
  qualified_user_ids: QualifiedId[];
  user_ids: string[];
  reason?: MemberLeaveReason;
}
