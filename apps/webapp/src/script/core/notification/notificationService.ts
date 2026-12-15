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

import {isUndefined} from '@sindresorhus/is';

import {GenericMessage} from '@wireapp/protocol-messaging';

import {NotificationBackendRepository} from './notificationBackendRepository';
import {NotificationDatabaseRepository} from './notificationDatabaseRepository';
import {NotificationSource} from './notificationSource.types';
import {isOutdatedNotificationStreamEvent} from './outdatedNotificationStreamEventTypes';

import {APIClient} from '../../apiClient/apiClient';
import {BackendEvent} from '../../apiClient/event/backendEvent';
import {CONVERSATION_EVENT} from '../../apiClient/event/conversationEvent';
import {Notification} from '../../apiClient/notification/notification';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {TypedEventEmitter} from '../../commons/typedEventEmitter/typedEventEmitter';
import {getLogger} from '../../logger/getLogger';
import {getSafeNotificationErrorDetails} from '../../logger/getSafeNotificationErrorDetails';
import {ConversationService} from '../conversation/conversationService/conversationService';
import {CoreError, NotificationError} from '../coreError';
import {DecryptionError} from '../errors/decryptionError';
import type {CRUDEngine} from '../storage/engine/crudEngine';
import {RecordNotFoundError} from '../storage/engine/error/recordNotFoundError';

export type HandledEventPayload = {
  /** the raw event received from backend */
  event: BackendEvent;
  /** the decrypted data in case the event was an encrypted event */
  decryptedData?: GenericMessage;
  /** in case decryption went wrong, this will contain information about the decryption error */
  decryptionError?: DecryptionError;
};

export type HandledEventPayloads = HandledEventPayload | readonly HandledEventPayload[];

/**
 * The result of handling an event
 * - unhandled: The event was not handled by the particular service
 * - ignored: The event was handled, but it got marked as ignored for whatever reason, it will not be emitted
 * - handled: The event was handled and its payload will be emitted
 */
export type HandledEventResult =
  {status: 'unhandled'} | {status: 'ignored'} | {status: 'handled'; payload: HandledEventPayloads | null};

enum TOPIC {
  NOTIFICATION_ERROR = 'NotificationService.TOPIC.NOTIFICATION_ERROR',
}

export type NotificationHandler = (
  notification: Notification,
  source: NotificationSource,
  progress: {done: number; total: number},
) => Promise<void>;

type Events = {
  [TOPIC.NOTIFICATION_ERROR]: NotificationError;
};

export class NotificationService extends TypedEventEmitter<Events> {
  private readonly apiClient: APIClient;
  private readonly backend: NotificationBackendRepository;
  private readonly database: NotificationDatabaseRepository;
  private readonly logger = getLogger('@wireapp/core/NotificationService');
  public static readonly TOPIC = TOPIC;
  private ignoredMLSConversation?: QualifiedId;

  /** Debug helper: drop incoming MLS events before decryption, without pausing notification acknowledgement. */
  public setIgnoredMLSConversation(conversation?: QualifiedId): void {
    this.ignoredMLSConversation = conversation;
  }

  constructor(
    apiClient: APIClient,
    storeEngine: CRUDEngine,
    private readonly conversationService: ConversationService,
  ) {
    super();
    this.apiClient = apiClient;
    this.backend = new NotificationBackendRepository(this.apiClient);
    this.database = new NotificationDatabaseRepository(storeEngine);
  }

  private async getAllNotifications(
    since: string,
    abortController?: AbortController,
  ): ReturnType<NotificationBackendRepository['getAllNotifications']> {
    const clientId = this.apiClient.clientId;
    return this.backend.getAllNotifications(clientId, since, abortController);
  }

  /**
   * Should only be called with a completely new client.
   *
   * @deprecated This method is used to handle legacy notifications from the backend.
   * It can be removed when all clients are capable of handling consumable notifications.
   */
  public async legacyInitializeNotificationStream(clientId: string): Promise<string> {
    await this.setLastEventDate(new Date(0));
    const latestNotification = await this.backend.getLastNotification(clientId);
    return this.setLastNotificationId(latestNotification);
  }

  public async hasHistory(): Promise<boolean> {
    const notificationEvents = await this.getNotificationEventList();
    return notificationEvents.length > 0;
  }

  public getNotificationEventList(): Promise<BackendEvent[]> {
    return this.database.getNotificationEventList();
  }

  public async setLastEventDate(eventDate: Date): Promise<Date> {
    let databaseLastEventDate: Date | undefined;

    try {
      databaseLastEventDate = await this.database.getLastEventDate();
    } catch (error: unknown) {
      if (error instanceof RecordNotFoundError || (error as Error).constructor.name === RecordNotFoundError.name) {
        return this.database.createLastEventDate(eventDate);
      }
      throw error;
    }

    if (databaseLastEventDate !== undefined && eventDate > databaseLastEventDate) {
      return this.database.updateLastEventDate(eventDate);
    }

    return databaseLastEventDate;
  }

  private async setLastNotificationId(lastNotification: Notification): Promise<string> {
    return this.database.updateLastNotificationId(lastNotification);
  }

  /**
   * Processes the notification stream and calls the provided handler for each notification.
   * If there are missed notifications, it will call the onMissedNotifications callback with the missed notification ID.
   *
   * @param notificationHandler - The handler to process each notification.
   * @param onMissedNotifications - Callback to handle missed notifications.
   * @returns An object containing the total number of notifications processed, number of errors, and successes.
   *
   * @deprecated When all client are migrated to the consumable/async notification stream, this method must be removed.
   */
  public async legacyProcessNotificationStream(
    notificationHandler: NotificationHandler,
    onMissedNotifications: (notificationId: string) => void,
    abortHandler?: AbortController,
  ): Promise<{total: number; error: number; success: number}> {
    const lastNotificationId = await this.database.getLastNotificationId();
    const {notifications, missedNotification} = await this.getAllNotifications(lastNotificationId, abortHandler);
    if (missedNotification !== undefined && missedNotification.length > 0) {
      onMissedNotifications(missedNotification);
    }

    const results = {total: notifications.length, error: 0, success: 0};
    for (const [index, notification] of notifications.entries()) {
      if (abortHandler?.signal.aborted === true) {
        /* Stop handling notifications if the websocket has been disconnected.
         * Upon reconnecting we are going to restart handling the notification stream for where we left of
         */
        this.logger.debug('Stopped processing catch-up notifications after disconnect', {
          subsystem: 'websocket-lifecycle',
          event: 'legacy-catchup-cancelled',
          processed: index,
          total: notifications.length,
        });

        return results;
      }
      try {
        await notificationHandler(notification, NotificationSource.NOTIFICATION_STREAM, {
          done: index + 1,
          total: notifications.length,
        });
        results.success++;
      } catch (error: unknown) {
        const {errorName, errorMessage} = getSafeNotificationErrorDetails(error);
        this.logger.error('Could not process a catch-up notification', {
          subsystem: 'websocket-lifecycle',
          event: 'catchup-notification-failed',
          errorName,
          errorMessage,
        });
        results.error++;
      }
    }
    return results;
  }

  /**
   * Checks if an event should be ignored.
   * An event that has a date prior to that last event that we have parsed should be ignored
   *
   * @param event
   * @param source
   * @param lastEventDate?
   */
  private isOutdatedEvent(
    event: {time: string; type: string},
    source: NotificationSource,
    lastEventDate?: Date,
  ): boolean {
    return isOutdatedNotificationStreamEvent(event, source, lastEventDate);
  }

  private shouldDropIncomingMLSEvent(event: BackendEvent): boolean {
    const target = this.ignoredMLSConversation;
    if (
      isUndefined(target) ||
      (event.type !== CONVERSATION_EVENT.MLS_MESSAGE_ADD && event.type !== CONVERSATION_EVENT.MLS_WELCOME_MESSAGE)
    ) {
      return false;
    }

    // Welcome events carry the conversation identity in qualified_conversation; the legacy field may be absent.
    if (!isUndefined(event.qualified_conversation)) {
      return event.qualified_conversation.id === target.id && event.qualified_conversation.domain === target.domain;
    }

    return event.conversation === target.id;
  }

  public async *handleNotification(
    notification: Notification,
    source: NotificationSource,
  ): AsyncGenerator<HandledEventPayload> {
    for (const event of notification.payload) {
      if (this.shouldDropIncomingMLSEvent(event)) {
        this.logger.warn('Debug: dropping incoming MLS event', {type: event.type});
        continue;
      }
      let lastEventDate: Date | undefined = undefined;
      try {
        lastEventDate = await this.database.getLastEventDate();
      } catch {
        // Ignore errors when fetching last event date
      }
      if ('time' in event && this.isOutdatedEvent(event, source, lastEventDate)) {
        this.logger.info(`Ignored outdated event type: '${event.type}'`);
        continue;
      }
      try {
        const handledEventResult = await this.handleEvent(event);
        if (handledEventResult.status === 'handled' && handledEventResult.payload !== null) {
          const payloads = Array.isArray(handledEventResult.payload)
            ? handledEventResult.payload
            : [handledEventResult.payload];
          yield* payloads;
        }
      } catch (error: unknown) {
        const {errorName, errorMessage} = getSafeNotificationErrorDetails(error);
        this.logger.error('Could not process a notification event', {
          subsystem: 'websocket-lifecycle',
          event: 'notification-event-processing-failed',
          eventType: event.type,
          source,
          errorName,
          errorMessage,
        });
        const notificationError: NotificationError = {
          error: error as Error,
          notification,
          type: CoreError.NOTIFICATION_ERROR,
        };
        this.emit(NotificationService.TOPIC.NOTIFICATION_ERROR, notificationError);
      }
    }
    if (notification.transient !== true) {
      // keep track of the last handled notification for next time we fetch the notification stream
      await this.setLastNotificationId(notification);
    }
  }

  /**
   * Will process one event
   * @param event The backend event to process
   * @return event handling status and if event was handled, the payload
   */
  private async handleEvent(event: BackendEvent): Promise<HandledEventResult> {
    const conversationEventResult = await this.conversationService.handleEvent(event);
    if (conversationEventResult.status !== 'unhandled') {
      return conversationEventResult;
    }

    return {status: 'handled', payload: {event}};
  }
}
