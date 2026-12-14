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
import {describe, expect, it} from 'vitest';

import {getMeetingsSidebarPeekRowKey, getMeetingsSidebarPeekText} from './getMeetingsSidebarPeekText';

import type {
  MeetingsSidebarPeekRowModel,
  MeetingsSidebarPeekSelection,
} from '../../../../../../components/meeting/meetingsSidebarStatus/meetingsSidebarStatus';
import type {MeetingSeries} from '../../../../../../components/meeting/types/meetingSeries';
import type {Translate} from '../../../../../../util/localizerUtil/translationTypes';

const translateWithValues: Translate = (identifier, substitutions): string => {
  return isNullOrUndefined(substitutions) ? identifier : `${identifier} ${Object.values(substitutions).join(' ')}`;
};

const series: MeetingSeries = {
  series_start_date: '2026-11-16T10:00:00.000Z',
  series_end_date: '2026-11-16T10:15:00.000Z',
  duration_ms: 15 * 60_000,
  recurrence: 'doesNotRepeat',
  conversation_id: 'standup-conversation',
  qualified_conversation: {id: 'standup-conversation', domain: 'wire.test'},
  qualified_id: {id: 'standup', domain: 'wire.test'},
  qualified_creator: {id: 'creator', domain: 'wire.test'},
  has_password: false,
  invited_emails: [],
  title: 'Standup',
  tzid: 'UTC',
  type: 'scheduled',
};

const upcoming = (minutesUntilStart: number): MeetingsSidebarPeekRowModel => {
  return {
    tone: 'upcoming',
    meetingInstance: {
      meetingSeries: series,
      start: new Date(series.series_start_date),
      end: new Date(series.series_end_date),
    },
    minutesUntilStart,
  };
};

const textOf = (
  selection: Partial<MeetingsSidebarPeekSelection>,
  flags: {readonly hasLoadError?: boolean; readonly isLoading?: boolean} = {},
): ReturnType<typeof getMeetingsSidebarPeekText> => {
  return getMeetingsSidebarPeekText(
    {
      selection: {earlierCount: 0, rows: [], moreCount: 0, ...selection},
      hasLoadError: flags.hasLoadError ?? false,
      isLoading: flags.isLoading ?? false,
    },
    translateWithValues,
  );
};

describe('getMeetingsSidebarPeekText', () => {
  it.each([
    [59, 'meetings.sidebar.soonPill 59'],
    [60, 'meetings.sidebar.peek.inHours 1'],
    [120, 'meetings.sidebar.peek.inHours 2'],
    [135, 'meetings.sidebar.peek.inHoursMinutes 2 15'],
  ])('writes a start %i minutes away as "%s"', (minutes, expected) => {
    expect(textOf({rows: [upcoming(minutes)]}).rows[0]).toMatchObject({countdown: expected});
  });

  it('keys a row by meeting and start, so two occurrences of a series stay apart', () => {
    expect(getMeetingsSidebarPeekRowKey(upcoming(30))).toBe(
      `wire.test/standup/${Date.parse(series.series_start_date)}`,
    );
  });

  it('uses the singular for one finished meeting and the plural above', () => {
    expect(textOf({earlierCount: 1}).earlier.unwrapOr('')).toBe('meetings.sidebar.peek.earlierSingular');
    expect(textOf({earlierCount: 3}).earlier.unwrapOr('')).toBe('meetings.sidebar.peek.earlierPlural 3');
  });

  it('says the day is empty only once the meetings have loaded', () => {
    expect(textOf({}).empty.isJust).toBe(true);
    expect(textOf({}, {isLoading: true}).empty.isJust).toBe(false);
    expect(textOf({earlierCount: 1}).empty.isJust).toBe(false);
  });

  it('carries the load error and the more line', () => {
    expect(textOf({}, {hasLoadError: true}).loadError.isJust).toBe(true);
    expect(textOf({moreCount: 2}).more.unwrapOr('')).toBe('meetings.sidebar.peek.more 2');
  });
});
