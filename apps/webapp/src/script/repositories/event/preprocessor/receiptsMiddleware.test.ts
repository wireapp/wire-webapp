/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import '../../../../../test/vitest/webappLegacyTestSetup';

import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {RECEIPT_MODE} from '../../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {Conversation} from '../../entity/conversation';
import type {ConversationRepository} from '../../conversation/conversationRepository';
import type {EventService} from '../eventService';
import type {IncomingEvent} from '../eventProcessor';
import type {ConfirmationEvent} from '../../conversation/eventBuilder/eventBuilder';
import {User} from '../../entity/user/user';
import {StatusType} from '../../../message/statusType';
import {createUuid} from '../../../util/uuid';

import {ReceiptsMiddleware} from './receiptsMiddleware';

import {ClientEvent} from '../client';
import {translateForTest} from '../../../util/test/translateForTest';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../commons/util/testUtils';

type ReadReceiptEventServiceStub = {
  loadEvents: Mock<(...invocationArguments: [conversationId: string, eventIds: string[]]) => Promise<unknown[]>>;
  replaceEvent: Mock;
};
type ReadReceiptMiddlewareDependencies = {
  eventService: ReadReceiptEventServiceStub;
  selfUser: User;
  fireAndForgetInvoker: FireAndForgetInvoker;
};
type ReadReceiptMiddlewareFixture = readonly [ReceiptsMiddleware, ReadReceiptMiddlewareDependencies];

function buildReadReceiptMiddleware(): ReadReceiptMiddlewareFixture {
  const selfUser = new User(createUuid(), '', translateForTest);
  const eventService: ReadReceiptEventServiceStub = {
    loadEvents: vi
      .fn<(...invocationArguments: [conversationId: string, eventIds: string[]]) => Promise<unknown[]>>()
      .mockResolvedValue([]),
    replaceEvent: vi.fn(),
  };
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

  return [
    new ReceiptsMiddleware(
      eventService as unknown as EventService,
      {getConversationById: vi.fn().mockResolvedValue(undefined)} as unknown as ConversationRepository,
      selfUser,
      fireAndForgetInvoker,
    ),
    {eventService, selfUser, fireAndForgetInvoker},
  ] as const;
}

describe('ReceiptsMiddleware', () => {
  describe('processEvent', () => {
    it.each([
      [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.REGULAR, true],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.REGULAR, true],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR, false],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.ONE_TO_ONE, true],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.ONE_TO_ONE, true],
      [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.ONE_TO_ONE, true],
    ])('sets receipt expectations for protocol %s and type %s', async (protocol, type, expected) => {
      const conversation = new Conversation('conversation', '', protocol, translateForTest);
      conversation.type(type);
      conversation.receiptMode(RECEIPT_MODE.ON);
      const repository = {
        getConversationById: vi.fn().mockResolvedValue(conversation),
      } as unknown as ConversationRepository;
      const middleware = new ReceiptsMiddleware(
        {} as any,
        repository,
        new User('self', '', translateForTest),
        createExecutingFireAndForgetInvokerForTest(),
      );
      const event = {
        conversation: conversation.id,
        type: ClientEvent.CONVERSATION.MESSAGE_ADD,
        data: {expects_read_confirmation: true},
      };

      await middleware.processEvent(event as IncomingEvent);

      expect(event.data.expects_read_confirmation).toBe(expected);
    });

    it.each([
      [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.ONE_TO_ONE, StatusType.SEEN, true],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.ONE_TO_ONE, StatusType.SEEN, true],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.REGULAR, StatusType.SEEN, true],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.ONE_TO_ONE, StatusType.SEEN, true],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR, StatusType.SEEN, false],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR, StatusType.DELIVERED, true],
    ])(
      'processes confirmation for protocol %s, type %s and status %s: %s',
      async (protocol, type, status, expected) => {
        const conversation = new Conversation('conversation', 'example.com', protocol, translateForTest);
        conversation.type(type);
        const repository = {
          getConversationById: vi.fn().mockResolvedValue(conversation),
        } as unknown as ConversationRepository;
        const eventService = {loadEvents: vi.fn().mockResolvedValue([])};
        const middleware = new ReceiptsMiddleware(
          eventService as unknown as EventService,
          repository,
          new User('self', '', translateForTest),
          createExecutingFireAndForgetInvokerForTest(),
        );
        const event = createConfirmationEvent(status);
        event.qualified_conversation = conversation.qualifiedId;

        await middleware.processEvent(event);

        expect(eventService.loadEvents).toHaveBeenCalledTimes(expected ? 1 : 0);
        if (status === StatusType.SEEN) {
          expect(repository.getConversationById).toHaveBeenCalledWith(conversation.qualifiedId);
        }
      },
    );

    it('preserves a Proteus one-to-one sender opting out of read receipts', async () => {
      const conversation = new Conversation('conversation', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
      const repository = {
        getConversationById: vi.fn().mockResolvedValue(conversation),
      } as unknown as ConversationRepository;
      const middleware = new ReceiptsMiddleware(
        {} as EventService,
        repository,
        new User('self', '', translateForTest),
        createExecutingFireAndForgetInvokerForTest(),
      );
      const event = {
        conversation: conversation.id,
        type: ClientEvent.CONVERSATION.MESSAGE_ADD,
        data: {expects_read_confirmation: false},
      };

      await middleware.processEvent(event as IncomingEvent);

      expect(event.data.expects_read_confirmation).toBe(false);
    });

    it('ignores read receipt for which original message is not found', async () => {
      const event = createConfirmationEvent(3);
      const [readReceiptMiddleware, {eventService}] = buildReadReceiptMiddleware();

      await readReceiptMiddleware.processEvent(event);

      expect(eventService.loadEvents).toHaveBeenCalledWith(event.conversation, [event.data.message_id]);
      expect(eventService.replaceEvent).not.toHaveBeenCalled();
    });

    it('ignores read receipt from user who already has read the message', async () => {
      const event = createConfirmationEvent(4);
      const [readReceiptMiddleware, {eventService, selfUser}] = buildReadReceiptMiddleware();

      const originalEvent = {from: selfUser.id, read_receipts: [{time: '', userId: event.from}]};
      eventService.loadEvents.mockResolvedValue([originalEvent]);

      await readReceiptMiddleware.processEvent(event);

      expect(eventService.loadEvents).toHaveBeenCalledWith(event.conversation, [event.data.message_id]);
      expect(eventService.replaceEvent).not.toHaveBeenCalled();
    });

    it('ignores read receipts for messages that are not mine', async () => {
      const event = createConfirmationEvent(StatusType.SEEN);
      const [readReceiptMiddleware, {eventService}] = buildReadReceiptMiddleware();
      const originaleEvent = {from: createUuid()};
      eventService.loadEvents.mockResolvedValue([originaleEvent]);

      await readReceiptMiddleware.processEvent(event);

      expect(eventService.loadEvents).toHaveBeenCalledWith(event.conversation, [event.data.message_id]);
      expect(eventService.replaceEvent).not.toHaveBeenCalled();
    });

    it('updates original message when read confirmation is received', async () => {
      const [readReceiptMiddleware, {eventService, selfUser}] = buildReadReceiptMiddleware();
      const originalEvent = {from: selfUser.id};

      eventService.loadEvents.mockResolvedValue([originalEvent]);
      eventService.replaceEvent.mockResolvedValue(originalEvent);

      const event = createConfirmationEvent(StatusType.SEEN, selfUser.id);

      await readReceiptMiddleware.processEvent(event);

      expect(eventService.loadEvents).toHaveBeenCalledWith(event.conversation, [event.data.message_id]);
      expect(eventService.replaceEvent).toHaveBeenCalledWith({
        from: selfUser.id,
        read_receipts: [{time: event.time, userId: event.from}],
        status: event.data.status,
      });
    });

    it('updates original message when delivered confirmation is received', async () => {
      const [readReceiptMiddleware, {eventService, selfUser}] = buildReadReceiptMiddleware();
      const originalEvent = {from: selfUser.id};

      eventService.loadEvents.mockResolvedValue([originalEvent]);
      eventService.replaceEvent.mockResolvedValue(originalEvent);

      const event = createConfirmationEvent(StatusType.DELIVERED, selfUser.id);

      await readReceiptMiddleware.processEvent(event);

      expect(eventService.loadEvents).toHaveBeenCalledWith(event.conversation, [event.data.message_id]);
      expect(eventService.replaceEvent).toHaveBeenCalledWith({
        from: selfUser.id,
        status: event.data.status,
      });
    });

    it('observes confirmation update failures without delaying event processing', async () => {
      const [readReceiptMiddleware, {eventService, selfUser, fireAndForgetInvoker}] = buildReadReceiptMiddleware();
      const originalEvents = [{from: selfUser.id}, {from: selfUser.id}];
      const updateError = new Error('Could not update confirmed message');
      eventService.loadEvents.mockResolvedValue(originalEvents);
      eventService.replaceEvent.mockRejectedValueOnce(updateError).mockResolvedValueOnce(originalEvents[1]);
      const event = createConfirmationEvent(StatusType.SEEN, selfUser.id);
      event.data.more_message_ids.push(createUuid());

      const processedEvent = await readReceiptMiddleware.processEvent(event);

      expect(processedEvent).toBe(event);
      expect(eventService.replaceEvent).toHaveBeenCalledTimes(2);

      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [updateError]);
    });
  });
});

function createConfirmationEvent(status: StatusType, fromId = createUuid()): ConfirmationEvent {
  return {
    id: createUuid(),
    conversation: createUuid(),
    data: {
      message_id: createUuid(),
      more_message_ids: [],
      status,
    },
    from: fromId,
    time: '12-12-12',
    type: ClientEvent.CONVERSATION.CONFIRMATION,
  };
}
