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

import type {MeetingType} from './createMeeting';
import {MeetingRecurrence} from './meetingRecurrence';

import type {ValidatedMeetingConversation} from '../conversation/conversationSchema';
import {QualifiedId} from '../user/qualifiedId';

export interface Meeting {
  created_at: string;
  invited_emails: string[];
  end_time: string;
  has_password: boolean;
  qualified_conversation: QualifiedId;
  qualified_creator: QualifiedId;
  qualified_id: QualifiedId;
  link?: string;
  recurrence?: MeetingRecurrence;
  start_time: string;
  title: string;
  type: MeetingType;
  tzid: string;
  updated_at: string;
}

export interface MeetingWithConversation extends Meeting {
  conversation: ValidatedMeetingConversation;
}

export interface CreatedMeetingWithConversation extends MeetingWithConversation {
  link: string;
}
