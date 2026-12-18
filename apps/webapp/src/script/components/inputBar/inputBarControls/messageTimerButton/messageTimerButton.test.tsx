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

import '../../../../util/test/mock/wireEnvMock';
import '../../../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {fireEvent, render} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import ko from 'knockout';

import type {Conversation} from '../../../../repositories/entity/conversation';
import {TeamState} from '../../../../repositories/team/teamState';
import {translateForTest} from '../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import * as Context from '../../../../ui/contextMenu';
import {TIME_IN_MILLIS} from '../../../../util/timeUtil';

import {MessageTimerButton} from './messageTimerButton';

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

describe('MessageTimerButton', () => {
  it('hides the timer button when the feature is disabled', () => {
    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return false;
      }),
      messageTimer: ko.pureComputed(() => {
        return 0;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return false;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {queryByTestId} = render(<MessageTimerButton {...props} />, {wrapper: rootProviderWrapper});

    expect(queryByTestId('message-timer-button')).toBeNull();
    expect(queryByTestId('message-timer-icon')).toBeNull();
  });

  it('shows the inactive message timer button', () => {
    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return false;
      }),
      messageTimer: ko.pureComputed(() => {
        return 0;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return true;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {queryByTestId} = render(<MessageTimerButton {...props} />, {wrapper: rootProviderWrapper});

    expect(queryByTestId('message-timer-button')).toBeNull();
    expect(queryByTestId('message-timer-icon')).not.toBeNull();
  });

  it('activates the context menu', () => {
    vi.spyOn(Context, 'showContextMenu').mockClear();

    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return false;
      }),
      messageTimer: ko.pureComputed(() => {
        return 0;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return true;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {getByTestId} = render(<MessageTimerButton {...props} />, {wrapper: rootProviderWrapper});

    const messageTimerElement = getByTestId('do-set-ephemeral-timer');
    expect(messageTimerElement.getAttribute('data-uie-value')).toBe('enabled');

    expect(Context.showContextMenu).toHaveBeenCalledTimes(0);

    fireEvent.click(messageTimerElement);

    expect(Context.showContextMenu).toHaveBeenCalledTimes(1);
  });

  it('shows the active message timer button', () => {
    const minutes = 5;
    const duration = TIME_IN_MILLIS.MINUTE * minutes;

    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return false;
      }),
      messageTimer: ko.pureComputed(() => {
        return duration;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return true;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {queryByTestId, getByText, getByTestId} = render(<MessageTimerButton {...props} />, {
      wrapper: rootProviderWrapper,
    });

    expect(queryByTestId('message-timer-button')).not.toBeNull();
    expect(queryByTestId('message-timer-icon')).toBeNull();

    expect(getByText(minutes.toString())).not.toBeNull();
    expect(getByText('m')).not.toBeNull();
    expect(getByTestId('do-set-ephemeral-timer').getAttribute('data-uie-value')).toBe('enabled');
  });

  it('shows the disabled message timer button when conversation message timer is set', () => {
    const minutes = 10;
    const duration = TIME_IN_MILLIS.MINUTE * minutes;

    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return true;
      }),
      messageTimer: ko.pureComputed(() => {
        return duration;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return true;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {queryByTestId, getByText, getByTestId} = render(<MessageTimerButton {...props} />, {
      wrapper: rootProviderWrapper,
    });

    expect(queryByTestId('message-timer-button')).not.toBeNull();
    expect(queryByTestId('message-timer-icon')).toBeNull();
    expect(getByText(minutes.toString())).not.toBeNull();
    expect(getByText('m')).not.toBeNull();
    expect(getByTestId('do-set-ephemeral-timer').getAttribute('data-uie-value')).toBe('disabled');
  });

  it('shows the disabled message timer button when team message timer is enforced', () => {
    const minutes = 10;
    const duration = TIME_IN_MILLIS.MINUTE * minutes;

    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return false;
      }),
      messageTimer: ko.pureComputed(() => {
        return duration;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return true;
      }),
      isSelfDeletingMessagesEnforced: ko.pureComputed(() => {
        return true;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {queryByTestId, getByText, getByTestId} = render(<MessageTimerButton {...props} />, {
      wrapper: rootProviderWrapper,
    });

    expect(queryByTestId('message-timer-button')).not.toBeNull();
    expect(queryByTestId('message-timer-icon')).toBeNull();
    expect(getByText(minutes.toString())).not.toBeNull();
    expect(getByText('m')).not.toBeNull();
    expect(getByTestId('do-set-ephemeral-timer').getAttribute('data-uie-value')).toBe('disabled');
  });

  it(`doesn't activate the context menu on a disabled message timer button`, () => {
    vi.spyOn(Context, 'showContextMenu').mockClear();
    const minutes = 10;
    const duration = TIME_IN_MILLIS.MINUTE * minutes;

    const conversation: Partial<Conversation> = {
      hasGlobalMessageTimer: ko.pureComputed(() => {
        return true;
      }),
      messageTimer: ko.pureComputed(() => {
        return duration;
      }),
    };

    const mockTeamState: Partial<TeamState> = {
      isSelfDeletingMessagesEnabled: ko.pureComputed(() => {
        return true;
      }),
    };

    const props = {
      conversation: conversation as Conversation,
      teamState: mockTeamState as TeamState,
    };

    const {getByTestId} = render(<MessageTimerButton {...props} />, {wrapper: rootProviderWrapper});

    const messageTimerElement = getByTestId('do-set-ephemeral-timer');
    expect(messageTimerElement.getAttribute('data-uie-value')).toBe('disabled');

    expect(Context.showContextMenu).toHaveBeenCalledTimes(0);

    fireEvent.click(messageTimerElement);
    expect(Context.showContextMenu).toHaveBeenCalledTimes(0);
  });
});
