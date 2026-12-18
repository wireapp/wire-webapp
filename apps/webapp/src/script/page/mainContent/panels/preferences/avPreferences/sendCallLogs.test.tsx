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

import 'core-js/full/reflect';
import '@testing-library/jest-dom/vitest';

import '../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../../test/vitest/reactCleanupTestSetup';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {task} from 'true-myth';
import {ThemeProvider} from '../../../../../uiKit/identity/theme/theme';
import {act, fireEvent, render, screen} from '@testing-library/react';

import {PrimaryModal} from '../../../../../components/modals/primaryModal';
import type {CallingRepository} from '../../../../../repositories/calling/callingRepository';
import {useCallLogsUploadSettings} from '../../../../../repositories/calling/callLogsUploadSettings';
import {CallLogsErrorStatus, createMockCallLogsService} from '../../../../../repositories/calling/callLogsService';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../../util/test/translateForTest';

import {Config} from '../../../../../config';
import {UserState} from '../../../../../repositories/user/userState';

import {SendCallLogs} from './sendCallLogs';

const userState = {
  self: () => {
    return {id: 'c44a01bd'};
  },
} as unknown as UserState;

describe('SendCallLogs', () => {
  beforeEach(() => {
    useCallLogsUploadSettings.setState({mode: 'mock'});
    const config = Config.getConfig();
    vi.spyOn(Config, 'getConfig').mockReturnValue({...config, BRAND_NAME: 'Wire'});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['mock', 'server'] as const)('requires confirmation and shows the correct report in %s mode', async mode => {
    useCallLogsUploadSettings.setState({mode});
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const service = createMockCallLogsService(clock);
    const send = vi.spyOn(service, 'sendCallLogs');
    const show = vi.spyOn(PrimaryModal, 'show').mockReturnValue(undefined);
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest, clock}),
    );
    const callingRepository = {
      getCallLog: () => {
        return ['test log'];
      },
    } as CallingRepository;
    render(
      <ThemeProvider>
        <SendCallLogs callingRepository={callingRepository} callLogsService={service} userState={userState} />
      </ThemeProvider>,
      {wrapper},
    );

    fireEvent.click(screen.getByRole('button'));
    expect(send).not.toHaveBeenCalled();
    expect(show.mock.calls[0][0]).toBe(PrimaryModal.type.OPTION);

    const replace = vi.spyOn(PrimaryModal, 'replace').mockReturnValue(undefined);
    let completion: unknown;
    act(() => {
      completion = show.mock.calls[0][1].primaryAction?.action?.(true);
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBeInstanceOf(File);
    expect(send.mock.calls[0][0].name).toMatch(/-c44a-Calling_1970-01-01\.log$/);
    expect(send.mock.calls[0][1]).toEqual({force: true});
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole('button')).toBeDisabled();
    await act(async () => {
      clock.advanceByMilliseconds(2_000);
      await completion;
    });
    expect(screen.getByRole('button')).toBeEnabled();
    expect(show.mock.calls[1][0]).toBe(PrimaryModal.type.ACKNOWLEDGE);
    expect(show.mock.calls[1][1].text?.title).toBe(translateForTest('modalCallLogsSuccessTitle'));
    render(<>{show.mock.calls[1][1].text?.message}</>);
    expect(screen.queryByText(translateForTest('modalCallLogsMockNotice')) !== null).toBe(mode === 'mock');
    expect(screen.getByText('mock-client@mock-domain')).toBeDefined();
  });

  it('shows the empty log message without offering to send', () => {
    const show = vi.spyOn(PrimaryModal, 'show').mockReturnValue(undefined);
    const wrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
    const callingRepository = {
      getCallLog: () => {
        return [];
      },
    } as unknown as CallingRepository;
    render(
      <ThemeProvider>
        <SendCallLogs callingRepository={callingRepository} userState={userState} />
      </ThemeProvider>,
      {wrapper},
    );
    fireEvent.click(screen.getByRole('button'));
    expect(show.mock.calls[0][0]).toBe(PrimaryModal.type.ACKNOWLEDGE);
  });

  it.each([
    [400, 'modalCallLogsError400'],
    [409, 'modalCallLogsError409'],
    [413, 'modalCallLogsError413'],
    [422, 'modalCallLogsError422'],
    [502, 'modalCallLogsError502'],
    [500, 'modalCallLogsError500'],
    ['network', 'modalCallLogsErrorNetwork'],
    ['response', 'modalCallLogsErrorResponse'],
  ] as const)('shows the appropriate retry guidance for %s', async (status, key) => {
    const show = vi.spyOn(PrimaryModal, 'show').mockReturnValue(undefined);
    const wrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
    const callingRepository = {
      getCallLog: () => {
        return ['test log'];
      },
    } as unknown as CallingRepository;
    const sendCallLogs = vi.fn(() => {
      return task.reject({status: status as CallLogsErrorStatus});
    });
    render(
      <ThemeProvider>
        <SendCallLogs callingRepository={callingRepository} userState={userState} callLogsService={{sendCallLogs}} />
      </ThemeProvider>,
      {wrapper},
    );
    fireEvent.click(screen.getByRole('button'));
    await act(async () => {
      await show.mock.calls[0][1].primaryAction?.action?.(false);
    });
    expect(sendCallLogs.mock.calls[0]).toEqual([expect.any(File), {force: false}]);
    expect(show.mock.calls[1][1].text?.message).toBe(translateForTest(key));
  });
});
