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

import {describe, expect, it, vi} from 'vitest';

import {AssetType} from '../../assets/assetType';
import {translateForTest} from '../../../util/test/translateForTest';

import {ContentMessage} from './contentMessage';
import {FileAsset} from './fileAsset';
import {Message} from './message';
import {MessageTimerUpdateMessage} from './messageTimerUpdateMessage';
import {Multipart} from './multipart';
import {PingMessage} from './pingMessage';
import {Text} from './text';

import {StatusType} from '../../../message/statusType';
import {SuperType} from '../../../message/superType';

describe('Message', () => {
  describe.each(['isReactable', 'isReplyable'] as const)('%s', method => {
    function createContentMessage(status: StatusType): ContentMessage {
      const message = new ContentMessage('message-id', translateForTest);
      message.status(status);
      message.assets.push(new Text('', 'hello'));
      return message;
    }

    it('allows a sent message', () => {
      expect(createContentMessage(StatusType.SENT)[method](false)).toBe(true);
    });

    it('refuses a message that is sending when it does not wait in the outbox', () => {
      expect(createContentMessage(StatusType.SENDING)[method](false)).toBe(false);
    });

    it('allows a message that is sending when it waits in the outbox', () => {
      expect(createContentMessage(StatusType.SENDING)[method](true)).toBe(true);
    });

    it('still refuses a pending ephemeral message', () => {
      const message = createContentMessage(StatusType.SENDING);
      message.ephemeral_expires(1000);

      expect(message[method](true)).toBe(false);
    });
  });

  describe('isChangeRefused', () => {
    it.each([
      [StatusType.SENT, true, true],
      [StatusType.DELIVERED, true, true],
      [StatusType.FAILED, true, false],
      [StatusType.FEDERATION_ERROR, true, false],
      [StatusType.SENDING, true, false],
      [StatusType.FAILED, false, false],
      [StatusType.SENT, false, false],
      [StatusType.SENDING, false, false],
    ])('for a %s message with offline %s: %s', (status, isOffline, expected) => {
      const message = new ContentMessage(undefined, translateForTest);
      message.status(status);

      expect(message.isChangeRefused(isOffline)).toBe(expected);
    });
  });

  describe('translation injection', () => {
    it('uses the injected translate function for ephemeral captions', () => {
      const translate = vi.fn((translationKey: string) => {
        return `translated:${translationKey}`;
      });
      const message = new Message('message-id', undefined, translate);

      message.ephemeral_remaining(1000);

      expect(message.ephemeralCaption()).toBe('1 translated:ephemeralUnitsSecond translated:ephemeralRemaining');
    });

    it('uses the injected translate function for ping captions', () => {
      const translate = vi.fn((translationKey: string) => {
        return `translated:${translationKey}`;
      });
      const message = new PingMessage(translate);

      expect(message.caption()).toBe('translated:conversationPing');
    });

    it('uses the injected translate function for timer update captions', () => {
      const translate = vi.fn((translationKey: string, substitutions?: Record<string, string | number>) => {
        if (translationKey === 'conversationUpdatedTimer') {
          return `translated:${translationKey}:${substitutions?.time}`;
        }
        return `translated:${translationKey}`;
      });
      const message = new MessageTimerUpdateMessage(1000, translate as any);

      expect(message.caption).toBe('translated:conversationUpdatedTimer:1 translated:ephemeralUnitsSecond');
    });
  });

  describe('getMultipartAssets', () => {
    it('returns multipart assets from a content message', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartAsset = new Multipart({text: 'Hello world'});
      const textAsset = new Text();

      message.assets.push(multipartAsset);
      message.assets.push(textAsset);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(1);
      expect(result[0]).toBe(multipartAsset);
      expect(result[0].type).toBe(AssetType.MULTIPART);
    });

    it('returns multiple multipart assets when present', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartAsset1 = new Multipart({text: 'First multipart'});
      const multipartAsset2 = new Multipart({text: 'Second multipart'});
      const textAsset = new Text();

      message.assets.push(multipartAsset1);
      message.assets.push(textAsset);
      message.assets.push(multipartAsset2);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(2);
      expect(result[0]).toBe(multipartAsset1);
      expect(result[1]).toBe(multipartAsset2);
    });

    it('returns empty array when message has no multipart assets', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const textAsset = new Text();
      const fileAsset = new FileAsset();

      message.assets.push(textAsset);
      message.assets.push(fileAsset);

      const result = message.getMultipartAssets();

      expect(result).toEqual([]);
    });

    it('returns empty array when message has empty assets array', () => {
      const message = new ContentMessage(undefined, translateForTest);

      const result = message.getMultipartAssets();

      expect(result).toEqual([]);
    });

    it('returns empty array for non-content messages', () => {
      const message = new Message(undefined, undefined, translateForTest);

      const result = message.getMultipartAssets();

      expect(result).toEqual([]);
    });

    it('handles messages with only multipart assets', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartAsset1 = new Multipart({text: 'First'});
      const multipartAsset2 = new Multipart({text: 'Second'});
      const multipartAsset3 = new Multipart({text: 'Third'});

      message.assets.push(multipartAsset1);
      message.assets.push(multipartAsset2);
      message.assets.push(multipartAsset3);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(3);
      expect(
        result.every(asset => {
          return asset.isMultipart();
        }),
      ).toBe(true);
    });

    it('filters out assets that are not multipart', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartAsset = new Multipart({text: 'Multipart content'});
      const textAsset = new Text();
      const fileAsset = new FileAsset();

      message.assets.push(textAsset);
      message.assets.push(multipartAsset);
      message.assets.push(fileAsset);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(1);
      expect(result[0]).toBe(multipartAsset);
      expect(
        result.some(asset => {
          return asset.isText();
        }),
      ).toBe(false);
      expect(
        result.some(asset => {
          return asset.isFile();
        }),
      ).toBe(false);
    });

    it('returns empty array when hasMultipartAsset returns false', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const textAsset = new Text();

      message.assets.push(textAsset);

      // Verify hasMultipartAsset would return false
      expect(message.hasMultipartAsset()).toBe(false);

      const result = message.getMultipartAssets();

      expect(result).toEqual([]);
    });

    it('returns multipart assets when hasMultipartAsset returns true', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartAsset = new Multipart({text: 'Content'});

      message.assets.push(multipartAsset);

      // Verify hasMultipartAsset returns true
      expect(message.hasMultipartAsset()).toBe(true);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(1);
      expect(result[0]).toBe(multipartAsset);
    });

    it('returns empty array when message super_type is not CONTENT', () => {
      const message = new Message(undefined, undefined, translateForTest);
      // Manually set super_type to something other than CONTENT
      message.super_type = SuperType.CALL;

      const result = message.getMultipartAssets();

      expect(result).toEqual([]);
    });

    it('handles multipart assets with attachments', () => {
      const message = new ContentMessage(undefined, translateForTest);
      // Create multipart with valid attachments structure
      const multipartWithAttachments = new Multipart({
        text: 'Message with attachments',
        attachments: [
          {
            cellAsset: {
              uuid: 'test-uuid',
              initialName: 'test.pdf',
              initialSize: 1024,
              contentType: 'application/pdf',
            },
          },
        ],
      });

      message.assets.push(multipartWithAttachments);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(1);
      expect(result[0]).toBe(multipartWithAttachments);
      expect(result[0].attachments).toBeDefined();
    });

    it('handles multipart assets without attachments', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartNoAttachments = new Multipart({
        text: 'Message without attachments',
        attachments: null,
      });

      message.assets.push(multipartNoAttachments);

      const result = message.getMultipartAssets();

      expect(result).toHaveLength(1);
      expect(result[0]).toBe(multipartNoAttachments);
      expect(result[0].attachments).toBeUndefined();
    });
  });

  describe('hasMultipartAsset', () => {
    it('returns true when content message has multipart asset', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const multipartAsset = new Multipart({text: 'Test'});

      message.assets.push(multipartAsset);

      expect(message.hasMultipartAsset()).toBe(true);
    });

    it('returns false when content message has no multipart asset', () => {
      const message = new ContentMessage(undefined, translateForTest);
      const textAsset = new Text();

      message.assets.push(textAsset);

      expect(message.hasMultipartAsset()).toBe(false);
    });

    it('returns false for non-content messages', () => {
      const message = new Message(undefined, undefined, translateForTest);

      expect(message.hasMultipartAsset()).toBe(false);
    });

    it('returns false when assets array is empty', () => {
      const message = new ContentMessage(undefined, translateForTest);

      expect(message.hasMultipartAsset()).toBe(false);
    });
  });

  describe('file asset resource state', () => {
    it('keeps download progress undefined before a resource is assigned', () => {
      const fileAsset = new FileAsset();

      expect(fileAsset.downloadProgress()).toBeUndefined();
    });
  });
});
