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

import {describe, expect, it, vi} from 'vitest';

import {
  clearTeamMembersFetchRequest,
  isTeamMembersFetchRequested,
  requestTeamMembersFetch,
  tryRequestTeamMembersFetch,
} from './teamMembersFetchRequest';
import {MemoryStorage} from '../../commons/test/memoryStorage';

describe('teamMembersFetchRequest', () => {
  it('does not request a fetch on a regular start', () => {
    expect(isTeamMembersFetchRequested(new MemoryStorage())).toBe(false);
  });

  it('requests a fetch until the request is cleared', () => {
    const storage = new MemoryStorage();

    requestTeamMembersFetch(storage);
    expect(isTeamMembersFetchRequested(storage)).toBe(true);

    clearTeamMembersFetchRequest(storage);
    expect(isTeamMembersFetchRequested(storage)).toBe(false);
  });

  it('does not request a fetch when it was explicitly disabled', () => {
    const storage = new MemoryStorage({SHOULD_FETCH_TEAM_MEMBERS: JSON.stringify({data: false})});

    expect(isTeamMembersFetchRequested(storage)).toBe(false);
  });

  it.each(['true', 'not json', '', 'null', JSON.stringify({other: false})])(
    'requests a fetch when the stored request "%s" cannot be read',
    storedRequest => {
      const storage = new MemoryStorage({SHOULD_FETCH_TEAM_MEMBERS: storedRequest});

      expect(isTeamMembersFetchRequested(storage)).toBe(true);
    },
  );

  it('logs instead of throwing when the request cannot be stored', () => {
    const storage = new MemoryStorage();
    const error = new Error('QuotaExceededError');
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw error;
    });
    const logger = {warn: vi.fn()};

    expect(() => {
      tryRequestTeamMembersFetch(storage, logger);
    }).not.toThrow();
    expect(logger.warn).toHaveBeenCalledWith('Failed to request fetching the team members', {error});
  });
});
