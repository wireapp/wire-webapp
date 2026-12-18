/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {act, render} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';
import {amplify} from 'amplify';
import ko from 'knockout';

import {WebAppEvents} from '../../webAppEvents';

import en from '../../../i18n/en-US.json';
import type {ClientRepository} from '../../repositories/client/clientRepository';
import {User} from '../../repositories/entity/user/user';
import {TeamState} from '../../repositories/team/teamState';
import {AppLockCrypto, AppLockRepository} from '../../repositories/user/appLockRepository';
import {AppLockState} from '../../repositories/user/appLockState';
import {UserState} from '../../repositories/user/userState';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {createRootContextValueForTest, createRootProviderWrapperForTest} from '../testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../util/localizerUtil/translate';
import {translateForTest} from '../../util/test/translateForTest';
import {createUuid} from '../../util/uuid';

import {AppLock, APPLOCK_STATE} from './appLock';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translate}),
);

const clientRepository = {} as unknown as ClientRepository;
const translationRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

type TranslationTestFunction = () => void | Promise<void>;
type IsolatedTranslationTestFunction = () => Promise<void>;

function withTranslationStrings(
  strings: typeof en,
  testFunction: TranslationTestFunction,
): IsolatedTranslationTestFunction {
  return async function runTranslationTest(): Promise<void> {
    setStrings({en: strings});

    try {
      await testFunction();
    } finally {
      setStrings({en});
    }
  };
}

const appLockCrypto: AppLockCrypto = {
  cryptoPwhashMemLimitInteractive: 1,
  cryptoPwhashOpsLimitInteractive: 1,
  ready: Promise.resolve(),
  cryptoPwhashStr: (value: string) => {
    return value;
  },
  cryptoPwhashStrVerify: (value1: string, value2: string) => {
    return value1 === value2;
  },
};

const createTeamState = ({
  status = 'enabled',
  enforceAppLock = false,
  inactivityTimeoutSecs = 10,
}: {
  enforceAppLock?: boolean;
  inactivityTimeoutSecs?: number;
  status?: string;
} = {}): TeamState => {
  const teamState = new TeamState();
  vi.spyOn(teamState, 'isTeam').mockImplementation(
    ko.pureComputed(() => {
      return true;
    }),
  );
  const teamFeatures = {
    applock: {
      config: {
        enforceAppLock,
        inactivityTimeoutSecs,
      },
      status,
    },
  };
  vi.spyOn(teamState, 'teamFeatures').mockImplementation(ko.observable(teamFeatures));
  return teamState;
};

const createAppLockState = (teamState?: TeamState): AppLockState => {
  teamState = teamState ?? createTeamState();
  const appLockState = new AppLockState(teamState);
  return appLockState;
};

const createAppLockRepository = (appLockState?: AppLockState): AppLockRepository => {
  const userState = new UserState();
  appLockState = appLockState ?? createAppLockState();
  userState.self(new User(createUuid(), '', translateForTest));
  const appLockRepository = new AppLockRepository(translateForTest, userState, appLockState, appLockCrypto);
  return appLockRepository;
};
describe('AppLock', () => {
  it(
    'renders the setup message with React line breaks',
    withTranslationStrings(en, () => {
      const appLockState = createAppLockState();
      const appLockRepository = createAppLockRepository(appLockState);
      appLockState.hasPassphrase(false);
      appLockState.isActivatedInPreferences(true);

      const props = {
        appLockRepository,
        appLockState,
        clientRepository,
      };

      const {getByTestId} = render(
        <ThemeProvider>{translationRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
      );
      const setupMessage = getByTestId('label-applock-set-text');

      expect(setupMessage).toHaveTextContent('Wire will lock itself after 1 minute of inactivity.');
      expect(setupMessage.querySelectorAll('br')).toHaveLength(2);
    }),
  );

  it(
    'keeps unsupported setup translation markup as text',
    withTranslationStrings(
      {
        ...en,
        modalAppLockSetupMessage: '<img src="example">Wire will lock itself.[br]Enter your passcode.',
      },
      () => {
        const appLockState = createAppLockState();
        const appLockRepository = createAppLockRepository(appLockState);
        appLockState.hasPassphrase(false);
        appLockState.isActivatedInPreferences(true);

        const props = {
          appLockRepository,
          appLockState,
          clientRepository,
        };

        const {getByTestId} = render(
          <ThemeProvider>{translationRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
        );
        const setupMessage = getByTestId('label-applock-set-text');

        expect(setupMessage).toHaveTextContent('<img src="example">Wire will lock itself.Enter your passcode.');
        expect(setupMessage.querySelector('img')).toBeNull();
        expect(setupMessage.querySelectorAll('br')).toHaveLength(2);
      },
    ),
  );

  describe('disabled feature', () => {
    it('does not shows up if applock is disabled', () => {
      const appLockState = createAppLockState(createTeamState({status: FEATURE_STATUS.DISABLED}));
      const appLockRepository = createAppLockRepository(appLockState);

      const props = {
        appLockRepository,
        appLockState,
        clientRepository,
      };

      const {queryByTestId} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
      );

      const appLockModal = queryByTestId('applock-modal');
      expect(appLockModal).toBe(null);
    });
  });

  it('does not erase a stored passphrase when enabled state changes outside a user action', async () => {
    const appLockState = createAppLockState(new TeamState());
    const appLockRepository = createAppLockRepository(appLockState);
    await appLockRepository.setCode('ValidPassword123!');
    appLockState.isActivatedInPreferences(true);

    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <AppLock
              appLockRepository={appLockRepository}
              appLockState={appLockState}
              clientRepository={clientRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );

    act(() => {
      appLockState.isActivatedInPreferences(false);
    });

    expect(appLockRepository.getStoredPassphrase()).toBe('ValidPassword123!');
  });

  describe('modal state', () => {
    it('shows locked state when it the passphrase is set and app lock is enabled', () => {
      const appLockState = createAppLockState();
      const appLockRepository = createAppLockRepository(appLockState);
      appLockState.hasPassphrase(true);
      appLockState.isActivatedInPreferences(true);
      vi.spyOn(document, 'querySelector').mockReturnValue(document.createElement('div'));

      const props = {
        appLockRepository,
        appLockState,
        clientRepository,
      };

      const {getByTestId} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
      );

      const appLockModalBody = getByTestId('applock-modal-body');
      expect(appLockModalBody.getAttribute('data-uie-value')).toEqual(APPLOCK_STATE.LOCKED);
    });

    it('shows setup state when there is no passphrase is set and app lock is enabled', () => {
      const appLockState = createAppLockState();
      const appLockRepository = createAppLockRepository(appLockState);
      appLockState.hasPassphrase(false);
      appLockState.isActivatedInPreferences(true);
      vi.spyOn(document, 'querySelector').mockReturnValue(document.createElement('div'));

      const props = {
        appLockRepository,
        appLockState,
        clientRepository,
      };

      const {getByTestId} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
      );

      act(() => {
        amplify.publish(WebAppEvents.PREFERENCES.CHANGE_APP_LOCK_PASSPHRASE);
      });

      const appLockModalBody = getByTestId('applock-modal-body');
      expect(appLockModalBody.getAttribute('data-uie-value')).toEqual(APPLOCK_STATE.SETUP);
    });

    it('shows setup state when there is no passphrase is set and enforced is enabled', () => {
      const appLockState = createAppLockState(createTeamState({enforceAppLock: true, status: 'enabled'}));
      const appLockRepository = createAppLockRepository(appLockState);
      appLockState.hasPassphrase(false);
      vi.spyOn(document, 'querySelector').mockReturnValue(document.createElement('div'));

      const props = {
        appLockRepository,
        appLockState,
        clientRepository,
      };

      const {getByTestId} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
      );

      act(() => {
        amplify.publish(WebAppEvents.PREFERENCES.CHANGE_APP_LOCK_PASSPHRASE);
      });

      const appLockModalBody = getByTestId('applock-modal-body');
      expect(appLockModalBody.getAttribute('data-uie-value')).toEqual(APPLOCK_STATE.SETUP);
    });
  });

  it('shows the locked modal on start if timeout is set as flag and a code is stored', async () => {
    const appLockState = createAppLockState();
    const appLockRepository = createAppLockRepository(appLockState);
    appLockState.hasPassphrase(true);
    appLockState.isActivatedInPreferences(true);
    vi.spyOn(document, 'querySelector').mockReturnValue(document.createElement('div'));

    const props = {
      appLockRepository,
      appLockState,
      clientRepository,
    };

    const {getByTestId} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <AppLock {...props} />})}</ThemeProvider>,
    );

    const appLockModal = getByTestId('applock-modal');
    expect(window.getComputedStyle(appLockModal).getPropertyValue('display')).toBe('flex');
  });
});
