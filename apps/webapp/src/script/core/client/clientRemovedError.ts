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

import {Maybe, task, type Task} from 'true-myth';

/** The backend's list of self clients was fetched and does not contain the local client. */
export class ClientRemovedError extends Error {
  constructor(public readonly clientId: string) {
    super(`Client "${clientId}" no longer exists on the backend`);
    this.name = 'ClientRemovedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** For callers where a removed client, whose identity is already wiped, means the same as no local client. */
export function treatRemovedClientAsAbsent<T extends object>(error: Error): Task<Maybe<T>, Error> {
  if (error instanceof ClientRemovedError) {
    return task.resolve(Maybe.nothing<T>());
  }

  return task.reject(error);
}
