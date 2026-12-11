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

import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

import {preprocessConversations, preprocessEvents} from './recordPreprocessors';

import {Conversation} from '../entity/conversation';
import {ClientEvent} from '../event/client';
import type {EventRecord} from '../storage/record/eventRecord';
import {translateForTest} from '../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

describe('preprocessConversations', () => {
  it('removes the device-local unread marker while preserving synchronized read state', () => {
    const conversation = new Conversation('conversation', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.last_read_timestamp(500);
    conversation.manualUnreadTimestamp(100);

    const records = preprocessConversations([conversation.serialize()]);

    expect(records.at(0)).not.toHaveProperty('manual_unread_timestamp');
    expect(records.at(0)?.last_read_timestamp).toBe(500);
  });

  it('accepts existing records without a manual unread marker', () => {
    const conversation = new Conversation('conversation', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const originalRecord = conversation.serialize();

    const records = preprocessConversations([originalRecord]);

    expect(records).toEqual([originalRecord]);
    expect(records.at(0)).not.toHaveProperty('manual_unread_timestamp');
  });
});

describe('preprocessEvents', () => {
  const textEvent = {
    conversation: 'conversation',
    id: 'text',
    type: ClientEvent.CONVERSATION.MESSAGE_ADD,
  } as unknown as EventRecord;

  it('leaves the bytes of a file waiting to be sent out of the export', () => {
    const pendingAsset = {
      conversation: 'conversation',
      id: 'asset',
      status: 0,
      type: ClientEvent.CONVERSATION.ASSET_ADD,
      fileData: {bytes: new Uint8Array([1, 2, 3]), type: 'image/png', name: 'image.png'},
    } as unknown as EventRecord;
    const {fileData, ...expectedRecord} = pendingAsset;

    const records = preprocessEvents([pendingAsset]);

    expect(records).toEqual([expectedRecord]);
    expect(records.at(0)).not.toHaveProperty('fileData');
    expect(pendingAsset.fileData).toBe(fileData);
  });

  it('keeps events without a file as they are', () => {
    expect(preprocessEvents([textEvent])).toEqual([textEvent]);
  });

  it('leaves verification events out of the export', () => {
    const verificationEvent = {
      conversation: 'conversation',
      type: ClientEvent.CONVERSATION.VERIFICATION,
    } as unknown as EventRecord;

    expect(preprocessEvents([verificationEvent, textEvent])).toEqual([textEvent]);
  });
});
