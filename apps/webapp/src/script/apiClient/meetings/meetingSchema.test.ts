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

import nodeAssert from 'node:assert';

import {
  ADD_PERMISSION,
  CONVERSATION_ACCESS,
  CONVERSATION_CELLS_STATE,
  CONVERSATION_TYPE,
  GROUP_CONVERSATION_TYPE,
  Conversation as BackendConversation,
} from '../conversation/conversation';
import type {ValidatedMeetingConversation} from '../conversation/conversationSchema';
import {CONVERSATION_PROTOCOL} from '../team/feature/featureList.types';
import {MeetingRecurrenceFrequency} from './meetingRecurrence';
import {
  createdMeetingWithConversationSchema,
  meetingSchema,
  meetingWithConversationSchema,
  meetingsListResponseSchema,
} from './meetingSchema';
import {describe, expect, it} from 'vitest';

describe('meetingSchema', () => {
  const validMeeting = {
    created_at: '2026-06-15T09:00:00.000Z',
    updated_at: '2026-06-15T09:00:00.000Z',
    start_time: '2026-06-16T10:00:00.000Z',
    end_time: '2026-06-16T11:00:00.000Z',
    has_password: false,
    invited_emails: [],
    title: 'Weekly sync',
    type: 'scheduled',
    qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
    qualified_creator: {id: 'creator-id', domain: 'example.com'},
    qualified_id: {id: 'meeting-id', domain: 'example.com'},
    link: 'https://wire.example/meeting/abc',
    tzid: 'Europe/Berlin',
  };

  const validMeetingConversation = {
    qualified_id: {id: 'conversation-id', domain: 'example.com'},
    creator: 'creator-id',
    type: CONVERSATION_TYPE.REGULAR,
    access: [CONVERSATION_ACCESS.INVITE, CONVERSATION_ACCESS.PRIVATE],
    access_role: 'activated',
    name: 'Weekly sync',
    group_conv_type: GROUP_CONVERSATION_TYPE.MEETING,
    protocol: CONVERSATION_PROTOCOL.MLS,
    group_id: 'group-id',
    epoch: 0,
    cells_state: CONVERSATION_CELLS_STATE.READY,
    add_permission: ADD_PERMISSION.ADMINS,
    members: {
      self: {
        id: 'creator-id',
        conversation_role: 'wire_admin',
        hidden: false,
        hidden_ref: null,
        otr_archived: false,
        otr_archived_ref: null,
        otr_muted_ref: null,
        otr_muted_status: null,
        service: null,
        status_ref: '0.0',
        status_time: '1970-01-01T00:00:00.000Z',
      },
      others: [],
    },
  };

  const validMeetingWithConversation = {
    ...validMeeting,
    conversation: validMeetingConversation,
  };

  it('preserves canonical conversation fields and strips unknown meeting fields', () => {
    const result = meetingWithConversationSchema.safeParse({
      ...validMeetingWithConversation,
      conversation: {
        ...validMeetingConversation,
        invited_emails: ['guest@example.com'],
        team: 'team-id',
      },
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected meeting with conversation schema parse to succeed');
    }

    expect(result.data.conversation).toEqual({
      ...validMeetingConversation,
      team: 'team-id',
    });
    expect(result.data.conversation).not.toHaveProperty('invited_emails');
  });

  it('accepts meeting create/update payloads with embedded conversation', () => {
    expect(meetingWithConversationSchema.safeParse(validMeetingWithConversation).success).toBe(true);
  });

  it('requires a link on meeting responses with an embedded conversation', () => {
    const {link: _link, ...meetingWithoutLink} = validMeetingWithConversation;

    expect(createdMeetingWithConversationSchema.safeParse(meetingWithoutLink).success).toBe(false);
  });

  it('accepts null add_permission on embedded meeting conversations', () => {
    const result = meetingWithConversationSchema.safeParse({
      ...validMeetingWithConversation,
      conversation: {
        ...validMeetingConversation,
        add_permission: null,
      },
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected meeting with conversation schema parse to succeed');
    }

    expect(result.data.conversation.add_permission).toBeUndefined();
  });

  it('normalizes member fields to match backend conversation types', () => {
    const result = meetingWithConversationSchema.safeParse({
      ...validMeetingWithConversation,
      conversation: {
        ...validMeetingConversation,
        members: {
          self: {
            id: 'creator-id',
            status_ref: '0.0',
            status_time: '1970-01-01T00:00:00.000Z',
          },
          others: [
            {
              id: 'other-user-id',
              service: null,
            },
          ],
        },
      },
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected meeting with conversation schema parse to succeed');
    }

    expect(result.data.conversation.members.self).toEqual({
      id: 'creator-id',
      hidden_ref: null,
      otr_archived_ref: null,
      otr_muted_ref: null,
      otr_muted_status: null,
      service: null,
      status_ref: '0.0',
      status_time: '1970-01-01T00:00:00.000Z',
    });
    expect(result.data.conversation.members.others[0].service).toBeUndefined();
  });

  it('validated meeting conversations are assignable to backend conversations', () => {
    const assertBackendConversation = (conversation: BackendConversation): BackendConversation => {
      return conversation;
    };
    const result = meetingWithConversationSchema.safeParse(validMeetingWithConversation);

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected meeting with conversation schema parse to succeed');
    }

    assertBackendConversation(result.data.conversation satisfies ValidatedMeetingConversation);
  });

  it('rejects meeting create/update payloads without embedded conversation', () => {
    expect(meetingWithConversationSchema.safeParse(validMeeting).success).toBe(false);
  });

  it('rejects embedded conversations that are not MLS meeting conversations', () => {
    expect(
      meetingWithConversationSchema.safeParse({
        ...validMeetingWithConversation,
        conversation: {
          ...validMeetingConversation,
          group_conv_type: GROUP_CONVERSATION_TYPE.GROUP_CONVERSATION,
        },
      }).success,
    ).toBe(false);

    expect(
      meetingWithConversationSchema.safeParse({
        ...validMeetingWithConversation,
        conversation: {
          ...validMeetingConversation,
          protocol: CONVERSATION_PROTOCOL.PROTEUS,
        },
      }).success,
    ).toBe(false);

    expect(
      meetingWithConversationSchema.safeParse({
        ...validMeetingWithConversation,
        conversation: {
          ...validMeetingConversation,
          group_id: undefined,
        },
      }).success,
    ).toBe(false);
  });

  it('accepts a valid meeting payload', () => {
    expect(meetingSchema.safeParse(validMeeting).success).toBe(true);
  });

  it('requires tzid on meeting payloads', () => {
    const {tzid: _tzid, ...meetingWithoutTzid} = validMeeting;

    expect(meetingSchema.safeParse(meetingWithoutTzid).success).toBe(false);
  });

  it('rejects a list item that has trial but no tzid', () => {
    const {tzid: _tzid, ...meetingWithoutTzid} = validMeeting;

    expect(meetingsListResponseSchema.safeParse([{...meetingWithoutTzid, trial: false}]).success).toBe(false);
  });

  it('strips deprecated trial and keeps tzid on a V17 payload', () => {
    const result = meetingSchema.safeParse({...validMeeting, trial: false});

    nodeAssert(result.success);

    expect(result.data.tzid).toBe('Europe/Berlin');
    expect(result.data).not.toHaveProperty('trial');
  });

  it.each(Object.values(MeetingRecurrenceFrequency))('accepts %s meeting recurrence', frequency => {
    const actualMeeting = meetingSchema.parse({...validMeeting, recurrence: {frequency}});

    expect(actualMeeting.recurrence?.frequency).toBe(frequency);
  });

  it.each(['WEEKLY', 'hourly', 0])('rejects invalid meeting recurrence %s', frequency => {
    const actualResult = meetingSchema.safeParse({...validMeeting, recurrence: {frequency}});

    expect(actualResult.success).toBe(false);
  });

  it('accepts recurrence and invited emails', () => {
    const result = meetingSchema.safeParse({
      ...validMeeting,
      recurrence: {frequency: MeetingRecurrenceFrequency.WEEKLY, interval: 2},
      invited_emails: ['guest@example.com'],
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected meeting schema parse to succeed');
    }

    expect(result.data).toEqual({
      ...validMeeting,
      recurrence: {frequency: MeetingRecurrenceFrequency.WEEKLY, interval: 2},
      invited_emails: ['guest@example.com'],
    });
  });

  it('rejects meetings missing required fields', () => {
    const {title, ...meetingWithoutTitle} = validMeeting;
    const {invited_emails, ...meetingWithoutInvitedEmails} = validMeeting;

    expect(meetingSchema.safeParse(meetingWithoutTitle).success).toBe(false);
    expect(meetingSchema.safeParse(meetingWithoutInvitedEmails).success).toBe(false);
  });

  it('rejects invalid datetime fields', () => {
    expect(meetingSchema.safeParse({...validMeeting, start_time: 'foo'}).success).toBe(false);
    expect(
      meetingSchema.safeParse({
        ...validMeeting,
        recurrence: {frequency: MeetingRecurrenceFrequency.WEEKLY, until: 'foo'},
      }).success,
    ).toBe(false);
  });

  it('keeps the meeting list loadable when a stored address contains an ampersand', () => {
    const meetings = [
      {...validMeeting, invited_emails: ['a&b@example.com']},
      {...validMeeting, title: 'Second meeting'},
    ];
    const result = meetingsListResponseSchema.safeParse(meetings);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toHaveLength(2);
      expect(result.data[0].invited_emails).toEqual(['a&b@example.com']);
    }
  });

  it('validates meetings list responses', () => {
    expect(meetingsListResponseSchema.safeParse([validMeeting]).success).toBe(true);
    expect(meetingsListResponseSchema.safeParse([{title: 'invalid'}]).success).toBe(false);
  });
});
