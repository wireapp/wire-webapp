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

import {isPlainObject} from '@sindresorhus/is';

/**
 * Whether the stored request (set on login and before the missed notification reload) asks to fetch the team members.
 * A missing request means a regular start. A request that cannot be read is treated as a request to fetch.
 */
export function isTeamMembersFetchRequested(storedRequest: string | null): boolean {
  if (storedRequest === null) {
    return false;
  }

  try {
    const request: unknown = JSON.parse(storedRequest);
    return !(isPlainObject(request) && request.data === false);
  } catch {
    return true;
  }
}
