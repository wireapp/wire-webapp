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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {container} from 'tsyringe';
import {debounce} from 'underscore';

import {
  getUsersToDeleteFromFederatedConversations,
  getFederationDeleteEventUpdates,
} from './conversationFederationUtils';

import {FEDERATION_EVENT} from '../../../../apiClient/event/federationEvent';
import {ServerTimeHandler} from '../../../../time/serverTimeHandler';
import {ConversationState} from '../../../conversation/conversationState';
import {ConversationStatus} from '../../../conversation/conversationStatus';
import {EventBuilder} from '../../../conversation/eventBuilder/eventBuilder';
import {Conversation} from '../../../entity/conversation';
import {User} from '../../../entity/user/user';
import {EventProcessor, IncomingEvent} from '../../eventProcessor';
import {EventRepository} from '../../eventRepository';

const federationEventDebounceInMilliseconds = 1000;

export class FederationEventProcessor implements EventProcessor {
  constructor(
    private eventRepository: EventRepository,
    private serverTimeHandler: ServerTimeHandler,
    private selfUser: User,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private conversationState: ConversationState = container.resolve(ConversationState),
  ) {}

  async processEvent(event: IncomingEvent): Promise<void> {
    const {type} = event;

    switch (type) {
      case FEDERATION_EVENT.FEDERATION_DELETE:
        const {domain: deletedDomain} = event;
        await this.onFederationDelete(deletedDomain);
        break;

      case FEDERATION_EVENT.FEDERATION_CONNECTION_REMOVED:
        const {domains: deletedDomains} = event;
        await this.onFederationConnectionRemove(deletedDomains);
        break;
    }
  }

  /**
   * For the `federation.delete` event: (Backend A has stopped federating with us)
      - receive the event from backend
      - leave the conversations locally that are owned by the backend A which was deleted.
      - remove the deleted backend A users locally from our own conversations.
      - insert system message to the affected conversations about federation termination.
   * @param deletedDomain the domain that stopped federating
   */
  private onFederationDelete = debounce((deletedDomain: string) => {
    return this.observeEventProcessing(this.processFederationDeletion(deletedDomain));
  }, federationEventDebounceInMilliseconds);

  private async processFederationDeletion(deletedDomain: string): Promise<void> {
    const allConversations = this.conversationState.conversations().filter(conversation => {
      return !this.conversationState.isSelfConversation(conversation);
    });

    const {conversationsToDeleteUsers, conversationsToLeave, connectionRequestsToDelete, conversationsToDisable} =
      getFederationDeleteEventUpdates(deletedDomain, allConversations);

    conversationsToLeave.forEach(conversation => {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.insertFederationStopSystemMessage(conversation, [deletedDomain]);
        await this.removeMembers(conversation, [this.selfUser]);
      });
    });

    connectionRequestsToDelete.forEach(conversation => {
      this.conversationState.conversations.remove(conversation);
    });

    conversationsToDisable.forEach(conversation => {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        conversation.status(ConversationStatus.PAST_MEMBER);
        conversation.firstUserEntity()?.markConnectionAsUnknown();
        await this.insertFederationStopSystemMessage(conversation, [deletedDomain]);
      });
    });

    conversationsToDeleteUsers.forEach(({conversation, users}) => {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.insertFederationStopSystemMessage(conversation, [deletedDomain]);
        await this.removeDeletedFederationUsers(conversation, users);
      });
    });
  }

  /**
   * For the `federation.connectionRemoved` event: (Backend A & B stopped federating, user is on C)
    - receive the event from backend
    - Identify all conversations that are not owned from A or B domain and that contain users from A and B
      - remove users from A and B from those conversations
      - insert system message in those conversations about backend A and B stopping to federate
    - identify all conversations owned by domain A that contains users from B
      - remove users from B from those conversations
      - insert system message in those conversations about backend A and B stopping to federate
    - Identify all conversations owned by domain B that contains users from A
      - remove users from A from those conversations
      - insert system message in those conversations about backend A and B stopping to federate
   * @param domains The domains that stopped federating with each other
   */
  private readonly onFederationConnectionRemove = debounce((domains: string[]) => {
    return this.observeEventProcessing(this.processFederationConnectionRemoval(domains));
  }, federationEventDebounceInMilliseconds);

  private async processFederationConnectionRemoval(domains: string[]): Promise<void> {
    const allConversations = this.conversationState.conversations();
    const result = getUsersToDeleteFromFederatedConversations(domains, allConversations);

    for (const {conversation, usersToRemove} of result) {
      await this.insertFederationStopSystemMessage(conversation, domains);
      await this.removeDeletedFederationUsers(conversation, usersToRemove);
    }
  }

  private observeEventProcessing(eventProcessing: Promise<void>): Promise<void> {
    this.fireAndForgetInvoker.fireAndForget(() => {
      return eventProcessing;
    });

    // Underscore returns this promise when another event is received during processing.
    return eventProcessing;
  }

  private async removeDeletedFederationUsers(conversation: Conversation, users: User[]): Promise<void> {
    if (users.length === 0) {
      return;
    }
    await this.removeMembers(conversation, users);
  }

  private async insertFederationStopSystemMessage(conversation: Conversation, domains: string[]): Promise<void> {
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const event = EventBuilder.buildFederationStop(conversation, this.selfUser, domains, currentTimestamp);
    await this.eventRepository.injectEvent(event, EventRepository.SOURCE.INJECTED);
  }

  /**
   * Will inject a `member-leave` that will then trigger the local removal of the user in the conversation
   * @param conversation the conversation in which we want to remove users
   * @param users the users to remove from the conversation
   */
  private async removeMembers(conversation: Conversation, users: User[]): Promise<void> {
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const event = EventBuilder.buildMemberLeave(
      conversation,
      users.map(user => {
        return user.qualifiedId;
      }),
      '',
      currentTimestamp,
    );
    // Injecting the event will trigger all the handlers that will then actually remove the users from the conversation
    await this.eventRepository.injectEvent(event);
  }
}
