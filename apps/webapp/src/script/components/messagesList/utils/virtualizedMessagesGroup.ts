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

import {isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {isSameDay, fromUnixTime} from 'date-fns';

import {startsSendingStateGroup} from './sendingState';

import {Message} from '../../../repositories/entity/message/message';
import {TIME_IN_MILLIS} from '../../../util/timeUtil';

const groupedMessageIntervalInSeconds = 30;

export type Marker = {
  messageType: 'marker';
  type: 'unread' | 'day';
  timestamp: number;
  firstMessageTimestamp: number;
  lastMessageTimestamp: number;
};

export type GroupedMessage = {
  messageType: 'message';
  message: Message;
  timestamp: number;
  sender: string;
  firstMessageTimestamp: number;
  lastMessageTimestamp: number;
  shouldGroup: boolean;
};

/**
 * Return a marker that should be displayed right before the given message.
 * A marker would indicated a new day, hour or unread section
 *
 * @param message The message we want to render
 * @param lastReadTimestamp If given will check new messages from this timestamp instead of live value of conversation.last_read_timestamp()
 * @param previousMessage The right before in the conversation
 */
function getMessageMarkerType(
  message: Message,
  lastReadTimestamp: number,
  previousMessage?: Message,
): Marker['type'] | undefined {
  if (isNullOrUndefined(previousMessage) || message.isCall()) {
    return undefined;
  }

  const previousMessageTimestamp = previousMessage.timestamp();
  const currentMessageTimestamp = message.timestamp();
  const isFirstUnread = previousMessageTimestamp <= lastReadTimestamp && currentMessageTimestamp > lastReadTimestamp;

  if (isFirstUnread) {
    return 'unread';
  }

  if (!isSameDay(previousMessageTimestamp, currentMessageTimestamp)) {
    return 'day';
  }

  return undefined;
}

export function isMarker(object: any): object is Marker {
  return object?.messageType === 'marker';
}

export function getVirtualizedMessagesGroupItemKey(item: Marker | GroupedMessage): string {
  if (isMarker(item)) {
    return `marker-${item.type}-${item.timestamp}-${item.firstMessageTimestamp}-${item.lastMessageTimestamp}`;
  }

  return `message-${item.message.id}`;
}

/**
 * Determines whether a message should be grouped with a previous one based on timestamp,
 * a message should be grouped if it's sent within the same minute on the clock than the first message in the group
 * or if it's sent within a timeframe (30 seconds) of the previous one
 * @param firstMessageTimestamp unix timestamp of the first message in the group
 * @param previousMessageTimestamp timestamp of the previous message
 * @param currentMessageTimestamp timestamp of the current message
 */
function shouldGroupMessagesByTimestamp(
  firstMessageTimestamp: number,
  previousMessageTimestamp: number,
  currentMessageTimestamp: number,
): boolean {
  // Interval in seconds, within which messages are grouped together
  const GROUPED_MESSAGE_INTERVAL = groupedMessageIntervalInSeconds * TIME_IN_MILLIS.SECOND;

  const currentMessageDate = fromUnixTime(currentMessageTimestamp / TIME_IN_MILLIS.SECOND);
  const firstMessageDate = fromUnixTime(firstMessageTimestamp / TIME_IN_MILLIS.SECOND);

  const currentMinute = currentMessageDate.getMinutes();
  const previousMinute = firstMessageDate.getMinutes();

  const isSentWithinTheSameMinute = currentMinute === previousMinute;
  const isSentWithinTimeInterval = currentMessageTimestamp - previousMessageTimestamp <= GROUPED_MESSAGE_INTERVAL;

  if (isSentWithinTheSameMinute || isSentWithinTimeInterval) {
    return true;
  }
  return false;
}

/**
 * Will group a list of ordered messages in groups of messages from the same sender and close in time
 * @param messages - the sorted list of messages
 * @param lastReadTimestamp - the timestamp of the last read message (used to mark unread messages)
 */
type GroupMessagesOptions = {
  readonly messages: Message[];
  readonly lastReadTimestamp: number;
  readonly includeInitialUnreadSeparator?: boolean;
  /** Starts a new group where the sending state (sent, pending, failed) changes */
  readonly splitBySendingState?: boolean;
};

export function groupMessagesBySenderAndTime(options: GroupMessagesOptions): (Marker | GroupedMessage)[] {
  const {messages, lastReadTimestamp, includeInitialUnreadSeparator = false, splitBySendingState = false} = options;

  return messages.reduce<(Marker | GroupedMessage)[]>((acc, message, index) => {
    const previousMessage = messages[index - 1];

    const markerMessage =
      index === 0 && includeInitialUnreadSeparator && !message.isCall() && message.timestamp() > lastReadTimestamp
        ? 'unread'
        : getMessageMarkerType(message, lastReadTimestamp, previousMessage);

    if (!isUndefined(markerMessage)) {
      acc.push({
        messageType: 'marker',
        type: markerMessage,
        timestamp: message.timestamp(),
        firstMessageTimestamp: message.timestamp(),
        lastMessageTimestamp: message.timestamp(),
      });
    }

    const lastItem = acc[acc.length - 1];
    const lastMessageInfo = isMarker(lastItem) ? undefined : lastItem;

    const areContentMessages = message.isContent() && previousMessage?.isContent();

    const shouldGroup =
      areContentMessages &&
      !isNullOrUndefined(lastMessageInfo) &&
      lastMessageInfo.sender === message.from &&
      !(splitBySendingState && startsSendingStateGroup(message, previousMessage)) &&
      shouldGroupMessagesByTimestamp(
        lastMessageInfo.firstMessageTimestamp,
        lastMessageInfo.lastMessageTimestamp,
        message.timestamp(),
      );

    if (shouldGroup) {
      lastMessageInfo.lastMessageTimestamp = message.timestamp();

      acc.push({
        messageType: 'message',
        message,
        timestamp: message.timestamp(),
        sender: message.from,
        shouldGroup: true,
        firstMessageTimestamp: message.timestamp(),
        lastMessageTimestamp: message.timestamp(),
      });
    } else {
      acc.push({
        messageType: 'message',
        message,
        timestamp: message.timestamp(),
        sender: message.from,
        shouldGroup: false,
        firstMessageTimestamp: message.timestamp(),
        lastMessageTimestamp: message.timestamp(),
      });
    }

    return acc;
  }, []);
}
