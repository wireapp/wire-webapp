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

import {translate as translateForRootContext} from '../../../../../../../util/localizerUtil/translate';

import '../../../../../../../../../test/vitest/reactCleanupTestSetup';
import '../../../../../../../../../test/vitest/webappLegacyTestSetup';

import {act, render, waitFor} from '@testing-library/react';
import {assertNotNullOrUndefined} from '@sindresorhus/is';

import {describe, expect, it, vi} from 'vitest';

import {ClientEntity} from '../../../../../../../repositories/client/clientEntity';
import {ThemeProvider} from '../../../../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../testSupport/rootContextTestSupport';
import {createUuid} from '../../../../../../../util/uuid';

import {DeviceDetailsPreferences} from './deviceDetailsPreferences';
import {translateForTest} from '../../../../../../../util/test/translateForTest';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

describe('DeviceDetailsPreferences', () => {
  const rootContextValue = createRootContextValueForTest({translate: translateForTest});
  const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);
  const device = new ClientEntity(true, '', createUuid());
  device.model = 'test';
  device.time = new Date().toISOString();
  const defaultParams = {
    device,
    getFingerprint: vi.fn().mockResolvedValue('00000000'),
    getCertificate: vi.fn().mockResolvedValue('00000000'),
    onClose: vi.fn(),
    onRemove: vi.fn(),
    onResetSession: vi.fn().mockResolvedValue(undefined),
    onVerify: vi.fn((_, isVerified) => {
      return device.meta?.isVerified(isVerified);
    }),
  };
  function renderDeviceDetailsPreferences(): ReturnType<typeof render> {
    return render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({children: <DeviceDetailsPreferences {...defaultParams} />})}
      </ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );
  }

  it('shows device details', async () => {
    const {getByText, getAllByText} = renderDeviceDetailsPreferences();
    await waitFor(() => {
      return getAllByText('00');
    });

    assertNotNullOrUndefined(device.model);
    expect(getByText(device.model)).toBeDefined();
  });

  it('resets session with device', async () => {
    const {getByText, getAllByText, queryByText} = renderDeviceDetailsPreferences();
    await waitFor(() => {
      return getAllByText('00');
    });
    vi.useFakeTimers();

    try {
      await act(async () => {
        getByText('preferencesDevicesSessionReset').click();
      });
      expect(defaultParams.onResetSession).toHaveBeenCalled();
      expect(getByText('preferencesDevicesSessionOngoing')).toBeDefined();
      act(() => {
        vi.advanceTimersToNextTimer();
      });
      expect(getByText('preferencesDevicesSessionConfirmation')).toBeDefined();

      act(() => {
        vi.advanceTimersToNextTimer();
      });
      expect(queryByText('preferencesDevicesSessionConfirmation')).toBeNull();
      expect(queryByText('preferencesDevicesSessionOngoing')).toBeNull();
      expect(getByText('preferencesDevicesSessionReset')).toBeDefined();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('toggles verification', async () => {
    const {getByText, getAllByText} = renderDeviceDetailsPreferences();
    await waitFor(() => {
      return getAllByText('00');
    });

    act(() => {
      getByText('preferencesDevicesVerification').click();
    });

    expect(defaultParams.onVerify).toHaveBeenCalledWith(defaultParams.device, true);

    act(() => {
      getByText('preferencesDevicesVerification').click();
    });

    expect(defaultParams.onVerify).toHaveBeenCalledWith(defaultParams.device, false);
  });
});
