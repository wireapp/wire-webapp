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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNullOrUndefined, isTruthy} from '@sindresorhus/is';

import {RECEIPT_MODE} from '../../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import type {Logger} from '../../../logger/logger';
import {StatusType} from '../../../message/statusType';
import {getLogger} from '../../../util/logger';
import type {ConversationRepository} from '../../conversation/conversationRepository';
import {supportsReadReceipts} from '../../conversation/conversationSelectors';
import type {ConfirmationEvent} from '../../conversation/eventBuilder/eventBuilder';
import {User} from '../../entity/user/user';
import type {EventRecord} from '../../storage/record/eventRecord';
import {ClientEvent} from '../client';
import {EventMiddleware, IncomingEvent} from '../eventProcessor';
import type {EventService} from '../eventService';

export class ReceiptsMiddleware implements EventMiddleware {
  private readonly logger: Logger;

  constructor(
    private readonly eventService: EventService,
    private readonly conversationRepository: ConversationRepository,
    private readonly selfUser: User,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
  ) {
    this.logger = getLogger('ReceiptsMiddleware');
  }

  /**
   * Handles incoming (and injected outgoing) events.
   */
  async processEvent(event: IncomingEvent): Promise<IncomingEvent> {
    switch (event.type) {
      case ClientEvent.CONVERSATION.ASSET_ADD:
      case ClientEvent.CONVERSATION.KNOCK:
      case ClientEvent.CONVERSATION.LOCATION:
      case ClientEvent.CONVERSATION.MESSAGE_ADD: {
        const qualifiedConversation = isTruthy(event.qualified_conversation)
          ? event.qualified_conversation
          : {domain: '', id: event.conversation};
        const conversation = await this.conversationRepository.getConversationById(qualifiedConversation);
        if (!isNullOrUndefined(conversation) && !supportsReadReceipts(conversation)) {
          event.data.expects_read_confirmation = false;
        } else if (conversation?.isGroupOrChannel()) {
          // We only override the value of expects_read_confirmation for group conversations (one to one conversation use the value set by the sender)
          event.data.expects_read_confirmation = conversation.receiptMode() === RECEIPT_MODE.ON;
        }
        return event;
      }
      case ClientEvent.CONVERSATION.CONFIRMATION: {
        if (event.data.status === StatusType.SEEN) {
          const conversation = await this.conversationRepository.getConversationById(
            event.qualified_conversation ?? {domain: '', id: event.conversation},
          );
          if (!isNullOrUndefined(conversation) && !supportsReadReceipts(conversation)) {
            return event;
          }
        }
        const messageIds = event.data.more_message_ids.concat(event.data.message_id);
        const originalEvents = await this.eventService.loadEvents(event.conversation, messageIds);
        originalEvents.forEach(originalEvent => {
          this.fireAndForgetInvoker.fireAndForget(async () => {
            await this.updateConfirmationStatus(originalEvent, event);
          });
        });
        this.logger.info(
          `Confirmed '${originalEvents.length}' messages with status '${event.data.status}' from '${event.from}'`,
        );
        return event;
      }
      default: {
        return Promise.resolve(event);
      }
    }
  }

  private isMyMessage(originalEvent: EventRecord): boolean {
    return this.selfUser.id === originalEvent.from;
  }

  private updateConfirmationStatus(
    originalEvent: EventRecord,
    confirmationEvent: ConfirmationEvent,
  ): Promise<EventRecord | void> {
    const status = confirmationEvent.data.status;
    const currentReceipts =
      'read_receipts' in originalEvent && isTruthy(originalEvent.read_receipts) ? originalEvent.read_receipts : [];

    // I shouldn't receive this read receipt
    if (!this.isMyMessage(originalEvent)) {
      return Promise.resolve();
    }

    const hasReadMessage =
      status === StatusType.SEEN &&
      currentReceipts.some(({userId}) => {
        return confirmationEvent.from === userId;
      });
    if (hasReadMessage) {
      // if the user is already among the readers of the message, nothing more to do
      return Promise.resolve();
    }
    const commonUpdates = {status};
    const readReceiptUpdate =
      status === StatusType.SEEN
        ? {
            read_receipts: currentReceipts.concat([
              {time: confirmationEvent.time, userId: confirmationEvent.from ?? ''},
            ]),
          }
        : {};

    const updatedEvent = {...originalEvent, ...commonUpdates, ...readReceiptUpdate};

    return this.eventService.replaceEvent(updatedEvent);
  }
}
