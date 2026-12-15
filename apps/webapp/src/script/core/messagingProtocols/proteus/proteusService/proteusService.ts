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

import type {CryptoClient, InitialPrekeys} from './cryptoClient/cryptoClient.types';
import {cryptoMigrationStore} from './cryptoMigrationStateStore';
import {generateDecryptionError} from './decryptionErrorGenerator/decryptionErrorGenerator';
import {deleteIdentity} from './identityClearer';
import type {
  AddUsersToProteusConversationParams,
  ProteusServiceConfig,
  SendProteusMessageParams,
} from './proteusService.types';
import {migrateToQualifiedSessionIds} from './sessionIdMigrator';
import {filterUsersFromDomains} from './userDomainFilters';

import type {APIClient} from '../../../../apiClient/apiClient';
import type {Context} from '../../../../apiClient/auth/context';
import type {PreKey} from '../../../../apiClient/auth/preKey';
import {
  isFederatedBackendsError,
  FederatedBackendsErrorLabel,
} from '../../../../apiClient/conversation/federatedBackendsError';
import {NewConversation} from '../../../../apiClient/conversation/newConversation';
import {QualifiedOTRRecipients} from '../../../../apiClient/conversation/otrRecipients';
import {QualifiedUserClients} from '../../../../apiClient/conversation/qualifiedUserClients';
import type {ConversationOtrMessageAddEvent} from '../../../../apiClient/event/conversationEvent';
import type {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import type {QualifiedUserPreKeyBundleMap} from '../../../../apiClient/user/userPreKeyBundleMap';
import {getLogger} from '../../../../logger/getLogger';
import {
  AddUsersFailureReasons,
  type ProteusCreateConversationResponse,
  type SendResult,
  type ProteusAddUsersResponse,
} from '../../../conversation/conversationService/conversationService.types';
import {MessageSendingState} from '../../../conversation/message/message.types';
import {MessageService} from '../../../conversation/message/messageService';
import {NonFederatingBackendsError} from '../../../errors/federatedBackendsError';
import type {HandledEventPayload} from '../../../notification/notificationService';
import type {CRUDEngine} from '../../../storage/engine/crudEngine';
import {handleOtrMessageAdd} from '../eventHandler/events/otrMessageAdd/otrMessageAdd';
import {getGenericMessageParams} from '../utility/getGenericMessageParams';
import {isClearFromMismatch} from '../utility/isClearFromMismatch';
import {
  buildEncryptedPayloads,
  constructSessionId,
  deleteSession,
  initSession,
  initSessions,
} from '../utility/sessionHandler/sessionHandler';

export type EncryptionResult = {
  /** the encrypted payloads for the clients that have a valid sessions */
  payloads: QualifiedOTRRecipients;
  /** user-client that do not have prekeys on backend (deleted clients) */
  unknowns?: QualifiedUserClients;
  /** users for whom we could retrieve a prekey and, thus, for which we could not encrypt the message */
  failed?: QualifiedId[];
};

export class ProteusService {
  private readonly messageService: MessageService;
  private readonly logger = getLogger('@wireapp/core/ProteusService');
  private readonly dbName: string;

  constructor(
    private readonly apiClient: APIClient,
    private readonly cryptoClient: CryptoClient,
    private readonly config: ProteusServiceConfig,
    private readonly storeEngine: CRUDEngine,
  ) {
    this.messageService = new MessageService(this.apiClient, this);
    this.dbName = storeEngine.storeName;
  }

  public async handleOtrMessageAddEvent(event: ConversationOtrMessageAddEvent): Promise<HandledEventPayload> {
    return handleOtrMessageAdd({
      event,
      proteusService: this,
    });
  }

  public async initClient(context: Context): Promise<void> {
    if (context.domain !== undefined && context.domain.length > 0) {
      // We want sessions to be fully qualified from now on
      if (!cryptoMigrationStore.qualifiedSessions.isReady(this.dbName)) {
        this.logger.info(`Migrating existing session ids to qualified ids.`);
        await migrateToQualifiedSessionIds(this.storeEngine, context.domain);
        cryptoMigrationStore.qualifiedSessions.markAsReady(this.dbName);
        this.logger.info(`Successfully migrated session ids to qualified ids.`);
      }
    }

    const backendPrekeys = await this.apiClient.api.client.getClientPreKeys(context.clientId ?? '');
    const totalUsableBackedPrekeys = backendPrekeys.length - 1; // we remove the last resort prekey from the total number of available prekeys
    return this.cryptoClient.init(totalUsableBackedPrekeys);
  }

  public createClient(entropy?: Uint8Array): Promise<InitialPrekeys> {
    return this.cryptoClient.create(this.config.nbPrekeys, entropy);
  }

  /**
   * Get the fingerprint of the local client.
   */
  public getLocalFingerprint(): Promise<string> {
    return this.cryptoClient.getFingerprint();
  }

  public constructSessionId(userId: QualifiedId, clientId: string): string {
    return constructSessionId({clientId, userId});
  }

  /**
   * Get the fingerprint of a remote client
   * @param userId ID of user
   * @param clientId ID of client
   * @param prekey A prekey can be given to create a session if it doesn't already exist.
   *   If not provided and the session doesn't exists it will fetch a new prekey from the backend
   */
  public async getRemoteFingerprint(userId: QualifiedId, clientId: string, prekey?: PreKey): Promise<string> {
    const sessionId = await initSession(
      {userId, clientId, initialPrekey: prekey},
      {cryptoClient: this.cryptoClient, apiClient: this.apiClient},
    );
    return this.cryptoClient.getRemoteFingerprint(sessionId);
  }

  public async createConversation(conversationData: NewConversation): Promise<ProteusCreateConversationResponse> {
    try {
      const conversation = await this.apiClient.api.conversation.postConversation(conversationData);

      return {conversation};
    } catch (error: unknown) {
      if (isFederatedBackendsError(error)) {
        switch (error.label) {
          case FederatedBackendsErrorLabel.NON_FEDERATING_BACKENDS: {
            // In case we are trying to create a conversation with users from 2 backends that are not connected, we should stop the procedure and throw an error
            throw new NonFederatingBackendsError(error.backends);
          }
          case FederatedBackendsErrorLabel.UNREACHABLE_BACKENDS: {
            const {backends} = error;
            const {excludedUsers: unreachableUsers, includedUsers: availableUsers} = filterUsersFromDomains(
              conversationData.qualified_users ?? [],
              backends,
            );
            conversationData = {...conversationData, qualified_users: availableUsers};
            // If conversation creation returns an error because a backend is offline,
            // we try creating the conversation again with users from available backends
            const response = await this.apiClient.api.conversation.postConversation(conversationData);

            return {
              conversation: response,
              failedToAdd:
                // on a succesfull conversation creation with the available users,
                // we append the users from an unreachable backend to the response
                unreachableUsers.length > 0
                  ? [{reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS, backends, users: unreachableUsers}]
                  : undefined,
            };
          }
        }
      }

      throw error;
    }
  }

  /**
   * Tries to add all the given users to the given conversation.
   * If some users are not reachable, it will try to add the remaining users and list them in the `failedToAdd` property of the response.
   */
  public async addUsersToConversation({
    conversationId,
    qualifiedUsers,
  }: AddUsersToProteusConversationParams): Promise<ProteusAddUsersResponse> {
    try {
      return {event: await this.apiClient.api.conversation.postMembers(conversationId, qualifiedUsers)};
    } catch (error: unknown) {
      const failureReasonsMap = {
        [FederatedBackendsErrorLabel.NON_FEDERATING_BACKENDS]: AddUsersFailureReasons.NON_FEDERATING_BACKENDS,
        [FederatedBackendsErrorLabel.UNREACHABLE_BACKENDS]: AddUsersFailureReasons.UNREACHABLE_BACKENDS,
      };

      if (isFederatedBackendsError(error)) {
        switch (error.label) {
          case FederatedBackendsErrorLabel.NON_FEDERATING_BACKENDS:
          case FederatedBackendsErrorLabel.UNREACHABLE_BACKENDS: {
            const {backends} = error;
            const {excludedUsers: unreachableUsers, includedUsers: availableUsers} = filterUsersFromDomains(
              qualifiedUsers,
              backends,
            );
            if (availableUsers.length === 0) {
              return {failedToAdd: [{reason: failureReasonsMap[error.label], backends, users: unreachableUsers}]};
            }
            // In case the request to add users failed with a `UNREACHABLE_BACKENDS` or `NOT_CONNECTED_BACKENDS` errors, we try again with the users from available backends
            try {
              const response = await this.apiClient.api.conversation.postMembers(conversationId, availableUsers);
              return {
                event: response,
                failedToAdd:
                  unreachableUsers.length > 0
                    ? [{reason: failureReasonsMap[error.label], backends, users: unreachableUsers}]
                    : undefined,
              };
            } catch (error: unknown) {
              if (isFederatedBackendsError(error)) {
                return {
                  failedToAdd: [
                    {
                      reason: failureReasonsMap[error.label],
                      backends: error.backends,
                      users: qualifiedUsers,
                    },
                  ],
                };
              }
              throw error;
            }
          }
        }
      }
      throw error;
    }
  }

  public async sendMessage({
    userIds,
    conversationId,
    nativePush,
    targetMode,
    payload,
    onClientMismatch,
    failFast,
    abortSignal,
  }: SendProteusMessageParams): Promise<SendResult> {
    const messageParams = await getGenericMessageParams({
      apiClient: this.apiClient,
      sendingClientId: this.apiClient.validatedClientId,
      conversationId,
      genericMessage: payload,
      options: {
        userIds,
        nativePush,
        targetMode,
      },
    });

    const {sendingClientId, recipients, plainText, options} = messageParams;
    const response = await this.messageService.sendMessage(sendingClientId, recipients, plainText, {
      ...options,
      failFast,
      abortSignal,
      onClientMismatch: mismatch => {
        return onClientMismatch?.(mismatch, false);
      },
    });

    if (response.canceled !== true) {
      if (!isClearFromMismatch(response)) {
        // We warn the consumer that there is a mismatch that did not prevent message sending
        await onClientMismatch?.(response, true);
      }
      this.logger.info(`Successfully sent Proteus message to conversation '${conversationId.id}'`);
    }

    const sendingState = response.canceled === true ? MessageSendingState.CANCELED : MessageSendingState.OUTGOING_SENT;

    const failedToSend =
      response.failed !== undefined || Object.keys(response.failed_to_confirm_clients ?? {}).length > 0
        ? {
            queued: response.failed_to_confirm_clients,
            failed: response.failed,
          }
        : undefined;

    return {
      id: payload.messageId,
      sentAt: response.time,
      state: sendingState,
      failedToSend,
    };
  }

  public async decrypt(encryptedText: Uint8Array, userId: QualifiedId, clientId: string): Promise<Uint8Array> {
    const sessionId = this.constructSessionId(userId, clientId);
    const sessionExists = await this.cryptoClient.sessionExists(sessionId);

    try {
      const decryptedMessage: Uint8Array = !sessionExists
        ? await this.cryptoClient.sessionFromMessage(sessionId, encryptedText)
        : await this.cryptoClient.decrypt(sessionId, encryptedText);

      if (!sessionExists) {
        await this.cryptoClient.saveSession(sessionId);
        this.config.onNewClient?.({userId, clientId});
        this.logger.debug(`Created a new session from message for session ID "${sessionId}" and decrypted the message`);
      } else {
        this.logger.debug(`Decrypted message for session ID "${sessionId}"`);
      }

      return decryptedMessage;
    } catch (error: unknown) {
      throw generateDecryptionError({userId, clientId}, error);
    }
  }

  public consumePrekey(): Promise<void> {
    return this.cryptoClient.consumePrekey();
  }

  public deleteSession(userId: QualifiedId, clientId: string): Promise<void> {
    return deleteSession({
      userId,
      clientId,
      cryptoClient: this.cryptoClient,
    });
  }

  public async encrypt(
    plainText: Uint8Array,
    recipients: QualifiedUserPreKeyBundleMap | QualifiedUserClients,
  ): Promise<EncryptionResult> {
    const {sessions, unknowns, failed} = await initSessions({
      recipients,
      apiClient: this.apiClient,
      cryptoClient: this.cryptoClient,
      logger: this.logger,
    });

    const payloads = await this.cryptoClient.encrypt(sessions, plainText);

    return {
      payloads: buildEncryptedPayloads(payloads),
      unknowns,
      failed,
    };
  }

  async wipe(): Promise<void> {
    await deleteIdentity(this.storeEngine);
  }
}
