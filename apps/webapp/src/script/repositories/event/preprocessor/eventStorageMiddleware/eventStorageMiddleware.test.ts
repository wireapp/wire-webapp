/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import 'core-js/full/reflect';

import {describe, expect, it, type Mocked, vi} from 'vitest';

import {CONVERSATION_EVENT} from '../../../../apiClient/event/conversationEvent';
import {ClientAction, GenericMessage} from '@wireapp/protocol-messaging';
import {CryptographyMapper} from '../../../cryptography/cryptographyMapper';
import {EventMapper} from '../../../conversation/eventMapper';
import {SystemMessageType} from '../../../../message/systemMessageType';

import {Asset as ProtobufAsset} from '@wireapp/protocol-messaging';

import {AssetTransferState} from '../../../assets/assetTransferState';
import {ConversationState} from '../../../conversation/conversationState';
import {Conversation} from '../../../entity/conversation';
import {User} from '../../../entity/user/user';
import {EventError} from '../../../../error/eventError';
import {
  createAssetAddEvent,
  createMemberLeaveEvent,
  createMessageAddEvent,
  toSavedEvent,
} from '../../../../../../test/helper/eventGenerator';
import {createUuid} from '../../../../util/uuid';

import {EventStorageMiddleware} from './eventStorageMiddleware';

import {ClientEvent} from '../../client';
import {EventService} from '../../eventService';
import {EventSource} from '../../eventSource';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createCoreTestFixture} from '../../../../util/test/createCoreTestFixture';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import type {APIClient} from '../../../../service/apiClientSingleton';

type MappedSessionResetEvent = Extract<
  NonNullable<Awaited<ReturnType<CryptographyMapper['mapGenericMessage']>>>,
  {type: typeof ClientEvent.CONVERSATION.SESSION_RESET}
>;

function requireMappedSessionResetEvent(
  mappedEvent: Awaited<ReturnType<CryptographyMapper['mapGenericMessage']>>,
): MappedSessionResetEvent {
  if (mappedEvent === undefined || mappedEvent.type !== ClientEvent.CONVERSATION.SESSION_RESET) {
    throw new Error('Expected a mapped session-reset event');
  }

  return mappedEvent;
}

function buildEventStorageMiddleware(): readonly [
  EventStorageMiddleware,
  {
    readonly eventService: Mocked<EventService>;
    readonly conversationState: Mocked<ConversationState>;
    readonly selfUser: User;
  },
] {
  const eventService = {
    saveEvent: vi.fn((event: unknown): unknown => {
      return event;
    }),
    loadEvent: vi.fn(),
    replaceEvent: vi.fn((event: unknown): unknown => {
      return event;
    }),
    deleteEvent: vi.fn(),
  } as unknown as Mocked<EventService>;
  const conversationState = {
    findConversation: vi.fn(),
  } as unknown as Mocked<ConversationState>;
  const selfUser = new User(createUuid(), '', translateForTest);

  return [
    new EventStorageMiddleware(eventService, selfUser, conversationState),
    {eventService, conversationState, selfUser},
  ] as const;
}

async function expectEventValidationFailure(processEvent: Promise<unknown>, expectedMessage: string): Promise<void> {
  let error: unknown;
  try {
    await processEvent;
  } catch (rejection: unknown) {
    error = rejection;
  }

  if (error === undefined) {
    throw new Error('Expected event processing to fail validation');
  }

  expect(error).toBeInstanceOf(EventError);
  expect(error).toMatchObject({message: expectedMessage, type: EventError.TYPE.VALIDATION_FAILED});
}

describe('EventStorageMiddleware', () => {
  const apiClientForEventMapper = {context: {domain: 'example.com'}} as unknown as APIClient;

  describe('processEvent', () => {
    it.each([
      {type: CONVERSATION_EVENT.PROTOCOL_UPDATE, data: {protocol: CONVERSATION_PROTOCOL.MIXED}},
      {type: CONVERSATION_EVENT.PROTOCOL_UPDATE, data: {protocol: CONVERSATION_PROTOCOL.MLS}},
      {type: ClientEvent.CONVERSATION.ONE2ONE_MIGRATED_TO_MLS, data: undefined},
    ] as const)('forwards $type without storing a removed migration notice', async notice => {
      const [middleware, {eventService}] = buildEventStorageMiddleware();
      const event = {
        ...notice,
        id: 'notice-id',
        conversation: 'conversation-id',
        from: 'self',
        time: new Date().toISOString(),
      };

      expect(await middleware.processEvent(event, EventSource.WEBSOCKET)).toBe(event);
      expect(eventService.saveEvent).not.toHaveBeenCalled();
      expect(eventService.loadEvent).not.toHaveBeenCalled();
    });

    it.each([
      [EventSource.WEBSOCKET, '😀 Team'],
      [EventSource.WEBSOCKET, '👩🏽‍💻 Café'],
      [EventSource.WEBSOCKET, ''],
      [EventSource.BACKEND_RESPONSE, '👩🏽‍💻 Café'],
      [EventSource.NOTIFICATION_STREAM, '👩🏽‍💻 Café'],
    ])('persists the Unicode group name from %s for %s', async (source, name) => {
      const [middleware, {eventService}] = buildEventStorageMiddleware();
      const event = {
        id: 'rename-event-id',
        type: CONVERSATION_EVENT.RENAME as const,
        conversation: 'conversation-id',
        from: 'renaming-user-id',
        time: '2026-10-05T09:00:00.000Z',
        data: {
          name: source === EventSource.WEBSOCKET ? String.fromCharCode(...new TextEncoder().encode(name)) : name,
        },
      };

      const storedEvent = await middleware.processEvent(event, source);

      expect(eventService.saveEvent).toHaveBeenCalledWith({...event, data: {name}});
      const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const message = new EventMapper(apiClientForEventMapper, translateForTest).mapJsonEvent(
        JSON.parse(JSON.stringify(storedEvent)),
        conversation,
      );
      expect(message).toMatchObject({name, system_message_type: SystemMessageType.CONVERSATION_RENAME});
    });

    it('persists an empty event ID without querying for a duplicate', async () => {
      const [middleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent({overrides: {id: ''}});

      await middleware.processEvent(event, EventSource.WEBSOCKET);

      expect(eventService.loadEvent).not.toHaveBeenCalled();
      expect(eventService.saveEvent).toHaveBeenCalledWith(event);
    });

    it('persists a decoded session reset that can be mapped again after reload', async () => {
      const [middleware, {eventService}] = buildEventStorageMiddleware();
      const incomingEvent = {
        type: CONVERSATION_EVENT.OTR_MESSAGE_ADD as const,
        conversation: 'conversation-id',
        from: 'resetting-user-id',
        time: '2026-09-18T09:00:00.000Z',
        data: {sender: 'ios-client', recipient: 'web-client', text: ''},
      };
      const decodedMessage = GenericMessage.decode(
        GenericMessage.encode(
          GenericMessage.create({messageId: 'reset-id', clientAction: ClientAction.RESET_SESSION}),
        ).finish(),
      );
      const mappedEvent = requireMappedSessionResetEvent(
        await new CryptographyMapper(createCoreTestFixture({})).mapGenericMessage(decodedMessage, incomingEvent),
      );
      const storedEvent = await middleware.processEvent(mappedEvent, EventSource.WEBSOCKET);

      expect(eventService.saveEvent).toHaveBeenCalledWith(mappedEvent);
      const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const message = new EventMapper(apiClientForEventMapper, translateForTest).mapJsonEvent(
        JSON.parse(JSON.stringify(storedEvent)),
        conversation,
      );
      expect(message).toMatchObject({
        id: 'reset-id',
        from: 'resetting-user-id',
        system_message_type: SystemMessageType.SESSION_RESET,
      });
    });

    it('does not store a second session-reset message on duplicate delivery', async () => {
      const [middleware, {eventService}] = buildEventStorageMiddleware();
      const event = {
        type: ClientEvent.CONVERSATION.SESSION_RESET,
        id: 'reset-id',
        conversation: 'conversation-id',
        from: 'resetting-user-id',
        time: '2026-09-18T09:00:00.000Z',
      } as const;
      const savedEvent = {...event, primary_key: 'stored-reset', category: 0};
      eventService.loadEvent.mockResolvedValue(savedEvent);

      await expect(middleware.processEvent(event, EventSource.WEBSOCKET)).resolves.toEqual(savedEvent);

      expect(eventService.saveEvent).not.toHaveBeenCalled();
    });

    it('does not persist MLS group resets as timeline messages', async () => {
      const [middleware, {eventService}] = buildEventStorageMiddleware();
      const event = {
        type: CONVERSATION_EVENT.MLS_RESET as const,
        conversation: 'conversation-id',
        from: 'resetting-user-id',
        time: '2026-09-18T09:00:00.000Z',
        data: {group_id: 'old-group', new_group_id: 'new-group'},
      };

      await middleware.processEvent(event, EventSource.WEBSOCKET);

      expect(eventService.saveEvent).not.toHaveBeenCalled();
    });

    it('ignores unhandled event', async () => {
      const event = {type: 'other'} as any;
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();

      await eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET);
      expect(eventService.saveEvent).not.toHaveBeenCalledWith(event);
    });

    it('saves an event with a new ID', async () => {
      const event = createMessageAddEvent();
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();

      await eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET);
      expect(eventService.saveEvent).toHaveBeenCalledWith(event);
    });

    it('fails for an event with an ID previously used by another user', async () => {
      const event = createMessageAddEvent();
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const eventWithSameId = {...event, from: createUuid()};
      eventService.loadEvent.mockResolvedValue({primary_key: '', category: 1, ...eventWithSameId});

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET),
        'Event validation failed: ID previously used by another user',
      );
    });

    it('fails for a member leave event when users are not part of the conversation', async () => {
      const [eventStorageMiddleware, {conversationState}] = buildEventStorageMiddleware();
      const conversationId = createUuid();
      const userIds = [createUuid(), createUuid(), createUuid(), createUuid()];
      const conversation = new Conversation(conversationId, '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      conversationState.findConversation.mockImplementation(() => {
        return conversation;
      });

      const event = createMemberLeaveEvent(conversationId, userIds);

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET),
        'Event validation failed: User is not part of the conversation',
      );
    });

    it('fails for a member leave event when users are part of the conversation but are deleted already', async () => {
      const [eventStorageMiddleware, {conversationState}] = buildEventStorageMiddleware();
      const conversationId = createUuid();
      const userIds = [createUuid(), createUuid(), createUuid()];
      const user1 = new User(userIds[0], '', translateForTest);
      const user2 = new User(userIds[1], '', translateForTest);
      const user3 = new User(userIds[2], '', translateForTest);
      user1.isDeleted = true;
      user2.isDeleted = true;
      user3.isDeleted = true;
      const conversation = new Conversation(conversationId, '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      conversation.participating_user_ets([user1, user2, user3]);

      conversationState.findConversation.mockImplementation(() => {
        return conversation;
      });

      const event = createMemberLeaveEvent(conversationId, userIds);

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET),
        'Event validation failed: User is not part of the conversation',
      );
    });

    it('does not return an error for a member leave event when users are part of the conversation', async () => {
      const [eventStorageMiddleware, {conversationState}] = buildEventStorageMiddleware();
      const conversationId = createUuid();
      const userIds = [createUuid(), createUuid(), createUuid()];
      const user1 = new User(userIds[0], '', translateForTest);
      const user2 = new User(userIds[1], '', translateForTest);
      const user3 = new User(userIds[2], '', translateForTest);
      const conversation = new Conversation(conversationId, '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      conversation.participating_user_ets([user1, user2, user3]);

      conversationState.findConversation.mockImplementation(() => {
        return conversation;
      });

      const event = createMemberLeaveEvent(conversationId, userIds);

      await expect(eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET)).resolves.toEqual(event);
    });

    it('fails for a non-"text message" with an ID previously used by the same user', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();
      eventService.loadEvent.mockResolvedValue(toSavedEvent({...event, type: ClientEvent.CALL.E_CALL} as any));

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET),
        'Event validation failed: ID already used for a different type of message',
      );
    });

    it('fails for a plain text message with an ID previously used by the same user', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();
      eventService.loadEvent.mockResolvedValue(toSavedEvent(event));

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET),
        'Event validation failed: ID already used for a successfully sent message',
      );
    });

    it('fails for a text message with link preview with an ID previously used by the same user for a text message with link preview', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();
      const storedEvent = {...event, data: {...event.data, previews: ['1']}};
      eventService.loadEvent.mockResolvedValue(toSavedEvent(storedEvent));

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET),
        'Event validation failed: ID already used for a successfully sent message',
      );
    });

    it('ignores a text message with link preview with an ID previously used by the same user for a text message different content', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();
      const storedEvent = {...event, data: {...event.data, previews: [] as any[]}};
      eventService.loadEvent.mockResolvedValue(toSavedEvent(storedEvent));

      const newEvent = {...event, data: {...event.data, content: 'different content', previews: ['1']}};

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(newEvent, EventSource.WEBSOCKET),
        'Event validation failed: Link preview with different text content',
      );
    });

    it('saves a text message with link preview with an ID previously used by the same user for a plain text message', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();
      const storedEvent = JSON.parse(JSON.stringify(event));
      eventService.loadEvent.mockResolvedValue(storedEvent);
      eventService.replaceEvent.mockResolvedValue(storedEvent);

      const initial_time = event.time;
      const changed_time = new Date(new Date(event.time).getTime() + 60 * 1000).toISOString();
      event.data.previews?.push('1');
      event.time = changed_time;

      const savedEvent = (await eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET)) as any;
      expect(savedEvent.time).toEqual(initial_time);
      expect(savedEvent.time).not.toEqual(changed_time);
      expect(eventService.replaceEvent).toHaveBeenCalled();
    });

    it('saves a link preview even if the original message is not found', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent({dataOverrides: {previews: ['1']}});

      await eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET);
      expect(eventService.replaceEvent).not.toHaveBeenCalled();
      expect(eventService.saveEvent).toHaveBeenCalled();
    });

    it('ignores edit message with missing associated original message', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const linkPreviewEvent = createMessageAddEvent();
      eventService.loadEvent.mockResolvedValue(undefined);

      linkPreviewEvent.data.replacing_message_id = 'missing';

      await expectEventValidationFailure(
        eventStorageMiddleware.processEvent(linkPreviewEvent, EventSource.WEBSOCKET),
        'Event validation failed: Edit event without original event',
      );
    });

    it('updates edited messages when link preview arrives', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const replacingId = 'old-replaced-message-id';
      const linkPreviewEvent = createMessageAddEvent();
      const storedEvent = JSON.parse(
        JSON.stringify({
          ...linkPreviewEvent,
          data: {...linkPreviewEvent.data, replacing_message_id: replacingId},
          edited_time: new Date().toISOString(),
        }),
      );
      eventService.loadEvent.mockResolvedValue(storedEvent);

      linkPreviewEvent.data.replacing_message_id = replacingId;
      linkPreviewEvent.data.previews = ['preview'];

      const updatedEvent = (await eventStorageMiddleware.processEvent(linkPreviewEvent, EventSource.WEBSOCKET)) as any;
      expect(updatedEvent.edited_time).not.toBeUndefined();
      expect(eventService.replaceEvent).toHaveBeenCalled();
      expect(eventService.saveEvent).not.toHaveBeenCalled();
      expect(updatedEvent.data.previews[0]).toEqual('preview');
    });

    it('updates edited messages', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();
      const originalEvent = JSON.parse(JSON.stringify(event));
      originalEvent.reactions = ['user-id'];
      eventService.loadEvent.mockResolvedValue(originalEvent);

      const initial_time = event.time;
      const changed_time = new Date(new Date(event.time).getTime() + 60 * 1000).toISOString();
      originalEvent.primary_key = 12;
      event.id = createUuid();
      event.data.content = 'new content';
      event.data.replacing_message_id = originalEvent.id;
      event.time = changed_time;

      const updatedEvent = (await eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET)) as any;
      expect(updatedEvent.time).toEqual(initial_time);
      expect(updatedEvent.time).not.toEqual(changed_time);
      expect(updatedEvent.edited_time).toEqual(changed_time);
      expect(updatedEvent.data.content).toEqual('new content');
      expect(updatedEvent.primary_key).toEqual(originalEvent.primary_key);
      expect(Object.keys(updatedEvent.reactions).length).toEqual(0);
      expect(eventService.replaceEvent).toHaveBeenCalled();
    });

    it('updates link preview when edited', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createMessageAddEvent();

      const replacingId = 'replaced-message-id';
      const storedEvent = {
        ...event,
        data: {...event.data, previews: ['preview']},
      };
      const editEvent = {...event};
      eventService.loadEvent.mockResolvedValue(toSavedEvent(storedEvent));

      editEvent.data.replacing_message_id = replacingId;

      const updatedEvent = (await eventStorageMiddleware.processEvent(editEvent, EventSource.WEBSOCKET)) as any;
      expect(eventService.replaceEvent).toHaveBeenCalled();
      expect(eventService.saveEvent).not.toHaveBeenCalled();
      expect(updatedEvent.data.previews.length).toEqual(0);
    });

    it('saves a conversation.asset-add event', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const event = createAssetAddEvent();

      const updatedEvent = await eventStorageMiddleware.processEvent(event, EventSource.WEBSOCKET);
      expect(updatedEvent.type).toEqual(ClientEvent.CONVERSATION.ASSET_ADD);
      expect(eventService.saveEvent).toHaveBeenCalled();
    });

    it('deletes cancelled conversation.asset-add event', async () => {
      const [eventStorageMiddleware, {eventService, selfUser}] = buildEventStorageMiddleware();
      const fromIds = [
        // cancel from an other user
        createUuid(),
        // cancel from the self user
        selfUser.id,
      ];

      for (const fromId of fromIds) {
        const assetAddEvent = createAssetAddEvent({from: fromId});
        const assetCancelEvent = {
          ...assetAddEvent,
          data: {
            ...assetAddEvent.data,
            reason: ProtobufAsset.NotUploaded.CANCELLED,
            status: AssetTransferState.UPLOAD_FAILED,
          },
          time: '2017-09-06T09:43:36.528Z',
        };

        eventService.loadEvent.mockResolvedValue(toSavedEvent(assetAddEvent));
        eventService.deleteEvent.mockResolvedValue(1);

        const savedEvent = await eventStorageMiddleware.processEvent(assetCancelEvent, EventSource.WEBSOCKET);
        expect(savedEvent.type).toEqual(ClientEvent.CONVERSATION.ASSET_ADD);
        expect(eventService.deleteEvent).toHaveBeenCalled();
      }
    });

    it('deletes other user failed upload for conversation.asset-add event', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const assetAddEvent = createAssetAddEvent();
      const assetUploadFailedEvent = {
        ...assetAddEvent,
        data: {
          ...assetAddEvent.data,
          reason: ProtobufAsset.NotUploaded.FAILED,
          status: AssetTransferState.UPLOAD_FAILED,
        },
        time: '2017-09-06T09:43:36.528Z',
      };

      eventService.loadEvent.mockResolvedValue(toSavedEvent(assetAddEvent));
      eventService.deleteEvent.mockResolvedValue(1);

      const savedEvent = await eventStorageMiddleware.processEvent(assetUploadFailedEvent, EventSource.WEBSOCKET);
      expect(savedEvent.type).toEqual(ClientEvent.CONVERSATION.ASSET_ADD);
      expect(eventService.deleteEvent).toHaveBeenCalled();
    });

    it('updates self failed upload for conversation.asset-add event', async () => {
      const [eventStorageMiddleware, {eventService, selfUser}] = buildEventStorageMiddleware();

      const assetAddEvent = createAssetAddEvent({from: selfUser.id});
      const assetUploadFailedEvent = {
        ...assetAddEvent,
        data: {
          ...assetAddEvent.data,
          reason: ProtobufAsset.NotUploaded.FAILED,
          status: AssetTransferState.UPLOAD_FAILED,
        },
        time: '2017-09-06T09:43:36.528Z',
      } as any;

      eventService.loadEvent.mockResolvedValue(toSavedEvent(assetAddEvent));

      const savedEvent = await eventStorageMiddleware.processEvent(assetUploadFailedEvent, EventSource.WEBSOCKET);
      expect(savedEvent.type).toEqual(ClientEvent.CONVERSATION.ASSET_ADD);
      expect(eventService.replaceEvent).toHaveBeenCalled();
    });

    it('handles conversation.asset-add state update event', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const initialAssetEvent = createAssetAddEvent({type: ClientEvent.CONVERSATION.ASSET_ADD});

      const updateStatusEvent = {
        ...initialAssetEvent,
        data: {...initialAssetEvent.data, status: AssetTransferState.UPLOADED},
        time: '2017-09-06T09:43:36.528Z',
      };

      eventService.loadEvent.mockResolvedValue(toSavedEvent(initialAssetEvent));

      const updatedEvent = (await eventStorageMiddleware.processEvent(updateStatusEvent, EventSource.WEBSOCKET)) as any;
      expect(updatedEvent.type).toEqual(ClientEvent.CONVERSATION.ASSET_ADD);
      expect(updatedEvent.data.status).toEqual(updateStatusEvent.data.status);
      expect(eventService.replaceEvent).toHaveBeenCalled();
    });

    it('updates video when preview is received', async () => {
      const [eventStorageMiddleware, {eventService}] = buildEventStorageMiddleware();
      const initialAssetEvent = createAssetAddEvent();

      const AssetPreviewEvent = {
        ...initialAssetEvent,
        data: {...initialAssetEvent.data, status: AssetTransferState.UPLOADED},
        time: '2017-09-06T09:43:36.528Z',
      };

      eventService.loadEvent.mockResolvedValue(toSavedEvent(initialAssetEvent));

      const updatedEvent = await eventStorageMiddleware.processEvent(AssetPreviewEvent, EventSource.WEBSOCKET);
      expect(updatedEvent.type).toEqual(ClientEvent.CONVERSATION.ASSET_ADD);
      expect(eventService.replaceEvent).toHaveBeenCalled();
    });
  });
});
