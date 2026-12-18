/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';
import '../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactActTestSetup';
import '../../../../test/vitest/reactCleanupTestSetup';

import '../../../../test/runnerFixtures/userDetails.mocks';

import {ReactElement} from 'react';

import {render, type RenderResult} from '@testing-library/react';

import {User} from '../../repositories/entity/user/user';
import {RootProvider} from '../../page/rootProvider';
import {translateForTest} from '../../util/test/translateForTest';
import {createRootContextValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {translate} from '../../util/localizerUtil/translate';
import {createUuid} from '../../util/uuid';

import {UserDetails} from './userDetails';
import {describe, expect, it} from 'vitest';

function renderWithRootProvider(element: ReactElement): RenderResult {
  return render(
    <RootProvider value={createRootContextValueForTest({translate: translateForTest})}>{element}</RootProvider>,
  );
}

describe('UserDetails', () => {
  it('renders the correct infos for a user', () => {
    const name = 'test-name';
    const userName = 'test-user-name';
    const participant = new User(createUuid(), '', translateForTest);
    participant.name(name);
    participant.username(userName);

    const props = {
      isGroupAdmin: false,
      isSelfVerified: true,
      isVerified: false,
      participant,
    };

    const {getByText, queryByTestId} = renderWithRootProvider(<UserDetails {...props} />);

    getByText(name);
    getByText(`@${userName}`);

    expect(queryByTestId('status-verified-participant')).toBeNull();
    expect(queryByTestId('status-external')).toBeNull();
    expect(queryByTestId('status-guest')).toBeNull();
    expect(queryByTestId('status-expiration-text')).toBeNull();
    expect(queryByTestId('status-admin')).toBeNull();
  });

  it('renders the badge for a user', () => {
    const badge = 'badgeText';
    const participant = new User(createUuid(), '', translateForTest);

    const props = {
      badge,
      isGroupAdmin: false,
      isSelfVerified: true,
      isVerified: false,
      participant,
    };

    const {getByText} = renderWithRootProvider(<UserDetails {...props} />);

    expect(getByText(badge)).not.toBeNull();
  });

  it('renders the badge for a guest', () => {
    const expirationText = '1h remaining';
    const participant = new User(createUuid(), '', translateForTest);
    participant.isGuest(true);
    participant.name("I'm a guest");
    participant.isTemporaryGuest(true);
    participant.expirationText(expirationText);

    const props = {
      isGroupAdmin: false,
      isSelfVerified: true,
      isVerified: false,
      participant,
    };

    const {getByTestId, getByText} = renderWithRootProvider(<UserDetails {...props} />);

    expect(getByTestId('status-guest')).not.toBeNull();
    expect(getByText(expirationText)).not.toBeNull();
  });

  it('renders the placeholder avatar for a user that could not be loaded', () => {
    const participant = new User(createUuid(), '', translateForTest);
    participant.name('');

    const props = {
      isGroupAdmin: false,
      isSelfVerified: true,
      isVerified: false,
      participant,
    };

    const {getByTestId} = renderWithRootProvider(<UserDetails {...props} />);

    expect(getByTestId('status-name').textContent).toBe(translate('unavailableUser'));
  });
});
