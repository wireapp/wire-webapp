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

import '../../util/test/mock/wireEnvMock';

import nodeAssert from 'node:assert';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {maybe} from 'true-myth';

import type {MeetingInstance} from './types/meetingInstance';
import type {MeetingSeries} from './types/meetingSeries';
import {User} from '../../repositories/entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';

import {mapMeetingInstanceToScheduleFormState} from './mapMeetingInstanceToScheduleFormState';
import {describe, expect, it} from 'vitest';

const createUser = (id: string): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name(`User ${id}`);
  return user;
};

const createMeetingInstance = (
  seriesOverrides: Partial<MeetingSeries> = {},
  start = '2026-06-15T10:00:00.000Z',
  end = '2026-06-15T11:00:00.000Z',
): MeetingInstance => {
  return {
    meetingSeries: {
      series_start_date: '2026-06-01T10:00:00.000Z',
      series_end_date: '2026-06-01T11:00:00.000Z',
      duration_ms: 3_600_000,
      recurrence: 'weekly',
      conversation_id: 'conv-id',
      qualified_conversation: {id: 'conv-id', domain: 'example.com'},
      title: 'Weekly sync',
      type: 'scheduled',
      qualified_id: {id: 'meeting-id', domain: 'example.com'},
      qualified_creator: {id: 'creator-id', domain: 'example.com'},
      tzid: 'Europe/Berlin',
      has_password: false,
      invited_emails: [],
      ...seriesOverrides,
    },
    start: new Date(start),
    end: new Date(end),
  };
};

describe('mapMeetingInstanceToScheduleFormState', () => {
  it('maps the edit anchor start/end for recurring meetings when today’s slot has ended', () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-10T12:00:00.000Z')) * 1_000n,
    });
    const selectedUsers = [createUser('1'), createUser('2')];
    const meetingInstance = createMeetingInstance({}, '2026-06-29T10:00:00.000Z', '2026-06-29T11:00:00.000Z');

    const result = mapMeetingInstanceToScheduleFormState(meetingInstance, selectedUsers, clock);

    expect(result.title).toBe('Weekly sync');
    nodeAssert(maybe.isJust(result.start));
    expect(result.start.value).toEqual(new Date('2026-06-15T10:00:00.000Z'));
    nodeAssert(maybe.isJust(result.end));
    expect(result.end.value).toEqual(new Date('2026-06-15T11:00:00.000Z'));
    expect(result.recurrence).toBe('weekly');
    expect(result.participantsFilter).toBe('');
    expect(result.selectedUsers).toBe(selectedUsers);
  });

  it('uses today’s in-progress occurrence when editing a future row (WPB-27894)', () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-15T10:30:00.000Z')) * 1_000n,
    });
    const meetingInstance = createMeetingInstance({}, '2026-06-22T10:00:00.000Z', '2026-06-22T11:00:00.000Z');

    const result = mapMeetingInstanceToScheduleFormState(meetingInstance, [], clock);

    nodeAssert(maybe.isJust(result.start));
    expect(result.start.value).toEqual(new Date('2026-06-15T10:00:00.000Z'));
    nodeAssert(maybe.isJust(result.end));
    expect(result.end.value).toEqual(new Date('2026-06-15T11:00:00.000Z'));
  });

  it('does not use a later selected instance start/end for recurring meetings', () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-10T12:00:00.000Z')) * 1_000n,
    });
    const meetingInstance = createMeetingInstance(
      {
        series_start_date: '2026-06-01T10:00:00.000Z',
        series_end_date: '2026-06-01T11:00:00.000Z',
      },
      '2026-06-29T10:00:00.000Z',
      '2026-06-29T11:00:00.000Z',
    );

    const result = mapMeetingInstanceToScheduleFormState(meetingInstance, [], clock);

    nodeAssert(maybe.isJust(result.start));
    expect(result.start.value).toEqual(new Date('2026-06-15T10:00:00.000Z'));
    nodeAssert(maybe.isJust(result.end));
    expect(result.end.value).toEqual(new Date('2026-06-15T11:00:00.000Z'));
  });

  it('uses the series anchor for non-repeating meetings', () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-10T12:00:00.000Z')) * 1_000n,
    });
    const meetingInstance = createMeetingInstance(
      {
        recurrence: 'doesNotRepeat',
        series_start_date: '2026-06-16T10:00:00.000Z',
        series_end_date: '2026-06-16T11:00:00.000Z',
      },
      '2026-06-16T10:00:00.000Z',
      '2026-06-16T11:00:00.000Z',
    );

    const result = mapMeetingInstanceToScheduleFormState(meetingInstance, [], clock);

    nodeAssert(maybe.isJust(result.start));
    expect(result.start.value).toEqual(new Date('2026-06-16T10:00:00.000Z'));
    nodeAssert(maybe.isJust(result.end));
    expect(result.end.value).toEqual(new Date('2026-06-16T11:00:00.000Z'));
  });

  it('uses selectedUsers passed by the caller', () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-10T12:00:00.000Z')) * 1_000n,
    });
    const alice = createUser('1');
    const bob = createUser('2');
    const selectedUsers = [alice, bob];

    const result = mapMeetingInstanceToScheduleFormState(createMeetingInstance(), selectedUsers, clock);

    expect(result.selectedUsers).toHaveLength(2);
    expect(result.selectedUsers[0]).toBe(alice);
    expect(result.selectedUsers[1]).toBe(bob);
  });
});
