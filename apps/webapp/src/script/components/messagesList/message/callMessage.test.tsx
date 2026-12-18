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

import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import '../../../../../test/runnerFixtures/callMessage.mocks';

import {render, screen} from '@testing-library/react';
import ko from 'knockout';

import {CallMessage as CallMessageEntity} from '../../../repositories/entity/message/callMessage';

import {CallMessage} from './callMessage';
import {describe, expect, it} from 'vitest';

const createCallMessage = (partialCallMessage: Partial<CallMessageEntity>): CallMessageEntity => {
  const callMessage: Partial<CallMessageEntity> = {
    caption: ko.pureComputed(() => {
      return '';
    }),
    displayTimestampLong: () => {
      return '';
    },
    displayTimestampShort: () => {
      return '';
    },
    timestamp: ko.observable(Date.now()),
    unsafeSenderName: ko.pureComputed(() => {
      return '';
    }),
    ...partialCallMessage,
  };
  return callMessage as CallMessageEntity;
};

describe('CallMessage', () => {
  it('shows green pickup icon for completed calls', async () => {
    const props = {
      message: createCallMessage({
        wasCompleted: () => {
          return true;
        },
      }),
    };

    render(<CallMessage {...props} />);

    const elementMessageCall = screen.getByTestId('element-message-call');
    expect(elementMessageCall.getAttribute('data-uie-value')).toEqual('completed');

    expect(screen.queryByText('hangupIcon')).toBeNull();
    expect(screen.queryByText('pickupIcon')).not.toBeNull();
  });

  it('shows red hangup icon for incompleted calls', async () => {
    const props = {
      message: createCallMessage({
        wasCompleted: () => {
          return false;
        },
      }),
    };

    render(<CallMessage {...props} />);

    const elementMessageCall = screen.getByTestId('element-message-call');
    expect(elementMessageCall.getAttribute('data-uie-value')).toEqual('not_completed');

    expect(screen.queryByText('pickupIcon')).toBeNull();
    expect(screen.queryByText('hangupIcon')).not.toBeNull();
  });
});
