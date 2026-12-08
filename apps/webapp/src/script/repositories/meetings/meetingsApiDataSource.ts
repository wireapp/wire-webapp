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

import type {MeetingsDataSource} from './meetingsDataSource';

import type {CreatedMeetingWithConversation, Meeting, MeetingWithConversation} from '../../apiClient/meetings/meeting';
import type {MeetingsAPI} from '../../apiClient/meetings/meetingsApi';

export class MeetingsApiDataSource implements MeetingsDataSource {
  constructor(private readonly meetingsApi: MeetingsAPI) {}

  addInvitedEmails(...args: Parameters<MeetingsDataSource['addInvitedEmails']>): Promise<void> {
    return this.meetingsApi.addInvitedEmails(...args);
  }

  removeInvitedEmails(...args: Parameters<MeetingsDataSource['removeInvitedEmails']>): Promise<void> {
    return this.meetingsApi.removeInvitedEmails(...args);
  }

  createMeeting(...args: Parameters<MeetingsDataSource['createMeeting']>): Promise<CreatedMeetingWithConversation> {
    return this.meetingsApi.createMeeting(...args);
  }

  deleteMeeting(...args: Parameters<MeetingsDataSource['deleteMeeting']>): Promise<void> {
    return this.meetingsApi.deleteMeeting(...args);
  }

  getMeeting(...args: Parameters<MeetingsDataSource['getMeeting']>): Promise<Meeting> {
    return this.meetingsApi.getMeeting(...args);
  }

  getMeetingsList(...args: Parameters<MeetingsDataSource['getMeetingsList']>): Promise<Meeting[]> {
    return this.meetingsApi.getMeetingsList(...args);
  }

  updateMeeting(...args: Parameters<MeetingsDataSource['updateMeeting']>): Promise<MeetingWithConversation> {
    return this.meetingsApi.updateMeeting(...args);
  }

  rotateMeetingLink(...args: Parameters<MeetingsDataSource['rotateMeetingLink']>): Promise<MeetingWithConversation> {
    return this.meetingsApi.rotateMeetingLink(...args);
  }
}
