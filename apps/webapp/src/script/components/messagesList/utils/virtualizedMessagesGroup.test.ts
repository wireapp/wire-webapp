/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {isNumber, isUndefined} from '@sindresorhus/is';
import {maybe as Maybe} from 'true-myth';
import {TimeInMillis} from '../../../commons/util/timeUtil';

import {EventMapper} from '../../../repositories/conversation/eventMapper';
import {Conversation} from '../../../repositories/entity/conversation';
import {Message} from '../../../repositories/entity/message/message';
import {createGroupCreationEvent, createMessageAddEvent} from '../../../../../test/helper/eventGenerator';
import {translate} from '../../../util/localizerUtil/translate';
import {getRandomNumber} from '../../../util/numberUtil';
import {createUuid} from '../../../util/uuid';

import {
  getVirtualizedMessagesGroupItemKey,
  GroupedMessage,
  groupMessagesBySenderAndTime,
  isMarker,
} from './virtualizedMessagesGroup';
import {translateForTest} from '../../../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import type {APIClient} from '../../../service/apiClientSingleton';
import {describe, expect, it} from 'vitest';

describe('MessagesGroup', () => {
  const apiClientForEventMapper = {context: {domain: 'example.com'}} as unknown as APIClient;
  const eventMapper = new EventMapper(apiClientForEventMapper, translate);
  const conversation = new Conversation(createUuid(), 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

  it('should group messages by sender', () => {
    const sender = 'user1';
    const sizeGroup = getRandomNumber(1, 10);
    const nbOtherMessages = getRandomNumber(1, 10);

    // those are messages from different senders. They should not be grouped
    const otherSenderMessages = [...Array(nbOtherMessages)].map(() => {
      return createMessageAddEvent();
    });

    const baseTimestamp = Date.now();
    const sameSenderMessages = Array.from({length: sizeGroup}, (_, i) => {
      return createMessageAddEvent({
        overrides: {from: sender, time: new Date(baseTimestamp + i * 1000).toISOString()},
      });
    });

    const allMessages = [...otherSenderMessages, ...sameSenderMessages].map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });

    const groupedMessages = groupMessagesBySenderAndTime({messages: allMessages, lastReadTimestamp: Infinity});

    const sameSenderGrouped = groupedMessages.filter(m => {
      return m.messageType === 'message' && m.sender === sender;
    });

    // We expect the number of groups to be the number of different senders + the group that contains all the message from user1
    expect(sameSenderGrouped.length).toBe(sizeGroup);

    // We expect the last group to have all the messages from the same sender
    // const lastGroup: any = groupedMessages[groupedMessages.length - 1];
    expect((sameSenderGrouped[0] as GroupedMessage).shouldGroup).toBe(false);
    for (let i = 1; i < sameSenderGrouped.length; i++) {
      expect((sameSenderGrouped[i] as GroupedMessage).shouldGroup).toBe(true);
    }
  });

  it('does not group together system messages and content messages', () => {
    const sender = createUuid();
    const groupCreationMessage = createGroupCreationEvent({from: sender});
    const contentMessage = createMessageAddEvent({overrides: {from: sender}});

    const allMessages = [groupCreationMessage, contentMessage].map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });

    const groupedMessages = groupMessagesBySenderAndTime({messages: allMessages, lastReadTimestamp: Infinity});
    expect(groupedMessages).toHaveLength(2);
  });

  it('adds markers for unread messages', () => {
    const nbReadMessages = getRandomNumber(1, 10);
    const nbUnreadMessages = getRandomNumber(1, 10);
    const lastReadTimestamp = 10;

    const readMessages = [...Array(nbReadMessages)].map((_, index) => {
      return createMessageAddEvent({overrides: {time: new Date(index).toISOString()}});
    });
    const unreadMessages = [...Array(nbUnreadMessages)].map((_, index) => {
      return createMessageAddEvent({overrides: {time: new Date(lastReadTimestamp + 1 + index).toISOString()}});
    });

    const allMessages = [...readMessages, ...unreadMessages].map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });

    const groupedMessages = groupMessagesBySenderAndTime({messages: allMessages, lastReadTimestamp: lastReadTimestamp});
    expect(
      groupedMessages.findIndex(group => {
        return isMarker(group);
      }),
    ).toBe(nbReadMessages);
  });

  it('preserves ordinary grouping without a separator before the first loaded message', () => {
    const messageEvent = createMessageAddEvent({overrides: {time: new Date(100).toISOString()}});
    const message = eventMapper.mapJsonEvent(messageEvent, conversation) as Message;

    const groupedMessages = groupMessagesBySenderAndTime({messages: [message], lastReadTimestamp: 0});

    expect(
      groupedMessages.some(group => {
        return isMarker(group) && group.type === 'unread';
      }),
    ).toBe(false);
  });

  it('places the unread separator at the manually selected message', () => {
    const messageEvents = [1, 2, 3].map(timestamp => {
      return createMessageAddEvent({overrides: {time: new Date(timestamp).toISOString()}});
    });
    const messages = messageEvents.map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });
    const selectedMessage = messages[1];
    expect(selectedMessage).toBeDefined();
    if (isUndefined(selectedMessage)) {
      return;
    }
    conversation.last_read_timestamp(0);

    conversation.markUnreadFrom(selectedMessage);

    const groupedMessages = groupMessagesBySenderAndTime({
      messages: messages,
      lastReadTimestamp: conversation.effectiveReadTimestamp(),
      includeInitialUnreadSeparator: isNumber(conversation.manualUnreadTimestamp()),
    });
    const unreadSeparator = Maybe.find(group => {
      return isMarker(group) && group.type === 'unread';
    }, groupedMessages).unwrapOr(undefined);

    expect(unreadSeparator?.timestamp).toBe(selectedMessage.timestamp());
    conversation.clearManualUnreadMarker();
  });

  it('places the unread separator before the first loaded selected message', () => {
    const messageEvent = createMessageAddEvent({overrides: {time: new Date(1).toISOString()}});
    const selectedMessage = eventMapper.mapJsonEvent(messageEvent, conversation) as Message;
    conversation.last_read_timestamp(0);

    conversation.markUnreadFrom(selectedMessage);

    const groupedMessages = groupMessagesBySenderAndTime({
      messages: [selectedMessage],
      lastReadTimestamp: conversation.effectiveReadTimestamp(),
      includeInitialUnreadSeparator: isNumber(conversation.manualUnreadTimestamp()),
    });
    const unreadSeparator = Maybe.find(item => {
      return isMarker(item) && item.type === 'unread';
    }, groupedMessages).unwrapOr(undefined);

    expect(unreadSeparator?.timestamp).toBe(selectedMessage.timestamp());
    expect(groupedMessages[0]).toBe(unreadSeparator);
    conversation.clearManualUnreadMarker();
  });

  it('adds markers for messages sent on different days', () => {
    const nbPrevHourMessages = getRandomNumber(1, 10);
    const nbNextHourMessages = getRandomNumber(1, 10);

    const previousMessages = [...Array(nbPrevHourMessages)].map((_, index) => {
      return createMessageAddEvent({overrides: {time: new Date(index).toISOString()}});
    });
    const nextMessages = [...Array(nbNextHourMessages)].map((_, index) => {
      return createMessageAddEvent({
        overrides: {time: new Date(TimeInMillis.DAY + 10 * TimeInMillis.MINUTE + index).toISOString()},
      });
    });

    const allMessages = [...previousMessages, ...nextMessages].map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });

    const groupedMessages = groupMessagesBySenderAndTime({messages: allMessages, lastReadTimestamp: Infinity});
    const firstMarkerIndex = groupedMessages.findIndex(group => {
      return isMarker(group);
    });
    const marker = groupedMessages[firstMarkerIndex] as any;
    expect(firstMarkerIndex).toBe(nbPrevHourMessages);
    expect(marker.type).toBe('day');
  });

  it('splits current group when new unread messages are detected', () => {
    const nbReadMessages = getRandomNumber(1, 10);
    const nbUnreadMessages = getRandomNumber(1, 10);
    const lastReadTimestamp = 10;
    const senderId = 'same-sender';

    const readMessages = [...Array(nbReadMessages)].map((_, index) => {
      return createMessageAddEvent({overrides: {from: senderId, time: new Date(index).toISOString()}});
    });
    const unreadMessages = [...Array(nbUnreadMessages)].map((_, index) => {
      return createMessageAddEvent({
        overrides: {from: senderId, time: new Date(lastReadTimestamp + 1 + index).toISOString()},
      });
    });

    const allMessages = [...readMessages, ...unreadMessages].map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });

    const groupedMessages = groupMessagesBySenderAndTime({messages: allMessages, lastReadTimestamp: lastReadTimestamp});

    /* There should be :
      - one group for read messages from the sender
      - one marker for unread messages
      - one group for unread messages from the sender
    */
    expect(groupedMessages).toHaveLength(allMessages.length + 1);

    const groupReadMessages = groupedMessages.filter(item => {
      return !isMarker(item) && item.message.timestamp() <= lastReadTimestamp;
    });

    const firstReadIndex = groupedMessages.findIndex(item => {
      return isMarker(item) && item.timestamp >= lastReadTimestamp;
    });

    const groupUnReadMessages = groupedMessages.filter(item => {
      return !isMarker(item) && item.message.timestamp() >= lastReadTimestamp;
    });

    expect(groupReadMessages).toHaveLength(nbReadMessages);
    expect(isMarker(groupedMessages[firstReadIndex])).toBeTruthy();
    expect(groupUnReadMessages).toHaveLength(nbUnreadMessages);
  });

  it('uses stable virtualized item keys for messages and markers', () => {
    const lastReadTimestamp = 10;
    const readMessageEvent = createMessageAddEvent({overrides: {time: new Date(lastReadTimestamp).toISOString()}});
    const unreadMessageEvent = createMessageAddEvent({
      overrides: {time: new Date(lastReadTimestamp + 1).toISOString()},
    });

    const allMessages = [readMessageEvent, unreadMessageEvent].map(event => {
      return eventMapper.mapJsonEvent(event, conversation) as Message;
    });

    const groupedMessages = groupMessagesBySenderAndTime({messages: allMessages, lastReadTimestamp: lastReadTimestamp});

    expect(getVirtualizedMessagesGroupItemKey(groupedMessages[0])).toBe(`message-${allMessages[0].id}`);
    expect(getVirtualizedMessagesGroupItemKey(groupedMessages[1])).toBe(
      `marker-unread-${lastReadTimestamp + 1}-${lastReadTimestamp + 1}-${lastReadTimestamp + 1}`,
    );
    expect(getVirtualizedMessagesGroupItemKey(groupedMessages[2])).toBe(`message-${allMessages[1].id}`);
  });
});
