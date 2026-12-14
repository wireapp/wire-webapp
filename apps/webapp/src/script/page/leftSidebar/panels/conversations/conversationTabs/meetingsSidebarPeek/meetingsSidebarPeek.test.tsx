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

import {createRef} from 'react';

import {fireEvent, render, screen} from '@testing-library/react';
import {Maybe} from 'true-myth';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {MeetingsSidebarPeek} from './meetingsSidebarPeek';
import type {MeetingsSidebarPeekRowText, MeetingsSidebarPeekText} from './meetingsSidebarPeek.types';

import {withThemeAndRootContext} from '../../../../../../auth/util/test/testUtil';
import {translateForTest} from '../../../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../testSupport/rootContextTestSupport';

const liveRow: MeetingsSidebarPeekRowText = {
  key: 'live-key',
  title: 'Standup',
  timeRange: '09:30 - 09:45',
  tone: 'live',
};
const soonRow: MeetingsSidebarPeekRowText = {
  key: 'soon-key',
  title: 'Calling daily',
  timeRange: '10:00 - 10:15',
  tone: 'soon',
  countdown: 'in 8 min',
};
const attendingRow: MeetingsSidebarPeekRowText = {...liveRow, key: 'attending-key', tone: 'attending'};

const baseText: MeetingsSidebarPeekText = {
  label: "Today's meetings",
  heading: 'Today',
  openMeetings: 'Open Meetings',
  live: 'Live',
  earlier: Maybe.nothing(),
  empty: Maybe.nothing(),
  more: Maybe.nothing(),
  loadError: Maybe.nothing(),
  rows: [],
};

const setUp = (
  text: Partial<MeetingsSidebarPeekText> = {},
): {readonly onJoin: Mock; readonly onOpenMeetings: Mock; readonly onRefresh: Mock} => {
  const onJoin = vi.fn();
  const onOpenMeetings = vi.fn();
  const onRefresh = vi.fn();

  render(
    withThemeAndRootContext(
      <MeetingsSidebarPeek
        id="meetings-peek"
        text={{...baseText, ...text}}
        regionRef={createRef()}
        firstControlRef={createRef()}
        onOpenMeetings={onOpenMeetings}
        onRefresh={onRefresh}
        onJoin={onJoin}
      />,
      createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest})),
    ),
  );

  return {onJoin, onOpenMeetings, onRefresh};
};

describe('MeetingsSidebarPeek', () => {
  it('is a region named after today, with the empty state on a day without meetings', () => {
    setUp({empty: Maybe.just('No meetings planned for today')});

    expect(screen.getByRole('region', {name: "Today's meetings"})).toHaveTextContent('No meetings planned for today');
  });

  it('shows the load error with a Refresh button instead of the meetings', () => {
    const {onRefresh} = setUp({
      loadError: Maybe.just({message: 'Could not load meetings.', refresh: 'Refresh'}),
      rows: [liveRow],
    });

    expect(screen.queryByText('Standup')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Refresh'}));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('opens the meetings from the header and from the more line', () => {
    const {onOpenMeetings} = setUp({more: Maybe.just('+2 more')});

    fireEvent.click(screen.getByRole('button', {name: 'Open Meetings'}));
    fireEvent.click(screen.getByRole('button', {name: '+2 more'}));
    expect(onOpenMeetings).toHaveBeenCalledTimes(2);
  });

  it('lists the meetings, with a countdown or a Join button that names its meeting', () => {
    const {onJoin} = setUp({earlier: Maybe.just('1 meeting earlier today'), rows: [liveRow, soonRow]});

    expect(screen.getByText('1 meeting earlier today')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('in 8 min')).toBeInTheDocument();

    const join = screen.getByRole('button', {name: 'callJoin'});
    expect(join).toHaveAccessibleDescription('Standup');
    fireEvent.click(join);
    expect(onJoin).toHaveBeenCalledWith('live-key');
  });

  it('shows the Attending indicator instead of Join for the meeting the self user is in', () => {
    setUp({rows: [attendingRow]});

    expect(screen.queryByRole('button', {name: 'callJoin'})).not.toBeInTheDocument();
    expect(screen.getByText('meetings.meetingStatus.participating')).toBeInTheDocument();
  });
});
