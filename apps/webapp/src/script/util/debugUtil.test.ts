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

import './test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {describe, expect, it, vi} from 'vitest';
import {EventEmitter} from 'events';

import {DebugUtil} from './debugUtil';

import {CONVERSATION_EVENT} from '../apiClient/event/conversationEvent';
import {CONVERSATION_PROTOCOL} from '../apiClient/team/feature/featureList.types';
import {EVENTS} from '../core/account';
import type {ConversationService} from '../core/conversation/conversationService/conversationService';
import {NotificationService} from '../core/notification/notificationService';
import {NotificationSource} from '../core/notification/notificationSource.types';
import {MemoryEngine} from '../core/storage/engine/memoryEngine';
import {CallState} from '../repositories/calling/callState';
import {ConversationState} from '../repositories/conversation/conversationState';
import {Conversation} from '../repositories/entity/conversation';
import type {APIClient} from '../service/apiClientSingleton';
import {Core} from '../service/coreSingleton';
import {ClientState} from '../repositories/client/clientState';
import {TeamState} from '../repositories/team/teamState';
import {UserState} from '../repositories/user/userState';
import type {ViewModelRepositories} from '../viewModel/mainViewModel';
import {translateForTest} from './test/translateForTest';
import {createCoreTestFixture} from './test/createCoreTestFixture';

describe('DebugUtil MLS event dropping', () => {
  it('clears the displayed target and resumes processing when notification services are replaced', async () => {
    const coreEvents = new EventEmitter();
    const core = createCoreTestFixture({
      emit: coreEvents.emit.bind(coreEvents) as Core['emit'],
      on: coreEvents.on.bind(coreEvents) as Core['on'],
      service: {},
    });
    const apiClient = {clientId: 'test-client-id', context: {domain: 'example.com'}} as unknown as APIClient;
    const userState = new UserState();
    const teamState = new TeamState(userState);
    const conversationState = new ConversationState(userState, teamState);
    const debugUtil = new DebugUtil(
      {} as ViewModelRepositories,
      new ClientState(),
      userState,
      teamState,
      conversationState,
      new CallState(),
      core,
      apiClient,
    );
    const originalServices = core.service;
    const originalConversation = conversationState.activeConversation();
    const conversation = new Conversation(
      'conversation-id',
      'example.com',
      CONVERSATION_PROTOCOL.MLS,
      translateForTest,
    );
    conversation.groupId = 'group-id';
    const handleEvent = vi.fn(async () => {
      return {status: 'unhandled' as const};
    });
    const conversationService = {handleEvent} as unknown as ConversationService;
    const store = new MemoryEngine();
    await store.init('DebugUtil.test');
    const notification = new NotificationService(apiClient, store, conversationService);
    core.service = {...core.service, notification} as NonNullable<Core['service']>;
    conversationState.activeConversation(conversation);
    const debug = debugUtil;
    const displayedTargets = vi.fn();
    const subscription = debug.ignoredMLSConversation.subscribe(displayedTargets);
    const event = {
      type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE as const,
      conversation: conversation.id,
      qualified_conversation: conversation.qualifiedId,
      data: '',
      from: '',
      time: '',
    };
    const incoming = {id: 'notification-id', payload: [event], transient: true};

    try {
      debug.setIgnoreIncomingMLS(true);
      expect(debug.ignoredMLSConversation()).toEqual(conversation.qualifiedId);
      await expect(notification.handleNotification(incoming, NotificationSource.WEBSOCKET).next()).resolves.toEqual({
        done: true,
        value: undefined,
      });
      expect(handleEvent).not.toHaveBeenCalled();

      const replacement = new NotificationService(apiClient, store, conversationService);
      core.service = {...core.service, notification: replacement} as NonNullable<Core['service']>;
      core.emit(EVENTS.SERVICES_CHANGED);

      expect(debug.ignoredMLSConversation()).toBeUndefined();
      expect(displayedTargets).toHaveBeenLastCalledWith(undefined);
      await expect(replacement.handleNotification(incoming, NotificationSource.WEBSOCKET).next()).resolves.toEqual({
        done: false,
        value: {event},
      });
      expect(handleEvent).toHaveBeenCalledWith(event);
    } finally {
      subscription.dispose();
      core.service = originalServices;
      conversationState.activeConversation(originalConversation);
    }
  });
});
