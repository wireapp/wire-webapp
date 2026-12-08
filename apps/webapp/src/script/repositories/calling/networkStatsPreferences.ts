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

import {getStorage} from '../../util/localStorage';

const SHOW_ON_TILES_STORAGE_KEY = 'calling-network-stats-show-on-tiles';

export const readStoredShowNetworkStatsOnTiles = (): boolean => {
  try {
    return getStorage()?.getItem(SHOW_ON_TILES_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
};

export const saveShowNetworkStatsOnTiles = (show: boolean): void => {
  try {
    getStorage()?.setItem(SHOW_ON_TILES_STORAGE_KEY, String(show));
  } catch {
    // Blocked or full storage must not prevent toggling the tile statistics.
  }
};
