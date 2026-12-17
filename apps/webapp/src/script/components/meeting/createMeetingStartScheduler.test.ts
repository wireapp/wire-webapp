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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {describe, expect, it} from 'vitest';

import {createMeetingStartScheduler, type MeetingStartEvent} from './createMeetingStartScheduler';
import type {MeetingInstance} from './types/meetingInstance';
import type {MeetingSeries} from './types/meetingSeries';

const minute = 60_000;

const at = (isoTime: string): number => {
  return Date.parse(`2026-06-01T${isoTime}.000Z`);
};

const createMeetingSeries = (overrides: Partial<MeetingSeries> = {}): MeetingSeries => {
  return {
    series_start_date: '2026-06-01T10:00:00.000Z',
    series_end_date: '2026-06-01T10:30:00.000Z',
    duration_ms: 30 * minute,
    recurrence: 'doesNotRepeat',
    conversation_id: 'conversation-id',
    qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
    qualified_id: {id: 'meeting-id', domain: 'example.com'},
    qualified_creator: {id: 'creator-id', domain: 'example.com'},
    title: 'Weekly sync',
    type: 'scheduled',
    tzid: 'UTC',
    has_password: false,
    invited_emails: [],
    ...overrides,
  };
};

const setUp = (
  initialTime: number,
): {
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly events: readonly string[];
  readonly scheduler: ReturnType<typeof createMeetingStartScheduler>;
} => {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(initialTime) * 1_000n});
  const events: string[] = [];
  const describeStart = ({meetingInstance, isCatchUp}: MeetingStartEvent): string => {
    return `start ${meetingInstance.start.toISOString().slice(11, 16)}${isCatchUp ? ' catch-up' : ''}`;
  };
  const describeEnd = (meetingInstance: MeetingInstance): string => {
    return `end ${meetingInstance.start.toISOString().slice(11, 16)}`;
  };
  const scheduler = createMeetingStartScheduler({
    clock,
    onStart: event => {
      events.push(describeStart(event));
    },
    onEnd: meetingInstance => {
      events.push(describeEnd(meetingInstance));
    },
  });

  return {clock, events, scheduler};
};

const moveWallClockTo = (clock: ReturnType<typeof createDeterministicClock>, time: number): void => {
  clock.setCurrentUnixEpochMicroseconds(BigInt(time) * 1_000n);
};

describe('createMeetingStartScheduler', () => {
  it('fires at the scheduled start, then just after the scheduled end', () => {
    const {clock, events, scheduler} = setUp(at('09:59:00'));

    scheduler.sync([createMeetingSeries()]);
    clock.advanceByMilliseconds(minute - 1);
    expect(events).toEqual([]);

    clock.advanceByMilliseconds(1);
    expect(events).toEqual(['start 10:00']);

    for (let elapsed = 0; elapsed < 30; elapsed++) {
      clock.advanceByMilliseconds(minute);
    }
    expect(events).toEqual(['start 10:00']);

    clock.advanceByMilliseconds(1);
    expect(events).toEqual(['start 10:00', 'end 10:00']);
    scheduler.stop();
  });

  it('catches up on a meeting already on when it first syncs, without firing twice', () => {
    const {events, scheduler} = setUp(at('10:10:00'));

    scheduler.sync([createMeetingSeries()]);
    scheduler.sync([createMeetingSeries()]);

    expect(events).toEqual(['start 10:00 catch-up']);
    scheduler.stop();
  });

  it('is on time at the start even after the laptop slept through most of the wait', () => {
    const {clock, events, scheduler} = setUp(at('09:45:00'));

    scheduler.sync([createMeetingSeries()]);
    moveWallClockTo(clock, at('09:58:30'));
    clock.advanceByMilliseconds(minute);
    expect(events).toEqual([]);

    clock.advanceByMilliseconds(30_000);
    expect(events).toEqual(['start 10:00']);
    scheduler.stop();
  });

  it('alerts for a start seen up to two minutes late, and treats a later one as a catch-up', () => {
    const onTime = setUp(at('09:59:00'));
    onTime.scheduler.sync([createMeetingSeries()]);
    moveWallClockTo(onTime.clock, at('10:02:00'));
    onTime.scheduler.sync([createMeetingSeries()]);
    expect(onTime.events).toEqual(['start 10:00']);
    onTime.scheduler.stop();

    const late = setUp(at('09:59:00'));
    late.scheduler.sync([createMeetingSeries()]);
    moveWallClockTo(late.clock, at('10:02:00') + 1);
    late.scheduler.sync([createMeetingSeries()]);
    expect(late.events).toEqual(['start 10:00 catch-up']);
    late.scheduler.stop();
  });

  it('does not start an occurrence twice when the wall clock goes back', () => {
    const {clock, events, scheduler} = setUp(at('10:00:00'));

    scheduler.sync([createMeetingSeries()]);
    moveWallClockTo(clock, at('09:57:00'));
    scheduler.sync([createMeetingSeries()]);
    moveWallClockTo(clock, at('10:00:00'));
    scheduler.sync([createMeetingSeries()]);

    expect(events).toEqual(['start 10:00']);
    scheduler.stop();
  });

  it('moves on to the next occurrence of a recurring meeting', () => {
    const {clock, events, scheduler} = setUp(at('09:59:00'));

    scheduler.sync([createMeetingSeries({recurrence: 'daily'})]);
    moveWallClockTo(clock, at('10:00:00'));
    scheduler.sync([createMeetingSeries({recurrence: 'daily'})]);
    moveWallClockTo(clock, at('10:30:01'));
    scheduler.sync([createMeetingSeries({recurrence: 'daily'})]);
    moveWallClockTo(clock, at('10:00:00') + 24 * 60 * minute);
    scheduler.sync([createMeetingSeries({recurrence: 'daily'})]);

    expect(events).toEqual(['start 10:00', 'end 10:00', 'start 10:00']);
    scheduler.stop();
  });

  it('ends the running occurrence when its meeting goes away, shrinks or moves', () => {
    const removed = setUp(at('10:10:00'));
    removed.scheduler.sync([createMeetingSeries()]);
    removed.scheduler.sync([]);
    expect(removed.events).toEqual(['start 10:00 catch-up', 'end 10:00']);
    removed.scheduler.stop();

    const shortened = setUp(at('10:10:00'));
    shortened.scheduler.sync([createMeetingSeries()]);
    shortened.scheduler.sync([
      createMeetingSeries({series_end_date: '2026-06-01T10:05:00.000Z', duration_ms: 5 * minute}),
    ]);
    expect(shortened.events).toEqual(['start 10:00 catch-up', 'end 10:00']);
    shortened.scheduler.stop();

    const moved = setUp(at('10:10:00'));
    moved.scheduler.sync([createMeetingSeries()]);
    moved.scheduler.sync([
      createMeetingSeries({series_start_date: '2026-06-01T14:00:00.000Z', series_end_date: '2026-06-01T14:30:00.000Z'}),
    ]);
    expect(moved.events).toEqual(['start 10:00 catch-up', 'end 10:00']);
    moveWallClockTo(moved.clock, at('14:00:00'));
    moved.scheduler.sync([
      createMeetingSeries({series_start_date: '2026-06-01T14:00:00.000Z', series_end_date: '2026-06-01T14:30:00.000Z'}),
    ]);
    expect(moved.events).toEqual(['start 10:00 catch-up', 'end 10:00', 'start 14:00']);
    moved.scheduler.stop();
  });

  it('keeps a running occurrence whose end changes, and ends it at the new end', () => {
    const extended = setUp(at('10:10:00'));
    extended.scheduler.sync([createMeetingSeries()]);
    extended.scheduler.sync([
      createMeetingSeries({series_end_date: '2026-06-01T10:45:00.000Z', duration_ms: 45 * minute}),
    ]);
    moveWallClockTo(extended.clock, at('10:30:01'));
    extended.clock.advanceByMilliseconds(minute);
    expect(extended.events).toEqual(['start 10:00 catch-up']);

    moveWallClockTo(extended.clock, at('10:45:00') + 1);
    extended.clock.advanceByMilliseconds(minute);
    expect(extended.events).toEqual(['start 10:00 catch-up', 'end 10:00']);
    extended.scheduler.stop();

    const shortened = setUp(at('10:10:00'));
    shortened.scheduler.sync([createMeetingSeries()]);
    shortened.scheduler.sync([
      createMeetingSeries({series_end_date: '2026-06-01T10:20:00.000Z', duration_ms: 20 * minute}),
    ]);
    expect(shortened.events).toEqual(['start 10:00 catch-up']);

    shortened.clock.advanceByMilliseconds(10 * minute + 1);
    expect(shortened.events).toEqual(['start 10:00 catch-up', 'end 10:00']);
    shortened.scheduler.stop();
  });

  it('ends the running occurrence of a cancelled meeting', () => {
    const {events, scheduler} = setUp(at('10:10:00'));

    scheduler.sync([createMeetingSeries()]);
    scheduler.invalidate({id: 'meeting-id', domain: 'example.com'});
    scheduler.sync([createMeetingSeries()]);

    expect(events).toEqual(['start 10:00 catch-up', 'end 10:00']);
    scheduler.stop();
  });

  it('starts a cancelled meeting again once it left the list and came back', () => {
    const {clock, events, scheduler} = setUp(at('09:00:00'));

    scheduler.sync([createMeetingSeries({recurrence: 'daily'})]);
    scheduler.invalidate({id: 'meeting-id', domain: 'example.com'});
    scheduler.sync([]);
    scheduler.sync([createMeetingSeries({recurrence: 'daily'})]);
    moveWallClockTo(clock, at('09:59:30'));
    clock.advanceByMilliseconds(minute);

    expect(events).toEqual(['start 10:00']);
    scheduler.stop();
  });

  it('stops for a cancelled meeting', () => {
    const {clock, events, scheduler} = setUp(at('09:59:00'));

    scheduler.sync([createMeetingSeries()]);
    scheduler.invalidate({id: 'meeting-id', domain: 'example.com'});
    scheduler.sync([createMeetingSeries()]);
    clock.advanceByMilliseconds(2 * minute);

    expect(events).toEqual([]);
    scheduler.stop();
  });
});
