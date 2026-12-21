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

import {translate as translateForRootContext} from '../../../../util/localizerUtil/translate';

import '../../../../../../test/vitest/reactCleanupTestSetup';
import '../../../../../../test/vitest/webappLegacyTestSetup';

import {render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {container} from 'tsyringe';

import {ClientRepository} from '../../../../repositories/client/clientRepository';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {User} from '../../../../repositories/entity/user/user';
import {PropertiesRepository} from '../../../../repositories/properties/propertiesRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {AppLockRepository} from '../../../../repositories/user/appLockRepository';
import type {UserRepository} from '../../../../repositories/user/userRepository';
import {Config} from '../../../../config';
import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import {Core} from '../../../../service/coreSingleton';
import {translateForTest} from '../../../../util/test/translateForTest';

import {AccountPreferences} from './accountPreferences';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

Object.defineProperty(window, 'matchMedia', {
  value: vi.fn((query: string): MediaQueryList => {
    return {
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    } as MediaQueryList;
  }),
  writable: true,
});

type TestFunction = () => void | Promise<void>;
type IsolatedTestFunction = () => Promise<void>;

function withTeamCreationEnabled(testFunction: TestFunction): IsolatedTestFunction {
  return async function runWithTeamCreationEnabled(): Promise<void> {
    const core = container.resolve(Core);
    const teamState = container.resolve(TeamState);
    const originalVersion = core.backendFeatures.version;
    core.backendFeatures.version = 7;
    const isInTeamSpy = vi.spyOn(teamState, 'isInTeam').mockReturnValue(false);
    const realConfig = Config.getConfig();
    const configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...realConfig,
      FEATURE: {...realConfig.FEATURE, ENABLE_TEAM_CREATION: true},
      MIN_TEAM_CREATION_SUPPORTED_API_VERSION: 7,
    });

    try {
      await testFunction();
    } finally {
      core.backendFeatures.version = originalVersion;
      configSpy.mockRestore();
      isInTeamSpy.mockRestore();
    }
  };
}

function renderAccountPreferences(selfUser: User): ReturnType<typeof render> {
  return render(
    <ThemeProvider>
      {defaultTranslateRootProviderWrapper({
        children: (
          <AccountPreferences
            appLockRepository={{} as unknown as AppLockRepository}
            importFile={vi.fn()}
            clientRepository={{} as unknown as ClientRepository}
            conversationRepository={{leaveGuestRoom: vi.fn()} as unknown as ConversationRepository}
            propertiesRepository={{} as unknown as PropertiesRepository}
            switchContent={vi.fn()}
            userRepository={{} as unknown as UserRepository}
            selfUser={selfUser}
          />
        ),
      })}
    </ThemeProvider>,
    {wrapper: rootProviderWrapper},
  );
}

describe('AccountPreferences — team creation header', () => {
  it(
    'hides the team creation header for temporary guests',
    withTeamCreationEnabled(() => {
      const selfUser = new User('test-id', '', translateForTest);
      selfUser.isTemporaryGuest(true);
      renderAccountPreferences(selfUser);
      expect(screen.queryByText('teamUpgradeBannerHeader')).not.toBeInTheDocument();
    }),
  );

  it(
    'shows the team creation header for regular users',
    withTeamCreationEnabled(() => {
      const selfUser = new User('test-id', '', translateForTest);
      selfUser.isTemporaryGuest(false);
      renderAccountPreferences(selfUser);
      expect(screen.queryByText('teamUpgradeBannerHeader')).toBeInTheDocument();
    }),
  );
});
