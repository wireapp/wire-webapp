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

import '../../../../../test/vitest/reactCleanupTestSetup';
import '../../../../../test/vitest/webappLegacyTestSetup';
import '../../../../../test/vitest/intersectionObserverTestSetup';

import {act, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {ConnectionStatus} from '../../../apiClient/connection/connectionStatus';

import en from '../../../../i18n/en-US.json';
import {ConnectionEntity} from '../../../repositories/connection/connectionEntity';
import {User} from '../../../repositories/entity/user/user';
import {TeamState} from '../../../repositories/team/teamState';
import {UserRepository} from '../../../repositories/user/userRepository';
import {Config} from '../../../config';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../util/test/translateForTest';
import {setStrings, translate} from '../../../util/localizerUtil/translate';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {Core} from '../../../service/coreSingleton';

import {UserModal, UserModalProps} from './userModal';
import {showUserModal, useUserModalState} from './userModal.state';

describe('UserModal', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );
  const translationRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

  type TranslationTestFunction = () => void | Promise<void>;
  type IsolatedTranslationTestFunction = () => Promise<void>;
  const legalHoldBlockUrl = 'https://support.example/legal-hold-block';

  afterEach(() => {
    act(() => {
      useUserModalState.getState().resetState();
    });
  });

  function withTranslationStrings(
    strings: typeof en,
    testFunction: TranslationTestFunction,
  ): IsolatedTranslationTestFunction {
    return async function runTranslationTest(): Promise<void> {
      setStrings({en: strings});

      try {
        await testFunction();
      } finally {
        act((): void => {
          useUserModalState.getState().resetState();
        });
        setStrings({en});
      }
    };
  }

  function withLegalHoldConfiguration(testFunction: TranslationTestFunction): IsolatedTranslationTestFunction {
    return async function runLegalHoldConfigurationTest(): Promise<void> {
      const originalConfig = Config.getConfig();
      const configWithTestValues = {
        ...originalConfig,
        URL: {
          ...originalConfig.URL,
          SUPPORT: {
            ...originalConfig.URL.SUPPORT,
            LEGAL_HOLD_BLOCK: legalHoldBlockUrl,
          },
        },
      };
      const configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue(configWithTestValues);

      try {
        await testFunction();
      } finally {
        configSpy.mockRestore();
      }
    };
  }

  function createUser(isBlockedForLegalHold: boolean): User {
    const user = new User('mock-id', '', translateForTest);
    user.name('Test User');

    if (isBlockedForLegalHold) {
      const connection = new ConnectionEntity();
      connection.status(ConnectionStatus.MISSING_LEGAL_HOLD_CONSENT);
      user.connection(connection);
    }

    return user;
  }

  function createUserModalProps(user: User): UserModalProps {
    return {
      core: {} as Core,
      teamState: {} as TeamState,
      userRepository: {
        refreshUser: vi.fn(async (): Promise<User> => {
          return user;
        }),
      } as unknown as UserRepository,
      selfUser: new User('', '', translateForTest),
    };
  }

  function showTestUserModal(user: User): void {
    act((): void => {
      showUserModal(user.qualifiedId);
    });
  }

  it('correctly fetches user from user repository', async () => {
    const refreshUser = vi.fn(async () => {
      return new User('mock-id', 'test-domain.mock', translateForTest);
    });

    const props: UserModalProps = {
      core: {} as Core,
      teamState: {} as TeamState,
      userRepository: {
        refreshUser,
      } as unknown as UserRepository,
      selfUser: new User('', '', translateForTest),
    };
    showUserModal({domain: 'test-domain.mock', id: 'mock-id'});
    const {getByTestId} = render(<UserModal {...props} />, {wrapper: rootProviderWrapper});
    await waitFor(() => {
      return getByTestId('do-close');
    });

    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it('shows user not found when user is deleted', async () => {
    const refreshUser = vi.fn(async () => {
      const user = new User('mock-id', 'test-domain.mock', translateForTest);
      user.isDeleted = true;
      return user;
    });

    const props: UserModalProps = {
      core: {} as Core,
      teamState: {} as TeamState,
      userRepository: {
        refreshUser,
      } as unknown as UserRepository,
      selfUser: new User('', '', translateForTest),
    };

    showUserModal({domain: 'test-domain.mock', id: 'mock-id'});

    const {getByTestId} = render(<UserModal {...props} />, {wrapper: rootProviderWrapper});

    expect(refreshUser).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(getByTestId('status-modal-text')).toBeInstanceOf(HTMLDivElement);
    });
  });

  it(
    'renders the blocked Legal Hold message as a React link',
    withLegalHoldConfiguration(
      withTranslationStrings(
        {...en, modalUserBlockedForLegalHold: 'Blocked: [link]Read about Legal Hold[/link]'},
        async (): Promise<void> => {
          const user = createUser(true);
          const {getByTestId} = render(
            <ThemeProvider>
              {translationRootProviderWrapper({children: <UserModal {...createUserModalProps(user)} />})}
            </ThemeProvider>,
          );
          showTestUserModal(user);

          const blockedMessage = await waitFor((): HTMLElement => {
            return getByTestId('status-blocked-legal-hold');
          });
          const blockedMessageLink = blockedMessage.querySelector('a');

          expect(blockedMessageLink).toBeInTheDocument();
          expect(blockedMessageLink).toHaveTextContent('Read about Legal Hold');
          expect(blockedMessageLink).toHaveAttribute('href', Config.getConfig().URL.SUPPORT.LEGAL_HOLD_BLOCK);
          expect(blockedMessageLink).toHaveAttribute('target', '_blank');
          expect(blockedMessageLink).toHaveAttribute('rel', 'nofollow noopener noreferrer');
          expect(blockedMessageLink).toHaveAttribute('data-uie-name', 'read-more-legal-hold');
        },
      ),
    ),
  );

  it(
    'keeps the blocked Legal Hold link placement under translation control',
    withLegalHoldConfiguration(
      withTranslationStrings(
        {...en, modalUserBlockedForLegalHold: '[link]Read about Legal Hold[/link] This user is blocked.'},
        async (): Promise<void> => {
          const user = createUser(true);
          const {getByTestId} = render(
            <ThemeProvider>
              {translationRootProviderWrapper({children: <UserModal {...createUserModalProps(user)} />})}
            </ThemeProvider>,
          );
          showTestUserModal(user);

          const blockedMessage = await waitFor((): HTMLElement => {
            return getByTestId('status-blocked-legal-hold');
          });

          expect(blockedMessage.firstElementChild).toBeInstanceOf(HTMLAnchorElement);
          expect(blockedMessage).toHaveTextContent('Read about Legal Hold This user is blocked.');
        },
      ),
    ),
  );

  it(
    'leaves unsupported blocked Legal Hold markup as text',
    withLegalHoldConfiguration(
      withTranslationStrings(
        {...en, modalUserBlockedForLegalHold: 'Before[link]<img src="example">Read[/link]After'},
        async (): Promise<void> => {
          const user = createUser(true);
          const {getByTestId} = render(
            <ThemeProvider>
              {translationRootProviderWrapper({children: <UserModal {...createUserModalProps(user)} />})}
            </ThemeProvider>,
          );
          showTestUserModal(user);

          const blockedMessage = await waitFor((): HTMLElement => {
            return getByTestId('status-blocked-legal-hold');
          });

          expect(blockedMessage).toHaveTextContent('Before<img src="example">ReadAfter');
          expect(blockedMessage.querySelector('img')).toBeNull();
        },
      ),
    ),
  );

  it('renders normal UserActions for users who are not blocked for Legal Hold', async (): Promise<void> => {
    try {
      const user = createUser(false);
      const {getByTestId, queryByTestId} = render(
        <ThemeProvider>{rootProviderWrapper({children: <UserModal {...createUserModalProps(user)} />})}</ThemeProvider>,
      );
      showTestUserModal(user);

      await waitFor((): HTMLElement => {
        return getByTestId('do-send-request');
      });

      expect(queryByTestId('status-blocked-legal-hold')).toBeNull();
      expect(getByTestId('do-send-request')).toBeInTheDocument();
    } finally {
      act((): void => {
        useUserModalState.getState().resetState();
      });
    }
  });
});
