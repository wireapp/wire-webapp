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

/** Status pill of the tab: the countdown of a meeting about to start, or a meeting on now. */
export interface MeetingsSidebarPill {
  readonly kind: 'soon' | 'live';
  readonly text: string;
}

export interface MeetingsSidebarTabText {
  readonly label: string;
  readonly accessibleName: string;
  /** Number of meetings that have not started yet today, nothing when there are none. */
  readonly countText: Maybe<string>;
  readonly pill: Maybe<MeetingsSidebarPill>;
}
