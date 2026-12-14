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

import {Maybe, maybe} from 'true-myth';
import {match} from 'ts-pattern';

import type {MeetingsSidebarPill, MeetingsSidebarTabText} from './meetingsSidebarTab.types';

import type {
  MeetingsSidebarSignal,
  MeetingsSidebarStatus,
} from '../../../../../../components/meeting/meetingsSidebarStatus/meetingsSidebarStatus';
import type {Translate} from '../../../../../../util/localizerUtil/translationTypes';

interface SignalText {
  readonly statusText: string;
  readonly pill: MeetingsSidebarPill;
}

const getSignalText = (signal: MeetingsSidebarSignal, translate: Translate): Maybe<SignalText> => {
  return match(signal)
    .with({type: 'none'}, (): Maybe<SignalText> => {
      return Maybe.nothing();
    })
    .with({type: 'soon'}, ({meetingInstance, minutesUntilStart}): Maybe<SignalText> => {
      const meetingTitle = meetingInstance.meetingSeries.title;
      const minutes = String(minutesUntilStart);

      return Maybe.just({
        statusText: translate('meetings.sidebar.soonStatus', {meetingTitle, minutes}, undefined, true),
        pill: {kind: 'soon', text: translate('meetings.sidebar.soonPill', {minutes})},
      });
    })
    .with({type: 'live'}, ({meetingInstance}): Maybe<SignalText> => {
      const meetingTitle = meetingInstance.meetingSeries.title;

      return Maybe.just({
        statusText: translate('meetings.sidebar.liveStatus', {meetingTitle}, undefined, true),
        pill: {kind: 'live', text: translate('meetings.sidebar.livePill')},
      });
    })
    .exhaustive();
};

const getUpcomingText = (upcomingCount: number, translate: Translate): Maybe<string> => {
  if (upcomingCount === 0) {
    return Maybe.nothing();
  }

  return Maybe.just(
    upcomingCount === 1
      ? translate('meetings.sidebar.todayStatusSingular')
      : translate('meetings.sidebar.todayStatusPlural', {count: String(upcomingCount)}),
  );
};

const getAccessibleName = (
  label: string,
  statusText: Maybe<string>,
  upcomingText: Maybe<string>,
  translate: Translate,
): string => {
  if (maybe.isJust(statusText) && maybe.isJust(upcomingText)) {
    return translate(
      'meetings.sidebar.accessibleNameWithCount',
      {label, status: statusText.value, remaining: upcomingText.value},
      undefined,
      true,
    );
  }

  return statusText
    .or(upcomingText)
    .map((status): string => {
      return translate('meetings.sidebar.accessibleName', {label, status}, undefined, true);
    })
    .unwrapOr(label);
};

/** Builds every visible and accessible string of the Meetings sidebar tab. */
export const getMeetingsSidebarTabText = (
  status: MeetingsSidebarStatus,
  translate: Translate,
): MeetingsSidebarTabText => {
  const {upcomingCount, signal} = status;
  const label = translate('meetings.navigation.label');
  const signalText = getSignalText(signal, translate);
  const statusText = signalText.map(({statusText: text}): string => {
    return text;
  });

  return {
    label,
    accessibleName: getAccessibleName(label, statusText, getUpcomingText(upcomingCount, translate), translate),
    countText: upcomingCount > 0 ? Maybe.just(String(upcomingCount)) : Maybe.nothing(),
    pill: signalText.map(({pill}): MeetingsSidebarPill => {
      return pill;
    }),
  };
};
