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

import '../../../../util/test/mock/wireEnvMock';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';

import {fireEvent, render, type RenderResult} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {ComponentProps} from 'react';

import * as Router from '../../../../router/router';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';

import {CallingHeader} from './callingHeader';

const navigateSpy = vi.spyOn(Router, 'navigate');

const conversationUrl = '/conversation/1';
const clearShowAlert = vi.fn();
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

type CreatePropsResult = ComponentProps<typeof CallingHeader>;
const createProps = (overrides: Partial<ComponentProps<typeof CallingHeader>> = {}): CreatePropsResult => {
  return {
    isMeeting: false,
    isOngoing: false,
    isGroupCall: false,
    isChannel: false,
    showAlert: false,
    isVideoCall: false,
    clearShowAlert,
    conversationUrl,
    callStartedAlert: 'Call started',
    ongoingCallAlert: 'Ongoing call',
    isTemporaryUser: false,
    conversationParticipants: [],
    conversationName: 'Conversation',
    currentCallStatus: null,
    isCbrEnabled: false,
    toggleDetachedWindow: vi.fn(),
    isDetachedWindow: false,
    conversationID: 'conversation-id',
    ...overrides,
  };
};

const renderHeader = (overrides: Partial<ComponentProps<typeof CallingHeader>> = {}): RenderResult => {
  return render(<CallingHeader {...createProps(overrides)} />, {wrapper: rootProviderWrapper});
};

describe('CallingHeader', () => {
  beforeEach(() => {
    navigateSpy.mockClear();
    clearShowAlert.mockClear();
  });

  it.each([
    [
      'click',
      (header: HTMLElement) => {
        return fireEvent.click(header);
      },
    ],
    [
      'Enter',
      (header: HTMLElement) => {
        return fireEvent.keyDown(header, {key: 'Enter'});
      },
    ],
    [
      'Space',
      (header: HTMLElement) => {
        return fireEvent.keyDown(header, {key: ' '});
      },
    ],
  ])('navigates regular calls on %s', (_interaction, interact) => {
    const {getByRole} = renderHeader();

    interact(getByRole('button'));

    expect(navigateSpy).toHaveBeenCalledWith(conversationUrl);
  });

  it.each([
    [
      'click',
      (header: HTMLElement) => {
        return fireEvent.click(header);
      },
    ],
    [
      'Enter',
      (header: HTMLElement) => {
        return fireEvent.keyDown(header, {key: 'Enter'});
      },
    ],
    [
      'Space',
      (header: HTMLElement) => {
        return fireEvent.keyDown(header, {key: ' '});
      },
    ],
  ])('does not navigate meeting calls on %s', (_interaction, interact) => {
    const {getByRole} = renderHeader({isMeeting: true});

    interact(getByRole('button'));

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('does not open the conversation of a call the self user is a guest of', () => {
    const {getByRole} = renderHeader({isConversationLinkDisabled: true});

    fireEvent.click(getByRole('button'));
    fireEvent.keyDown(getByRole('button'), {key: 'Enter'});

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('keeps meeting headers rendered and focusable', () => {
    const {getByRole} = renderHeader({isMeeting: true});

    expect(getByRole('button')).toHaveAttribute('tabindex', '0');
  });
});
