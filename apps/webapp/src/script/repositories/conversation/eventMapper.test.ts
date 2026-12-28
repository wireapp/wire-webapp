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

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {assertNotNullOrUndefined} from '@sindresorhus/is';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {ClientEvent, CONVERSATION} from '../event/client';

import {Article, LinkPreview, Mention} from '@wireapp/protocol-messaging';

import {createMessageAddEvent} from '../../../../test/helper/eventGenerator';

import {AssetType} from '../assets/assetType';
import {EventBuilder} from './eventBuilder/eventBuilder';
import {Conversation} from '../entity/conversation';
import {ContentMessage} from '../entity/message/contentMessage';
import {VerificationMessage} from '../entity/message/verificationMessage';
import {MediumImage} from '../entity/message/mediumImage';
import {User} from '../entity/user/user';
import {MentionEntity} from '../../message/mentionEntity';
import {StatusType} from '../../message/statusType';
import {translate} from '../../util/localizerUtil/translate';
import {arrayToBase64, sortGroupsByLastEvent} from '../../util/util';
import {createUuid} from '../../util/uuid';

import {SystemMessage} from '../entity/message/systemMessage';
import {eventShouldBeStored} from '../event/eventTypeHandling';
import {SystemMessageType} from '../../message/systemMessageType';
import {VerificationMessageType} from '../../message/verificationMessageType';

import {EventMapper} from './eventMapper';
import {ConversationMapper, type ConversationDatabaseData} from './conversationMapper';
import {translateForTest} from '../../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {CONVERSATION_EVENT} from '../../apiClient/event/conversationEvent';
import type {APIClient} from '../../service/apiClientSingleton';

describe('Event Mapper', () => {
  let conversation: Conversation;
  const apiClient = {context: {domain: 'example.com'}} as unknown as APIClient;
  const eventMapper = new EventMapper(apiClient, translate);

  beforeEach(() => {
    conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  });

  describe('mapJsonEvent', () => {
    describe('verification messages', () => {
      const selfId = {id: 'self-user', domain: 'example.com'};
      const otherId = {id: 'other-user', domain: 'example.com'};

      it.each([
        {name: 'modern user IDs', data: {userIds: [selfId]}, expectedIds: [selfId], isSelf: true},
        {name: 'legacy user IDs', data: {user_ids: [otherId]}, expectedIds: [otherId], isSelf: false},
        {
          name: 'empty modern IDs take precedence over legacy IDs',
          data: {userIds: [], user_ids: [selfId]},
          expectedIds: [],
          isSelf: false,
        },
        {name: 'absent user IDs', data: {}, expectedIds: [], isSelf: false},
      ])('preserves self-client detection with $name', ({data, expectedIds, isSelf}) => {
        const event = {
          id: createUuid(),
          conversation: conversation.id,
          qualified_conversation: conversation.qualifiedId,
          from: selfId.id,
          time: new Date().toISOString(),
          type: ClientEvent.CONVERSATION.VERIFICATION,
          data: {type: VerificationMessageType.VERIFIED, ...data},
        } as const;
        const message = eventMapper.mapJsonEvent(event, conversation) as VerificationMessage;
        message.user(new User(selfId.id, selfId.domain, translateForTest));

        expect(message.userIds()).toEqual(expectedIds);
        expect(message.isSelfClient()).toBe(isSelf);
      });
    });

    it.each([
      {type: CONVERSATION_EVENT.PROTOCOL_UPDATE, data: {protocol: CONVERSATION_PROTOCOL.MIXED}},
      {type: CONVERSATION_EVENT.PROTOCOL_UPDATE, data: {protocol: CONVERSATION_PROTOCOL.MLS}},
      {type: CONVERSATION.ONE2ONE_MIGRATED_TO_MLS, id: 'notice-id', data: undefined},
    ] as const)('does not map removed migration notice $type $data', event => {
      expect(
        eventMapper.mapJsonEvent(
          {
            ...event,
            conversation: conversation.id,
            from: 'self',
            time: new Date().toISOString(),
          },
          conversation,
        ),
      ).toBeUndefined();
    });

    describe.each([false, true])('migration notices with archived=%s', archived => {
      it.each([
        {name: 'joining after migration', type: CONVERSATION.JOINED_AFTER_MLS_MIGRATION},
        {name: 'migration during a call', type: CONVERSATION.MLS_MIGRATION_ONGOING_CALL},
      ] as const)('preserves chat order for $name, including after reload', migrationEvent => {
        const previousActivity = Date.parse('2026-11-01T10:00:00.000Z');
        const migrationTime = previousActivity + 2000;
        const otherConversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MLS, translateForTest);
        otherConversation.last_event_timestamp(previousActivity + 1000);
        conversation.last_event_timestamp(previousActivity);
        conversation.last_read_timestamp(previousActivity);
        conversation.last_server_timestamp(migrationTime);
        conversation.archivedState(archived);

        const event = {
          ...migrationEvent,
          id: createUuid(),
          conversation: conversation.id,
          qualified_conversation: conversation.qualifiedId,
          from: createUuid(),
          time: new Date(migrationTime).toISOString(),
        };
        const message = eventMapper.mapJsonEvent(event, conversation);
        assertNotNullOrUndefined(message);

        conversation.addMessage(message);

        expect(message.visible()).toBe(true);
        expect(conversation.messages()).toContain(message);
        expect(conversation.last_event_timestamp()).toBe(previousActivity);
        expect([conversation, otherConversation].sort(sortGroupsByLastEvent)).toEqual([
          otherConversation,
          conversation,
        ]);

        const [reloadedConversation] = ConversationMapper.mapConversations(
          [conversation.serialize() as ConversationDatabaseData],
          1,
          translateForTest,
        );
        const reloadedMessage = eventMapper.mapJsonEvent(event, reloadedConversation);
        assertNotNullOrUndefined(reloadedMessage);
        reloadedConversation.addMessage(reloadedMessage);

        expect(reloadedConversation.messages()).toContain(reloadedMessage);
        expect(reloadedMessage.visible()).toBe(true);
        expect(reloadedConversation.last_event_timestamp()).toBe(previousActivity);
        expect(reloadedConversation.last_read_timestamp()).toBe(previousActivity);
        expect(reloadedConversation.archivedState()).toBe(archived);
        expect([reloadedConversation, otherConversation].sort(sortGroupsByLastEvent)).toEqual([
          otherConversation,
          reloadedConversation,
        ]);

        const userMessageTime = migrationTime + 1000;
        const userMessage = eventMapper.mapJsonEvent(
          createMessageAddEvent({
            text: 'A new message after migration',
            overrides: {
              conversation: conversation.id,
              qualified_conversation: conversation.qualifiedId,
              time: new Date(userMessageTime).toISOString(),
            },
          }),
          reloadedConversation,
        );
        assertNotNullOrUndefined(userMessage);
        reloadedConversation.last_server_timestamp(userMessageTime);
        reloadedConversation.addMessage(userMessage);

        expect(reloadedConversation.last_event_timestamp()).toBe(userMessageTime);
        expect([reloadedConversation, otherConversation].sort(sortGroupsByLastEvent)).toEqual([
          reloadedConversation,
          otherConversation,
        ]);
      });
    });

    it.each([
      {editedTime: undefined, expectedTimestamp: null},
      {editedTime: '', expectedTimestamp: NaN},
      {editedTime: '1970-01-01T00:00:00.000Z', expectedTimestamp: 0},
    ])('preserves optional edited timestamp $editedTime', options => {
      const {editedTime, expectedTimestamp} = options;
      const event = createMessageAddEvent({
        overrides: {edited_time: editedTime, time: '2026-09-30T10:00:00.000Z'},
      });

      const actualMessage = eventMapper.mapJsonEvent(event, conversation) as ContentMessage;

      expect(actualMessage.edited_timestamp()).toBe(expectedTimestamp);
    });

    it('maps a stored Proteus session reset event to a system message with its sender', () => {
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(1_700_000_000_000) * 1_000n});
      const event = {
        id: 'reset-event-id',
        type: CONVERSATION.SESSION_RESET as const,
        conversation: conversation.id,
        qualified_conversation: conversation.qualifiedId,
        from: 'resetting-user-id',
        time: clock.currentDate.toISOString(),
      };
      const mapper = new EventMapper(apiClient, translateForTest);

      const message = mapper.mapJsonEvent(event, conversation) as SystemMessage;

      expect(eventShouldBeStored(event)).toBe(true);
      expect(message.isSystem()).toBe(true);
      expect(message.system_message_type).toBe(SystemMessageType.SESSION_RESET);
      expect(message.caption).toBe('sessionReset');
      expect(message.from).toBe(event.from);
      expect(message.id).toBe(event.id);
      expect(message.type).toBe(ClientEvent.CONVERSATION.SESSION_RESET);
      expect(message.timestamp()).toBe(clock.currentUnixEpochMilliseconds);
    });

    it('maps text messages without link previews', () => {
      const event = createMessageAddEvent();

      const message = eventMapper.mapJsonEvent(event, conversation) as any;
      expect(message.getFirstAsset().text).toBe(event.data.content);
      expect(message).toBeDefined();
    });

    it('maps text messages with deprecated link preview format', () => {
      const article = new Article({
        permanentUrl: 'test.com',
        summary: 'Test description',
        title: 'Test title',
      });
      const link_preview = new LinkPreview({
        article,
        url: 'test.com',
        urlOffset: 0,
      });

      const base64LinkPreview = arrayToBase64(LinkPreview.encode(link_preview).finish());

      const event = createMessageAddEvent({
        dataOverrides: {
          content: 'test.com',
          previews: [base64LinkPreview],
        },
      });

      const messageEntity = eventMapper.mapJsonEvent(event, conversation) as any;

      expect(messageEntity.getFirstAsset().text).toBe(event.data.content);
      expect(messageEntity.getFirstAsset().previews().length).toBe(1);
      expect(messageEntity.getFirstAsset().previews()[0].url).toBe('test.com');
      expect(messageEntity).toBeDefined();
    });

    it('maps text messages with link preview', () => {
      const link_preview = new LinkPreview({
        article: null,
        permanentUrl: 'test.com/perm',
        summary: 'Test description',
        title: 'Test title',
        url: 'test.com',
        urlOffset: 0,
      });

      const base64Preview = arrayToBase64(LinkPreview.encode(link_preview).finish());

      const event = createMessageAddEvent({
        dataOverrides: {
          content: 'test.com',
          previews: [base64Preview],
        },
      });

      const messageEntity = eventMapper.mapJsonEvent(event, conversation) as any;

      expect(messageEntity.getFirstAsset().text).toBe(event.data.content);
      expect(messageEntity.getFirstAsset().previews().length).toBe(1);
      expect(messageEntity.getFirstAsset().previews()[0].url).toBe(link_preview.url);
      expect(messageEntity).toBeDefined();
    });

    it('maps image asset', () => {
      const otrKey = new Uint8Array([1, 2, 3]);
      const sha256 = new Uint8Array([4, 5, 6]);
      const event = {
        category: 128,
        conversation: '6db80f23-fbdf-416f-a123-d279aebff011',
        data: {
          content_length: 47527,
          content_type: 'image/jpeg',
          id: '72554b6b-edc3-4dde-a177-5552df09df43',
          info: {height: 905, nonce: '72554b6b-edc3-4dde-a177-5552df09df43', tag: 'medium', width: 1448},
          key: '3-2-dc080e34-72d8-478e-a1bf-fdda44b47872',
          otr_key: otrKey,
          sha256: sha256,
          token: 'aV0TGxF3ugpawm3wAYPmew==',
          domain: 'test.domain.com',
        },
        from: '9b47476f-974d-481c-af64-13f82ed98a5f',
        id: '72554b6b-edc3-4dde-a177-5552df09df43',
        primary_key: 94,
        status: 1,
        time: '2017-05-18T10:32:22.639Z',
        type: 'conversation.asset-add',
      } as any;

      const messageEntity = eventMapper.mapJsonEvent(event, conversation) as any;
      expect(messageEntity.getFirstAsset().width).toBe(`${event.data.info.width}px`);
      expect(messageEntity.getFirstAsset().height).toBe(`${event.data.info.height}px`);
      expect(messageEntity.getFirstAsset().file_size).toBe(event.data.content_length);
      expect(messageEntity.getFirstAsset().file_type).toBe(event.data.content_type);
      expect(messageEntity.getFirstAsset().type).toBe(AssetType.IMAGE);
      expect(messageEntity.getFirstAsset().resource().otrKey).toBe(otrKey);
      expect(messageEntity.getFirstAsset().resource().sha256).toBe(sha256);
      expect(messageEntity).toBeDefined();
    });

    it('uses the APIClient context domain when the image event omits its asset domain', () => {
      const event = {
        category: 128,
        conversation: conversation.id,
        data: {
          content_length: 1,
          content_type: 'image/jpeg',
          id: 'asset-id',
          info: {height: 1, width: 1},
          key: 'asset-key',
          otr_key: new Uint8Array([1]),
          sha256: new Uint8Array([2]),
          token: 'asset-token',
        },
        from: 'sender-id',
        id: 'asset-id',
        primary_key: 1,
        status: 1,
        time: '2017-05-18T10:32:22.639Z',
        type: 'conversation.asset-add',
      } as any;

      const messageEntity = eventMapper.mapJsonEvent(event, conversation) as ContentMessage;
      const imageAsset = messageEntity.getFirstAsset();
      expect(imageAsset).toBeInstanceOf(MediumImage);

      if (imageAsset instanceof MediumImage) {
        expect(imageAsset.resource().urlData.assetDomain).toBe('example.com');
      }
    });

    it('copies the failed reason and the written time onto the entity', () => {
      const event = {
        ...createMessageAddEvent(),
        status: StatusType.FAILED,
        failed_reason: 'declined',
        written_time: '2017-05-18T10:32:20.000Z',
      } as any;

      const messageEntity = eventMapper.mapJsonEvent(event, conversation) as any;

      expect(messageEntity.failed_reason()).toBe('declined');
      expect(messageEntity.written_time()).toBe('2017-05-18T10:32:20.000Z');
    });

    it('leaves the failed reason and the written time empty when the record has none', () => {
      const messageEntity = eventMapper.mapJsonEvent(createMessageAddEvent() as any, conversation) as any;

      expect(messageEntity.failed_reason()).toBeUndefined();
      expect(messageEntity.written_time()).toBeUndefined();
    });

    it('skips messages which cannot be mapped', () => {
      const good_message = createMessageAddEvent({
        dataOverrides: {
          content: 'Message with timestamp',
          previews: [],
        },
      }) as any;
      const bad_message = createMessageAddEvent({
        overrides: {
          time: undefined,
        },
      });

      const messageEntities = eventMapper.mapJsonEvents([good_message, bad_message], conversation);
      expect(messageEntities.length).toBe(1);
    }) as any;

    it('filters mentions that are out of range', () => {
      const mandy = '@Mandy';
      const randy = '@Randy';
      const text = `Hi ${mandy} and ${randy}.`;

      const validMention = new MentionEntity(text.indexOf('@'), mandy.length, createUuid());
      const outOfRangeMention = new MentionEntity(text.length, randy.length, createUuid());

      const conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      const mentionArrays = [
        arrayToBase64(Mention.encode(validMention.toProto()).finish()),
        arrayToBase64(Mention.encode(outOfRangeMention.toProto()).finish()),
      ];

      const event = createMessageAddEvent({
        dataOverrides: {
          content: text,
          mentions: mentionArrays,
          previews: [],
        },
      });

      const messageEntity = eventMapper.mapJsonEvent(event, conversationEntity) as any;
      const mentions = messageEntity.getFirstAsset().mentions();

      expect(mentions.length).toBe(1);
    });

    it('maps a mention of everyone', () => {
      const text = 'Hey @all, lunch?';
      const conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const everyoneMention = Mention.create({everyone: true, length: 4, start: text.indexOf('@')});

      const event = createMessageAddEvent({
        dataOverrides: {
          content: text,
          mentions: [arrayToBase64(Mention.encode(everyoneMention).finish())],
          previews: [],
        },
      });

      const messageEntity = eventMapper.mapJsonEvent(event, conversationEntity) as any;
      const [mention] = messageEntity.getFirstAsset().mentions();

      expect(messageEntity.getFirstAsset().mentions()).toHaveLength(1);
      expect(mention.isEveryone).toBe(true);
      expect(mention.startIndex).toBe(4);
      expect(mention.length).toBe(4);
    });

    it('drops a mention of everyone that also has a user target, and keeps the text', () => {
      const text = 'Hey @all, lunch?';
      const conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const invalidMentions = [
        Mention.create({everyone: true, length: 4, start: 4, userId: createUuid()}),
        Mention.create({everyone: true, length: 4, start: 4, qualifiedUserId: {domain: 'wire.com', id: createUuid()}}),
      ];

      const event = createMessageAddEvent({
        dataOverrides: {
          content: text,
          mentions: invalidMentions.map(mention => {
            return arrayToBase64(Mention.encode(mention).finish());
          }),
          previews: [],
        },
      });

      const messageEntity = eventMapper.mapJsonEvent(event, conversationEntity) as any;

      expect(messageEntity.getFirstAsset().text).toBe(text);
      expect(messageEntity.getFirstAsset().mentions()).toHaveLength(0);
    });

    it('filters mentions that are overlapping', () => {
      const mandy = '@Mandy';
      const randy = '@Randy';
      const sandy = '@Sandy';
      const text = `Hi ${mandy}, ${randy} and ${sandy}.`;

      const mandyStart = text.indexOf(mandy);
      const sandyStart = text.indexOf(sandy);
      const validMention1 = new MentionEntity(mandyStart, mandy.length, createUuid());
      const validMention2 = new MentionEntity(sandyStart, sandy.length, createUuid());

      const overlappingStart = mandyStart + mandy.length - 1;
      const overlappingMention = new MentionEntity(overlappingStart, randy.length, createUuid());

      const conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      const mentionArrays = [
        arrayToBase64(Mention.encode(validMention1.toProto()).finish()),
        arrayToBase64(Mention.encode(overlappingMention.toProto()).finish()),
        arrayToBase64(Mention.encode(validMention2.toProto()).finish()),
      ];

      const event = createMessageAddEvent({
        dataOverrides: {
          content: text,
          mentions: mentionArrays,
          previews: [],
        },
      });

      const messageEntity = eventMapper.mapJsonEvent(event, conversationEntity) as any;
      const mentions = messageEntity.getFirstAsset().mentions();

      expect(mentions.length).toBe(2);
    });

    it('uses the injected translate function for team member leave fallback names', () => {
      const translate = vi.fn((translationKey: string) => {
        return `translated:${translationKey}`;
      });
      const teamMember = new User(createUuid(), '', translateForTest);
      const mapperWithTranslate = new EventMapper(apiClient, translate);
      const event = EventBuilder.buildTeamMemberLeave(conversation, teamMember, Date.now());
      event.data.name = '';

      const messageEntity = mapperWithTranslate.mapJsonEvent(event, conversation) as any;

      expect(messageEntity.name()).toBe('translated:conversationSomeone');
      expect(translate).toHaveBeenCalledWith('conversationSomeone');
    });
  });

  describe('_mapEventUnableToDecrypt', () => {
    it('maps a message from a decrypt error event', () => {
      const event = {
        category: 0,
        conversation: 'fb1c051a-3ce3-46c5-bbc2-0153b6076af0',
        error:
          "We received a message with session tag 'a8859a310a0c374a3da67e3a0f871145', but we don'translate have a session for this tag. (c0a70d96aaeb87b6)",
        error_code: '205 (c0a70d96aaeb87b6)',
        from: '2bde49aa-bdb5-458f-98cf-7d3552b10916',
        id: 'cb4972e0-9586-42a2-90cc-1798ec0cb648',
        primary_key: 9,
        time: '2017-04-03T12:58:04.301Z',
        type: 'conversation.unable-to-decrypt',
      } as any;

      const message_et = eventMapper['_mapEventUnableToDecrypt'](event);

      expect(message_et.code).toBe(205);
      expect(message_et.clientId).toBe('c0a70d96aaeb87b6');
    });
  });
});
