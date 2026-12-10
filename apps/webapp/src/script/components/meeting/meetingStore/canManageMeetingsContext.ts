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

import {createContext, useContext} from 'react';

export const CanManageMeetingsContext = createContext<boolean | null>(null);

export const useCanManageMeetings = (): boolean => {
  const canManageMeetings = useContext(CanManageMeetingsContext);
  if (canManageMeetings === null) {
    throw new Error('MeetingStoreProvider has not been set');
  }
  return canManageMeetings;
};
