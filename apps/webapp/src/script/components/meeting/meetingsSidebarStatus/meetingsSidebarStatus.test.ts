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

import {startOfDay} from 'date-fns';
import {match} from 'ts-pattern';
import {describe, expect, it} from 'vitest';

import {
  getMeetingsSidebarInstances,
  getMeetingsSidebarStatus,
  getMillisecondsUntilMeetingsSidebarStatusChange,
  type MeetingsSidebarStatus,
} from './meetingsSidebarStatus';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import type {MeetingSeries} from '../types/meetingSeries';

const minute = 60_000;

const at = (isoTime: string): number => {
  return new Date(`2026-11-16T${isoTime}Z`).getTime();
};

const createSeries = (
  id: string,
  start: string,
  end: string,
  recurrence: MeetingSeries['recurrence'] = 'doesNotRepeat',
): MeetingSeries => {
  const startDate = new Date(start);
  const endDate = new Date(end);

  return {
    series_start_date: startDate.toISOString(),
    series_end_date: endDate.toISOString(),
    duration_ms: endDate.getTime() - startDate.getTime(),
    recurrence,
    conversation_id: `conversation-${id}`,
    qualified_conversation: {id: `conversation-${id}`, domain: 'wire.test'},
    qualified_id: {id, domain: 'wire.test'},
    qualified_creator: {id: 'creator', domain: 'wire.test'},
    has_password: false,
    invited_emails: [],
    title: `Meeting ${id}`,
    tzid: 'UTC',
    type: 'scheduled',
  };
};

const standup = createSeries('standup', '2026-11-16T09:30:00Z', '2026-11-16T09:45:00Z');
const calling = createSeries('calling', '2026-11-16T10:00:00Z', '2026-11-16T10:15:00Z');
const weekly = createSeries('weekly', '2026-11-16T10:15:00Z', '2026-11-16T11:00:00Z');
const fullDay = [standup, calling, weekly];

const notInCall = (_: QualifiedId): boolean => {
  return false;
};

const inCallOf = (conversationId: string): ((qualifiedConversationId: QualifiedId) => boolean) => {
  return qualifiedConversationId => {
    return qualifiedConversationId.id === conversationId;
  };
};

const instancesAt = (
  nowInMilliseconds: number,
  meetingSeries: readonly MeetingSeries[],
): ReturnType<typeof getMeetingsSidebarInstances> => {
  return getMeetingsSidebarInstances(meetingSeries, startOfDay(new Date(nowInMilliseconds)).getTime());
};

const statusAt = (
  nowInMilliseconds: number,
  meetingSeries: readonly MeetingSeries[] = [standup, weekly],
  isSelfInMeetingCall: (qualifiedConversationId: QualifiedId) => boolean = notInCall,
): MeetingsSidebarStatus => {
  return getMeetingsSidebarStatus({
    meetingInstances: instancesAt(nowInMilliseconds, meetingSeries),
    nowInMilliseconds,
    isSelfInMeetingCall,
  });
};

const delayAt = (nowInMilliseconds: number, meetingSeries: readonly MeetingSeries[]): number => {
  return getMillisecondsUntilMeetingsSidebarStatusChange(
    instancesAt(nowInMilliseconds, meetingSeries),
    nowInMilliseconds,
  );
};

const describeStatus = ({upcomingCount, signal}: MeetingsSidebarStatus): string => {
  return match(signal)
    .with({type: 'none'}, (): string => {
      return `${upcomingCount}`;
    })
    .with({type: 'soon'}, ({meetingInstance, minutesUntilStart}): string => {
      return `${upcomingCount} soon:${meetingInstance.meetingSeries.qualified_id.id}:${minutesUntilStart}`;
    })
    .with({type: 'live'}, ({meetingInstance}): string => {
      return `${upcomingCount} live:${meetingInstance.meetingSeries.qualified_id.id}`;
    })
    .exhaustive();
};

describe('getMeetingsSidebarStatus', () => {
  it('shows no count and no pill without meetings', () => {
    expect(describeStatus(statusAt(at('08:00:00'), []))).toBe('0');
  });

  it('counts the meetings that have not started yet today', () => {
    expect(describeStatus(statusAt(at('08:00:00')))).toBe('2');
  });

  it.each([
    ['09:00:00', '3'],
    ['09:22:00', '3 soon:standup:8'],
    ['09:32:00', '2 live:standup'],
    ['10:05:00', '1 live:calling'],
    ['10:30:00', '0 live:weekly'],
    ['16:00:00', '0'],
  ])('keeps the count next to the pill at %s', (time, expected) => {
    expect(describeStatus(statusAt(at(time), fullDay))).toBe(expected);
  });

  it('drops the count at the exact start of a meeting', () => {
    expect(describeStatus(statusAt(at('10:00:00') - 1, fullDay))).toBe('2 soon:calling:1');
    expect(describeStatus(statusAt(at('10:00:00'), fullDay))).toBe('1 live:calling');
  });

  it('opens the countdown exactly ten minutes before the start', () => {
    expect(describeStatus(statusAt(at('09:20:00') - 1))).toBe('2');
    expect(describeStatus(statusAt(at('09:20:00')))).toBe('2 soon:standup:10');
  });

  it('rounds the countdown up to the next minute', () => {
    expect(describeStatus(statusAt(at('09:21:00') - 1))).toBe('2 soon:standup:10');
    expect(describeStatus(statusAt(at('09:21:00')))).toBe('2 soon:standup:9');
    expect(describeStatus(statusAt(at('09:30:00') - 1))).toBe('2 soon:standup:1');
  });

  it('is live from the start until the scheduled end, inclusive', () => {
    expect(describeStatus(statusAt(at('09:30:00')))).toBe('1 live:standup');
    expect(describeStatus(statusAt(at('09:45:00')))).toBe('1 live:standup');
    expect(describeStatus(statusAt(at('09:45:00') + 1))).toBe('1');
  });

  it('skips a live meeting whose call the self user is in', () => {
    expect(describeStatus(statusAt(at('09:35:00'), [standup, weekly], inCallOf('conversation-standup')))).toBe('1');
  });

  it('leaves a meeting out of the count once the self user joined its call early', () => {
    expect(describeStatus(statusAt(at('09:25:00'), fullDay, inCallOf('conversation-standup')))).toBe('2');
    expect(describeStatus(statusAt(at('09:55:00'), fullDay, inCallOf('conversation-calling')))).toBe('1');
  });

  it('keeps a meeting in the count while the self user is in an unrelated call of its conversation', () => {
    expect(describeStatus(statusAt(at('09:00:00'), fullDay, inCallOf('conversation-weekly')))).toBe('3');
    expect(describeStatus(statusAt(at('10:05:00') - 1, fullDay, inCallOf('conversation-weekly')))).toBe(
      '1 live:calling',
    );
    expect(describeStatus(statusAt(at('10:05:00'), fullDay, inCallOf('conversation-weekly')))).toBe('0 live:calling');
  });

  it('ignores a meeting whose time zone the runtime does not know', () => {
    const broken = {
      ...createSeries('broken', '2026-11-10T09:25:00Z', '2026-11-10T09:40:00Z', 'daily'),
      tzid: 'Bogus/Zone',
    };

    expect(describeStatus(statusAt(at('09:22:00'), [broken, standup]))).toBe('1 soon:standup:8');
    expect(delayAt(at('09:22:00'), [broken, standup])).toBe(minute);
  });

  it('shows the next meeting when the self user joined the current one early', () => {
    const soon = createSeries('soon', '2026-11-16T09:40:00Z', '2026-11-16T10:00:00Z');

    expect(describeStatus(statusAt(at('09:35:00'), [standup, soon], inCallOf('conversation-standup')))).toBe(
      '1 soon:soon:5',
    );
  });

  it('prefers the earliest live meeting when two overlap, and counts the meetings still to start', () => {
    const overlapping = createSeries('overlap', '2026-11-16T09:35:00Z', '2026-11-16T10:05:00Z');

    expect(describeStatus(statusAt(at('09:32:00'), [overlapping, ...fullDay]))).toBe('3 live:standup');
    expect(describeStatus(statusAt(at('09:40:00'), [overlapping, ...fullDay]))).toBe('2 live:standup');
    expect(describeStatus(statusAt(at('09:40:00'), [overlapping, standup], inCallOf('conversation-standup')))).toBe(
      '0 live:overlap',
    );
  });

  it('breaks a tie between two meetings at the same minute by meeting id, and counts both', () => {
    const first = createSeries('a-first', '2026-11-16T09:30:00Z', '2026-11-16T09:40:00Z');
    const second = createSeries('b-second', '2026-11-16T09:30:00Z', '2026-11-16T09:40:00Z');

    expect(describeStatus(statusAt(at('09:25:00'), [second, first]))).toBe('2 soon:a-first:5');
  });

  it('counts down across midnight without counting tomorrow’s meeting', () => {
    const lateNight = createSeries('late', '2026-11-17T00:03:00Z', '2026-11-17T00:30:00Z');

    expect(describeStatus(statusAt(at('23:55:00'), [lateNight]))).toBe('0 soon:late:8');
  });

  it('finds today’s occurrence of a daily series that started a year ago', () => {
    const daily = createSeries('daily', '2025-11-16T09:30:00Z', '2025-11-16T09:45:00Z', 'daily');

    expect(describeStatus(statusAt(at('09:25:00'), [daily]))).toBe('1 soon:daily:5');
  });
});

describe('getMillisecondsUntilMeetingsSidebarStatusChange', () => {
  it('waits until the countdown window opens', () => {
    expect(delayAt(at('09:00:00'), [standup])).toBe(20 * minute);
  });

  it('wakes up at every minute of the countdown', () => {
    expect(delayAt(at('09:20:00'), [standup])).toBe(minute);
    expect(delayAt(at('09:20:30'), [standup])).toBe(30_000);
    expect(delayAt(at('09:30:00') - 1, [standup])).toBe(1);
  });

  it('lands on every start, where the count drops, including starts more than ten minutes away', () => {
    const wakeUps: number[] = [];
    let now = at('08:00:00');

    while (now < at('12:00:00')) {
      now += delayAt(now, fullDay);
      wakeUps.push(now);
    }

    expect(wakeUps).toEqual(expect.arrayContaining([at('09:30:00'), at('10:00:00'), at('10:15:00')]));
  });

  it('wakes up just after a live meeting ends', () => {
    expect(delayAt(at('09:40:00'), [standup])).toBe(5 * minute + 1);
  });

  it('wakes up at midnight when nothing else is planned', () => {
    expect(delayAt(at('22:00:00'), [])).toBe(2 * 60 * minute);
  });

  it('never waits longer than midnight for a meeting thirty days away', () => {
    const later = createSeries('later', '2026-12-16T09:30:00Z', '2026-12-16T09:45:00Z');

    expect(delayAt(at('22:00:00'), [later])).toBe(2 * 60 * minute);
  });
});
