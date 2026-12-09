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

import {isNullOrUndefined} from '@sindresorhus/is';
import {AxiosRequestConfig} from 'axios';

import {CreateMeeting} from './createMeeting';
import {CreatedMeetingWithConversation, Meeting, MeetingWithConversation} from './meeting';
import {
  createdMeetingWithConversationSchema,
  meetingSchema,
  meetingsListResponseSchema,
  meetingWithConversationSchema,
  refreshMeetingLinkResponseSchema,
} from './meetingSchema';
import {UpdateMeeting} from './updateMeeting';

import {HttpClient} from '../http/httpClient';
import {QualifiedId} from '../user/qualifiedId';

const disableInfiniteNetworkRetries = {
  // Disable infinite retries so offline Meetings actions fail promptly into existing error UI.
  'axios-retry': {
    retries: 0,
  },
} as const;

export class MeetingsAPI {
  constructor(private readonly client: HttpClient) {}

  public static readonly URL = {
    MEETINGS: '/meetings',
    LIST: '/meetings/list',
  } as const;

  private generateMeetingUrl(meetingId: QualifiedId): string {
    return `${MeetingsAPI.URL.MEETINGS}/${meetingId.domain}/${meetingId.id}`;
  }

  private parseMeetingResponse(data: unknown): Meeting {
    return meetingSchema.parse(data);
  }

  private parseCreatedMeetingWithConversationResponse(data: unknown): CreatedMeetingWithConversation {
    return createdMeetingWithConversationSchema.parse(data);
  }

  private parseMeetingWithConversationResponse(data: unknown): MeetingWithConversation {
    return meetingWithConversationSchema.parse(data);
  }

  private parseRefreshMeetingLinkResponse(data: unknown): MeetingWithConversation {
    return refreshMeetingLinkResponseSchema.parse(data);
  }

  private parseMeetingsListResponse(data: unknown): Meeting[] {
    return meetingsListResponseSchema.parse(data);
  }

  /**
   * Create a new meeting.
   */
  public async createMeeting(newMeeting: CreateMeeting): Promise<CreatedMeetingWithConversation> {
    const config: AxiosRequestConfig = {
      data: newMeeting,
      method: 'post',
      url: MeetingsAPI.URL.MEETINGS,
      ...disableInfiniteNetworkRetries,
    };

    const response = await this.client.sendJSON<CreatedMeetingWithConversation>(config);
    return this.parseCreatedMeetingWithConversationResponse(response.data);
  }

  /**
   * List all meetings for the authenticated user.
   * @see https://staging-nginz-https.zinfra.io/v19/api/swagger-ui/#/default/get_meetings_list
   */
  public async getMeetingsList(): Promise<Meeting[]> {
    const config: AxiosRequestConfig = {
      method: 'get',
      url: MeetingsAPI.URL.LIST,
      ...disableInfiniteNetworkRetries,
    };

    const response = await this.client.sendJSON<Meeting[]>(config);
    return this.parseMeetingsListResponse(response.data);
  }

  /**
   * Delete a meeting.
   */
  public async deleteMeeting(meetingId: QualifiedId): Promise<void> {
    const config: AxiosRequestConfig = {
      method: 'delete',
      url: this.generateMeetingUrl(meetingId),
      ...disableInfiniteNetworkRetries,
    };

    await this.client.sendJSON<void>(config);
  }

  /**
   * Get a single meeting by ID.
   */
  public async getMeeting(meetingId: QualifiedId): Promise<Meeting> {
    const config: AxiosRequestConfig = {
      method: 'get',
      url: this.generateMeetingUrl(meetingId),
      ...disableInfiniteNetworkRetries,
    };

    const response = await this.client.sendJSON<Meeting>(config);
    return this.parseMeetingResponse(response.data);
  }

  /**
   * Update an existing meeting.
   */
  public async updateMeeting(meetingId: QualifiedId, updateMeeting: UpdateMeeting): Promise<MeetingWithConversation> {
    const config: AxiosRequestConfig = {
      data: updateMeeting,
      method: 'put',
      url: this.generateMeetingUrl(meetingId),
      ...disableInfiniteNetworkRetries,
    };

    const response = await this.client.sendJSON<MeetingWithConversation>(config);
    return this.parseMeetingWithConversationResponse(response.data);
  }

  public async addInvitedEmails(meetingId: QualifiedId, emails: string[]): Promise<void> {
    await this.client.sendJSON<void>({
      data: {emails},
      method: 'post',
      url: `${this.generateMeetingUrl(meetingId)}/invitations`,
      ...disableInfiniteNetworkRetries,
    });
  }

  public async removeInvitedEmails(meetingId: QualifiedId, emails: string[]): Promise<void> {
    await this.client.sendJSON<void>({
      data: {emails},
      method: 'post',
      url: `${this.generateMeetingUrl(meetingId)}/invitations/delete`,
      ...disableInfiniteNetworkRetries,
    });
  }

  /** Generate a new guest link for an existing meeting. */
  public async rotateMeetingLink(meetingId: QualifiedId, password?: string): Promise<MeetingWithConversation> {
    const config: AxiosRequestConfig = {
      data: isNullOrUndefined(password) ? {} : {password},
      method: 'post',
      url: `${this.generateMeetingUrl(meetingId)}/link/refresh`,
      ...disableInfiniteNetworkRetries,
    };

    const response = await this.client.sendJSON<MeetingWithConversation>(config);
    return this.parseRefreshMeetingLinkResponse(response.data);
  }
}
