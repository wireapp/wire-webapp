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

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {assertNotNullOrUndefined} from '@sindresorhus/is';

import {Conversation} from '../../entity/conversation';
import {VerificationMessage} from '../../entity/message/verificationMessage';
import {User} from '../../entity/user/user';
import {ClientEvent} from '../../event/client';
import {SuperType} from '../../../message/superType';
import {VerificationMessageType} from '../../../message/verificationMessageType';
import {translate} from '../../../util/localizerUtil/translate';
import {createUuid} from '../../../util/uuid';

import {EventBuilder} from './eventBuilder';

import {EventMapper} from '../eventMapper';
import {translateForTest} from '../../../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import type {APIClient} from '../../../service/apiClientSingleton';

describe('EventBuilder', () => {
  afterEach(vi.restoreAllMocks);

  const apiClientForEventMapper = {context: {domain: 'example.com'}} as unknown as APIClient;
  let event_mapper: EventMapper = new EventMapper(apiClientForEventMapper, translate);
  let conversation_et: Conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  let self_user_et: User = new User('', '', translateForTest);

  beforeEach(() => {
    self_user_et = new User(createUuid(), '', translateForTest);
    self_user_et.isMe = true;

    conversation_et = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation_et.selfUser(self_user_et);

    event_mapper = new EventMapper(apiClientForEventMapper, translate);
  });

  it('buildAllVerified', () => {
    const event = EventBuilder.buildAllVerified(conversation_et);
    const messageEntity = event_mapper.mapJsonEvent(event as any, conversation_et) as VerificationMessage;
    expect(messageEntity).toBeDefined();
    expect(messageEntity.super_type).toBe(SuperType.VERIFICATION);
    expect(messageEntity.VerificationMessageType()).toBe(VerificationMessageType.VERIFIED);
    expect(messageEntity.userIds()).toEqual([]);
    expect(messageEntity.isSelfClient()).toBe(false);
    const selfUser = conversation_et.selfUser();
    assertNotNullOrUndefined(selfUser);
    expect(messageEntity.from).toBe(selfUser.id);
    expect(messageEntity.conversation_id).toBe(conversation_et.id);
  });

  it.each([
    {timestamp: undefined, expectedMilliseconds: 101},
    {timestamp: 0, expectedMilliseconds: 101},
    {timestamp: NaN, expectedMilliseconds: 101},
    {timestamp: -1, expectedMilliseconds: -1},
    {timestamp: 1, expectedMilliseconds: 1},
  ])('preserves member-join timestamp fallback for $timestamp', options => {
    const {timestamp, expectedMilliseconds} = options;
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    vi.spyOn(conversation, 'getLastKnownTimestamp').mockReturnValue(100);

    const event = EventBuilder.buildMemberJoin(conversation, {id: 'sender-id', domain: ''}, [], timestamp);

    expect(new Date(event.time).getTime()).toBe(expectedMilliseconds);
  });

  it('buildDegraded', () => {
    const users: QualifiedId[] = [{domain: '', id: createUuid()}];
    const event = EventBuilder.buildDegraded(conversation_et, users, VerificationMessageType.NEW_DEVICE);
    const messageEntity = event_mapper.mapJsonEvent(event, conversation_et) as VerificationMessage;
    expect(messageEntity).toBeDefined();
    expect(messageEntity.super_type).toBe(SuperType.VERIFICATION);
    expect(messageEntity.VerificationMessageType()).toBe(VerificationMessageType.NEW_DEVICE);
    const selfUser = conversation_et.selfUser();
    assertNotNullOrUndefined(selfUser);
    expect(messageEntity.from).toBe(selfUser.id);
    expect(messageEntity.conversation_id).toBe(conversation_et.id);
    expect(messageEntity.userIds()).toEqual(users);
  });

  it('buildMissed', () => {
    const event = EventBuilder.buildMissed(conversation_et, 0);
    const messageEntity = event_mapper.mapJsonEvent(event, conversation_et);
    assertNotNullOrUndefined(messageEntity);
    expect(messageEntity.super_type).toBe(SuperType.MISSED);
    const selfUser = conversation_et.selfUser();
    assertNotNullOrUndefined(selfUser);
    expect(messageEntity.from).toBe(selfUser.id);
    expect(messageEntity.conversation_id).toBe(conversation_et.id);
  });

  it('buildGroupCreation', () => {
    conversation_et.participating_user_ids([
      {domain: '', id: 'one'},
      {domain: '', id: 'two'},
      {
        domain: '',
        id: 'three',
      },
    ]);
    conversation_et.creator = 'one';
    const event = EventBuilder.buildGroupCreation(conversation_et, false, 0);
    const messageEntity = event_mapper.mapJsonEvent(event, conversation_et);
    assertNotNullOrUndefined(messageEntity);
    expect(messageEntity.type).toBe(ClientEvent.CONVERSATION.GROUP_CREATION);
    expect(messageEntity.conversation_id).toBe(conversation_et.id);
    expect(conversation_et.participating_user_ids().length).toBe(3);
  });
});
