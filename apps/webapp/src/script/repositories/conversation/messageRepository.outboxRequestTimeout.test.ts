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

import 'core-js/full/reflect';
import 'core-js/stable/structured-clone';

import '../../util/test/mock/wireEnvMock';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {amplify} from 'amplify';

import type {GenericMessage} from '@wireapp/protocol-messaging';

import {OUTBOX_MESSAGE_REQUEST_TIMEOUT_MILLISECONDS} from './messageRepository';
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

type Send = {messageId: string; abortSignal?: AbortSignal};

describe('the request timeout of an outbox message send', () => {
  let parts: OutboxRepository;
  let sends: Send[];
  let hangsFirstSend: boolean;

  beforeEach(async () => {
    parts = createOutboxRepository();
    sends = [];
    hangsFirstSend = true;
    // The platform timeout does not follow the fake clock, so the test hands out signals that do
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(milliseconds => {
      const controller = new AbortController();
      parts.kit.clock.setTimer(() => {
        controller.abort(new DOMException('The operation timed out', 'TimeoutError'));
      }, milliseconds);
      return controller.signal;
    });
    // A dead connection: the request neither succeeds nor fails until its signal aborts
    parts.send.mockImplementation(
      async ({payload, abortSignal}: {payload: GenericMessage; abortSignal?: AbortSignal}) => {
        sends.push({messageId: payload.messageId, abortSignal});
        if (!hangsFirstSend || sends.length > 1) {
          return sentResult();
        }
        return new Promise((_resolve, reject) => {
          abortSignal?.addEventListener('abort', () => {
            reject(abortSignal.reason);
          });
        });
      },
    );
    await parts.kit.start();
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('interrupts a send that never answers and sends the message again', async () => {
    await enqueueText('a');
    const [hungSend] = sends;

    await parts.kit.clock.advance(OUTBOX_MESSAGE_REQUEST_TIMEOUT_MILLISECONDS - 1);
    expect(hungSend.abortSignal?.aborted).toBe(false);

    await parts.kit.clock.advance(1);
    expect(hungSend.abortSignal?.aborted).toBe(true);

    await parts.kit.clock.advance(5 * 60_000);
    expect(
      sends.map(({messageId}) => {
        return messageId;
      }),
    ).toEqual(['a', 'a']);
    expect(parts.kit.outbox.lanes()).toEqual({outcome: 'lanes-listed', lanes: []});
  });

  it('leaves a send that answers in time alone', async () => {
    hangsFirstSend = false;

    await enqueueText('a');
    await parts.kit.clock.advance(5 * 60_000);

    expect(sends).toHaveLength(1);
    expect(parts.kit.outbox.lanes()).toEqual({outcome: 'lanes-listed', lanes: []});
  });
});
