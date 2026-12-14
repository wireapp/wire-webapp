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
  getMeetingsSidebarPeekSelection,
  getMeetingsSidebarStatus,
  getMillisecondsUntilMeetingsSidebarPeekChange,
  getMillisecondsUntilMeetingsSidebarStatusChange,
  type MeetingsSidebarPeekRowModel,
  type MeetingsSidebarPeekSelection,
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

const todaySeries = (id: string, startTime: string, endTime: string): MeetingSeries => {
  return createSeries(id, `2026-11-16T${startTime}Z`, `2026-11-16T${endTime}Z`);
};

/** Meetings of 15 minutes every hour from 08:00, named m0, m1, … */
const hourly = (count: number): MeetingSeries[] => {
  return Array.from({length: count}, (_, index) => {
    const hour = String(8 + index).padStart(2, '0');

    return todaySeries(`m${index}`, `${hour}:00:00`, `${hour}:15:00`);
  });
};

const selectAt = (
  nowInMilliseconds: number,
  meetingSeries: readonly MeetingSeries[],
  isSelfInMeetingCall: (qualifiedConversationId: QualifiedId) => boolean = notInCall,
): MeetingsSidebarPeekSelection => {
  return getMeetingsSidebarPeekSelection({
    meetingInstances: instancesAt(nowInMilliseconds, meetingSeries),
    nowInMilliseconds,
    isSelfInMeetingCall,
  });
};

const peekDelayAt = (nowInMilliseconds: number, meetingSeries: readonly MeetingSeries[]): number => {
  return getMillisecondsUntilMeetingsSidebarPeekChange(
    instancesAt(nowInMilliseconds, meetingSeries),
    nowInMilliseconds,
  );
};

const describeRow = (row: MeetingsSidebarPeekRowModel): string => {
  const id = row.meetingInstance.meetingSeries.qualified_id.id;

  return match(row)
    .with({tone: 'soon'}, {tone: 'upcoming'}, ({tone, minutesUntilStart}): string => {
      return `${id}:${tone}:${minutesUntilStart}`;
    })
    .with({tone: 'live'}, {tone: 'attending'}, ({tone}): string => {
      return `${id}:${tone}`;
    })
    .exhaustive();
};

const summarize = (selection: MeetingsSidebarPeekSelection): string => {
  return [`earlier:${selection.earlierCount}`, ...selection.rows.map(describeRow), `more:${selection.moreCount}`].join(
    ' ',
  );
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

describe('getMeetingsSidebarPeekSelection', () => {
  it('lists nothing on a day without meetings', () => {
    expect(summarize(selectAt(at('09:00:00'), []))).toBe('earlier:0 more:0');
  });

  it('lists four meetings without a more line', () => {
    expect(summarize(selectAt(at('07:00:00'), hourly(4)))).toBe(
      'earlier:0 m0:upcoming:60 m1:upcoming:120 m2:upcoming:180 m3:upcoming:240 more:0',
    );
  });

  it('caps the list at four meetings and counts the rest', () => {
    expect(selectAt(at('07:00:00'), hourly(5)).moreCount).toBe(1);
    expect(selectAt(at('07:00:00'), hourly(9)).rows).toHaveLength(4);
    expect(selectAt(at('07:00:00'), hourly(9)).moreCount).toBe(5);
  });

  it('sums up the finished meetings and lists what comes next', () => {
    expect(summarize(selectAt(at('12:30:00'), hourly(9)))).toBe(
      'earlier:5 m5:upcoming:30 m6:upcoming:90 m7:upcoming:150 m8:upcoming:210 more:0',
    );
  });

  it('shows only the summary line when every meeting of the day is finished', () => {
    expect(summarize(selectAt(at('16:00:00'), [standup, calling, weekly]))).toBe('earlier:3 more:0');
  });

  it('keeps a meeting live until its scheduled end, inclusive', () => {
    expect(summarize(selectAt(at('09:45:00'), [standup]))).toBe('earlier:0 standup:live more:0');
    expect(summarize(selectAt(at('09:45:00') + 1, [standup]))).toBe('earlier:1 more:0');
  });

  it('turns a meeting live at its exact start', () => {
    expect(summarize(selectAt(at('09:30:00') - 1, [standup]))).toBe('earlier:0 standup:soon:1 more:0');
    expect(summarize(selectAt(at('09:30:00'), [standup]))).toBe('earlier:0 standup:live more:0');
  });

  it('marks a meeting soon from ten minutes before its start, inclusive', () => {
    expect(summarize(selectAt(at('09:20:00') - 1, [standup]))).toBe('earlier:0 standup:upcoming:11 more:0');
    expect(summarize(selectAt(at('09:20:00'), [standup]))).toBe('earlier:0 standup:soon:10 more:0');
  });

  it('gives each row its tone: live, attending, soon and upcoming', () => {
    const late = todaySeries('late', '14:00:00', '14:30:00');

    expect(summarize(selectAt(at('09:55:00'), [standup, calling, weekly, late]))).toBe(
      'earlier:1 calling:soon:5 weekly:upcoming:20 late:upcoming:245 more:0',
    );
    expect(summarize(selectAt(at('10:05:00'), [calling, weekly]))).toBe('earlier:0 calling:live weekly:soon:10 more:0');
    expect(summarize(selectAt(at('10:05:00'), [calling, weekly], inCallOf('conversation-calling')))).toBe(
      'earlier:0 calling:attending weekly:soon:10 more:0',
    );
  });

  it('keeps an overrunning meeting listed while the self user is in its call', () => {
    expect(summarize(selectAt(at('09:50:00'), [standup, calling], inCallOf('conversation-standup')))).toBe(
      'earlier:0 standup:attending calling:soon:10 more:0',
    );
  });

  it('marks a meeting attending once the self user joined its call in its last ten minutes, as the entry does', () => {
    expect(summarize(selectAt(at('09:25:00'), [standup], inCallOf('conversation-standup')))).toBe(
      'earlier:0 standup:attending more:0',
    );
    expect(summarize(selectAt(at('09:00:00'), [standup], inCallOf('conversation-standup')))).toBe(
      'earlier:0 standup:upcoming:30 more:0',
    );
  });

  it('lists a meeting that started yesterday and runs past midnight', () => {
    const overnight = todaySeries('overnight', '23:30:00', '23:59:00');
    const crossing: MeetingSeries = {
      ...overnight,
      series_start_date: '2026-11-15T23:30:00.000Z',
      series_end_date: '2026-11-16T00:30:00.000Z',
      duration_ms: 60 * 60_000,
    };

    expect(summarize(selectAt(at('00:10:00'), [crossing]))).toBe('earlier:0 overnight:live more:0');
  });

  it('leaves out a meeting that ended exactly at midnight, and sums up one that ended just after', () => {
    const nightly = createSeries('nightly', '2026-11-15T23:00:00Z', '2026-11-16T00:00:00Z', 'daily');
    const late = createSeries('late', '2026-11-15T23:00:00Z', '2026-11-16T00:00:01Z');

    expect(summarize(selectAt(at('10:00:00'), [nightly]))).toBe('earlier:0 nightly:upcoming:780 more:0');
    expect(summarize(selectAt(at('10:00:00'), [late]))).toBe('earlier:1 more:0');
  });

  it('lists two overlapping live meetings in start order', () => {
    const overlap = todaySeries('overlap', '09:35:00', '10:05:00');

    expect(summarize(selectAt(at('09:40:00'), [overlap, standup, calling]))).toBe(
      'earlier:0 standup:live overlap:live calling:upcoming:20 more:0',
    );
    expect(summarize(selectAt(at('09:40:00'), [overlap, standup], inCallOf('conversation-overlap')))).toBe(
      'earlier:0 standup:live overlap:attending more:0',
    );
  });
});

describe('getMillisecondsUntilMeetingsSidebarPeekChange', () => {
  it('wakes up at every minute of a countdown more than ten minutes away', () => {
    expect(peekDelayAt(at('08:00:30'), [standup])).toBe(30_000);
    expect(peekDelayAt(at('08:00:00'), [standup])).toBe(60_000);
  });

  it('wakes up just after a live meeting ends', () => {
    expect(peekDelayAt(at('09:44:30'), [standup])).toBe(30_001);
  });

  it('wakes up at midnight when every meeting of the day is over', () => {
    expect(peekDelayAt(at('22:00:00'), [standup])).toBe(2 * 60 * 60_000);
  });
});
