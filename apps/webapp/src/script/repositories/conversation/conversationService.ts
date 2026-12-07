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

import {isArray, isEmptyString, isNonEmptyString, isTruthy, isUndefined} from '@sindresorhus/is';
import {Task, task} from 'true-myth';
import {container} from 'tsyringe';

import {MLSCapableConversation} from './conversationSelectors';

import type {
  CONVERSATION_ACCESS_ROLE,
  Conversation as BackendConversation,
  MLS1to1Conversation,
  CONVERSATION_ACCESS,
  ADD_PERMISSION,
} from '../../apiClient/conversation/conversation';
import type {ConversationCode} from '../../apiClient/conversation/conversationCode';
import type {ConversationJoinData} from '../../apiClient/conversation/data/conversationJoinData';
import type {
  ConversationMemberUpdateData,
  ConversationOtherMemberUpdateData,
} from '../../apiClient/conversation/data/conversationMemberUpdateData';
import type {ConversationReceiptModeUpdateData} from '../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import type {RemoteConversations} from '../../apiClient/conversation/remoteConversations';
import {
  ConversationProtocolUpdateEvent,
  type ConversationAddPermissionUpdateEvent,
  ConversationCodeDeleteEvent,
  ConversationCodeUpdateEvent,
  ConversationEvent,
  ConversationMemberJoinEvent,
  ConversationMemberLeaveEvent,
  ConversationMessageTimerUpdateEvent,
  ConversationReceiptModeUpdateEvent,
  ConversationRenameEvent,
} from '../../apiClient/event/conversationEvent';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {ConversationService as CoreConversationService} from '../../core/conversation/conversationService/conversationService';
import {MLSServiceEvents} from '../../core/messagingProtocols/mls/mlsService/mlsService';
import {MessageCategory} from '../../message/messageCategory';
import {APIClient} from '../../service/apiClientSingleton';
import {Core} from '../../service/coreSingleton';
import {getLogger} from '../../util/logger';
import type {Conversation as ConversationEntity} from '../entity/conversation';
import {ClientEvent} from '../event/client';
import type {EventService} from '../event/eventService';
import {getSearchRegex} from '../search/fullTextSearch';
import {ConversationRecord} from '../storage/record/conversationRecord';
import type {EventRecord} from '../storage/record/eventRecord';
import {StorageSchemata} from '../storage/storageSchemata';
import {StorageService} from '../storage/storageService';

const minimumLegacyAccessRoleBackendVersion = 3;
const remoteConversationLookbackInDays = 30;

const logger = getLogger('ConversationService');
const SEARCH_BATCH_SIZE = 500;

type CompositeMessageItem = {
  text?: {content?: string; message?: string};
  button?: {text?: string};
};

type ConversationEventData = {
  content?: string;
  message?: string;
  text?: {content?: string};
  items?: CompositeMessageItem[];
};

type SearchableConversationEvent = EventRecord & {
  data?: ConversationEventData;
  ephemeral_expires?: boolean | number | string;
  type?: string;
};
type ConversationSearchEventLoader = Pick<EventService, 'loadEventsWithCategory'>;

function waitForNextSearchBatch(): Promise<void> {
  return new Promise<void>(resolve => {
    return setTimeout(resolve, 0);
  });
}

function createSearchAbortError(): Error {
  const error = new Error('Conversation search aborted');
  error.name = 'AbortError';
  return error;
}

function throwIfSearchAborted(abortSignal?: AbortSignal): void {
  if (abortSignal?.aborted === true) {
    throw createSearchAbortError();
  }
}

const TextExtractors: Partial<Record<string, (event: SearchableConversationEvent) => string>> = {
  [ClientEvent.CONVERSATION.MESSAGE_ADD]: event => {
    const messageTextContent = event.data?.content;

    return isNonEmptyString(messageTextContent) ? messageTextContent : (event.data?.message ?? '');
  },
  [ClientEvent.CONVERSATION.MULTIPART_MESSAGE_ADD]: event => {
    return event.data?.text?.content ?? '';
  },
  [ClientEvent.CONVERSATION.COMPOSITE_MESSAGE_ADD]: event => {
    const items: CompositeMessageItem[] = isArray(event.data?.items) ? event.data.items : [];
    return items
      .flatMap(item => {
        if (!isUndefined(item?.text)) {
          const messageTextContent = item.text.content;

          return [isNonEmptyString(messageTextContent) ? messageTextContent : (item.text.message ?? '')];
        }
        if (!isUndefined(item?.button)) {
          return [item.button.text ?? ''];
        }
        return [];
      })
      .filter((text: string) => {
        return text.length > 0;
      })
      .join(' ');
  },
};

type FindMatchingConversationEventsParameters = {
  abortSignal?: AbortSignal;
  events: SearchableConversationEvent[];
  getSearchableText: (event: SearchableConversationEvent) => string;
  searchRegex: RegExp;
};

async function findMatchingConversationEvents(
  options: FindMatchingConversationEventsParameters,
): Promise<SearchableConversationEvent[]> {
  const {abortSignal, events, getSearchableText, searchRegex} = options;
  const matchingEvents: SearchableConversationEvent[] = [];

  throwIfSearchAborted(abortSignal);

  for (let index = 0; index < events.length; index += 1) {
    if (index > 0 && index % SEARCH_BATCH_SIZE === 0) {
      await waitForNextSearchBatch();
      throwIfSearchAborted(abortSignal);
    }

    const event = events[index];
    if (event.ephemeral_expires === true) {
      continue;
    }

    const searchableText = getSearchableText(event);
    searchRegex.lastIndex = 0;
    if (isNonEmptyString(searchableText) && searchRegex.test(searchableText)) {
      matchingEvents.push(event);
    }
  }

  return matchingEvents;
}

export class ConversationService {
  private readonly eventService: ConversationSearchEventLoader;

  constructor(
    eventService: ConversationSearchEventLoader,
    private readonly storageService = container.resolve(StorageService),
    private readonly apiClient = container.resolve(APIClient),
    private readonly core = container.resolve(Core),
  ) {
    this.eventService = eventService;
  }

  private get coreConversationService(): CoreConversationService {
    const conversationService = this.core.service?.conversation;

    if (isUndefined(conversationService)) {
      throw new Error('Conversation service not available');
    }

    return conversationService;
  }

  //##############################################################################
  // Get conversations
  //##############################################################################

  /**
   * Retrieves all the conversations of a user.
   * @returns Resolves with the conversation information
   */
  async getAllConversations(): Promise<RemoteConversations> {
    return this.coreConversationService.getConversations();
  }

  /**
   * Get a conversation by ID.
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/conversation
   *
   * @deprecated Use {@link getSafeConversationById} instead. This method rejects on any
   * fetch failure, leaking errors out of the caller's data model. Prefer the `Task`-returning
   * variant so failures become a first-class case the type-checker can enforce handling for.
   */
  getConversationById(qualifiedId: QualifiedId): Promise<BackendConversation> {
    const {id, domain} = qualifiedId;
    return this.apiClient.api.conversation.getConversation({domain, id});
  }

  /**
   * Get a conversation by ID with explicit error handling.
   *
   * Returns a `Task` so failures (network errors, 4xx/5xx, malformed responses) are
   * modeled in the type instead of surfacing as an uncaught promise rejection.
   * Mirrors the convention established by `MLSService.getSafeEpoch`.
   */
  getSafeConversationById(conversationId: QualifiedId): Task<BackendConversation, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return this.apiClient.api.conversation.getConversation(conversationId);
      },
    );
  }

  public async blacklistConversation(conversationId: QualifiedId): Promise<void> {
    await this.coreConversationService.blacklistConversation(conversationId);
  }

  public async removeConversationFromBlacklist(conversationId: QualifiedId): Promise<void> {
    await this.coreConversationService.removeConversationFromBlacklist(conversationId);
  }

  /**
   * Get conversations for a list of conversation IDs.
   * @see https://staging-nginz-https.zinfra.io/v4/api/swagger-ui/#/default/post_conversations_list
   */
  getConversationByIds(conversations: QualifiedId[]): Promise<RemoteConversations> {
    return this.apiClient.api.conversation.getConversationsByQualifiedIds(conversations);
  }

  /**
   * Update the conversation name.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/updateConversation
   *
   * @param conversationId ID of conversation to rename
   * @param name new name of the conversation
   * @returns Resolves with the server response
   */
  updateConversationName(conversationId: QualifiedId, name: string): Promise<ConversationRenameEvent> {
    return this.apiClient.api.conversation.putConversation(conversationId, {
      name,
    });
  }

  /**
   * Update the conversation protocol.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/updateConversation
   *
   * @param conversationId ID of conversation to rename
   * @param protocol new protocol of the conversation
   * @returns Resolves with the server response
   */
  updateConversationProtocol(
    conversationId: QualifiedId,
    protocol: CONVERSATION_PROTOCOL.MIXED | CONVERSATION_PROTOCOL.MLS,
  ): Promise<ConversationProtocolUpdateEvent | null> {
    return this.apiClient.api.conversation.putConversationProtocol(conversationId, protocol);
  }

  /**
   * Update the conversation message timer value.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/updateConversationMessageTimer
   *
   * @param conversationId ID of conversation to rename
   * @param messageTimer new message timer of the conversation
   * @returns Resolves with the server response
   */
  updateConversationMessageTimer(
    conversationId: QualifiedId,
    message_timer: number | null,
  ): Promise<ConversationMessageTimerUpdateEvent> {
    return this.apiClient.api.conversation.putConversationMessageTimer(conversationId, {message_timer});
  }

  /**
   * Update the conversation message timer value.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/updateConversationMessageTimer
   *
   * @param conversationId ID of conversation to rename
   * @param receiptMode new receipt mode
   * @returns Resolves with the server response
   */
  updateConversationReceiptMode(
    conversationId: QualifiedId,
    receiptMode: ConversationReceiptModeUpdateData,
  ): Promise<ConversationReceiptModeUpdateEvent> {
    return this.apiClient.api.conversation.putConversationReceiptMode(conversationId, receiptMode);
  }

  /**
   * Update self membership properties.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/updateSelf
   *
   * @param conversation_id ID of conversation to update
   * @param payload Updated properties
   * @returns Resolves with the server response
   */
  updateMemberProperties(conversationId: QualifiedId, payload: Partial<ConversationMemberUpdateData>): Promise<void> {
    return this.apiClient.api.conversation.putMembershipProperties(conversationId, payload);
  }

  //##############################################################################
  // Conversation access
  //##############################################################################

  /**
   * Delete the conversation access code.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/deleteConversationCode
   * @param conversationId ID of conversation to delete access code for
   * @returns Resolves with the server response
   */
  deleteConversationCode(conversationId: string): Promise<ConversationCodeDeleteEvent> {
    return this.apiClient.api.conversation.deleteConversationCode(conversationId);
  }

  /**
   * Get the conversation access code.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/getConversationCode
   * @param conversationId ID of conversation to get access code for
   * @returns Resolves with the server response
   */
  getConversationCode(conversationId: string): Promise<ConversationCode> {
    return this.apiClient.api.conversation.getConversationCode(conversationId);
  }

  /**
   * Request a conversation access code.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/createConversationCode
   * @param conversationId ID of conversation to request access code for
   * @returns Resolves with the server response
   */
  postConversationCode(conversationId: string, password?: string): Promise<ConversationCodeUpdateEvent> {
    return this.apiClient.api.conversation.postConversationCodeRequest(conversationId, password);
  }

  /**
   * Join a conversation using a code.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/joinConversationByCode
   * @param key Conversation identifier
   * @param code Conversation access code
   * @returns Resolves with the server response
   */
  postConversationJoin(key: string, code: string, password?: string): Promise<ConversationMemberJoinEvent> {
    return this.apiClient.api.conversation.postJoinByCode({code, key, password});
  }

  /**
   * Join a conversation using a code.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/joinConversationByCode
   * @param key Conversation identifier
   * @param code Conversation access code
   * @returns Resolves with the server response
   */
  getConversationJoin(key: string, code: string): Promise<ConversationJoinData> {
    return this.apiClient.api.conversation.getJoinByCode({code, key});
  }

  /**
   * Update conversation access mode.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/updateConversationAccess
   *
   * @param conversationId ID of conversation
   * @param accessModes Conversation access mode
   * @param accessRole Conversation access role
   * @returns Resolves with the server response
   */
  putConversationAccess(
    conversationId: QualifiedId,
    accessModes: CONVERSATION_ACCESS[],
    accessRole: CONVERSATION_ACCESS_ROLE[],
  ): Promise<ConversationEvent> {
    const accessRoleField =
      this.apiClient.backendFeatures.version >= minimumLegacyAccessRoleBackendVersion
        ? 'access_role'
        : 'access_role_v2';

    return this.apiClient.api.conversation.putAccess(conversationId, {
      access: accessModes,
      [accessRoleField]: accessRole,
    });
  }

  //##############################################################################
  // Send events
  //##############################################################################

  /**
   * Remove service from conversation.
   *
   * @param conversationId ID of conversation to remove service from
   * @param userId ID of service to be removed from the the conversation
   * @returns Resolves with the server response
   */
  deleteBots(conversationId: string, userId: string): Promise<void> {
    return this.apiClient.api.conversation.deleteBot(conversationId, userId);
  }

  /**
   * Remove member from conversation.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/removeMember
   *
   * @param conversationId ID of conversation to remove member from
   * @param userId ID of member to be removed from the the conversation
   * @returns Resolves with the server response
   */
  deleteMembers(conversationId: QualifiedId, userId: QualifiedId): Promise<ConversationMemberLeaveEvent> {
    return this.apiClient.api.conversation.deleteMember(conversationId, userId);
  }

  putMembers(conversationId: QualifiedId, userId: QualifiedId, data: ConversationOtherMemberUpdateData): Promise<void> {
    return this.apiClient.api.conversation.putOtherMember(userId, conversationId, data);
  }

  deleteConversation(teamId: string, conversationId: string): Promise<void> {
    return this.apiClient.api.teams.conversation.deleteConversation(teamId, conversationId);
  }

  putAddPermission(
    conversationId: QualifiedId,
    addPermission: ADD_PERMISSION,
  ): Promise<ConversationAddPermissionUpdateEvent> {
    return this.apiClient.api.conversation.putAddPermission(conversationId, addPermission);
  }

  /**
   * Add a service to an existing conversation.
   *
   * @param conversationId ID of conversation to add users to
   * @param providerId ID of service provider
   * @param serviceId ID of service
   * @returns Resolves with the server response
   */
  postBots(conversationId: string, providerId: string, serviceId: string): Promise<ConversationMemberJoinEvent> {
    return this.apiClient.api.conversation.postBot(conversationId, providerId, serviceId);
  }

  //##############################################################################
  // Database interactions
  //##############################################################################

  /**
   * Deletes a conversation entity from the local database.
   * @returns Resolves when the entity was deleted
   */
  async deleteConversationFromDb(conversationId: string): Promise<string> {
    return this.storageService.delete(StorageSchemata.OBJECT_STORE.CONVERSATIONS, conversationId);
  }

  loadConversation<T>(conversationId: string): Promise<T | undefined> {
    return this.storageService.load(StorageSchemata.OBJECT_STORE.CONVERSATIONS, conversationId);
  }

  /**
   * Get active conversations from database.
   * @returns Resolves with active conversations
   */
  async getActiveConversationsFromDb(): Promise<QualifiedId[]> {
    const min_date = new Date();
    min_date.setDate(min_date.getDate() - remoteConversationLookbackInDays);

    let events;

    if (!isUndefined(this.storageService.db)) {
      events = await this.storageService.db
        .table(StorageSchemata.OBJECT_STORE.EVENTS)
        .where('time')
        .aboveOrEqual(min_date.toISOString())
        .toArray();
    } else {
      const records = await this.storageService.getAll<{time: number}>(StorageSchemata.OBJECT_STORE.EVENTS);
      events = records
        .filter(record => {
          return record.time.toString() >= min_date.toISOString();
        })
        .toSorted((firstRecord, secondRecord) => {
          return firstRecord.time - secondRecord.time;
        });
    }

    const conversations = events.reduce((accumulated, event) => {
      // TODO(federation): generate fully qualified ids
      const eventCount = accumulated[event.conversation];
      accumulated[event.conversation] = (isTruthy(eventCount) ? eventCount : 0) + 1;
      return accumulated;
    }, {});

    return Object.keys(conversations)
      .toSorted((id_a, id_b) => {
        return conversations[id_b] - conversations[id_a];
      })
      .map(id => {
        return {domain: '', id};
      });
  }

  /**
   * Loads conversation states from the local database.
   * @returns Resolves with all the stored conversation states
   */
  loadConversationStatesFromDb<T>(): Promise<T[]> {
    return this.storageService.getAll(StorageSchemata.OBJECT_STORE.CONVERSATIONS);
  }

  /**
   * Saves a list of conversation records in the local database.
   * @param conversations Conversation entity
   * @returns Resolves with a list of conversation records
   */
  async saveConversationsInDb(conversations: ConversationRecord[]): Promise<ConversationRecord[]> {
    if (!isUndefined(this.storageService.db)) {
      const keys = conversations.map(conversation => {
        return conversation.id;
      });
      await this.storageService.db.table(StorageSchemata.OBJECT_STORE.CONVERSATIONS).bulkPut(conversations, keys);
    } else {
      for (const conversation of conversations) {
        await this.storageService.save(StorageSchemata.OBJECT_STORE.CONVERSATIONS, conversation.id, conversation);
      }
    }

    return conversations;
  }

  /**
   * Saves a conversation entity in the local database.
   * @param conversation_et Conversation entity
   * @returns Resolves with the conversation entity
   */
  saveConversationStateInDb(conversation_et: ConversationEntity): Promise<ConversationEntity> {
    const conversationData = conversation_et.serialize();

    return this.storageService
      .save(StorageSchemata.OBJECT_STORE.CONVERSATIONS, conversation_et.id, conversationData)
      .then(() => {
        return conversation_et;
      });
  }

  /**
   * Search for text in given conversation.
   *
   * @param conversation_id ID of conversation to add users to
   * @param query will be checked in against all text messages
   * @returns Resolves with the matching events
   */
  async searchInConversation(
    conversation_id: string,
    query: string,
    abortSignal?: AbortSignal,
  ): Promise<SearchableConversationEvent[]> {
    const trimmedQuery = query.trim();
    if (isEmptyString(trimmedQuery)) {
      return [];
    }

    const category_min = MessageCategory.TEXT;
    const category_max = MessageCategory.TEXT | MessageCategory.LINK | MessageCategory.LINK_PREVIEW;

    const events = (await this.eventService.loadEventsWithCategory(
      conversation_id,
      category_min,
      category_max,
    )) as SearchableConversationEvent[];
    const searchRegex = getSearchRegex(trimmedQuery);

    return findMatchingConversationEvents({
      abortSignal,
      events,
      getSearchableText: event => {
        return this.getEventSearchableText(event);
      },
      searchRegex,
    });
  }

  private getEventSearchableText(event: SearchableConversationEvent): string {
    try {
      const messageTextContent = event.data?.content;
      const contentOrLegacyText = isNonEmptyString(messageTextContent)
        ? messageTextContent
        : (event.data?.message ?? '');
      const extractor = isNonEmptyString(event.type) ? TextExtractors[event.type] : undefined;
      const extractedText = extractor?.(event) ?? '';
      return isNonEmptyString(extractedText) ? extractedText : contentOrLegacyText;
    } catch (err) {
      logger.error('Error extracting searchable text from event', {event, error: err});
      return '';
    }
  }

  /**
   * Wipes MLS conversation in corecrypto and deletes the conversation state.
   * @param mlsConversation mls conversation
   */
  async wipeMLSCapableConversation(conversation: MLSCapableConversation): Promise<void> {
    const {groupId} = conversation;
    await this.coreConversationService.wipeMLSConversation(groupId);
  }

  public addMLSConversationRecoveredListener(onRecovered: (conversationId: QualifiedId) => void): void {
    this.coreConversationService.on('MLSConversationRecovered', ({conversationId}) => {
      return onRecovered(conversationId);
    });
  }

  public addMLSEventDistributedListener(onDistributed: (events: any, time: string) => void): void {
    // Listen to the MLS distributed event to handle events that were distributed
    this.coreConversationService.on(MLSServiceEvents.MLS_EVENT_DISTRIBUTED, ({events, time}) => {
      return onDistributed(events, time);
    });
  }

  /**
   * Will try to register mls group by sending an empty commit to establish it.
   * After group was successfully established, it will try to add other users to the group.
   *
   * @param groupId - id of the MLS group
   * @param conversationId - id of the conversation
   * @param selfUserId - id of the self user
   * @param qualifiedUsers - list of qualified users to add to the group (should not include the self user)
   */
  public readonly tryEstablishingMLSGroup = (params: {
    groupId: string;
    conversationId: QualifiedId;
    selfUserId: QualifiedId;
    qualifiedUsers: QualifiedId[];
  }): Promise<void> => {
    return this.coreConversationService.tryEstablishingMLSGroup(params);
  };

  /**
   * Checks if MLS conversation exists locally.
   * @param groupId id of the MLS group
   */
  async mlsGroupExistsLocally(groupId: string): Promise<boolean> {
    return this.coreConversationService.mlsGroupExistsLocally(groupId);
  }

  /**
   * Will check if mls group is established locally.
   * Group is established after the first commit was sent in the group and epoch number is at least 1.
   * @param groupId groupId of the conversation
   */
  async isMLSGroupEstablishedLocally(groupId: string): Promise<boolean> {
    return this.coreConversationService.isMLSGroupEstablishedLocally(groupId);
  }

  async getMLS1to1Conversation(userId: QualifiedId): Promise<MLS1to1Conversation> {
    return this.coreConversationService.getMLS1to1Conversation(userId);
  }
}
