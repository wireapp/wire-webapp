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

/** @vitest-environment jsdom */

import '../../../util/test/mock/wireEnvMock';

import type {MeetingInstance} from '../types/meetingInstance';
import type {MeetingSeries} from '../types/meetingSeries';
import {canDeleteMeetingForAll, canDeleteMeetingForMe} from './canDeleteMeeting';
import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

const createSeries = (overrides: Partial<MeetingSeries> = {}): MeetingSeries => {
  return {
    series_start_date: '2026-06-15T14:00:00.000Z',
    series_end_date: '2026-06-15T15:00:00.000Z',
    duration_ms: 3_600_000,
    recurrence: 'weekly',
    conversation_id: 'conv-id',
    title: 'Weekly sync',
    type: 'scheduled',
    qualified_id: {id: 'meeting-id', domain: 'example.com'},
    qualified_creator: {id: 'host-id', domain: 'example.com'},
    qualified_conversation: {id: 'conv-id', domain: 'example.com'},
    tzid: 'Europe/Berlin',
    has_password: false,
    invited_emails: [],
    ...overrides,
  };
};

const createMeetingInstance = (overrides: Partial<MeetingSeries> = {}): MeetingInstance => {
  const meetingSeries = createSeries(overrides);

  return {
    meetingSeries,
    start: new Date(meetingSeries.series_start_date),
    end: new Date(meetingSeries.series_end_date),
  };
};

const createSelfUser = (id = 'host-id'): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name('Host');
  return user;
};

describe('canDeleteMeetingForAll', () => {
  it('allows host delete regardless of meeting time', () => {
    const meetingInstance = createMeetingInstance();

    expect(canDeleteMeetingForAll(meetingInstance, createSelfUser())).toBe(true);
  });

  it('disallows delete for non-host users', () => {
    const meetingInstance = createMeetingInstance();

    expect(canDeleteMeetingForAll(meetingInstance, createSelfUser('invitee-id'))).toBe(false);
  });
});

describe('canDeleteMeetingForMe', () => {
  it('allows participant delete regardless of meeting time', () => {
    const meetingInstance = createMeetingInstance();

    expect(canDeleteMeetingForMe(meetingInstance, createSelfUser('invitee-id'))).toBe(true);
  });

  it('disallows delete for the host', () => {
    const meetingInstance = createMeetingInstance();

    expect(canDeleteMeetingForMe(meetingInstance, createSelfUser())).toBe(false);
  });
});
