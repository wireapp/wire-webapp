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
  applockRefactoredFeatureToggleName,
  conversationListCollapseFeatureToggleName,
} from './startupFeatureToggleNames';
import {startupFeatureToggleQueryParameterName} from './startupFeatureToggles';
import {updateLocationSearchForStartupFeatureToggle} from './startupFeatureToggleQueryParameters';
import {describe, expect, it} from 'vitest';

describe('updateLocationSearchForStartupFeatureToggle', () => {
  it('adds a feature toggle to an existing query string and preserves unrelated parameters', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: '?foo=bar',
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: true,
    });

    expect(updatedLocationSearch).toBe(
      `?foo=bar&${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
    );
  });

  it('removes a feature toggle and preserves other enabled toggles', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName},${conversationListCollapseFeatureToggleName}`,
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: false,
    });

    expect(updatedLocationSearch).toBe(
      `?${startupFeatureToggleQueryParameterName}=${conversationListCollapseFeatureToggleName}`,
    );
  });

  it('adds a startup feature toggle while preserving other enabled toggles', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: `?${startupFeatureToggleQueryParameterName}=${conversationListCollapseFeatureToggleName}`,
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: true,
    });

    expect(updatedLocationSearch).toBe(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}%2C${conversationListCollapseFeatureToggleName}`,
    );
  });

  it('preserves an explicit empty selection and unrelated parameters when the last toggle is disabled', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}&foo=bar`,
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: false,
    });

    expect(updatedLocationSearch).toBe(`?${startupFeatureToggleQueryParameterName}=&foo=bar`);
  });

  it('preserves an explicit empty selection when the last toggle is disabled', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: false,
    });

    expect(updatedLocationSearch).toBe(`?${startupFeatureToggleQueryParameterName}=`);
  });

  it('ignores unknown feature names already present in query parameter when enabling a new toggle', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: `?${startupFeatureToggleQueryParameterName}=unknown-feature`,
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: true,
    });

    expect(updatedLocationSearch).toBe(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
    );
  });

  it('deduplicates feature toggles when enabling an already enabled toggle', () => {
    const updatedLocationSearch = updateLocationSearchForStartupFeatureToggle({
      locationSearch: `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName},${applockRefactoredFeatureToggleName}`,
      featureToggleName: applockRefactoredFeatureToggleName,
      shouldEnableFeatureToggle: true,
    });

    expect(updatedLocationSearch).toBe(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
    );
  });
});
