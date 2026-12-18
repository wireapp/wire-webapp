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

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {act, renderHook} from '@testing-library/react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import type {Virtualizer} from '@tanstack/react-virtual';
import {describe, expect, it, type MockedFunction, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {Message} from '../../../repositories/entity/message/message';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';

import {useLoadMessages} from './useLoadMessages';

type UseLoadMessagesHookOptions = {
  readonly itemsLength: number;
  readonly shouldPullMessages: boolean;
};

type UseLoadMessagesTestSetup = {
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly conversation: Conversation;
  readonly newestMessage: Message;
  readonly getPrecedingMessages: MockedFunction<ConversationRepository['getPrecedingMessages']>;
  readonly getSubsequentMessages: MockedFunction<ConversationRepository['getSubsequentMessages']>;
  readonly measure: MockedFunction<Virtualizer<HTMLDivElement, Element>['measure']>;
  readonly fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  readonly rerender: (options: UseLoadMessagesHookOptions) => void;
  readonly unmount: () => void;
};

function renderUseLoadMessagesForTest(options: Partial<UseLoadMessagesHookOptions> = {}): UseLoadMessagesTestSetup {
  const {itemsLength = 1, shouldPullMessages = false} = options;
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
  const conversation = new Conversation('conversation', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  const newestMessage = new Message('newest-loaded', undefined, translateForTest);
  newestMessage.timestamp(1);
  conversation.messages_unordered([newestMessage]);
  conversation.last_event_timestamp(2);
  const getPrecedingMessages = vi
    .fn<
      (
        ...invocationArguments: Parameters<ConversationRepository['getPrecedingMessages']>
      ) => ReturnType<ConversationRepository['getPrecedingMessages']>
    >()
    .mockResolvedValue([]);
  const getSubsequentMessages = vi
    .fn<
      (
        ...invocationArguments: Parameters<ConversationRepository['getSubsequentMessages']>
      ) => ReturnType<ConversationRepository['getSubsequentMessages']>
    >()
    .mockResolvedValue([]);
  const conversationRepository = {getPrecedingMessages, getSubsequentMessages} as unknown as ConversationRepository;
  const parentElement = document.createElement('div');
  const virtualItems = [{index: 0}];
  const measure = vi.fn<(...invocationArguments: []) => void>();
  const virtualizer = {
    measure,
    getVirtualItems: () => {
      return virtualItems;
    },
    getTotalSize: () => {
      return 0;
    },
  } as unknown as Virtualizer<HTMLDivElement, Element>;
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const {rerender, unmount} = renderHook(
    (hookOptions: UseLoadMessagesHookOptions) => {
      return useLoadMessages(virtualizer, {
        conversation,
        conversationRepository,
        itemsLength: hookOptions.itemsLength,
        shouldPullMessages: hookOptions.shouldPullMessages,
        isConversationLoaded: true,
        parentElement,
      });
    },
    {
      initialProps: {itemsLength, shouldPullMessages},
      wrapper: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          fireAndForgetInvoker,
          clock,
        }),
      ),
    },
  );

  return {
    clock,
    conversation,
    newestMessage,
    getPrecedingMessages,
    getSubsequentMessages,
    measure,
    fireAndForgetInvoker,
    rerender,
    unmount,
  };
}

describe('useLoadMessages', () => {
  it('loads following messages when the virtualized tail is at index zero', async () => {
    const {clock, conversation, newestMessage, getSubsequentMessages, measure, fireAndForgetInvoker, unmount} =
      renderUseLoadMessagesForTest();

    try {
      await act(async () => {
        clock.advanceByMilliseconds(99);
      });

      expect(getSubsequentMessages).not.toHaveBeenCalled();

      await act(async () => {
        clock.advanceByMilliseconds(1);
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(getSubsequentMessages).toHaveBeenCalledTimes(1);
      expect(getSubsequentMessages).toHaveBeenCalledWith(conversation, newestMessage);
      expect(measure).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
    }
  });

  it('does not load following messages when unmounted before the debounce expires', async () => {
    const {clock, getSubsequentMessages, fireAndForgetInvoker, unmount} = renderUseLoadMessagesForTest();

    unmount();

    await act(async () => {
      clock.advanceByMilliseconds(100);
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(getSubsequentMessages).not.toHaveBeenCalled();
  });

  it('does not restart preceding-message loading when the item count changes', async () => {
    const {clock, getPrecedingMessages, fireAndForgetInvoker, rerender, unmount} = renderUseLoadMessagesForTest({
      shouldPullMessages: true,
    });

    try {
      await act(async () => {
        clock.advanceByMilliseconds(99);
        rerender({itemsLength: 2, shouldPullMessages: true});
      });

      expect(getPrecedingMessages).not.toHaveBeenCalled();

      await act(async () => {
        clock.advanceByMilliseconds(1);
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(getPrecedingMessages).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
    }
  });

  it('does not restart following-message loading when preceding-message intent changes', async () => {
    const {clock, conversation, newestMessage, getSubsequentMessages, fireAndForgetInvoker, rerender, unmount} =
      renderUseLoadMessagesForTest();

    try {
      await act(async () => {
        clock.advanceByMilliseconds(50);
        rerender({itemsLength: 1, shouldPullMessages: true});
      });

      expect(getSubsequentMessages).not.toHaveBeenCalled();

      await act(async () => {
        clock.advanceByMilliseconds(50);
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(getSubsequentMessages).toHaveBeenCalledTimes(1);
      expect(getSubsequentMessages).toHaveBeenCalledWith(conversation, newestMessage);
    } finally {
      unmount();
    }
  });
});
