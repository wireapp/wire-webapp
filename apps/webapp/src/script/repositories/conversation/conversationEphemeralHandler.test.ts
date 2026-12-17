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

import {describe, expect, it, vi} from 'vitest';

import {ContentMessage} from '../entity/message/contentMessage';
import {Text} from '../entity/message/text';
import {User} from '../entity/user/user';
import type {EventService} from '../event/eventService';
import {translateForTest} from '../../util/test/translateForTest';

import {ConversationEphemeralHandler} from './conversationEphemeralHandler';
import {createFireAndForgetInvokerForTest} from '../../page/testSupport/rootContextTestSupport';

describe('ConversationEphemeralHandler', () => {
  it.each([
    {expiration: false, isRetained: true, isTracked: false},
    {expiration: 0, isRetained: true, isTracked: true},
    {expiration: Number.NaN, isRetained: true, isTracked: true},
    {expiration: -1, isRetained: true, isTracked: true},
    {expiration: 1, isRetained: true, isTracked: true},
    {expiration: '0', isRetained: false, isTracked: false},
  ])('preserves expiry representation $expiration during validation', async options => {
    const {expiration, isRetained, isTracked} = options;
    const message = new ContentMessage('timed-message', translateForTest);
    message.ephemeral_expires(expiration);
    const onMessageTimeout = vi.fn();
    const ephemeralHandler = new ConversationEphemeralHandler(
      {} as EventService,
      {onMessageTimeout},
      createFireAndForgetInvokerForTest(),
    );

    try {
      const validatedMessages = await ephemeralHandler.validateMessages([message]);

      expect(validatedMessages).toEqual(isRetained ? [message] : []);
      expect(ephemeralHandler.timedMessages()).toEqual(isTracked ? [message] : []);
      expect(onMessageTimeout).toHaveBeenCalledTimes(isRetained ? 0 : 1);
    } finally {
      ephemeralHandler.timedMessages.removeAll();
      ephemeralHandler.dispose();
    }
  });

  it('keeps own messages that expired before validation as obfuscated placeholders', async () => {
    const selfUser = new User('self-user', 'example.com', translateForTest);
    selfUser.isMe = true;
    const message = new ContentMessage('timed-message', translateForTest);
    message.user(selfUser);
    message.assets([new Text('text-asset', 'Test Message')]);
    message.ephemeral_expires('0');
    const onMessageTimeout = vi.fn();
    const ephemeralHandler = new ConversationEphemeralHandler(
      {} as EventService,
      {onMessageTimeout},
      createFireAndForgetInvokerForTest(),
    );

    try {
      const validatedMessages = await ephemeralHandler.validateMessages([message]);

      expect(validatedMessages).toEqual([message]);
      expect(message.ephemeral_expires()).toBe(true);
      expect((message.getFirstAsset() as Text).text).not.toBe('Test Message');
      expect(ephemeralHandler.timedMessages()).toEqual([]);
      expect(onMessageTimeout).toHaveBeenCalledTimes(1);
    } finally {
      ephemeralHandler.dispose();
    }
  });
});
