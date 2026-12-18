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

import {isArray, isFunction} from '@sindresorhus/is';
import {
  act,
  render,
  waitFor,
  type Matcher,
  type SelectorMatcherOptions,
  type waitForOptions,
  type MatcherOptions,
  type ByRoleMatcher,
  type ByRoleOptions,
} from '@testing-library/react';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {PrimaryModal} from '../modals/primaryModal';
import {removeCurrentModal} from '../modals/primaryModal/primaryModalState';
import {BackupRepository} from '../../repositories/backup/backupRepository';
import {User} from '../../repositories/entity/user/user';
import * as RootProvider from '../../page/rootProvider';
import {RootContextValue} from '../../page/rootProvider';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import * as BackupUtil from '../../util/backupUtil';
import * as Util from '../../util/util';

import {HistoryImport} from './historyImport';

describe('HistoryImport', () => {
  const createFile = (content = 'backup', name = 'backup.wbu'): File => {
    return new File([content], name);
  };

  type SetupResult = {
    backupRepository: BackupRepository;
    file: File;
    switchContent: Mock;
    user: User;
    container: HTMLElement;
    baseElement: HTMLElement;
    debug: ReturnType<typeof render>['debug'];
    rerender: (ui: React.ReactNode) => void;
    unmount: () => void;
    asFragment: () => DocumentFragment;
    getByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement;
    getAllByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
    queryByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement | null;
    queryAllByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
    findByLabelText: (
      id: Matcher,
      options?: SelectorMatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByLabelText: (
      id: Matcher,
      options?: SelectorMatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
    getAllByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    queryByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
    queryAllByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    findByPlaceholderText: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByPlaceholderText: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement;
    getAllByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
    queryByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement | null;
    queryAllByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
    findByText: (
      id: Matcher,
      options?: SelectorMatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByText: (
      id: Matcher,
      options?: SelectorMatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
    getAllByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    queryByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
    queryAllByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    findByAltText: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByAltText: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
    getAllByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    queryByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
    queryAllByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    findByTitle: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByTitle: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
    getAllByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    queryByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
    queryAllByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    findByDisplayValue: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByDisplayValue: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement;
    getAllByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement[];
    queryByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement | null;
    queryAllByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement[];
    findByRole: (
      role: ByRoleMatcher,
      options?: ByRoleOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByRole: (
      role: ByRoleMatcher,
      options?: ByRoleOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
    getByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
    getAllByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    queryByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
    queryAllByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
    findByTestId: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement>;
    findAllByTestId: (
      id: Matcher,
      options?: MatcherOptions | undefined,
      waitForElementOptions?: waitForOptions | undefined,
    ) => Promise<HTMLElement[]>;
  };
  const setup = ({
    file = createFile(),
    isEncrypted = false,
  }: {file?: File; isEncrypted?: boolean} = {}): SetupResult => {
    const translate = vi.fn((translationKey: string) => {
      return translationKey;
    });
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    vi.spyOn(RootProvider, 'useApplicationContext').mockImplementation(() => {
      return {
        fireAndForgetInvoker,
        translate,
      } as unknown as RootContextValue;
    });

    vi.spyOn(BackupUtil, 'checkBackupEncryption').mockResolvedValue(isEncrypted);
    vi.spyOn(Util, 'loadFileBuffer').mockResolvedValue(new ArrayBuffer(8));

    const backupRepository = {
      cancelAction: vi.fn(),
      importHistory: vi.fn().mockResolvedValue(undefined),
    } as unknown as BackupRepository;

    const user = {id: 'user-1'} as unknown as User;
    const switchContent = vi.fn();

    const view = render(
      <HistoryImport backupRepository={backupRepository} file={file} switchContent={switchContent} user={user} />,
    );

    return {
      ...view,
      backupRepository,
      file,
      switchContent,
      user,
    };
  };

  beforeEach(() => {
    removeCurrentModal();
  });

  afterEach(() => {
    removeCurrentModal();
    vi.restoreAllMocks();
  });

  it('uses a stable modal id for the password prompt', async () => {
    const showSpy = vi.spyOn(PrimaryModal, 'show');

    setup({isEncrypted: true});

    try {
      await waitFor(() => {
        expect(showSpy).toHaveBeenCalledTimes(1);
      });

      expect(showSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'history-import-password-modal',
        expect.any(Function),
      );
    } finally {
      const secondaryActions = showSpy.mock.calls.at(0)?.[1]?.secondaryAction;
      const cancelPasswordPrompt = isArray(secondaryActions)
        ? secondaryActions.at(0)?.action
        : secondaryActions?.action;
      if (isFunction(cancelPasswordPrompt)) {
        act(() => {
          cancelPasswordPrompt();
        });
      }
    }
  });

  it('starts a fresh import when a new file is uploaded, but not when the same file re-renders', async () => {
    const {backupRepository, file, rerender, switchContent, user} = setup();

    await waitFor(() => {
      expect(backupRepository.importHistory).toHaveBeenCalledTimes(1);
    });

    rerender(
      <HistoryImport backupRepository={backupRepository} file={file} switchContent={switchContent} user={user} />,
    );

    await waitFor(() => {
      expect(backupRepository.importHistory).toHaveBeenCalledTimes(1);
    });

    const nextFile = createFile('backup-2', 'backup-2.wbu');

    rerender(
      <HistoryImport backupRepository={backupRepository} file={nextFile} switchContent={switchContent} user={user} />,
    );

    await waitFor(() => {
      expect(backupRepository.importHistory).toHaveBeenCalledTimes(2);
    });
  });
});
