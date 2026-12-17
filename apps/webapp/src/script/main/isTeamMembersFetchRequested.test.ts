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

import {describe, expect, it} from 'vitest';

import {isTeamMembersFetchRequested} from './isTeamMembersFetchRequested';

describe('isTeamMembersFetchRequested', () => {
  it('does not request a fetch on a regular start without a stored request', () => {
    expect(isTeamMembersFetchRequested(null)).toBe(false);
  });

  it('requests a fetch when it was stored', () => {
    expect(isTeamMembersFetchRequested(JSON.stringify({data: true}))).toBe(true);
  });

  it('does not request a fetch when it was explicitly disabled', () => {
    expect(isTeamMembersFetchRequested(JSON.stringify({data: false}))).toBe(false);
  });

  it.each(['true', 'not json', '', 'null', JSON.stringify({other: false})])(
    'requests a fetch when the stored request "%s" cannot be read',
    storedRequest => {
      expect(isTeamMembersFetchRequested(storedRequest)).toBe(true);
    },
  );
});
