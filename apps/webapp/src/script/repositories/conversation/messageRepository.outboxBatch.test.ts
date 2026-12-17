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

import {NetworkError} from '../../apiClient/http/networkError';
import {QuoteEntity} from '../../message/quoteEntity';
import {StatusType} from '../../message/statusType';
import {WebAppEvents} from '../../webAppEvents';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';

import {
  assetBytes,
  createOutboxRepository,
  sentResult,
  type OutboxRepository,
} from './outbox/testing/createOutboxRepository';

const TEN_SECONDS = 10_000;
const BACKOFF_CAP = 60_000;

describe('a batch of mixed messages queued while offline', () => {
  let parts: OutboxRepository;
  let isOnline: boolean;
  let sentContents: (string | undefined)[];

  beforeEach(async () => {
    parts = createOutboxRepository();
    isOnline = false;
    sentContents = [];
    parts.send.mockImplementation(async ({payload}: {payload: GenericMessage}) => {
      if (!isOnline) {
        throw new NetworkError('offline');
      }
      sentContents.push(payload.content);
      return sentResult(payload.messageId);
    });
    await parts.kit.start();
  });

  afterEach(() => {
    amplify.unsubscribeAll(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE);
  });

  function connectionIs(state: NOTIFICATION_HANDLING_STATE): void {
    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, state);
  }

  async function sendText(textMessage: string, quote?: QuoteEntity): Promise<void> {
    await parts.repository.sendTextWithLinkPreview({
      conversation: parts.conversation,
      textMessage,
      mentions: [],
      QuoteEntity: quote as never,
    });
    await parts.kit.clock.settle();
  }

  /** Hashing a quote takes real time, which the fake clock does not move */
  async function untilIdle(): Promise<void> {
    for (let round = 0; round < 50; round++) {
      await new Promise(resolve => {
        setTimeout(resolve, 10);
      });
      await parts.kit.clock.settle();
    }
  }

  function statusesByMessage(): (StatusType | undefined)[] {
    return [...parts.records.values()].map(({status}) => {
      return status;
    });
  }

  it.each([
    {name: 'while the sends fail', offline: NOTIFICATION_HANDLING_STATE.WEB_SOCKET},
    {name: 'while the connection is closed', offline: NOTIFICATION_HANDLING_STATE.CLOSED},
  ])('is sent in full after the connection came back $name', async ({offline}) => {
    connectionIs(offline);
    await sendText('first');
    await sendText('second');
    const [firstId] = parts.records.keys();
    await sendText('reply', new QuoteEntity({hash: new Uint8Array([1]).buffer, messageId: firstId, userId: 'sender'}));
    parts.repository.uploadFiles(parts.conversation, [assetBytes()], false);
    await parts.kit.clock.settle();
    await parts.kit.clock.settle();
    parts.conversation.localMessageTimer(TEN_SECONDS);
    await sendText('self-deleting');
    await parts.kit.clock.advance(BACKOFF_CAP);

    connectionIs(NOTIFICATION_HANDLING_STATE.RECOVERY);
    isOnline = true;
    connectionIs(NOTIFICATION_HANDLING_STATE.STREAM);
    connectionIs(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
    await untilIdle();

    expect(sentContents).toHaveLength(5);
    expect(statusesByMessage()).toEqual(Array(5).fill(StatusType.SENT));
  });
});
