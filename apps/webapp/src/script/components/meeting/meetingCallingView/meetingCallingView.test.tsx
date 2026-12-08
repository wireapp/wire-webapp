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
 */

import {act, cleanup, render} from '@testing-library/react';
import {vi} from 'vitest';
import {container} from 'tsyringe';

import {CALL_TYPE, STATE as CALL_STATE} from '@wireapp/avs';
import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {Call} from '../../../repositories/calling/call';
import {CallState} from '../../../repositories/calling/callState';
import {Participant} from '../../../repositories/calling/participant';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import type {MainViewModel} from '../../../viewModel/mainViewModel';
import {buildMediaDevicesHandler} from '../../../auth/util/test/testUtil';
import {translateForTest} from '../../../util/test/translateForTest';
import {registerCallCanvasContextForTest} from '../../../util/test/mock/callCanvas.mock';
import {createUuid} from '../../../util/uuid';

import {MeetingCallingView} from './meetingCallingView';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'runOnlyPendingTimersAsync' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

const createCall = (type: CONVERSATION_TYPE, groupConversationType?: GROUP_CONVERSATION_TYPE): Call => {
  const id = createUuid();
  const selfUser = new User(createUuid(), '', translateForTest);
  const conversation = new Conversation(id, 'example.com', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  const call = new Call(
    {domain: 'example.com', id},
    conversation,
    0,
    new Participant(selfUser, createUuid()),
    CALL_TYPE.NORMAL,
    buildMediaDevicesHandler(),
  );
  conversation.type(type);
  if (groupConversationType) {
    conversation.groupConversationType(groupConversationType);
  }
  call.state(CALL_STATE.INCOMING);
  return call;
};

const createMainViewModel = (): MainViewModel => {
  return {
    calling: {
      callActions: {
        answer: vi.fn(),
        reject: vi.fn(),
      },
      callingRepository: {},
      hasAccessToCamera: vi.fn(() => {
        return true;
      }),
    },
    content: {repositories: {properties: {getPreference: vi.fn()}}},
  } as unknown as MainViewModel;
};

describe('MeetingCallingView', () => {
  registerCallCanvasContextForTest({afterEach, beforeEach});

  const callState = container.resolve(CallState);
  const mainViewModel = createMainViewModel();
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      mainViewModel,
      translate: translateForTest,
    }),
  );

  beforeEach(() => {
    testTimerApi.useFakeTimers();
  });

  afterEach(async () => {
    try {
      cleanup();
      callState.calls([]);
      await act(async () => {
        await testTimerApi.runOnlyPendingTimersAsync();
      });
    } finally {
      testTimerApi.useRealTimers();
    }
  });

  it('renders incoming 1:1, group, and meeting calls', () => {
    const calls = [
      createCall(CONVERSATION_TYPE.ONE_TO_ONE),
      createCall(CONVERSATION_TYPE.REGULAR, GROUP_CONVERSATION_TYPE.GROUP_CONVERSATION),
      createCall(CONVERSATION_TYPE.REGULAR, GROUP_CONVERSATION_TYPE.MEETING),
    ];
    callState.calls(calls);

    const {container: renderedContainer} = render(<MeetingCallingView />, {wrapper: rootProviderWrapper});

    expect(renderedContainer.querySelectorAll('[data-uie-name="item-call"]')).toHaveLength(calls.length);
    expect(renderedContainer.querySelectorAll('[data-uie-name="do-call-controls-call-accept"]')).toHaveLength(
      calls.length,
    );
    expect(renderedContainer.querySelectorAll('[data-uie-name="do-call-controls-call-decline"]')).toHaveLength(
      calls.length,
    );
  });

  it('renders nothing when there are no active calls', () => {
    callState.calls([]);
    const {container: renderedContainer} = render(<MeetingCallingView />, {wrapper: rootProviderWrapper});

    expect(renderedContainer.querySelector('[data-uie-name="meeting-calling-view"]')).toBeNull();
  });
});
