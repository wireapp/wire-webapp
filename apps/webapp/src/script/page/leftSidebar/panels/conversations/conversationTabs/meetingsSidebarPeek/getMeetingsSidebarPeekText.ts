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

import {Maybe} from 'true-myth';
import {match} from 'ts-pattern';

import type {MeetingsSidebarPeekRowText, MeetingsSidebarPeekText} from './meetingsSidebarPeek.types';

import {formatMeetingTimeRange} from '../../../../../../components/meeting/meetingList/meetingListItemGroup/meetingListItem/formatMeetingTimeRange';
import type {
  MeetingsSidebarPeekRowModel,
  MeetingsSidebarPeekSelection,
} from '../../../../../../components/meeting/meetingsSidebarStatus/meetingsSidebarStatus';
import type {Translate} from '../../../../../../util/localizerUtil/translationTypes';

const minutesPerHour = 60;

export interface MeetingsSidebarPeekTextInput {
  readonly selection: MeetingsSidebarPeekSelection;
  readonly hasLoadError: boolean;
  readonly isLoading: boolean;
}

/** Key of a listed meeting occurrence, stable across renders. */
export const getMeetingsSidebarPeekRowKey = (model: MeetingsSidebarPeekRowModel): string => {
  const {meetingSeries, start} = model.meetingInstance;

  return `${meetingSeries.qualified_id.domain}/${meetingSeries.qualified_id.id}/${start.getTime()}`;
};

const getCountdownText = (minutesUntilStart: number, translate: Translate): string => {
  if (minutesUntilStart < minutesPerHour) {
    return translate('meetings.sidebar.soonPill', {minutes: String(minutesUntilStart)});
  }

  const hours = String(Math.floor(minutesUntilStart / minutesPerHour));
  const minutes = minutesUntilStart % minutesPerHour;

  return minutes === 0
    ? translate('meetings.sidebar.peek.inHours', {hours})
    : translate('meetings.sidebar.peek.inHoursMinutes', {hours, minutes: String(minutes)});
};

const getRowText = (model: MeetingsSidebarPeekRowModel, translate: Translate): MeetingsSidebarPeekRowText => {
  const {meetingSeries, start, end} = model.meetingInstance;
  const shared = {
    key: getMeetingsSidebarPeekRowKey(model),
    title: meetingSeries.title,
    timeRange: formatMeetingTimeRange(start, end),
  };

  return match(model)
    .with({tone: 'soon'}, {tone: 'upcoming'}, ({tone, minutesUntilStart}): MeetingsSidebarPeekRowText => {
      return {...shared, tone, countdown: getCountdownText(minutesUntilStart, translate)};
    })
    .with({tone: 'live'}, {tone: 'attending'}, ({tone}): MeetingsSidebarPeekRowText => {
      return {...shared, tone};
    })
    .exhaustive();
};

/** Builds every visible and accessible string of the Meetings peek. */
export const getMeetingsSidebarPeekText = (
  input: MeetingsSidebarPeekTextInput,
  translate: Translate,
): MeetingsSidebarPeekText => {
  const {selection, hasLoadError, isLoading} = input;
  const {earlierCount, rows, moreCount} = selection;
  const isDayEmpty = earlierCount === 0 && rows.length === 0;

  return {
    label: translate('meetings.sidebar.peek.label'),
    heading: translate('meetings.list.today'),
    openMeetings: translate('meetings.sidebar.peek.openMeetings'),
    live: translate('meetings.sidebar.livePill'),
    join: translate('callJoin'),
    participating: translate('meetings.meetingStatus.participating'),
    earlier:
      earlierCount === 0
        ? Maybe.nothing()
        : Maybe.just(
            earlierCount === 1
              ? translate('meetings.sidebar.peek.earlierSingular')
              : translate('meetings.sidebar.peek.earlierPlural', {count: String(earlierCount)}),
          ),
    empty: isDayEmpty && !isLoading ? Maybe.just(translate('meetings.sidebar.peek.empty')) : Maybe.nothing(),
    more:
      moreCount === 0
        ? Maybe.nothing()
        : Maybe.just(translate('meetings.sidebar.peek.more', {count: String(moreCount)})),
    loadError: hasLoadError
      ? Maybe.just({message: translate('meetings.list.loadError'), refresh: translate('meetings.list.refresh')})
      : Maybe.nothing(),
    rows: rows.map(model => {
      return getRowText(model, translate);
    }),
  };
};
