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

import '../../../../test/vitest/webappLegacyTestSetup';

import {describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

import {Conversation} from '../entity/conversation';
import {CallMessage} from '../entity/message/callMessage';
import {ContentMessage} from '../entity/message/contentMessage';
import {PingMessage} from '../entity/message/pingMessage';
import {Text} from '../entity/message/text';
import {User} from '../entity/user/user';
import {translate} from '../../util/localizerUtil/translate';
import {translateForTest} from '../../util/test/translateForTest';
import {createUuid} from '../../util/uuid';

import {generateCellState} from './conversationCellState';
import {ConversationStatusIcon} from './conversationStatusIcon';
import {NOTIFICATION_STATE} from './notificationSetting';

import {CALL_MESSAGE_TYPE} from '../../message/callMessageType';

describe('ConversationCellState', () => {
  describe('Notification state icon', () => {
    const conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    const selfUserEntity = new User(createUuid(), '', translateForTest);
    selfUserEntity.isMe = true;
    selfUserEntity.teamId = createUuid();
    conversationEntity.selfUser(selfUserEntity);

    it('returns empty state if notifications are set to everything', () => {
      conversationEntity.mutedState(NOTIFICATION_STATE.EVERYTHING);

      expect(generateCellState(conversationEntity, translate)).toEqual({description: '', icon: 'none'});
    });

    it('returns the muted icon if state is set to mentions and replies', () => {
      conversationEntity.mutedState(NOTIFICATION_STATE.MENTIONS_AND_REPLIES);

      expect(generateCellState(conversationEntity, translate)).toEqual({description: '', icon: 'muted'});
    });

    it('returns the muted icon if no notifications are allowed', () => {
      conversationEntity.mutedState(NOTIFICATION_STATE.NOTHING);

      expect(generateCellState(conversationEntity, translate)).toEqual({description: '', icon: 'muted'});
    });

    it('shows a manual unread status even when notifications are muted and no incoming messages are unread', () => {
      conversationEntity.mutedState(NOTIFICATION_STATE.NOTHING);
      conversationEntity.manualUnreadTimestamp(123);

      expect(generateCellState(conversationEntity, translate)).toEqual({description: '', icon: 'manual-unread'});

      conversationEntity.manualUnreadTimestamp(undefined);
      conversationEntity.mutedState(NOTIFICATION_STATE.EVERYTHING);
    });
  });

  describe('Second line description for conversations', () => {
    const conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    const selfUserEntity = new User(createUuid(), '', translateForTest);
    selfUserEntity.isMe = true;
    selfUserEntity.teamId = createUuid();
    conversationEntity.selfUser(selfUserEntity);

    conversationEntity.mutedState(NOTIFICATION_STATE.EVERYTHING);

    const sender = new User('', '', translateForTest);
    sender.name('Felix');
    const contentMessage = new ContentMessage(undefined, translateForTest);
    const text = new Text('id', 'Hello there');
    contentMessage.user(sender);
    contentMessage.assets([text]);

    const pingMessage = new PingMessage(translateForTest);

    const callMessage = new CallMessage(CALL_MESSAGE_TYPE.ACTIVATED, undefined, 0, translateForTest);

    const mention = new ContentMessage(undefined, translateForTest);
    vi.spyOn(mention, 'isUserMentioned').mockReturnValue(true);

    const tests = [
      {
        description: 'returns the number of missed calls',
        expected: {
          description: translate('conversationsSecondaryLineSummaryMissedCalls', {number: 2}),
          icon: ConversationStatusIcon.MISSED_CALL,
        },
        messages: [callMessage, callMessage],
      },
      {
        description: "returns unread message's text if there is only a single text message",
        expected: {
          group: {description: 'Felix: Hello there', icon: ConversationStatusIcon.UNREAD_MESSAGES},
          one2one: {description: 'Hello there', icon: ConversationStatusIcon.UNREAD_MESSAGES},
        },
        messages: [contentMessage],
      },
      {
        description: 'returns the number of pings',
        expected: {
          description: translate('conversationsSecondaryLineSummaryPings', {number: 2}),
          icon: ConversationStatusIcon.UNREAD_PING,
        },
        messages: [pingMessage, pingMessage],
      },
      {
        description: 'returns the number of mentions',
        expected: {
          description: translate('conversationsSecondaryLineSummaryMentions', {number: 2}),
          icon: ConversationStatusIcon.UNREAD_MENTION,
        },
        messages: [mention, mention],
      },
      {
        description: 'prioritizes mentions, calls, pings and messages',
        expected: {
          description: `${translate('conversationsSecondaryLineSummaryMentions', {number: 2})}, ${translate(
            'conversationsSecondaryLineSummaryMissedCalls',
            {number: 2},
          )}, ${translate('conversationsSecondaryLineSummaryPings', {number: 2})}, ${translate('conversationsSecondaryLineSummaryMessages', {number: 2})}`,
          icon: ConversationStatusIcon.UNREAD_MENTION,
        },
        messages: [
          contentMessage,
          contentMessage,
          callMessage,
          callMessage,
          mention,
          mention,
          pingMessage,
          pingMessage,
        ],
      },
    ];

    conversationEntity.type(CONVERSATION_TYPE.ONE_TO_ONE);

    tests.forEach(({description, expected, messages}) => {
      const expectedOne2One = expected.one2one || expected;
      conversationEntity.messages_unordered(messages);
      const state = generateCellState(conversationEntity, translate);

      it(`${description} (1:1)`, () => {
        expect(state).toEqual(expectedOne2One);
      });
    });

    conversationEntity.type(CONVERSATION_TYPE.REGULAR);
    tests.forEach(({description, expected, messages}) => {
      const expectedGroup = expected.group || expected;
      conversationEntity.messages_unordered(messages);
      const state = generateCellState(conversationEntity, translate);

      it(`${description} (group)`, () => {
        expect(state).toEqual(expectedGroup);
      });
    });

    it('uses the injected translate function for generated summary copy', () => {
      const translate = vi.fn((translationKey: string) => {
        return `translated:${translationKey}`;
      });

      conversationEntity.type(CONVERSATION_TYPE.ONE_TO_ONE);
      conversationEntity.messages_unordered([callMessage, callMessage]);

      const actualState = generateCellState(conversationEntity, translate);
      const expectedState = {
        description: 'translated:conversationsSecondaryLineSummaryMissedCalls',
        icon: ConversationStatusIcon.MISSED_CALL,
      };

      expect(actualState).toEqual(expectedState);
      expect(translate).toHaveBeenCalledWith('conversationsSecondaryLineSummaryMissedCalls', {number: 2});
    });
  });
});
