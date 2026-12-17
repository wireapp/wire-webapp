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

import type {ClientConversationEvent} from './eventBuilder/eventBuilder';

import {ConversationEvent} from '../../apiClient/event/conversationEvent';
import {FederationEvent} from '../../apiClient/event/federationEvent';
import type {Conversation} from '../entity/conversation';

type ConversationEventPayload = ConversationEvent | ClientConversationEvent | FederationEvent;
type EventHandlingFunction = (conversationEntity: Conversation, eventJson: unknown) => void | Promise<unknown>;

export type EventHandlingConfig = {[eventId: string]: EventHandlingFunction};

/**
 * Abstract class that represents an entity that can react to a conversation event.
 */
export class AbstractConversationEventHandler {
  private eventHandlingConfig: EventHandlingConfig;

  constructor() {
    this.eventHandlingConfig = {};
  }

  /**
   * Adds an event handling config to the current instance.
   *
   * @param eventHandlingConfig Config containing events name and the associated callback
   */
  setEventHandlingConfig(eventHandlingConfig: EventHandlingConfig): void {
    this.eventHandlingConfig = eventHandlingConfig;
  }

  /**
   * Handles a conversation event.
   *
   * @param conversationEntity the conversation the event relates to
   * @param eventJson JSON data for the event
   */
  handleConversationEvent(conversationEntity: Conversation, eventJson: ConversationEventPayload): Promise<void> {
    const handler = this.eventHandlingConfig[eventJson.type];
    if (handler === undefined) {
      return Promise.resolve();
    }
    return Promise.resolve(handler.call(this, conversationEntity, eventJson)).then((): void => {
      return undefined;
    });
  }
}
