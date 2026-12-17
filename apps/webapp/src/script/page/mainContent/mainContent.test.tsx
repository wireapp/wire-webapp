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

/** @vitest-environment jsdom */

import '../../../../test/vitest/reactCleanupTestSetup';

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';

import '../../../../test/runnerFixtures/mainContent.mocks';

import {act, render, screen} from '@testing-library/react';

import {User} from '../../repositories/entity/user/user';
import type {AppLockRepository} from '../../repositories/user/appLockRepository';
import type {ElectronDesktopCapturerSource} from '../../repositories/media/desktopCapturerSource';
import {MediaDevicesHandler} from '../../repositories/media/mediaDevicesHandler';
import {ContentViewModel} from '../../viewModel/contentViewModel';
import {translateForTest} from '../../util/test/translateForTest';

import {MainContent} from './mainContent';

import {withTheme} from '../../auth/util/test/testUtil';
import {MainViewModel} from '../../viewModel/mainViewModel';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {createRootContextValueForTest} from '../testSupport/rootContextTestSupport';
import {RootProvider} from '../rootProvider';
import {ContentState, useAppState} from '../useAppState';

const mockDevicesHandler = {
  availableDevices: (): (MediaDeviceInfo | ElectronDesktopCapturerSource)[] => {
    return [];
  },
  currentDeviceId: () => {
    return 'mock-device-id';
  },
} as unknown as MediaDevicesHandler;

function isFeatureToggleDisabledForTest(): boolean {
  return false;
}

describe('Preferences', () => {
  const initialContentState = useAppState.getState().contentState;

  afterEach(() => {
    act(() => {
      useAppState.getState().setContentState(initialContentState);
    });
  });

  const mainViewModel = {
    content: {
      repositories: {
        calling: {
          startConnectionTest: vi.fn(),
          startScanTest: vi.fn(),
        },
        media: {
          devicesHandler: mockDevicesHandler,
        },
      } as any,
    } as ContentViewModel,
  } as MainViewModel;

  const defaultParams = {
    appLockRepository: {} as AppLockRepository,
    openRightSidebar: vi.fn(),
    selfUser: new User('selfUser', '', translateForTest),
    reloadApp: vi.fn(),
  };
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});

  it('renders the right component according to view state', async () => {
    const {setContentState} = useAppState.getState();

    render(
      withTheme(
        <RootProvider
          value={createRootContextValueForTest({
            translate: translateForTest,
            isFeatureToggleEnabled: isFeatureToggleDisabledForTest,
            mainViewModel,
            clock,
          })}
        >
          <MainContent {...defaultParams} />
        </RootProvider>,
      ),
    );

    expect(screen.queryByText('accessibility.headings.preferencesAbout')).toBeNull();

    act(() => {
      setContentState(ContentState.PREFERENCES_ABOUT);
    });

    await screen.findByText('accessibility.headings.preferencesAbout');

    expect(screen.queryByText('AccountPreferences')).toBeNull();
    expect(screen.queryByText('accessibility.headings.preferencesAbout')).not.toBeNull();
  });
});
