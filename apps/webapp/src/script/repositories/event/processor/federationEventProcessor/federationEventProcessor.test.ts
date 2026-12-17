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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_EVENT} from '../../../../apiClient/event/conversationEvent';
import {FEDERATION_EVENT} from '../../../../apiClient/event/federationEvent';
import {Conversation} from '../../../entity/conversation';
import {ConversationState} from '../../../conversation/conversationState';
import {CONVERSATION} from '../../../event/client';
import {EventRepository} from '../../../event/eventRepository';
import type {ServerTimeHandler} from '../../../../time/serverTimeHandler';
import type {IncomingEvent} from '../../eventProcessor';
import {TeamState} from '../../../team/teamState';
import {UserState} from '../../../user/userState';
import {generateConversation} from '../../../../../../test/helper/conversationGenerator';
import {generateUser} from '../../../../../../test/helper/userGenerator';

import {FederationEventProcessor} from './federationEventProcessor';

type InjectedConversationEvent = {conversation: string; type: string};

type FederationEventProcessorFixtureOptions = {
  conversations: Conversation[];
  injectEvent: (event: InjectedConversationEvent) => Promise<void>;
};

type FederationEventProcessorFixture = {
  fireAndForgetInvoker: ReturnType<typeof createFireAndForgetInvoker>;
  processor: FederationEventProcessor;
  reportError: Mock;
};

function createFederationEventProcessorFixture(
  options: FederationEventProcessorFixtureOptions,
): FederationEventProcessorFixture {
  const conversationState = new ConversationState(new UserState(), new TeamState());
  conversationState.conversations(options.conversations);

  const injectEvent = vi.fn(options.injectEvent);
  const reportError = vi.fn();
  const fireAndForgetInvoker = createFireAndForgetInvoker({reportError});
  const processor = new FederationEventProcessor(
    {injectEvent} as unknown as EventRepository,
    {
      toServerTimestamp: function getServerTimestamp(): number {
        return Date.now();
      },
    } as unknown as ServerTimeHandler,
    generateUser({id: 'self-user', domain: 'self.example.com'}),
    fireAndForgetInvoker,
    conversationState,
  );

  return {fireAndForgetInvoker, processor, reportError};
}

describe('FederationEventProcessor', () => {
  it('preserves conversation event order and awaits each conversation before starting the next', async () => {
    const domainOne = 'one.example.com';
    const domainTwo = 'two.example.com';
    const firstConversationId = 'conversation-one';
    const secondConversationId = 'conversation-two';
    const firstConversation = generateConversation({
      id: {id: firstConversationId, domain: domainOne},
      users: [generateUser({id: 'user-two', domain: domainTwo})],
    });
    const secondConversation = generateConversation({
      id: {id: secondConversationId, domain: domainTwo},
      users: [generateUser({id: 'user-one', domain: domainOne})],
    });
    let resolveFirstStopEvent: () => void = () => {
      return undefined;
    };
    let resolveFirstStopEventStarted: () => void = () => {
      return undefined;
    };
    const firstStopEventStarted = new Promise<void>(resolve => {
      resolveFirstStopEventStarted = resolve;
    });
    const firstStopEventPending = new Promise<void>(resolve => {
      resolveFirstStopEvent = resolve;
    });
    let resolveSecondConversationRemoved: () => void = () => {
      return undefined;
    };
    const secondConversationRemoved = new Promise<void>(resolve => {
      resolveSecondConversationRemoved = resolve;
    });
    const nextDebouncedEventStarted = Promise.withResolvers<void>();
    let firstConversationStopCount = 0;
    const injectedEvents: InjectedConversationEvent[] = [];
    const fixture = createFederationEventProcessorFixture({
      conversations: [firstConversation, secondConversation],
      injectEvent: async event => {
        injectedEvents.push({conversation: event.conversation, type: event.type});

        if (event.type === CONVERSATION.FEDERATION_STOP && event.conversation === firstConversationId) {
          firstConversationStopCount += 1;
          if (firstConversationStopCount === 1) {
            resolveFirstStopEventStarted();
            await firstStopEventPending;
          } else {
            nextDebouncedEventStarted.resolve();
          }
        }

        if (event.type === CONVERSATION_EVENT.MEMBER_LEAVE && event.conversation === secondConversationId) {
          resolveSecondConversationRemoved();
        }
      },
    });

    const connectionRemoved: IncomingEvent = {
      type: FEDERATION_EVENT.FEDERATION_CONNECTION_REMOVED,
      domains: [domainOne, domainTwo],
    };
    await fixture.processor.processEvent(connectionRemoved);
    await firstStopEventStarted;

    expect(injectedEvents).toEqual([{conversation: firstConversationId, type: CONVERSATION.FEDERATION_STOP}]);

    const eventsWhenOverlappingDispatchCompletes = fixture.processor.processEvent(connectionRemoved).then(() => {
      return [...injectedEvents];
    });
    resolveFirstStopEvent();
    await secondConversationRemoved;
    const completedEvents = await eventsWhenOverlappingDispatchCompletes;
    await nextDebouncedEventStarted.promise;
    await fixture.fireAndForgetInvoker.waitUntilAllSettled();

    expect(completedEvents).toEqual([
      {conversation: firstConversationId, type: CONVERSATION.FEDERATION_STOP},
      {conversation: firstConversationId, type: CONVERSATION_EVENT.MEMBER_LEAVE},
      {conversation: secondConversationId, type: CONVERSATION.FEDERATION_STOP},
      {conversation: secondConversationId, type: CONVERSATION_EVENT.MEMBER_LEAVE},
    ]);
    expect(fixture.reportError).not.toHaveBeenCalled();
  });

  it('reports rejected event injection from the debounced callback', async () => {
    const domainOne = 'one.example.com';
    const domainTwo = 'two.example.com';
    const conversation = generateConversation({
      id: {id: 'conversation-one', domain: domainOne},
      users: [generateUser({id: 'user-two', domain: domainTwo})],
    });
    const taskError = new Error('Federation stop injection failed');
    let resolveEventInjectionStarted: () => void = () => {
      return undefined;
    };
    const eventInjectionStarted = new Promise<void>(resolve => {
      resolveEventInjectionStarted = resolve;
    });
    const fixture = createFederationEventProcessorFixture({
      conversations: [conversation],
      injectEvent: async () => {
        resolveEventInjectionStarted();
        throw taskError;
      },
    });

    await fixture.processor.processEvent({
      type: FEDERATION_EVENT.FEDERATION_CONNECTION_REMOVED,
      domains: [domainOne, domainTwo],
    });
    await eventInjectionStarted;
    await fixture.fireAndForgetInvoker.waitUntilAllSettled();

    expect(fixture.reportError.mock.calls).toEqual([[taskError]]);
  });
});
