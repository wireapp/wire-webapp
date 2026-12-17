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

import type {Maybe} from 'true-myth';

interface MeetingsSidebarPeekRowBase {
  readonly key: string;
  readonly title: string;
  readonly timeRange: string;
}

/** A meeting that has not started, with its countdown ("in 8 min"), or one that is on. */
export type MeetingsSidebarPeekRowText =
  | (MeetingsSidebarPeekRowBase & {readonly tone: 'soon' | 'upcoming'; readonly countdown: string})
  | (MeetingsSidebarPeekRowBase & {readonly tone: 'live' | 'attending'});

export interface MeetingsSidebarPeekLoadErrorText {
  readonly message: string;
  readonly refresh: string;
}

export interface MeetingsSidebarPeekText {
  readonly label: string;
  readonly heading: string;
  readonly openMeetings: string;
  readonly live: string;
  readonly join: string;
  readonly participating: string;
  readonly earlier: Maybe<string>;
  readonly empty: Maybe<string>;
  readonly more: Maybe<string>;
  readonly loadError: Maybe<MeetingsSidebarPeekLoadErrorText>;
  readonly rows: readonly MeetingsSidebarPeekRowText[];
}
