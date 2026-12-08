/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {render} from '@testing-library/react';

import {describe, expect, it, vi} from 'vitest';

import {Runtime} from '../../../commons/util/runtime';

import {troubleshooterFeatureToggleName} from '../../../featureToggles/startupFeatureToggleNames';
import {translateForTest} from '../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../testSupport/rootContextTestSupport';

import {Preferences} from './preferences';

describe('Preferences', () => {
  const defaultParams = {
    teamRepository: {getTeam: vi.fn()},
    preferenceNotificationRepository: {getNotifications: vi.fn()},
    onPreferenceItemClick: vi.fn(),
  };
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );

  it('renders the right preferences items', () => {
    vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(false);
    vi.spyOn(Runtime, 'isSupportingLegacyCalling').mockReturnValue(false);
    const {getByText, queryByText} = render(<Preferences {...defaultParams} />, {wrapper: rootProviderWrapper});
    expect(getByText('preferencesAccount')).not.toBeNull();
    expect(getByText('preferencesDevices')).not.toBeNull();
    expect(getByText('preferencesOptions')).not.toBeNull();
    expect(queryByText('preferencesTroubleshooting')).toBeNull();
    expect(queryByText('preferencesAbout')).not.toBeNull();
    expect(queryByText('preferencesAV')).toBeNull();
  });

  it('shows troubleshooting when enabled in the developer menu', () => {
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        translate: translateForTest,
        isFeatureToggleEnabled: featureName => {
          return featureName === troubleshooterFeatureToggleName;
        },
      }),
    );
    const {getByRole} = render(<Preferences {...defaultParams} />, {wrapper});

    expect(getByRole('button', {name: 'preferencesTroubleshooting'})).toBeInTheDocument();
  });

  it('renders the a/v section in a desktop app', () => {
    vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
    vi.spyOn(Runtime, 'isSupportingLegacyCalling').mockReturnValue(true);
    const {queryByText} = render(<Preferences {...defaultParams} />, {wrapper: rootProviderWrapper});
    expect(queryByText('preferencesAV')).not.toBeNull();
    expect(queryByText('preferencesAbout')).not.toBeNull();
  });

  it('renders the about section in a web app', () => {
    vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(false);
    vi.spyOn(Runtime, 'isSupportingLegacyCalling').mockReturnValue(false);
    const {queryByText} = render(<Preferences {...defaultParams} />, {wrapper: rootProviderWrapper});
    expect(queryByText('preferencesAV')).toBeNull();
    expect(queryByText('preferencesAbout')).not.toBeNull();
  });
});
