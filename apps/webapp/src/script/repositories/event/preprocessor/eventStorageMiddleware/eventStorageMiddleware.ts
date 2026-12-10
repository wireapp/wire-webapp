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

import {isNonEmptyString, isTruthy, isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {handleAssetEvent} from './eventHandlers/assetEventHandler';
import {handleEditEvent} from './eventHandlers/editedEventHandler';
import {EventValidationError} from './eventHandlers/eventValidationError';
import {handleLinkPreviewEvent} from './eventHandlers/linkPreviewEventHandler';
import {handleReactionEvent} from './eventHandlers/reactionEventHandler';
import {HandledEvents, DBOperation} from './types';

import {CONVERSATION_EVENT} from '../../../../apiClient/event/conversationEvent';
import {isEventRecordFailed, isEventRecordWithFederationError} from '../../../../message/statusType';
import {matchQualifiedIds} from '../../../../util/qualifiedId';
import {fixWebsocketString} from '../../../../util/stringUtil';
import {ConversationState} from '../../../conversation/conversationState';
import {User} from '../../../entity/user/user';
import type {EventRecord} from '../../../storage/record/eventRecord';
import {UserFilter} from '../../../user/userFilter';
import {CONVERSATION} from '../../client';
import {EventMiddleware, IncomingEvent} from '../../eventProcessor';
import {EventService} from '../../eventService';
import {EventSource} from '../../eventSource';
import {eventShouldBeStored} from '../../eventTypeHandling';

const decodeConversationNameForStorage = (event: IncomingEvent, source: EventSource): IncomingEvent => {
  if (
    event.type === CONVERSATION_EVENT.RENAME &&
    source === EventSource.WEBSOCKET &&
    isNonEmptyString(event.data.name)
  ) {
    return {...event, data: {...event.data, name: fixWebsocketString(event.data.name)}};
  }
  return event;
};

export class EventStorageMiddleware implements EventMiddleware {
  constructor(
    private readonly eventService: EventService,
    private readonly selfUser: User,
    private readonly conversationState: ConversationState = container.resolve(ConversationState),
  ) {}

  async processEvent(event: IncomingEvent, source: EventSource): Promise<IncomingEvent | EventRecord> {
    event = decodeConversationNameForStorage(event, source);
    if (!eventShouldBeStored(event)) {
      return event;
    }
    const eventId = 'id' in event && event.id;
    /* We try to load a potential duplicate of the event (same ID, same conversation in the DB). There are multiple valid cases for duplicates:
     * - The event is a retry of a previously failed event
     * - The event is a link preview of a text message previously sent
     * - The event is an asset upload success of a metadata asset message
     */
    const duplicateEvent = isTruthy(eventId)
      ? await this.eventService.loadEvent(event.conversation, eventId)
      : undefined;

    // We first validate that the event is valid
    this.validateEvent(event, source, duplicateEvent);
    if (event.type === CONVERSATION.SESSION_RESET && isTruthy(duplicateEvent)) {
      return duplicateEvent;
    }
    // Then ask the different handlers which DB operations to perform
    const operation = await this.getDbOperation(event, duplicateEvent);
    // And finally execute the operation
    return this.execDBOperation(operation, event.conversation);
  }

  private async getDbOperation(event: HandledEvents, duplicateEvent?: HandledEvents): Promise<DBOperation> {
    const handlers = [handleLinkPreviewEvent, handleEditEvent, handleAssetEvent, handleReactionEvent];
    for (const handler of handlers) {
      const operation = await handler(event, {
        duplicateEvent,
        selfUserId: this.selfUser.id,
        findEvent: eventId => {
          return this.eventService.loadEvent(event.conversation, eventId);
        },
      });
      if (!isUndefined(operation)) {
        return operation;
      }
    }
    return {type: 'insert', event};
  }

  private validateEvent(event: HandledEvents, source: EventSource, duplicateEvent?: EventRecord): void {
    if (event.type === CONVERSATION_EVENT.MEMBER_LEAVE && source !== EventSource.NOTIFICATION_STREAM) {
      /*
        When we receive a `member-leave` event that is not from the notification stream
        we should check that the user is actually still part of the
        conversation before forwarding the event. If the user is already not part
        of the conversation, then we can throw a validation error
        (that means the user was already removed by another member-leave event)
      */
      if (!isTruthy(event.qualified_conversation)) {
        return;
      }
      const conversation = this.conversationState.findConversation(event.qualified_conversation);

      const qualifiedUserIds = event.data.qualified_user_ids;

      if (isUndefined(conversation) || !isTruthy(qualifiedUserIds)) {
        return;
      }

      const usersNotPartofConversation = qualifiedUserIds.reduce((acc, qualifiedUserId) => {
        const isDeleted = conversation.allUserEntities().find(user => {
          return matchQualifiedIds(user.qualifiedId, qualifiedUserId);
        })?.isDeleted;

        const isParticipant = UserFilter.isParticipant(conversation, qualifiedUserId);

        return acc || isDeleted === true || !isParticipant;
      }, false);

      if (usersNotPartofConversation) {
        throw new EventValidationError('User is not part of the conversation');
      }
    }

    if (!isTruthy(duplicateEvent)) {
      return;
    }

    if (duplicateEvent.from !== event.from) {
      throw new EventValidationError('ID previously used by another user');
    }

    if (event.type !== duplicateEvent.type) {
      throw new EventValidationError('ID already used for a different type of message');
    }

    if (event.type === CONVERSATION.MESSAGE_ADD && duplicateEvent.type === CONVERSATION.MESSAGE_ADD) {
      const isValidUpdate = isTruthy(event.data.previews?.length) || isTruthy(event.data.replacing_message_id);
      const isRetryAttempt = isEventRecordFailed(duplicateEvent) || isEventRecordWithFederationError(duplicateEvent);

      if (!isValidUpdate && !isRetryAttempt) {
        throw new EventValidationError('ID already used for a successfully sent message');
      }
    }
  }

  private async execDBOperation(operation: DBOperation, conversationId: string): Promise<HandledEvents | EventRecord> {
    switch (operation.type) {
      case 'insert':
        return this.eventService.saveEvent(operation.event);

      case 'update':
        await this.eventService.replaceEvent(operation.updates);
        break;

      case 'sequential-update':
        await this.eventService.updateEventSequentially(operation.updates);
        break;

      case 'delete':
        await this.eventService.deleteEvent(conversationId, operation.id);
    }
    return operation.event;
  }
}
