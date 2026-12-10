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

import {startupFeatureToggleNames as allowedStartupFeatureToggleNames} from './startupFeatureToggleNames';
import {
  createStartupFeatureTogglesFromLocationSearch,
  startupFeatureToggleQueryParameterName,
} from './startupFeatureToggles';
import {
  applockRefactoredFeatureToggleName,
  conversationListCollapseFeatureToggleName,
  disableMessagePreprocessingFeatureToggleName,
  driveBulkDownloadFeatureToggleName,
  driveBulkRestoreFeatureToggleName,
  driveBulkActionProgressFeatureToggleName,
  driveOffboardingFeatureToggleName,
  markAsUnreadFeatureToggleName,
  pendingOnboardingStatusFeatureToggleName,
  troubleshooterFeatureToggleName,
  sendCallLogsFeatureToggleName,
  minimizeSelfViewFeatureToggleName,
  connectionQualityFeatureToggleName,
  startupFeatureToggleNames,
  forTestsOnlyFeatureToggleName,
  previewDefaultEnabledStartupFeatureToggleNames,
} from './startupFeatureToggleNames';
import {describe, expect, it} from 'vitest';

const featureToggleNamesWithDedicatedExistenceTests = [
  applockRefactoredFeatureToggleName,
  conversationListCollapseFeatureToggleName,
  forTestsOnlyFeatureToggleName,
  disableMessagePreprocessingFeatureToggleName,
  driveBulkDownloadFeatureToggleName,
  driveBulkRestoreFeatureToggleName,
  driveBulkActionProgressFeatureToggleName,
  driveOffboardingFeatureToggleName,
  markAsUnreadFeatureToggleName,
  pendingOnboardingStatusFeatureToggleName,
  troubleshooterFeatureToggleName,
  sendCallLogsFeatureToggleName,
  minimizeSelfViewFeatureToggleName,
  connectionQualityFeatureToggleName,
] as const;

describe('startupFeatureToggles', function () {
  it('registers connection quality and keeps it disabled by default', () => {
    expect(
      createStartupFeatureTogglesFromLocationSearch('').isFeatureToggleEnabled(connectionQualityFeatureToggleName),
    ).toBe(false);
    expect(
      createStartupFeatureTogglesFromLocationSearch('?enabled-features=connection-quality').isFeatureToggleEnabled(
        connectionQualityFeatureToggleName,
      ),
    ).toBe(true);
    expect(previewDefaultEnabledStartupFeatureToggleNames).not.toContain(connectionQualityFeatureToggleName);
  });
  it('registers bulk download and respects explicit ON and OFF selections', () => {
    expect(allowedStartupFeatureToggleNames).toContain(driveBulkDownloadFeatureToggleName);
    expect(
      createStartupFeatureTogglesFromLocationSearch('?enabled-features=drive-bulk-download').isFeatureToggleEnabled(
        driveBulkDownloadFeatureToggleName,
      ),
    ).toBe(true);
    expect(
      createStartupFeatureTogglesFromLocationSearch('?enabled-features=').isFeatureToggleEnabled(
        driveBulkDownloadFeatureToggleName,
      ),
    ).toBe(false);
  });
  it('ignores stale persistent browser log selections and preserves other feature toggles', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      '?enabled-features=mark-as-unread,persistent-browser-logs',
    );

    expect(startupFeatureToggles.enabledFeatureToggleNames).toEqual([markAsUnreadFeatureToggleName]);
    expect(previewDefaultEnabledStartupFeatureToggleNames).not.toContain('persistent-browser-logs');
  });

  it('keeps existing Shared Drives behind explicit opt-in when team Cells is disabled', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    const enabled = createStartupFeatureTogglesFromLocationSearch(
      `?enabled-features=${driveOffboardingFeatureToggleName}`,
    );

    expect(disabled.isFeatureToggleEnabled(driveOffboardingFeatureToggleName)).toBe(false);
    expect(previewDefaultEnabledStartupFeatureToggleNames).toContain(driveOffboardingFeatureToggleName);
    expect(enabled.isFeatureToggleEnabled(driveOffboardingFeatureToggleName)).toBe(true);
  });

  it('keeps persistent browser logs disabled for release and preview builds and preserves explicit opt-in alongside other toggles', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    const enabled = createStartupFeatureTogglesFromLocationSearch(
      '?enabled-features=mark-as-unread,persistent-browser-logs',
    );

    expect(disabled.enabledFeatureToggleNames).toEqual([]);
    expect(enabled.enabledFeatureToggleNames).toEqual([markAsUnreadFeatureToggleName]);
    expect(previewDefaultEnabledStartupFeatureToggleNames).not.toContain('persistent-browser-logs');
  });

  it('keeps Mark as unread disabled by default for release builds and allows explicit opt-in', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    const enabled = createStartupFeatureTogglesFromLocationSearch('?enabled-features=mark-as-unread');

    expect(disabled.isFeatureToggleEnabled(markAsUnreadFeatureToggleName)).toBe(false);
    expect(enabled.isFeatureToggleEnabled(markAsUnreadFeatureToggleName)).toBe(true);
    expect(enabled.enabledFeatureToggleNames).toEqual([markAsUnreadFeatureToggleName]);
  });

  it('keeps pending onboarding status disabled by default for release builds and allows explicit opt-in', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    const enabled = createStartupFeatureTogglesFromLocationSearch('?enabled-features=pending-onboarding-status');

    expect(disabled.isFeatureToggleEnabled(pendingOnboardingStatusFeatureToggleName)).toBe(false);
    expect(previewDefaultEnabledStartupFeatureToggleNames).toContain(pendingOnboardingStatusFeatureToggleName);
    expect(enabled.isFeatureToggleEnabled(pendingOnboardingStatusFeatureToggleName)).toBe(true);
    expect(enabled.enabledFeatureToggleNames).toEqual([pendingOnboardingStatusFeatureToggleName]);
  });
  it.each(['?enabled-features', '?enabled-features=', '?enabled-features=%20%2C%20'])(
    'resolves an explicit empty selection to no enabled features: %s',
    locationSearch => {
      const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(locationSearch);

      expect(startupFeatureToggles.enabledFeatureToggleNames).toEqual([]);
    },
  );

  it('returns disabled toggles when the query parameter is missing', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch('?foo=bar');

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(false);
    expect(startupFeatureToggles.enabledFeatureToggleNames).toEqual([]);
  });

  it('keeps the troubleshooter disabled by default', () => {
    const toggles = createStartupFeatureTogglesFromLocationSearch('');

    expect(toggles.isFeatureToggleEnabled(troubleshooterFeatureToggleName)).toBe(false);
  });

  it('keeps self-view minimization disabled by default and enables it via the startup URL', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    expect(disabled.isFeatureToggleEnabled(minimizeSelfViewFeatureToggleName)).toBe(false);

    const enabled = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${minimizeSelfViewFeatureToggleName}`,
    );
    expect(enabled.isFeatureToggleEnabled(minimizeSelfViewFeatureToggleName)).toBe(true);
    expect(enabled.enabledFeatureToggleNames).toEqual([minimizeSelfViewFeatureToggleName]);
  });

  it('enables the troubleshooter when selected in developer settings', () => {
    const toggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${troubleshooterFeatureToggleName}`,
    );

    expect(toggles.isFeatureToggleEnabled(troubleshooterFeatureToggleName)).toBe(true);
  });

  it('keeps sending call logs disabled by default and enables it through developer settings', () => {
    expect(
      createStartupFeatureTogglesFromLocationSearch('').isFeatureToggleEnabled(sendCallLogsFeatureToggleName),
    ).toBe(false);
    const enabled = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${sendCallLogsFeatureToggleName}`,
    );
    expect(enabled.isFeatureToggleEnabled(sendCallLogsFeatureToggleName)).toBe(true);
  });

  it('keeps Drive bulk restore disabled until its separate toggle is enabled', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    const enabled = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${driveBulkRestoreFeatureToggleName}`,
    );

    expect(disabled.isFeatureToggleEnabled(driveBulkRestoreFeatureToggleName)).toBe(false);
    expect(enabled.isFeatureToggleEnabled(driveBulkRestoreFeatureToggleName)).toBe(true);
  });

  it('keeps Drive bulk action progress disabled by default and allows explicit opt-in', () => {
    const disabled = createStartupFeatureTogglesFromLocationSearch('');
    const enabled = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${driveBulkActionProgressFeatureToggleName}`,
    );

    expect(disabled.isFeatureToggleEnabled(driveBulkActionProgressFeatureToggleName)).toBe(false);
    expect(enabled.isFeatureToggleEnabled(driveBulkActionProgressFeatureToggleName)).toBe(true);
  });

  it('enables a whitelisted feature toggle when present in the query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
  });

  it('enables whitelisted toggles and ignores unknown values in the same parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName},unknown-feature`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
    expect(startupFeatureToggles.enabledFeatureToggleNames).not.toContain('unknown-feature');
  });

  it('enables multiple startup feature toggles', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${conversationListCollapseFeatureToggleName},${applockRefactoredFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(conversationListCollapseFeatureToggleName)).toBe(true);
    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
  });

  it('ignores unknown feature toggles from the query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=unknown-feature`,
    );

    expect(startupFeatureToggles.enabledFeatureToggleNames).toEqual([]);
  });

  it('keeps only whitelisted feature toggles when known and unknown values are mixed', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=unknown-feature,${applockRefactoredFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
    expect(startupFeatureToggles.enabledFeatureToggleNames).not.toContain('unknown-feature');
  });

  it('enables the applock refactored feature toggle when present in the query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
  });

  it('enables the conversation list collapse feature toggle when present in the query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${conversationListCollapseFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(conversationListCollapseFeatureToggleName)).toBe(true);
  });

  it('enables the for-tests-only feature toggle when present in the query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${forTestsOnlyFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(forTestsOnlyFeatureToggleName)).toBe(true);
  });

  it('enables the disable message preprocessing feature toggle when present in the query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${disableMessagePreprocessingFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(disableMessagePreprocessingFeatureToggleName)).toBe(true);
  });

  it('trims whitespace around feature toggle names', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}= ${applockRefactoredFeatureToggleName} `,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
  });

  it('deduplicates duplicated feature toggles', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName},${applockRefactoredFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
    expect(startupFeatureToggles.enabledFeatureToggleNames).toEqual([applockRefactoredFeatureToggleName]);
  });

  it('ignores empty list entries in the feature toggle query parameter', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=,${applockRefactoredFeatureToggleName},,`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(true);
    expect(startupFeatureToggles.enabledFeatureToggleNames).toEqual([applockRefactoredFeatureToggleName]);
  });

  it('treats feature toggle names as case-sensitive', () => {
    const uppercaseFeatureToggleName = applockRefactoredFeatureToggleName.toUpperCase();
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${uppercaseFeatureToggleName}`,
    );

    expect(startupFeatureToggles.isFeatureToggleEnabled(applockRefactoredFeatureToggleName)).toBe(false);
    expect(startupFeatureToggles.enabledFeatureToggleNames).not.toContain(uppercaseFeatureToggleName);
  });

  it('contains only whitelisted values in allowedStartupFeatureToggleNames', () => {
    expect(allowedStartupFeatureToggleNames).toEqual([
      applockRefactoredFeatureToggleName,
      conversationListCollapseFeatureToggleName,
      forTestsOnlyFeatureToggleName,
      disableMessagePreprocessingFeatureToggleName,
      driveBulkDownloadFeatureToggleName,
      driveBulkRestoreFeatureToggleName,
      driveBulkActionProgressFeatureToggleName,
      driveOffboardingFeatureToggleName,
      markAsUnreadFeatureToggleName,
      pendingOnboardingStatusFeatureToggleName,
      troubleshooterFeatureToggleName,
      sendCallLogsFeatureToggleName,
      minimizeSelfViewFeatureToggleName,
      connectionQualityFeatureToggleName,
    ]);
  });

  it('requires a dedicated existence test for every startup feature toggle name', () => {
    expect(featureToggleNamesWithDedicatedExistenceTests).toEqual(startupFeatureToggleNames);
  });

  it('does not expose mutable enabled toggle state', () => {
    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(
      `?${startupFeatureToggleQueryParameterName}=${applockRefactoredFeatureToggleName}`,
    );

    expect('enabledFeatureToggleNameSet' in startupFeatureToggles).toBe(false);
  });
});
