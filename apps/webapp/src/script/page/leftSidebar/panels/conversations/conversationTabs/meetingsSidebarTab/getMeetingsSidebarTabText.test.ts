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

import {beforeAll, describe, expect, it} from 'vitest';
import {Maybe} from 'true-myth';

import en from '../../../../../../../i18n/en-US.json';

import {getMeetingsSidebarTabText} from './getMeetingsSidebarTabText';
import type {MeetingsSidebarTabText} from './meetingsSidebarTab.types';

import type {MeetingsSidebarSignal} from '../../../../../../components/meeting/meetingsSidebarStatus/meetingsSidebarStatus';
import type {MeetingInstance} from '../../../../../../components/meeting/types/meetingInstance';
import {setStrings, translate} from '../../../../../../util/localizerUtil/translate';

const standup: MeetingInstance = {
  meetingSeries: {
    series_start_date: '2026-11-16T09:30:00.000Z',
    series_end_date: '2026-11-16T09:45:00.000Z',
    duration_ms: 15 * 60_000,
    recurrence: 'doesNotRepeat',
    conversation_id: 'standup-conversation',
    qualified_conversation: {id: 'standup-conversation', domain: 'wire.test'},
    qualified_id: {id: 'standup', domain: 'wire.test'},
    qualified_creator: {id: 'creator', domain: 'wire.test'},
    has_password: false,
    invited_emails: [],
    title: 'Product Team - Standup',
    tzid: 'UTC',
    type: 'scheduled',
  },
  start: new Date('2026-11-16T09:30:00.000Z'),
  end: new Date('2026-11-16T09:45:00.000Z'),
};

const soon: MeetingsSidebarSignal = {type: 'soon', meetingInstance: standup, minutesUntilStart: 8};
const live: MeetingsSidebarSignal = {type: 'live', meetingInstance: standup};
const none: MeetingsSidebarSignal = {type: 'none'};

const textFor = (upcomingCount: number, signal: MeetingsSidebarSignal): MeetingsSidebarTabText => {
  return getMeetingsSidebarTabText({upcomingCount, signal}, translate);
};

describe('getMeetingsSidebarTabText', () => {
  beforeAll(() => {
    setStrings({en});
  });

  it('puts the status first, then the count, in the accessible name', () => {
    expect(textFor(3, soon).accessibleName).toBe(
      'Meetings, Product Team - Standup starts in 8 min, 3 meetings left today',
    );
    expect(textFor(2, live).accessibleName).toBe('Meetings, Product Team - Standup is live, 2 meetings left today');
    expect(textFor(1, live).accessibleName).toBe('Meetings, Product Team - Standup is live, 1 meeting left today');
  });

  it('names only what is shown', () => {
    expect(textFor(3, none).accessibleName).toBe('Meetings, 3 meetings left today');
    expect(textFor(0, live).accessibleName).toBe('Meetings, Product Team - Standup is live');
    expect(textFor(0, none).accessibleName).toBe('Meetings');
  });

  it('keeps the count next to the pill, and no count at zero', () => {
    expect(textFor(3, soon)).toMatchObject({
      countText: Maybe.just('3'),
      pill: Maybe.just({kind: 'soon', text: 'in 8 min'}),
    });
    expect(textFor(0, live)).toMatchObject({
      countText: Maybe.nothing(),
      pill: Maybe.just({kind: 'live', text: 'Live'}),
    });
    expect(textFor(12, none)).toMatchObject({countText: Maybe.just('12'), pill: Maybe.nothing()});
  });
});
