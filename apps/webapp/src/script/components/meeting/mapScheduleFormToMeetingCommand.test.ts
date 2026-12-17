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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {maybe} from 'true-myth';

import {User} from '../../repositories/entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';
import {unwrap, unwrapErr} from '../../util/test/resultTestSupport';

import {mapScheduleFormToMeetingCommand} from './mapScheduleFormToMeetingCommand';
import type {ScheduleMeetingFormState} from './scheduleMeetingModal/scheduleMeetingTypes';
import {describe, expect, it} from 'vitest';

const fixedNow = new Date('2026-06-23T14:30:00.000Z');
const futureStartDate = new Date('2026-06-23T16:00:00.000Z');
const futureEndDate = new Date('2026-06-23T17:00:00.000Z');
const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(fixedNow.getTime()) * 1_000n});

const createUser = (id: string): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name(`User ${id}`);
  return user;
};

const baseFormState = (): ScheduleMeetingFormState => {
  return {
    title: 'Weekly sync',
    start: maybe.just(futureStartDate),
    end: maybe.just(futureEndDate),
    recurrence: 'weekly',
    selectedUsers: [],
    invitedEmails: [],
    participantsFilter: 'alice',
    password: '',
    passwordConfirmation: '',
  };
};

describe('mapScheduleFormToMeetingCommand', () => {
  it('keeps email invitees separate from selected Wire users', () => {
    const result = mapScheduleFormToMeetingCommand({...baseFormState(), invitedEmails: ['guest@example.com']}, clock);

    expect(result.isOk).toBe(true);
    if (result.isOk) {
      expect(result.value.invitedEmails).toEqual(['guest@example.com']);
      expect(result.value.selectedUsers).toEqual([]);
    }
  });
  it('maps validated form state to a meeting command', () => {
    const alice = createUser('1');
    const bob = createUser('2');
    const result = mapScheduleFormToMeetingCommand(
      {
        ...baseFormState(),
        selectedUsers: [alice, bob],
      },
      clock,
    );

    expect(result.isOk).toBe(true);
    expect(unwrap(result)).toEqual({
      title: 'Weekly sync',
      start: futureStartDate,
      end: futureEndDate,
      recurrence: 'weekly',
      selectedUsers: [alice, bob],
      invitedEmails: [],
    });
  });

  it('maps a valid guest-link password to the meeting command', () => {
    const result = mapScheduleFormToMeetingCommand(
      {
        ...baseFormState(),
        password: 'ValidPassword1!',
        passwordConfirmation: 'ValidPassword1!',
      },
      clock,
    );

    expect(result.isOk).toBe(true);
    expect(unwrap(result)).toEqual({
      title: 'Weekly sync',
      start: futureStartDate,
      end: futureEndDate,
      recurrence: 'weekly',
      selectedUsers: [],
      invitedEmails: [],
      password: 'ValidPassword1!',
    });
  });

  it('returns form errors when start or end is missing', () => {
    const result = mapScheduleFormToMeetingCommand(
      {
        ...baseFormState(),
        start: maybe.nothing(),
      },
      clock,
    );

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toEqual({
      title: undefined,
      missingTimes: 'meetings.scheduleModal.error.missingTimes',
      startInPast: undefined,
      endInPast: undefined,
      endBeforeStart: undefined,
    });
  });

  it('returns startInPast when creating with a start that is not in the future', () => {
    const result = mapScheduleFormToMeetingCommand(
      {
        ...baseFormState(),
        start: maybe.just(new Date('2026-06-23T10:00:00.000Z')),
      },
      clock,
    );

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toEqual({
      title: undefined,
      missingTimes: undefined,
      startInPast: 'meetings.schedule.errors.startInPast',
      endInPast: undefined,
      endBeforeStart: undefined,
    });
  });
});
