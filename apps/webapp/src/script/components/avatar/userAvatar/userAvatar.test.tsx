/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import '../../../util/test/mock/wireEnvMock';
import '../../../../../test/vitest/intersectionObserverTestSetup';
import '../../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {render} from '@testing-library/react';

import {Availability} from '@wireapp/protocol-messaging';

import {User} from '../../../repositories/entity/user/user';
import {TeamState} from '../../../repositories/team/teamState';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import {UserAvatar} from './userAvatar';

import {AVATAR_SIZE, STATE} from '../avatar';
import {translateForTest} from '../../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

describe('UserAvatar', () => {
  it('shows participant initials if no avatar is defined', async () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.NONE,
    };

    const {getByText} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });

    expect(getByText('AB')).not.toBeNull();
  });

  it('shows single initial character when avatar size is extra small', async () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.X_SMALL,
      participant: participant,
      state: STATE.NONE,
    };

    const {getByText} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });

    expect(getByText('A')).not.toBeNull();
  });

  it('does not show avatar badge in default state', async () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.NONE,
    };

    const {queryByTestId} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });
    expect(queryByTestId('element-avatar-user-badge-icon')).toBeNull();
  });

  it('shows avatar badge for blocked user', async () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.BLOCKED,
    };

    const {getByTestId} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });
    const badgeIcon = getByTestId('element-avatar-user-badge-icon');

    expect(badgeIcon.getAttribute('data-uie-value')).toEqual(STATE.BLOCKED);
  });

  it('shows avatar badge for connection request', async () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.PENDING,
    };

    const {getByTestId} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });
    const badgeIcon = getByTestId('element-avatar-user-badge-icon');

    expect(badgeIcon.getAttribute('data-uie-value')).toEqual(STATE.PENDING);
  });
  it('renders available icon', async () => {
    const participant = new User('id', '', translateForTest);

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.NONE,
      teamState: {
        isInTeam: () => {
          return true;
        },
      } as unknown as TeamState,
    };

    participant.availability(Availability.Type.AVAILABLE);
    const {getByTestId} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });

    const statusAvailabilityIcon = getByTestId('status-availability-icon');
    expect(statusAvailabilityIcon.getAttribute('data-uie-value')).toEqual('available');
  });

  it('renders away icon', async () => {
    const participant = new User('id', '', translateForTest);

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.NONE,
      teamState: {
        isInTeam: () => {
          return true;
        },
      } as unknown as TeamState,
    };

    participant.availability(Availability.Type.AWAY);

    const {getByTestId} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });

    const statusAvailabilityIcon = getByTestId('status-availability-icon');
    expect(statusAvailabilityIcon.getAttribute('data-uie-value')).toEqual('away');
  });

  it('renders busy icon', async () => {
    const participant = new User('id', '', translateForTest);

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.NONE,
      teamState: {
        isInTeam: () => {
          return true;
        },
      } as unknown as TeamState,
    };

    participant.availability(Availability.Type.BUSY);

    const {getByTestId} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });

    const statusAvailabilityIcon = getByTestId('status-availability-icon');
    expect(statusAvailabilityIcon.getAttribute('data-uie-value')).toEqual('busy');
  });

  it('does not render the profile picture image when hideProfilePicture is true', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant,
      state: STATE.NONE,
      hideProfilePicture: true,
    };

    const {queryByRole} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });
    expect(queryByRole('img')).toBeNull();
  });

  it('renders the profile picture image when hideProfilePicture is false', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant,
      state: STATE.NONE,
      hideProfilePicture: false,
    };

    const {getByRole} = render(<UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} />, {
      wrapper: rootProviderWrapper,
    });
    expect(getByRole('img')).not.toBeNull();
  });

  it('does not show availability icon if param is false', async () => {
    const participant = new User('id', '', translateForTest);

    const props = {
      avatarSize: AVATAR_SIZE.LARGE,
      participant: participant,
      state: STATE.NONE,
      teamState: {
        isInTeam: () => {
          return true;
        },
      } as unknown as TeamState,
    };

    participant.availability(Availability.Type.AVAILABLE);
    const {queryByTestId} = render(
      <UserAvatar fireAndForgetInvoker={fireAndForgetInvoker} {...props} hideAvailabilityStatus={true} />,
      {
        wrapper: rootProviderWrapper,
      },
    );

    const statusAvailabilityIcon = queryByTestId('status-availability-icon');
    expect(statusAvailabilityIcon).toBeNull();
  });
});
