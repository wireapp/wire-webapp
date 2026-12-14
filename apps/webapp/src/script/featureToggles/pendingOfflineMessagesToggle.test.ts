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

import {isPendingOfflineMessagesEnabled, type StartupFeatureToggleOverride} from './pendingOfflineMessagesToggle';
import {createStartupFeatureTogglesFromLocationSearch} from './startupFeatureToggles';

describe('isPendingOfflineMessagesEnabled', () => {
  it.each<{override: StartupFeatureToggleOverride; locationSearch: string; expected: boolean}>([
    {override: undefined, locationSearch: '', expected: false},
    {override: undefined, locationSearch: '?enabled-features=pending-offline-messages', expected: true},
    {override: 'enabled', locationSearch: '', expected: true},
    {override: 'disabled', locationSearch: '?enabled-features=pending-offline-messages', expected: false},
  ])('override $override with "$locationSearch" is $expected', ({override, locationSearch, expected}) => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(locationSearch);

    expect(isPendingOfflineMessagesEnabled({override, startupFeatureToggles})).toBe(expected);
  });
});
