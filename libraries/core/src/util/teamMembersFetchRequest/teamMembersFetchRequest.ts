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

const TEAM_MEMBERS_FETCH_REQUEST_KEY = 'SHOULD_FETCH_TEAM_MEMBERS';

/**
 * Requests the team members to be fetched on the next app start.
 * Used on login and before reloading to recover from missed notifications.
 */
export function requestTeamMembersFetch(storage: Pick<Storage, 'setItem'>): void {
  storage.setItem(TEAM_MEMBERS_FETCH_REQUEST_KEY, JSON.stringify({data: true}));
}

/**
 * Requests the team members to be fetched on the next app start, without throwing.
 * Losing the request only skips fetching the team members once, it must not block the caller.
 */
export function tryRequestTeamMembersFetch(
  storage: Pick<Storage, 'setItem'>,
  logger: {warn(message: string, ...details: unknown[]): void},
): void {
  try {
    requestTeamMembersFetch(storage);
  } catch (error) {
    logger.warn('Failed to request fetching the team members', error);
  }
}

/**
 * Whether the team members have to be fetched on this app start.
 * A missing request means a regular start. A request that cannot be read is treated as a request to fetch.
 */
export function isTeamMembersFetchRequested(storage: Pick<Storage, 'getItem'>): boolean {
  const storedRequest = storage.getItem(TEAM_MEMBERS_FETCH_REQUEST_KEY);
  if (storedRequest === null) {
    return false;
  }

  try {
    const request: unknown = JSON.parse(storedRequest);
    const isDisabled = typeof request === 'object' && request !== null && (request as {data?: unknown}).data === false;
    return !isDisabled;
  } catch {
    return true;
  }
}

export function clearTeamMembersFetchRequest(storage: Pick<Storage, 'removeItem'>): void {
  storage.removeItem(TEAM_MEMBERS_FETCH_REQUEST_KEY);
}
