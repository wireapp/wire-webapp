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

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {amplify} from 'amplify';

import type {GenericMessage} from '@wireapp/protocol-messaging';

import {WebAppEvents} from '../../webAppEvents';

import {laneOfMessages, messageCorrelationKey, type MessagePayload} from './outbox/messageOutboxTypes';
import {
  CONVERSATION_ID,
  createOutboxRepository,
  sendingRecord,
  sentResult,
  type OutboxRepository,
} from './outbox/testing/createOutboxRepository';
import {textPayload} from './outbox/testing/payloadFactories';

/** How long the core waits for a send before it gives up on it */
const SEND_QUEUE_TIMEOUT_MILLISECONDS = 60_000;

type Send = {messageId: string; abortSignal?: AbortSignal};

describe('a message whose send hangs', () => {
  let parts: OutboxRepository;
  let sends: Send[];

  beforeEach(async () => {
    parts = createOutboxRepository();
    sends = [];
    // The first send never settles, and the core gives up on it as its send queue does; the others go through.
    parts.send.mockImplementation(
      async ({payload, abortSignal}: {payload: GenericMessage; abortSignal?: AbortSignal}) => {
        sends.push({messageId: payload.messageId, abortSignal});
        if (sends.length > 1) {
          return sentResult();
        }
        return new Promise((_resolve, reject) => {
          parts.kit.clock.setTimer(() => {
            reject(Object.assign(new Error('The send timed out'), {name: 'TimeoutError'}));
          }, SEND_QUEUE_TIMEOUT_MILLISECONDS);
        });
      },
    );
    await parts.kit.start();
  });

  afterEach(() => {
    amplify.unsubscribeAll(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE);
  });

  async function enqueueText(messageId: string): Promise<void> {
    const payload: MessagePayload = textPayload({messageId, conversationId: CONVERSATION_ID});
    parts.records.set(messageId, sendingRecord());
    await parts.handles.message.enqueue({
      payload,
      correlationKey: messageCorrelationKey(payload),
      laneKey: laneOfMessages(CONVERSATION_ID),
    });
    await parts.kit.clock.settle();
  }

  function sentIds(): string[] {
    return sends.map(({messageId}) => {
      return messageId;
    });
  }

  it('cancels its request when the core gives up on it, then sends it again before the messages behind it', async () => {
    await enqueueText('a');
    await enqueueText('b');
    await enqueueText('c');
    const [hungSend] = sends;
    expect(hungSend.abortSignal?.aborted).toBe(false);

    await parts.kit.clock.advance(SEND_QUEUE_TIMEOUT_MILLISECONDS);

    expect(hungSend.abortSignal?.aborted).toBe(true);
    expect(sentIds()).toEqual(['a']);

    await parts.kit.clock.advance(5 * 60_000);

    expect(sentIds()).toEqual(['a', 'a', 'b', 'c']);
    expect(parts.kit.outbox.lanes()).toEqual({outcome: 'lanes-listed', lanes: []});
  });

  it('sends the message again with the id of the request it cancelled', async () => {
    await enqueueText('a');

    await parts.kit.clock.advance(SEND_QUEUE_TIMEOUT_MILLISECONDS);
    await parts.kit.clock.advance(5 * 60_000);

    const [cancelled, retried] = sends;
    expect(cancelled.abortSignal?.aborted).toBe(true);
    expect(retried.messageId).toBe(cancelled.messageId);
  });
});
