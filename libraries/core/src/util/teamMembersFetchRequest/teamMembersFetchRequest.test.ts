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

import {
  clearTeamMembersFetchRequest,
  isTeamMembersFetchRequested,
  requestTeamMembersFetch,
  tryRequestTeamMembersFetch,
} from './teamMembersFetchRequest';

function createStorage(entries: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const values = new Map(Object.entries(entries));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: key => {
      values.delete(key);
    },
  };
}

describe('teamMembersFetchRequest', () => {
  it('does not request a fetch on a regular start', () => {
    expect(isTeamMembersFetchRequested(createStorage())).toBe(false);
  });

  it('requests a fetch until the request is cleared', () => {
    const storage = createStorage();

    requestTeamMembersFetch(storage);
    expect(isTeamMembersFetchRequested(storage)).toBe(true);

    clearTeamMembersFetchRequest(storage);
    expect(isTeamMembersFetchRequested(storage)).toBe(false);
  });

  it('does not request a fetch when it was explicitly disabled', () => {
    const storage = createStorage({SHOULD_FETCH_TEAM_MEMBERS: JSON.stringify({data: false})});

    expect(isTeamMembersFetchRequested(storage)).toBe(false);
  });

  it.each(['true', 'not json', '', 'null', JSON.stringify({other: false})])(
    'requests a fetch when the stored request "%s" cannot be read',
    storedRequest => {
      const storage = createStorage({SHOULD_FETCH_TEAM_MEMBERS: storedRequest});

      expect(isTeamMembersFetchRequested(storage)).toBe(true);
    },
  );

  it('logs instead of throwing when the request cannot be stored', () => {
    const error = new Error('QuotaExceededError');
    const storage = {
      setItem: () => {
        throw error;
      },
    };
    const logger = {warn: jest.fn()};

    expect(() => tryRequestTeamMembersFetch(storage, logger)).not.toThrow();
    expect(logger.warn).toHaveBeenCalledWith('Failed to request fetching the team members', error);
  });
});
