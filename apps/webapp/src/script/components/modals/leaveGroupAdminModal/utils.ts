/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {isEmptyString} from '@sindresorhus/is';

import type {User} from '../../../repositories/entity/user/user';

export const filterUsersByQuery = (users: User[], query: string): User[] => {
  if (isEmptyString(query.trim())) {
    return users;
  }
  const lowerQuery = query.toLowerCase();
  return users.filter(user => {
    return user.name().toLowerCase().includes(lowerQuery) || user.username().toLowerCase().includes(lowerQuery);
  });
};
