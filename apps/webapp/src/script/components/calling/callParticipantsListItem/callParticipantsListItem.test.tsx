/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {describe, expect, it, vi} from 'vitest';
import {Availability} from '@wireapp/protocol-messaging';

import {Participant} from '../../../repositories/calling/participant';
import {User} from '../../../repositories/entity/user/user';
import {ROLE} from '../../../repositories/user/userPermission';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translate} from '../../../util/localizerUtil/translate';
import {createUuid} from '../../../util/uuid';

import {CallParticipantsListItem} from './callParticipantsListItem';
import {translateForTest} from '../../../util/test/translateForTest';

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

const createMockParticipant = ({
  name,
  availability,
  isSelfUser = false,
  isGuest = false,
  isFederated = false,
  isExternal = false,
  isAudioEstablished = true,
}: {
  name?: string;
  availability?: Availability.Type;
  isSelfUser?: boolean;
  isGuest?: boolean;
  isFederated?: boolean;
  isExternal?: boolean;
  isAudioEstablished?: boolean;
}): Participant => {
  const user = new User(createUuid(), '', translateForTest);
  user.name('user');
  user.isMe = isSelfUser;
  user.isGuest(isGuest);
  user.isFederated = isFederated;

  if (isExternal) {
    user.teamRole(ROLE.PARTNER);
  }

  if (name) {
    user.name(name);
  }
  if (availability) {
    user.availability(availability);
  }

  const clientId = createUuid();
  const participant = new Participant(user, clientId);

  participant.isAudioEstablished(isAudioEstablished);

  return participant;
};

describe('CallParticipantsListItem', () => {
  it('should render participant user avatar', () => {
    const participant = createMockParticipant({});
    const {getByTestId} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={vi.fn()} callParticipant={participant} />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByTestId('element-avatar-user')).toBeDefined();
  });

  it('should render participant user name', () => {
    const participantName = 'John Doe';
    const participant = createMockParticipant({
      name: participantName,
      isSelfUser: false,
    });

    const {getByText} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={vi.fn()} callParticipant={participant} />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByText(participantName)).toBeDefined();
  });

  it('should mark user as self if relevant', () => {
    const selfParticipant = createMockParticipant({isSelfUser: true});

    const {getByText} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={vi.fn()} callParticipant={selfParticipant} />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByText('(ConversationYouNominative)')).toBeDefined();
  });

  it('should display user status badges based on its status', () => {
    const selfParticipant = createMockParticipant({
      isGuest: true,
      isFederated: false,
      isExternal: true,
    });

    const {getByTestId} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={vi.fn()} callParticipant={selfParticipant} />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByTestId('status-guest')).toBeDefined();
    expect(getByTestId('status-external')).toBeDefined();
  });

  it('should open context menu on user item click', () => {
    const participant = createMockParticipant({});
    const onContextMenu = vi.fn();
    const {getByTestId} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={onContextMenu} callParticipant={participant} />,
      {wrapper: rootProviderWrapper},
    );

    const userItem = getByTestId('item-user');
    userItem.click();

    expect(onContextMenu).toHaveBeenCalled();
  });

  it('should not open context menu when user is in unestablished audio state', () => {
    const participant = createMockParticipant({isAudioEstablished: false});
    const onContextMenu = vi.fn();
    const {getByTestId} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={onContextMenu} callParticipant={participant} />,
      {wrapper: rootProviderWrapper},
    );

    const userItem = getByTestId('item-user');
    userItem.click();

    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('should show "connecting..." text if user is in unestablishd audio state', () => {
    const participant = createMockParticipant({isAudioEstablished: false});
    const onContextMenu = vi.fn();
    const {getByText} = render(
      <CallParticipantsListItem showContextMenu onContextMenu={onContextMenu} callParticipant={participant} />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByText(translate('videoCallParticipantConnecting'))).toBeDefined();
  });
});
