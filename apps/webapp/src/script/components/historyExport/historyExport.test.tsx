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

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactActTestSetup';
import '../../../../test/vitest/reactCleanupTestSetup';

import {render, waitFor} from '@testing-library/react';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {PrimaryModal} from '../modals/primaryModal';
import {removeCurrentModal} from '../modals/primaryModal/primaryModalState';
import {ClientState} from '../../repositories/client/clientState';
import {User} from '../../repositories/entity/user/user';
import * as RootProvider from '../../page/rootProvider';
import {RootContextValue} from '../../page/rootProvider';
import {MainViewModel} from '../../viewModel/mainViewModel';

import {HistoryExport} from './historyExport';
import {translateForTest} from '../../util/test/translateForTest';

describe('HistoryExport', () => {
  beforeEach(() => {
    removeCurrentModal();
  });

  afterEach(() => {
    removeCurrentModal();
    vi.restoreAllMocks();
  });

  it('uses a stable modal id so rerenders do not queue duplicate password modals', async () => {
    const showSpy = vi.spyOn(PrimaryModal, 'show').mockReturnValue(undefined);
    const user = new User('', '', translateForTest);
    const switchContent = vi.fn();
    const clientState = new ClientState();
    const mainViewModel = {content: {repositories: {backup: {}}}} as unknown as MainViewModel;

    vi.spyOn(RootProvider, 'useApplicationContext').mockImplementation(() => {
      return {
        mainViewModel,
        translate: translateForTest,
      } as unknown as RootContextValue;
    });

    const {rerender} = render(<HistoryExport switchContent={switchContent} user={user} clientState={clientState} />);

    await waitFor(() => {
      expect(showSpy).toHaveBeenCalledTimes(1);
    });

    expect(showSpy.mock.calls[0]?.[2]).toBe('history-export-password-modal');

    rerender(<HistoryExport switchContent={switchContent} user={user} clientState={clientState} />);

    await waitFor(() => {
      expect(showSpy).toHaveBeenCalledTimes(1);
    });
  });
});
