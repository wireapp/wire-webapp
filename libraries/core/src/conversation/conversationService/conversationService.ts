/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import is, {isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {
  Conversation,
  CONVERSATION_TYPE,
  DefaultConversationRoleName,
  MutedStatus,
  NewConversation,
  QualifiedUserClients,
  RemoteConversations,
  MLSConversation,
  SUBCONVERSATION_ID,
  Subconversation,
  isMLS1to1Conversation,
} from '@wireapp/api-client/lib/conversation';
import {CONVERSATION_TYPING, ConversationMemberUpdateData} from '@wireapp/api-client/lib/conversation/data';
import {
  BackendEvent,
  CONVERSATION_EVENT,
  ConversationMLSMessageAddEvent,
  ConversationMLSWelcomeEvent,
  ConversationMemberLeaveEvent,
  ConversationOtrMessageAddEvent,
} from '@wireapp/api-client/lib/event';
import {CONVERSATION_PROTOCOL} from '@wireapp/api-client/lib/team';
import {QualifiedId} from '@wireapp/api-client/lib/user';
import {XOR} from '@wireapp/commons/lib/util/TypeUtil';
import {Decoder} from 'bazinga64';

import {APIClient} from '@wireapp/api-client';
import {LogFactory, TypedEventEmitter} from '@wireapp/commons';
import {ConversationId} from '@wireapp/core-crypto';
import {GenericMessage} from '@wireapp/protocol-messaging';

import {
  AddUsersParams,
  BaseCreateConversationResponse,
  KeyPackageClaimUser,
  SendMlsMessageParams,
  SendResult,
} from './conversationService.types';

import {MessageTimer, MessageSendingState, RemoveUsersParams} from '../../conversation/';
import {MLSService, MLSServiceEvents} from '../../messagingProtocols/mls';
import {isMlsConversationNotFoundError} from '../../messagingProtocols/mls/mlsService/coreCryptoMlsError';
import {
  MlsRecoveryOrchestrator,
  MlsEpochRecoveryTrigger,
  MlsEpochRecoveryDeferredError,
  MlsRecoveryOrchestratorImpl,
  OperationName,
  createDefaultMlsErrorMapper,
  minimalDefaultPolicies,
} from '../../messagingProtocols/mls/recovery';
import {getConversationQualifiedMembers, ProteusService} from '../../messagingProtocols/proteus';
import {
  AddUsersToProteusConversationParams,
  SendProteusMessageParams,
} from '../../messagingProtocols/proteus/proteusService/proteusService.types';
import {HandledEventPayload, HandledEventResult} from '../../notification';
import {CoreDatabase} from '../../storage/coreDb';
import {isMLSConversation} from '../../util';
import {mapQualifiedUserClientIdsToFullyQualifiedClientIds} from '../../util/fullyQualifiedClientIdUtils';
import {stringifyQualifiedId} from '../../util/qualifiedIdUtil';
import {isSendingMessage, sendMessage} from '../message/messageSender';
import {SubconversationService} from '../subconversationService/subconversationService';

type DeferredEpochRecoveryEntry = {
  conversationId: QualifiedId;
  subconvId?: SUBCONVERSATION_ID;
  trigger?: MlsEpochRecoveryTrigger;
};

type Events = {
  MLSConversationRecovered: {conversationId: QualifiedId};
  [MLSServiceEvents.MLS_EVENT_DISTRIBUTED]: {events: any; time: string};
};

export class ConversationService extends TypedEventEmitter<Events> {
  public readonly messageTimer: MessageTimer;
  private readonly logger = LogFactory.getLogger('@wireapp/core/ConversationService');
  // Track groups currently undergoing recovery due to key material update failure to prevent duplicate work
  private groupIdConversationMap: Map<string, Conversation> = new Map();
  private MLSRecoveryOrchestrator?: MlsRecoveryOrchestrator;
  private readonly deferredEpochRecoveries = new Map<string, DeferredEpochRecoveryEntry>();

  constructor(
    private readonly apiClient: APIClient,
    private readonly proteusService: ProteusService,
    private readonly coreDatabase: CoreDatabase,
    private readonly groupIdFromConversationId: (
      conversationId: QualifiedId,
      subconversationId?: SUBCONVERSATION_ID,
    ) => Promise<string | undefined>,
    private readonly subconversationService: SubconversationService,
    private readonly isMLSConversationRecoveryEnabled: () => Promise<boolean>,
    private readonly _mlsService?: MLSService,
    private readonly isConnectionLive: () => boolean = () => true,
  ) {
    super();
    this.messageTimer = new MessageTimer();

    // Initialize MLS recovery orchestrator only if MLS service is available
    if (this._mlsService !== undefined) {
      this._mlsService.on(MLSServiceEvents.MLS_EVENT_DISTRIBUTED, data => {
        this.emit(MLSServiceEvents.MLS_EVENT_DISTRIBUTED, data);
      });
      this._mlsService.on(MLSServiceEvents.KEY_MATERIAL_UPDATE_FAILURE, ({error, groupId}) => {
        this.logger.warn(`Key material update failure for group ${groupId}`, {error});
        return this.reactToKeyMaterialUpdateFailure({error, groupId});
      });

      // Initialize MLS recovery orchestrator with default policies and single-flight de-duplication
      const mapper = createDefaultMlsErrorMapper();
      this.MLSRecoveryOrchestrator = new MlsRecoveryOrchestratorImpl(mapper, minimalDefaultPolicies, {
        // Call the low-level API to avoid nested recovery when orchestrator triggers an external commit join
        joinViaExternalCommit: (conversationId: QualifiedId) => this.performJoinByExternalCommitAPI(conversationId),
        resetAndReestablish: (conversationId: QualifiedId) => this.handleBrokenMLSConversation(conversationId),
        recoverFromEpochMismatch: (
          conversationId: QualifiedId,
          subconvId?: SUBCONVERSATION_ID,
          trigger?: MlsEpochRecoveryTrigger,
        ) => this.recoverMLSGroupFromEpochMismatch(conversationId, subconvId, trigger),
        addMissingUsers: (conversationId: QualifiedId, groupId: string, users: QualifiedId[]) =>
          this.performAddUsersToMLSConversationAPI({conversationId, groupId, qualifiedUsers: users}),
        wipeMLSConversation: this.wipeMLSConversation,
      });
    }
  }

  get mlsService(): MLSService {
    if (this._mlsService === undefined) {
      throw new Error('Cannot do MLS operations on a non-mls environment');
    }
    return this._mlsService;
  }

  private validateDomainMatch(selfUserDomain: string, conversationDomain: string): void {
    if (selfUserDomain === conversationDomain) {
      return;
    }

    const errorMessage = `Self user domain (${selfUserDomain}) does not match conversation domain (${conversationDomain})`;
    this.logger.error(errorMessage);
    throw new Error(errorMessage);
  }

  /**
   * Get a fresh list from backend of clients for all the participants of the conversation.
   * @fixme there are some case where this method is not enough to detect removed devices
   * @param {string} conversationId
   * @param {string} conversationDomain? - If given will send the message to the new qualified endpoint
   */
  public async fetchAllParticipantsClients(conversationId: QualifiedId): Promise<QualifiedUserClients> {
    const qualifiedMembers = await getConversationQualifiedMembers({
      apiClient: this.apiClient,
      conversationId,
    });
    const allClients = await this.apiClient.api.user.postListClients({qualified_users: qualifiedMembers});
    const qualifiedUserClients: QualifiedUserClients = {};

    Object.entries(allClients.qualified_user_map).map(([domain, userClientMap]) =>
      Object.entries(userClientMap).map(async ([userId, clients]) => {
        qualifiedUserClients[domain] ||= {};
        qualifiedUserClients[domain][userId] = clients.map(client => client.id);
      }),
    );

    return qualifiedUserClients;
  }

  /**
   * Create a group conversation.
   *
   * This method might fail with a `BackendsNotConnectedError` if there are users from not connected backends that are part of the payload
   *
   * @note Do not include yourself as the requestor
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/conversations/createGroupConversation
   *
   * @param conversationData Payload object for group creation
   * @returns Resolves when the conversation was created
   */
  public async createProteusConversation(conversationData: NewConversation) {
    return this.proteusService.createConversation(conversationData);
  }

  public async getConversation(conversationId: QualifiedId): Promise<Conversation> {
    return this.apiClient.api.conversation.getConversation(conversationId);
  }

  public async getMLSSelfConversation(): Promise<MLSConversation> {
    return this.apiClient.api.conversation.getMLSSelfConversation();
  }

  public async getConversations(conversationIds?: QualifiedId[]): Promise<RemoteConversations> {
    if (conversationIds === undefined) {
      await this.recoverBlacklistedMLSTeamGroups();
      const conversationIdsToSkip = await this.coreDatabase.getAll('conversationBlacklist');
      return this.apiClient.api.conversation.getConversationList(conversationIdsToSkip);
    }
    return this.apiClient.api.conversation.getConversationsByQualifiedIds(conversationIds);
  }

  private async recoverBlacklistedMLSTeamGroups(): Promise<void> {
    try {
      const pending = await this.coreDatabase.getAll('mlsTeamGroupBlacklistRecovery');
      if (pending.length === 0) {
        return;
      }

      // Fetch explicitly because the normal conversation list excludes these IDs.
      const {found = [], not_found = []} =
        await this.apiClient.api.conversation.getConversationsByQualifiedIds(pending);
      const conversations = new Map(
        found.map(conversation => {
          return [stringifyQualifiedId(conversation.qualified_id), conversation];
        }),
      );
      const notFound = new Set(not_found.map(stringifyQualifiedId));
      const checked = pending.filter(id => {
        const key = stringifyQualifiedId(id);
        return conversations.has(key) || notFound.has(key);
      });
      const transaction = this.coreDatabase.transaction(
        ['conversationBlacklist', 'mlsTeamGroupBlacklistRecovery'],
        'readwrite',
      );

      await Promise.all([
        transaction.done,
        ...checked.map(async id => {
          const conversation = conversations.get(stringifyQualifiedId(id));
          // An accessible MLS team group must not remain on the pre-upgrade blacklist.
          // Its name and membership may have changed since the old Proteus filter hid it.
          const isAffectedGroup =
            !isUndefined(conversation) &&
            conversation.protocol === CONVERSATION_PROTOCOL.MLS &&
            conversation.type === CONVERSATION_TYPE.REGULAR &&
            isNonEmptyString(conversation.team);

          if (isAffectedGroup) {
            const blacklisted = await transaction.objectStore('conversationBlacklist').get(id.id);
            if (!isUndefined(blacklisted) && stringifyQualifiedId(blacklisted) === stringifyQualifiedId(id)) {
              await transaction.objectStore('conversationBlacklist').delete(id.id);
            }
          }

          await transaction.objectStore('mlsTeamGroupBlacklistRecovery').delete(id.id);
        }),
      ]);
      // Failed or omitted backend results stay queued for the next synchronization.
    } catch (error: unknown) {
      this.logger.warn('Failed to recover blacklisted MLS team groups; will retry on next synchronization', {error});
    }
  }

  public async addUsersToProteusConversation(params: AddUsersToProteusConversationParams) {
    return this.proteusService.addUsersToConversation(params);
  }

  public async removeUserFromConversation(
    conversationId: QualifiedId,
    userId: QualifiedId,
  ): Promise<ConversationMemberLeaveEvent> {
    return this.apiClient.api.conversation.deleteMember(conversationId, userId);
  }

  /**
   * Sends a message to a conversation
   * @return resolves with the sending status
   */
  public async send(params: XOR<SendMlsMessageParams, SendProteusMessageParams>): Promise<SendResult> {
    function isMLS(params: SendProteusMessageParams | SendMlsMessageParams): params is SendMlsMessageParams {
      return params.protocol === CONVERSATION_PROTOCOL.MLS;
    }
    return sendMessage(() => (isMLS(params) ? this.sendMLSMessage(params) : this.proteusService.sendMessage(params)));
  }

  public sendTypingStart(conversationId: QualifiedId): Promise<void> {
    return this.apiClient.api.conversation.postTyping(conversationId, {status: CONVERSATION_TYPING.STARTED});
  }

  public sendTypingStop(conversationId: QualifiedId): Promise<void> {
    return this.apiClient.api.conversation.postTyping(conversationId, {status: CONVERSATION_TYPING.STOPPED});
  }

  /**
   * Blacklists a conversation.
   * When conversations is blacklisted, it means that it will be completely ignored by a client, even though it does exist on backend and we're the conversation member.
   * @param conversationId id of the conversation to blacklist
   */
  public readonly blacklistConversation = async (conversationId: QualifiedId): Promise<void> => {
    await this.coreDatabase.put('conversationBlacklist', conversationId, conversationId.id);
  };

  /**
   * Removes a conversation from the blacklists.
   * @param conversationId id of the conversation to remove from the blacklist
   */
  public readonly removeConversationFromBlacklist = async (conversationId: QualifiedId): Promise<void> => {
    await this.coreDatabase.delete('conversationBlacklist', conversationId.id);
  };

  /**
   * returns the number of messages that are in the queue expecting to be sent
   */
  isSendingMessage(): boolean {
    return isSendingMessage();
  }

  public setConversationMutedStatus(
    conversationId: QualifiedId,
    status: MutedStatus,
    muteTimestamp: number | Date,
  ): Promise<void> {
    if (typeof muteTimestamp === 'number') {
      muteTimestamp = new Date(muteTimestamp);
    }

    const payload: ConversationMemberUpdateData = {
      otr_muted_ref: muteTimestamp.toISOString(),
      otr_muted_status: status,
    };

    return this.apiClient.api.conversation.putMembershipProperties(conversationId, payload);
  }

  public toggleArchiveConversation(
    conversationId: QualifiedId,
    archived: boolean,
    archiveTimestamp: number | Date = new Date(),
  ): Promise<void> {
    if (typeof archiveTimestamp === 'number') {
      archiveTimestamp = new Date(archiveTimestamp);
    }

    const payload: ConversationMemberUpdateData = {
      otr_archived: archived,
      otr_archived_ref: archiveTimestamp.toISOString(),
    };

    return this.apiClient.api.conversation.putMembershipProperties(conversationId, payload);
  }

  public setMemberConversationRole(
    conversationId: QualifiedId,
    userId: QualifiedId,
    conversationRole: DefaultConversationRoleName | string,
  ): Promise<void> {
    return this.apiClient.api.conversation.putOtherMember(userId, conversationId, {
      conversation_role: conversationRole,
    });
  }

  /**
   *   ###############################################
   *   ################ MLS Functions ################
   *   ###############################################
   */

  /**
   * Will create a conversation on backend and register it to CoreCrypto once created
   * @param conversationData
   */
  public async createMLSConversation(
    conversationData: NewConversation,
    selfUserId: QualifiedId,
    selfClientId: string,
  ): Promise<BaseCreateConversationResponse> {
    const {qualified_users: qualifiedUsers = []} = conversationData;

    /**
     * @note For creating MLS conversations the users & qualified_users
     * field must be empty as backend is not aware which users
     * are in a MLS conversation because of the MLS architecture.
     */
    const newConversation = await this.apiClient.api.conversation.postConversation({
      ...conversationData,
      users: undefined,
      qualified_users: undefined,
    });

    const {group_id: groupId, qualified_id: qualifiedId} = newConversation;

    if (groupId === undefined || groupId.length === 0) {
      throw new Error('No group_id found in response which is required for creating MLS conversations.');
    }

    return this.establishMLSGroupConversation(groupId, qualifiedUsers, selfUserId, selfClientId, qualifiedId);
  }

  /**
   * Centralized handler for scenarios where an MLS conversation is detected as broken.
   * It resets the conversation and then invokes the provided callback so callers can retry
   * their original operation (e.g., re-adding/removing users, re-joining, etc.) with the new group id.
   *
   * Contract:
   * - input: conversationId to reset; callback invoked after reset with the new group id
   * - output: the value returned by the callback
   * - error: throws if reset fails or new group id is missing
   */
  private async handleBrokenMLSConversation(conversationId: QualifiedId): Promise<void> {
    if (!(await this.isMLSConversationRecoveryEnabled())) {
      throw new Error('MLS conversation recovery is disabled');
    }
    const {
      conversation: {group_id: newGroupId},
    } = await this.resetMLSConversation(conversationId);
    if (newGroupId === undefined || newGroupId.length === 0) {
      const errorMessage = 'Tried to reset MLS conversation but no group_id found in response';
      this.logger.error(errorMessage, {conversationId});
      throw new Error(errorMessage);
    }
  }

  /**
   * Will create a conversation on backend and register it to CoreCrypto once created
   * @param conversationData
   */
  public async establishMLSGroupConversation(
    groupId: string,
    userIdsToAdd: QualifiedId[],
    selfUserId: QualifiedId,
    selfClientId: string,
    conversationQualifiedId: QualifiedId,
  ): Promise<BaseCreateConversationResponse> {
    if (this._mlsService === undefined) {
      throw new Error('MLSService is required to establish MLS group conversation');
    }
    return this.MLSRecoveryOrchestrator!.execute({
      context: {
        operationName: OperationName.establishGroup,
        qualifiedConversationId: conversationQualifiedId,
        groupId,
      },
      callBack: () => {
        return this.performEstablishMLSGroupConversationAPI({
          groupId,
          userIdsToAdd,
          selfUserId,
          selfClientId,
          conversationQualifiedId,
        });
      },
    });
  }

  private async performEstablishMLSGroupConversationAPI({
    groupId,
    userIdsToAdd,
    selfUserId,
    selfClientId,
    conversationQualifiedId,
  }: {
    groupId: string;
    userIdsToAdd: QualifiedId[];
    selfUserId: QualifiedId;
    selfClientId: string;
    conversationQualifiedId: QualifiedId;
  }): Promise<BaseCreateConversationResponse> {
    this.validateDomainMatch(selfUserId.domain, conversationQualifiedId.domain);

    const failures = await this.mlsService.registerConversation(groupId, userIdsToAdd.concat(selfUserId), {
      creator: {
        user: selfUserId,
        client: selfClientId,
      },
    });

    // We fetch the fresh version of the conversation created on backend with the newly added users
    const conversation = await this.apiClient.api.conversation.getConversation(conversationQualifiedId);

    return {
      conversation,
      failedToAdd: failures,
    };
  }

  /**
   * Send an MLS message wrapped with recovery.
   *
   * Uses the MLS recovery orchestrator to handle transient MLS errors (for example, wrong epoch)
   * according to per-operation policies. When configured, the original send is retried once
   * after a successful recovery. Unrecoverable errors are re-thrown by the orchestrator.
   * The low-level send logic lives in {@link performSendMLSMessageAPI}.
   */
  private async sendMLSMessage(params: SendMlsMessageParams): Promise<SendResult> {
    const {groupId, conversationId} = params;

    if (this._mlsService === undefined) {
      throw new Error('MLSService is required to send MLS messages');
    }
    return this.MLSRecoveryOrchestrator!.execute({
      context: {operationName: OperationName.send, qualifiedConversationId: conversationId, groupId},
      callBack: () => this.performSendMLSMessageAPI(params),
    });
  }

  // Low-level API for sending an MLS message without any recovery logic
  private async performSendMLSMessageAPI(params: SendMlsMessageParams): Promise<SendResult> {
    const {payload, groupId} = params;
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;

    // immediately execute pending commits before sending the message
    await this.mlsService.commitPendingProposals(groupId, true);

    const encrypted = await this.mlsService.encryptMessage(
      new ConversationId(groupIdBytes),
      GenericMessage.encode(payload).finish(),
    );

    const response = await this.apiClient.api.conversation.postMlsMessage(encrypted);
    const sentAt = response.time?.length > 0 ? response.time : new Date().toISOString();

    const failedToSend =
      response.failed !== undefined || (response.failed_to_send ?? []).length > 0
        ? {
            queued: response?.failed_to_send,
            failed: response?.failed,
          }
        : undefined;

    return {
      id: payload.messageId,
      sentAt,
      failedToSend,
      state: sentAt.length > 0 ? MessageSendingState.OUTGOING_SENT : MessageSendingState.CANCELED,
    };
  }

  /**
   * Add users to an existing MLS group with recovery.
   *
   * Claims key packages and passes them to CoreCrypto.addClientsToConversation. The MLS recovery
   * orchestrator handles recoverable failures (e.g., wrong epoch) and may retry the operation once
   * depending on policy. The optional shouldRetry flag is ignored; retries are governed by policies.
   *
   * @param qualifiedUsers List of qualified user ids (use skipOwnClientId on self to avoid claiming its key package)
   * @param groupId Id of the MLS group to add users to
   * @param conversationId Qualified id of the conversation
   */
  public async addUsersToMLSConversation({
    qualifiedUsers,
    groupId,
    conversationId,
    commitPendingFirst = false,
    updateKeyingMaterialIfEmpty = false,
  }: AddUsersParams): Promise<BaseCreateConversationResponse> {
    if (this._mlsService === undefined) {
      throw new Error('MLSService is required to add users to MLS conversation');
    }
    return this.MLSRecoveryOrchestrator!.execute({
      context: {operationName: OperationName.addUsers, qualifiedConversationId: conversationId, groupId},
      callBack: () =>
        this.performAddUsersToMLSConversationAPI({
          qualifiedUsers,
          groupId,
          conversationId,
          commitPendingFirst,
          updateKeyingMaterialIfEmpty,
        }),
    });
  }

  // Low-level API to add users without any recovery logic; used by orchestrator and direct callers
  private async performAddUsersToMLSConversationAPI({
    qualifiedUsers,
    groupId,
    conversationId,
    commitPendingFirst = false,
    updateKeyingMaterialIfEmpty = false,
  }: AddUsersParams): Promise<BaseCreateConversationResponse> {
    this.logger.info(`Adding users to MLS conversation`, {groupId, conversationId, qualifiedUsers});

    if (commitPendingFirst) {
      await this.mlsService.commitPendingProposals(groupId, true);
    }

    const existingClientIdsInGroup = await this.mlsService.getClientIdsInGroup(groupId);
    const conversation = await this.getConversation(conversationId);

    const {keyPackages, failures: keysClaimingFailures} = await this.mlsService.getKeyPackagesPayload(
      qualifiedUsers,
      existingClientIdsInGroup,
    );

    // We had cases where did not get any key packages, but still used core-crypto to call the backend (which results in failure).
    if (keyPackages.length > 0) {
      await this.mlsService.addUsersToExistingConversation(groupId, keyPackages);
      // We store the info when user was added (and key material was created), so we will know when to renew it
      await this.mlsService.resetKeyMaterialRenewal(groupId);
    } else if (updateKeyingMaterialIfEmpty) {
      // After an external commit the self client must publish fresh keying material
      // even when no peer key packages were claimed.
      await this.mlsService.updateKeyingMaterialForConversation(groupId);
      await this.mlsService.resetKeyMaterialRenewal(groupId);
    }

    return {
      conversation,
      failedToAdd: keysClaimingFailures,
    };
  }

  /**
   * Remove users from an existing MLS group with recovery.
   *
   * The MLS recovery orchestrator handles recoverable failures and may retry the operation once
   * depending on policy. The optional shouldRetry flag is ignored; retries are policy-driven.
   */
  public async removeUsersFromMLSConversation({
    groupId,
    conversationId,
    qualifiedUserIds,
  }: RemoveUsersParams & {shouldRetry?: boolean}): Promise<Conversation> {
    if (this._mlsService === undefined) {
      throw new Error('MLSService is required to remove users from MLS conversation');
    }
    return this.MLSRecoveryOrchestrator!.execute({
      context: {operationName: OperationName.removeUsers, qualifiedConversationId: conversationId, groupId},
      callBack: () => this.performRemoveUsersFromMLSConversationAPI({groupId, conversationId, qualifiedUserIds}),
    });
  }

  // Low-level API to remove users without recovery logic; used by orchestrator and direct callers
  private async performRemoveUsersFromMLSConversationAPI({
    groupId,
    conversationId,
    qualifiedUserIds,
  }: RemoveUsersParams): Promise<Conversation> {
    const clientsToRemove = await this.apiClient.api.user.postListClients({qualified_users: qualifiedUserIds});

    const fullyQualifiedClientIds = mapQualifiedUserClientIdsToFullyQualifiedClientIds(
      clientsToRemove.qualified_user_map,
    );

    await this.mlsService.removeClientsFromConversation(groupId, fullyQualifiedClientIds);

    // key material gets updated after removing a user from the group, so we can reset last key update time value in the store
    await this.mlsService.resetKeyMaterialRenewal(groupId);

    return await this.getConversation(conversationId);
  }

  /**
   * Join an MLS conversation via external commit with recovery.
   *
   * If the group is not established or is out of date, the orchestrator recovers accordingly.
   * The join operation itself is not automatically re-run by policy.
   */
  public async joinByExternalCommit(conversationId: QualifiedId): Promise<void> {
    this.logger.info('Joining MLS conversation via external commit (orchestrated)', {conversationId});
    if (this._mlsService === undefined) {
      throw new Error('MLSService is required to join MLS conversation');
    }
    await this.MLSRecoveryOrchestrator!.execute({
      context: {operationName: OperationName.joinExternalCommit, qualifiedConversationId: conversationId},
      callBack: () => this.performJoinByExternalCommitAPI(conversationId),
    });
  }

  // Low-level API call for joining via external commit (no recovery logic)
  private async performJoinByExternalCommitAPI(conversationId: QualifiedId): Promise<void> {
    this.logger.info('Joining MLS conversation via external commit (low-level)', {conversationId});
    await this.mlsService.joinByExternalCommit(() => this.apiClient.api.conversation.getGroupInfo(conversationId));
  }

  private async refreshGroupIdConversationMap(): Promise<void> {
    const conversations = await this.apiClient.api.conversation.getConversationList();
    this.groupIdConversationMap.clear();
    for (const conversation of conversations.found ?? []) {
      if (conversation.group_id !== undefined && conversation.group_id.length > 0) {
        this.groupIdConversationMap.set(conversation.group_id, conversation);
      }
    }
  }

  private async getConversationByGroupId(groupId: string): Promise<Conversation | undefined> {
    if (!this.groupIdConversationMap.has(groupId)) {
      await this.refreshGroupIdConversationMap();
    }
    return this.groupIdConversationMap.get(groupId);
  }

  /**
   * React to a key material update failure using the recovery orchestrator.
   *
   * The original error is forwarded to the orchestrator under the 'keyMaterialUpdate' operation
   * so it can map and apply the configured recovery policy. Unrecoverable errors are logged.
   */
  private reactToKeyMaterialUpdateFailure = async ({error, groupId}: {error: unknown; groupId: string}) => {
    this.logger.info(`Reacting to key material update failure for group ${groupId}`);

    const conversation = await this.getConversationByGroupId(groupId);

    if (conversation === undefined) {
      this.logger.warn(`No conversation found for group ${groupId}`, {error});
      return;
    }

    if (this._mlsService === undefined) {
      this.logger.error('MLSService is not available for key material update recovery');
      return;
    }

    try {
      await this.MLSRecoveryOrchestrator!.execute({
        context: {
          operationName: OperationName.keyMaterialUpdate,
          qualifiedConversationId: conversation.qualified_id,
          groupId,
        },
        callBack: async () => {
          // Surface the ORIGINAL error to the orchestrator for mapping & policy resolution
          // Deliberately throwing the raw value so mapper can recognize core-crypto/API error shapes
          throw error;
        },
      });
    } catch (error: unknown) {
      this.logger.error('Failed to react to key material update failure', {error, groupId});
    }
  };

  private async resetMLSConversation(conversationId: QualifiedId): Promise<BaseCreateConversationResponse> {
    this.logger.info(`Resetting MLS conversation with id ${conversationId.id}`);

    // STEP 1: fetch self user info
    this.logger.info(
      `Re-establishing the conversation by re-adding all members (conversation_id: ${conversationId.id})`,
    );
    const {validatedClientId: clientId, userId, domain: selfUserDomain} = this.apiClient;

    if (selfUserDomain === undefined || selfUserDomain.length === 0) {
      const errorMessage = 'Could not find domain of the self user';
      this.logger.error(errorMessage, {conversationId});
      throw new Error(errorMessage);
    }

    // STEP 2: Fetch the conversation to retrieve the group ID & epoch
    const conversation = await this.apiClient.api.conversation.getConversation(conversationId);
    const {
      group_id: groupId,
      epoch,
      qualified_id: {domain: conversationDomain},
    } = conversation;

    this.validateDomainMatch(selfUserDomain, conversationDomain);

    if (groupId === undefined || groupId.length === 0 || epoch === undefined) {
      const errorMessage = 'Could not find group id or epoch for the conversation';
      this.logger.error(errorMessage, {conversationId});
      throw new Error(errorMessage);
    }

    // STEP 3: Request backend to reset the conversation
    this.logger.info(`Requesting backend to reset the conversation (group_id: ${groupId}, epoch: ${String(epoch)})`);
    await this.apiClient.api.conversation.resetMLSConversation({
      epoch,
      groupId,
    });

    if (userId === undefined || userId.length === 0 || selfUserDomain.length === 0) {
      const errorMessage = 'Could not find userId or domain of the self user';
      this.logger.error(errorMessage, {conversationId});
      throw new Error(errorMessage);
    }

    const selfUserQualifiedId = {id: userId, domain: selfUserDomain};

    // STEP 4: Fetch the updated conversation data from backend to retrieve the new group ID
    const updatedConversation = await this.apiClient.api.conversation.getConversation(conversationId);
    const {group_id: newGroupId, members} = updatedConversation;

    this.logger.info(`MLS conversation new group ID fetched from backend ${conversationId.id}`, {
      newGroupId,
    });

    if (newGroupId === undefined || newGroupId.length === 0 || clientId.length === 0) {
      throw new Error(`Failed to recover MLS conversation: missing groupId (${newGroupId}), or clientId (${clientId})`);
    }

    const usersToReAdd = members.others.map(member => member.qualified_id).filter(userId => userId !== undefined);

    // STEP 5: Re-establish the conversation by re-adding all members
    return await this.establishMLSGroupConversation(
      newGroupId,
      usersToReAdd,
      selfUserQualifiedId,
      clientId,
      conversationId,
    ).then(result => {
      this.logger.info(`Successfully reset MLS conversation`, {
        conversationId: conversationId.id,
        oldGroupId: groupId,
        newGroupId,
      });
      return result;
    });
  }

  /**
   * Will check if mls group exists locally.
   * @param groupId groupId of the conversation
   */
  public async mlsGroupExistsLocally(groupId: string) {
    return this.mlsService.conversationExists(groupId);
  }

  /**
   * Will check if mls group is established locally.
   * Group is established after the first commit was sent in the group and epoch number is at least 1.
   * @param groupId groupId of the conversation
   */
  public async isMLSGroupEstablishedLocally(groupId: string) {
    return this.mlsService.isConversationEstablished(groupId);
  }

  public wipeMLSConversation = async (groupId: string): Promise<void> => {
    return this.mlsService.wipeConversation(groupId);
  };

  /**
   * Runs epoch-mismatch recovery for conversations that deferred external commit during
   * notification replay. Called when the connection transitions to LIVE.
   */
  public async runDeferredEpochRecovery(): Promise<void> {
    if (is.emptySet(this.deferredEpochRecoveries)) {
      this.logger.info('No deferred MLS epoch mismatch recoveries to run');
      return;
    }

    this.logger.info('Running deferred MLS epoch mismatch recoveries after notification replay', {
      count: this.deferredEpochRecoveries.size,
    });

    const entries = [...this.deferredEpochRecoveries.values()];
    this.deferredEpochRecoveries.clear();

    for (const {conversationId, subconvId, trigger} of entries) {
      try {
        await this.recoverMLSGroupFromEpochMismatch(conversationId, subconvId, trigger, {isForced: true});
      } catch (error: unknown) {
        this.logger.error('Failed to run deferred MLS epoch mismatch recovery', {
          error,
          conversationId,
          subconvId,
          trigger,
        });
      }
    }
  }

  public async handleConversationsEpochMismatch() {
    this.logger.warn(`There were some missed messages, handling possible epoch mismatch in MLS conversations.`);

    //fetch all the mls conversations from backend
    const conversations = await this.apiClient.api.conversation.getConversationList();
    const foundConversations = conversations.found ?? [];

    const mlsConversations = foundConversations.filter(isMLSConversation);

    //check all the established conversations' epoch with the core-crypto epoch
    for (const mlsConversation of mlsConversations) {
      await this.handleConversationEpochMismatch(mlsConversation);
    }
  }

  /**
   * Handles epoch mismatch in a subconversation.
   * @param subconversation - subconversation
   */
  private async handleSubconversationEpochMismatch(subconversation: Subconversation, parentGroupId: string) {
    const {
      parent_qualified_id: parentConversationId,
      group_id: groupId,
      epoch,
      subconv_id: subconversationId,
    } = subconversation;

    if (await this.hasEpochMismatch(groupId, epoch)) {
      this.logger.warn(
        `Subconversation "${subconversationId}" (parent id: ${parentConversationId.id}) was not established or its epoch number was out of date, joining via external commit`,
      );

      // We only support conference subconversations for now
      if (subconversationId !== SUBCONVERSATION_ID.CONFERENCE) {
        throw new Error('Unexpected subconversation id');
      }

      try {
        await this.subconversationService.joinConferenceSubconversation(parentConversationId, parentGroupId);
      } catch (error: unknown) {
        const message = `There was an error while handling epoch mismatch in MLS subconversation (id: ${parentConversationId.id}, subconv: ${subconversationId}):`;
        this.logger.error(message, error);
      }
    }
  }

  /**
   * Handles epoch mismatch in a MLS conversation.
   * @param mlsConversation - mls conversation
   */
  private async handleConversationEpochMismatch(
    remoteMlsConversation: MLSConversation,
    onSuccessfulRejoin?: () => void,
    trigger?: MlsEpochRecoveryTrigger,
  ) {
    const {qualified_id: qualifiedId, group_id: groupId, epoch: backendEpoch} = remoteMlsConversation;
    const hasEpochMismatch = await this.hasEpochMismatch(groupId, backendEpoch, trigger?.operationName);
    if (!hasEpochMismatch) {
      this.logger.info(`Conversation has no epoch mismatch, skipping rejoin`, {
        conversationId: qualifiedId,
        groupId,
        backendEpoch,
        trigger,
      });
      return;
    }

    const localEpochBeforeRejoin = (await this.mlsService.getSafeEpoch(groupId)).match({
      Ok: epoch => epoch,
      Err: () => undefined,
    });

    this.logger.warn(
      `Conversation (id ${qualifiedId.id}) was not established or it's epoch number was out of date, joining via external commit`,
      {
        conversationId: qualifiedId,
        groupId,
        backendEpoch,
        localEpochBeforeRejoin,
        trigger,
      },
    );

    try {
      await this.joinByExternalCommit(qualifiedId);
      const localEpochAfterRejoin = (await this.mlsService.getSafeEpoch(groupId)).match({
        Ok: epoch => epoch,
        Err: () => undefined,
      });
      this.logger.info('MLS external commit rejoin completed after epoch mismatch', {
        conversationId: qualifiedId,
        groupId,
        backendEpoch,
        localEpochBeforeRejoin,
        localEpochAfterRejoin,
        trigger,
      });
      onSuccessfulRejoin?.();
    } catch (error: unknown) {
      const message = `There was an error while handling epoch mismatch in MLS conversation (id: ${qualifiedId.id}):`;
      this.logger.error(message, {
        error,
        conversationId: qualifiedId,
        groupId,
        backendEpoch,
        localEpochBeforeRejoin,
        trigger,
      });
    }
  }

  /**
   * Returns whether the local MLS group epoch differs from the backend epoch,
   * or the group is not present locally (getSafeEpoch error).
   */
  private async hasEpochMismatch(
    groupId: string,
    backendEpoch: number,
    operationName?: OperationName,
  ): Promise<boolean> {
    const localEpochResult = await this.mlsService.getSafeEpoch(groupId);

    return localEpochResult.match({
      Ok: localEpoch => {
        const doesEpochMatch = BigInt(localEpoch) === BigInt(backendEpoch);
        const hasMismatch = !doesEpochMatch;
        const epochDelta = Number(backendEpoch) - Number(localEpoch);

        this.logger.info(`Conversation (group_id: ${groupId}) epoch mismatch check`, {
          hasMismatch,
          doesEpochMatch,
          backendEpoch,
          localEpoch,
          epochDelta,
          operationName,
        });

        return hasMismatch;
      },
      Err: error => {
        this.logger.warn(`Local MLS group not readable; treating as epoch mismatch`, {
          error,
          groupId,
          backendEpoch,
          operationName,
        });
        return true;
      },
    });
  }

  /**
   * Get a MLS 1:1-conversation with a given user.
   * @param userId - qualified user id
   */
  async getMLS1to1Conversation(userId: QualifiedId) {
    const conversation = await this.apiClient.api.conversation.getMLS1to1Conversation(userId);

    if (isMLS1to1Conversation(conversation) === true) {
      return conversation;
    }
    return {conversation};
  }

  /**
   * Will try registering mls 1:1 conversation adding the other user.
   * If it fails and the conversation is already established, it will try joining via external commit instead.
   *
   * @param mlsConversation - mls 1:1 conversation
   * @param selfUser - user and client ids of the self user
   * @param otherUserId - id of the other user
   */
  public readonly establishMLS1to1Conversation = async (
    groupId: string,
    selfUser: {user: QualifiedId; client: string},
    otherUserId: QualifiedId,
    shouldRetry = true,
  ): Promise<MLSConversation> => {
    this.logger.debug(`Trying to establish a MLS 1:1 conversation with user ${otherUserId.id}...`);

    // Before trying to register a group, check if the group is already established o backend.
    // If remote epoch is higher than 0, it means that the group was already established.
    // It's possible that we've already received a welcome message.

    const {conversation: mlsConversation, public_keys} = await this.getMLS1to1Conversation(otherUserId);

    if (mlsConversation.epoch > 0) {
      this.logger.debug(
        `Conversation (id ${mlsConversation.qualified_id.id}) is already established on backend, checking the local epoch...`,
      );

      const isMLSGroupEstablishedLocally = await this.isMLSGroupEstablishedLocally(groupId);

      // If group is already established locally, there's nothing more to do
      if (isMLSGroupEstablishedLocally) {
        this.logger.debug(`Conversation (id ${mlsConversation.qualified_id.id}) is already established locally.`);
        return mlsConversation;
      }

      // If local epoch is 0 it means that we've not received a welcome message
      // We try joining via external commit.
      this.logger.debug(
        `Conversation (id ${mlsConversation.qualified_id.id}) is not yet established locally, joining via external commit...`,
      );

      await this.joinByExternalCommit(mlsConversation.qualified_id);
      const {conversation: updatedMLSConversation} = await this.getMLS1to1Conversation(otherUserId);
      return updatedMLSConversation;
    }

    // If group is not established on backend,
    // we wipe the it locally (in case it exsits in the local store) and try to register it.
    await this.mlsService.wipeConversation(groupId);

    try {
      await this.mlsService.register1to1Conversation(groupId, otherUserId, selfUser, public_keys?.removal);

      this.logger.info(`Conversation (id ${mlsConversation.qualified_id.id}) established successfully.`);

      const {conversation: updatedMLSConversation} = await this.getMLS1to1Conversation(otherUserId);
      return updatedMLSConversation;
    } catch (error: unknown) {
      if (!shouldRetry) {
        this.logger.error(`Could not register MLS group with id ${groupId}: `, error);

        throw error;
      }

      this.logger.error(
        `Conversation (id ${mlsConversation.qualified_id.id}) is not established, retrying to establish it`,
      );
      return this.establishMLS1to1Conversation(groupId, selfUser, otherUserId, false);
    }
  };

  /**
   * Will try to register mls group by sending an empty commit to establish it.
   * After group was successfully established, it will try to add other users to the group.
   *
   * @param groupId - id of the MLS group
   * @param conversationId - id of the conversation
   * @param selfUserId - id of the self user
   * @param qualifiedUsers - list of qualified users to add to the group (should not include the self user)
   */
  public async tryEstablishingMLSGroup({
    groupId,
    conversationId,
    selfUserId,
    qualifiedUsers,
  }: {
    groupId: string;
    conversationId: QualifiedId;
    selfUserId: QualifiedId;
    qualifiedUsers: QualifiedId[];
  }): Promise<void> {
    try {
      this.validateDomainMatch(selfUserId.domain, conversationId.domain);

      const wasGroupEstablishedBySelfClient = await this.mlsService.tryEstablishingMLSGroup(groupId);

      if (!wasGroupEstablishedBySelfClient) {
        this.logger.debug('Group was not established by self client, skipping adding users to the group.');
        return;
      }

      this.logger.debug('Group was established by self client, adding other users to the group...');

      const usersToAdd: KeyPackageClaimUser[] = [
        ...qualifiedUsers,
        {...selfUserId, skipOwnClientId: this.apiClient.validatedClientId},
      ];

      const {conversation} = await this.addUsersToMLSConversation({
        conversationId,
        groupId,
        qualifiedUsers: usersToAdd,
      });

      const addedUsers = conversation.members.others;
      if (addedUsers.length > 0) {
        this.logger.debug(`Successfully added ${addedUsers} users to the group.`);
      } else {
        this.logger.debug('No other users were added to the group.');
      }
    } catch (error: unknown) {
      this.logger.error('Failed to establish MLS group', error);
      throw error;
    }
  }

  /**
   * Handle an inbound MLS message-add event with recovery.
   *
   * Policies (see MlsRecoveryOrchestrator):
   * - WrongEpoch.handleMessageAdd → recover from epoch mismatch and re-run once (when LIVE).
   * - WrongEpoch during notification replay → defer recovery until runDeferredEpochRecovery.
   * - GroupOutOfSync.handleMessageAdd → not handled here; the error bubbles.
   *
   * Returns the decrypted payload when available. Unknown or unrecoverable errors are logged
   * and result in null so event processing can continue safely.
   */
  private async handleMLSMessageAddEvent(event: ConversationMLSMessageAddEvent): Promise<HandledEventPayload | null> {
    try {
      const {qualified_conversation: qualifiedConversationId, subconv} = event;
      if (qualifiedConversationId === undefined) {
        throw new Error('Qualified conversation id is missing in the MLS message-add event');
      }
      if (this._mlsService === undefined) {
        throw new Error('MLSService is required to handle MLS message-add event');
      }
      return await this.MLSRecoveryOrchestrator!.execute<HandledEventPayload | null>({
        context: {
          operationName: OperationName.handleMessageAdd,
          qualifiedConversationId,
          subconvId: subconv,
        },
        callBack: async () => {
          return this.mlsService.handleMLSMessageAddEvent(event, this.groupIdFromConversationId);
        },
      });
    } catch (error: unknown) {
      if (error instanceof MlsEpochRecoveryDeferredError) {
        this.logger.info('MLS message-add skipped until notification replay completes; returning null', {
          conversationId: error.conversationId,
          subconvId: error.subconvId,
        });
        return null;
      }

      // For unmapped or unrecoverable errors, avoid surfacing exceptions from event handling
      // and instead log and return null so the event processing queue can continue safely.
      const isSafeMissingSubconversationGroup = event.subconv !== undefined && isMlsConversationNotFoundError(error);

      this.logger.error(
        isSafeMissingSubconversationGroup
          ? 'MLS message-add for subconversation skipped: local group missing (safe after leave); returning null'
          : 'Failed to handle MLS message-add event after recovery; returning null',
        {error, event},
      );
      return null;
    }
  }

  private getDeferredEpochRecoveryKey(conversationId: QualifiedId, subconvId?: SUBCONVERSATION_ID): string {
    return `${conversationId.id}@${conversationId.domain}:${subconvId ?? '-'}`;
  }

  private shouldDeferEpochRecovery(trigger?: MlsEpochRecoveryTrigger): boolean {
    return trigger?.operationName === OperationName.handleMessageAdd && !this.isConnectionLive();
  }

  private deferEpochRecovery(
    conversationId: QualifiedId,
    subconvId?: SUBCONVERSATION_ID,
    trigger?: MlsEpochRecoveryTrigger,
  ): never {
    const key = this.getDeferredEpochRecoveryKey(conversationId, subconvId);
    if (!this.deferredEpochRecoveries.has(key)) {
      this.deferredEpochRecoveries.set(key, {conversationId, subconvId, trigger});
    }

    this.logger.info('Deferring MLS epoch mismatch recovery until notification replay completes', {
      conversationId,
      subconvId,
      trigger,
      deferredCount: this.deferredEpochRecoveries.size,
    });

    throw new MlsEpochRecoveryDeferredError(conversationId, subconvId);
  }

  private async recoverMLSGroupFromEpochMismatch(
    conversationId: QualifiedId,
    subconversationId?: SUBCONVERSATION_ID,
    trigger?: MlsEpochRecoveryTrigger,
    options: {isForced: boolean} = {isForced: false},
  ) {
    if (!options.isForced && this.shouldDeferEpochRecovery(trigger)) {
      this.deferEpochRecovery(conversationId, subconversationId, trigger);
    }

    this.logger.info(`Recovering MLS group from epoch mismatch`, {conversationId, subconversationId, trigger});
    if (subconversationId !== undefined) {
      const parentGroupId = await this.groupIdFromConversationId(conversationId);
      const subconversation = await this.apiClient.api.conversation.getSubconversation(
        conversationId,
        subconversationId,
      );

      if (parentGroupId === undefined || parentGroupId.length === 0) {
        throw new Error('Could not find parent group id for the subconversation');
      }
      return this.handleSubconversationEpochMismatch(subconversation, parentGroupId);
    }

    const mlsConversation = await this.apiClient.api.conversation.getConversation(conversationId);

    if (!isMLSConversation(mlsConversation)) {
      throw new Error('Conversation is not an MLS conversation');
    }

    return this.handleConversationEpochMismatch(
      mlsConversation,
      () => this.emit('MLSConversationRecovered', {conversationId: mlsConversation.qualified_id}),
      trigger,
    );
  }

  /**
   * Handle an MLS welcome event with recovery.
   *
   * Policies (see MlsRecoveryOrchestrator):
   * - OrphanWelcome → join via external commit (no auto re-run).
   * - ConversationAlreadyExists → wipe local state and re-run welcome once.
   *
   * Always resolves to null; the effects are applied to local state.
   */
  private async handleMLSWelcomeMessageEvent(event: ConversationMLSWelcomeEvent): Promise<HandledEventPayload | null> {
    this.logger.info('Handling MLS welcome message event (orchestrated)', {event});
    if (this._mlsService === undefined) {
      throw new Error('MLSService is required to handle MLS welcome message event');
    }
    await this.MLSRecoveryOrchestrator!.execute({
      context: {
        operationName: OperationName.handleWelcome,
        qualifiedConversationId: event.qualified_conversation,
      },
      callBack: () => this.mlsService.handleMLSWelcomeMessageEvent(event, this.apiClient.validatedClientId),
    });
    return null;
  }

  private async handleOtrMessageAddEvent(event: ConversationOtrMessageAddEvent) {
    return this.proteusService.handleOtrMessageAddEvent(event);
  }

  private async isConversationBlacklisted(conversationId: string): Promise<boolean> {
    const foundEntry = await this.coreDatabase.get('conversationBlacklist', conversationId);
    return foundEntry !== undefined;
  }

  /**
   * Will process one conversation event
   * @param event The backend event to process
   * @return Event handling status (if handled successfully also the decrypted payload and the raw event)
   */
  public async handleEvent(event: BackendEvent): Promise<HandledEventResult> {
    if ('conversation' in event) {
      const isBlacklisted = await this.isConversationBlacklisted(event.conversation);
      if (isBlacklisted) {
        this.logger.info(`Conversation ${event.conversation} is blacklisted, ignoring event ${event.type}`);
        return {status: 'ignored'};
      }
    }

    switch (event.type) {
      case CONVERSATION_EVENT.MLS_MESSAGE_ADD:
        return {status: 'handled', payload: await this.handleMLSMessageAddEvent(event)};
      case CONVERSATION_EVENT.MLS_WELCOME_MESSAGE:
        return {status: 'handled', payload: await this.handleMLSWelcomeMessageEvent(event)};
      case CONVERSATION_EVENT.OTR_MESSAGE_ADD:
        return {status: 'handled', payload: await this.handleOtrMessageAddEvent(event)};
    }

    return {status: 'unhandled'};
  }
}
