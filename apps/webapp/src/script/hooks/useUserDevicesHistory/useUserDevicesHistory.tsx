/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {useMemo, useState} from 'react';

import type {UserDevicesHistoryEntry} from '../../components/userDevices/userDevices';
import {UserDevicesState} from '../../components/userDevices/userDevices.types';

type UserDevicesHistoryState = {
  current: UserDevicesHistoryEntry;
  goBack: () => void;
  goTo: (state: UserDevicesState, headline: string) => void;
};

export const useUserDevicesHistory = (): UserDevicesHistoryState => {
  const [history, setHistory] = useState<UserDevicesHistoryEntry[]>([
    {headline: '', state: UserDevicesState.DEVICE_LIST},
  ]);
  const current = useMemo<UserDevicesHistoryEntry>(() => {
    return history[history.length - 1];
  }, [history]);
  return {
    current,
    goBack: () => {
      setHistory(history.slice(0, -1));
    },
    goTo: (state: UserDevicesState, headline: string) => {
      setHistory([...history, {headline, state}]);
    },
  };
};
