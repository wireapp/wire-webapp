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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../../test/vitest/intersectionObserverTestSetup';

import 'core-js/full/reflect';

import '../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {act, render, screen} from '@testing-library/react';

import enUS from '../../../../../i18n/en-US.json';
import {createSessionResetMessage} from '../../../../repositories/entity/message/sessionResetMessage';
import {User} from '../../../../repositories/entity/user/user';
import {translateForTest} from '../../../../util/test/translateForTest';

import {SystemMessage} from './systemMessage';
import {describe, expect, it} from 'vitest';

describe('SystemMessage MLS reset messages', () => {
  it('shows the resetting user and the recovery explanation as a system message', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(1_700_000_000_000) * 1_000n});
    const message = createSessionResetMessage(key => {
      return enUS[key];
    });
    message.timestamp(clock.currentUnixEpochMilliseconds);
    const user = new User('resetting-user-id', 'staging.zinfra.io', translateForTest);
    user.name('User X');
    render(<SystemMessage message={message} />);

    act(() => {
      return message.user(user);
    });

    expect(screen.getByTestId('element-message-system')).toHaveTextContent(
      'User X was unable to decrypt some of your messages but has solved the issue. This affected all conversations you share together.',
    );
  });

  it('shows the success caption without a sender name once the resetting user resolves to self', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(1_700_000_000_000) * 1_000n});
    const message = createSessionResetMessage(key => {
      return enUS[key];
    });
    message.timestamp(clock.currentUnixEpochMilliseconds);
    render(<SystemMessage message={message} />);

    const user = new User('self-user-id', 'staging.zinfra.io', translateForTest);
    user.name('My Name');
    user.isMe = true;
    act(() => {
      return message.user(user);
    });

    expect(
      screen.getByText('You were unable to decrypt some of your messages but have solved the issue.'),
    ).toBeVisible();
    expect(screen.queryByText('My Name')).not.toBeInTheDocument();
    expect(screen.queryByText(/was unable to decrypt/)).not.toBeInTheDocument();
  });
});
