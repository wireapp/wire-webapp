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

import {isNonEmptyString, isNullOrUndefined, isTruthy, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import ko from 'knockout';
import murmurhash from 'murmurhash';
import {Maybe, maybe} from 'true-myth';
import {container} from 'tsyringe';

import {ClientEntity} from './clientEntity';
import {constructClientId, parseClientId} from './clientIdUtil';
import {ClientMapper} from './clientMapper';
import type {ClientService} from './clientService';
import {ClientState} from './clientState';
import {isClientMLSCapable, wasClientActiveWithinLast4Weeks} from './clientUtils';

import {ClientType} from '../../apiClient/client/clientType';
import {PublicClient} from '../../apiClient/client/publicClient';
import {RegisteredClient} from '../../apiClient/client/registeredClient';
import {UserClientAddEvent, UserClientRemoveEvent, USER_EVENT} from '../../apiClient/event/userEvent';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {SIGN_OUT_REASON} from '../../auth/signOutReason';
import {Runtime} from '../../commons/util/runtime';
import {PrimaryModal} from '../../components/modals/primaryModal';
import {ClientError} from '../../error/clientError';
import type {Logger} from '../../logger/logger';
import {Core} from '../../service/coreSingleton';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {getLogger} from '../../util/logger';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {loadValue} from '../../util/storageUtil';
import {toError} from '../../util/toError';
import {isErrorWithCode, isErrorWithType} from '../../util/typePredicateUtil';
import {WebAppEvents} from '../../webAppEvents';
import type {CryptographyRepository} from '../cryptography/cryptographyRepository';
import {User} from '../entity/user/user';
import type {ClientRecord} from '../storage/record/clientRecord';
import {StorageKey} from '../storage/storageKey';

const loginHashSeed = 42;

export type UserClientEntityMap = {[userId: string]: ClientEntity[]};
export type QualifiedUserClientEntityMap = {[domain: string]: UserClientEntityMap};
type ClientRepositoryConfig = {AVERAGE_NUMBER_OF_CLIENTS: number};

export class ClientRepository {
  private readonly logger: Logger;
  public selfUser: ko.Observable<User>;

  static get CONFIG(): ClientRepositoryConfig {
    return {
      AVERAGE_NUMBER_OF_CLIENTS: 4,
    };
  }

  static get PRIMARY_KEY_CURRENT_CLIENT(): string {
    return 'local_identity';
  }

  constructor(
    public readonly clientService: ClientService,
    public readonly cryptographyRepository: CryptographyRepository,
    private readonly translate: Translate,
    /** Called at logout only, so it may read a repository that is created later */
    private readonly countPendingMessages: () => number,
    private readonly clientState = container.resolve(ClientState),
    private readonly core = container.resolve(Core),
  ) {
    this.cryptographyRepository = cryptographyRepository;
    this.selfUser = ko.observable(new User('', '', this.translate));
    this.logger = getLogger('ClientRepository');

    amplify.subscribe(WebAppEvents.LIFECYCLE.ASK_TO_CLEAR_DATA, this.logoutClient);
    amplify.subscribe(WebAppEvents.USER.EVENT_FROM_BACKEND, this.onUserEvent);
  }

  init(selfUser: User): void {
    this.selfUser(selfUser);
  }

  //##############################################################################
  // Service interactions
  //##############################################################################

  private deleteClientFromDb(userId: QualifiedId, clientId: string): Promise<string> {
    return this.clientService.deleteClientFromDb(constructClientId(userId, clientId));
  }

  /**
   * Delete the temporary client on the backend.
   * @returns Resolves when the temporary client was deleted on the backend
   */
  private deleteLocalTemporaryClient(): Promise<string> {
    const coreServices = this.core.service;
    if (isUndefined(coreServices)) {
      throw new Error('Core services are not initialized');
    }

    return coreServices.client.deleteLocalClient();
  }

  /**
   * Load all known clients from the database.
   * @returns Resolves with all the clients found in the local database
   */
  getAllClientsFromDb(): Promise<UserClientEntityMap> {
    return this.clientService.loadAllClientsFromDb().then(clientRecords => {
      // TODO(Federation): Add domain to identifier
      const recipients: {[userId: string]: ClientEntity[]} = {};
      const skippedUserIds = [this.selfUser().id, ClientRepository.PRIMARY_KEY_CURRENT_CLIENT];

      for (const clientRecord of clientRecords) {
        const primaryKey = clientRecord.meta.primary_key;
        if (primaryKey === undefined) {
          continue;
        }
        const {userId} = parseClientId(primaryKey);
        if (userId !== undefined && userId !== '' && !skippedUserIds.includes(userId)) {
          recipients[userId] ||= [];
          recipients[userId].push(ClientMapper.mapClient(clientRecord, false, clientRecord.domain));
        }
      }
      return recipients;
    });
  }

  /**
   * Retrieves meta information about specific client of the self user.
   * @param clientId ID of client to be retrieved
   * @returns Resolves with the retrieved client information
   * @throws {ClientError} of type `NO_VALID_CLIENT` if the backend's list of self clients does not contain the client,
   * or of type `REQUEST_FAILURE` if the list could not be fetched or read.
   */
  private async getClientByIdFromBackend(clientId: string): Promise<RegisteredClient> {
    let clients: RegisteredClient[];
    try {
      clients = await this.clientService.getClients();
    } catch (error: unknown) {
      const clientError = new ClientError(ClientError.TYPE.REQUEST_FAILURE, ClientError.MESSAGE.REQUEST_FAILURE);
      clientError.cause = error;
      throw clientError;
    }
    const client = maybe.find(({id}) => {
      return id === clientId;
    }, clients);
    if (client.isNothing) {
      this.logger.warn('Local client no longer exists on the backend');
      throw new ClientError(ClientError.TYPE.NO_VALID_CLIENT, ClientError.MESSAGE.NO_VALID_CLIENT);
    }

    return client.value;
  }

  /**
   * Loads a client from the database (if it exists).
   * @returns Resolves with the local client
   */
  private getCurrentClientFromDb(): Promise<ClientEntity> {
    return this.clientService
      .loadClientFromDb(ClientRepository.PRIMARY_KEY_CURRENT_CLIENT)
      .catch(() => {
        throw new ClientError(ClientError.TYPE.DATABASE_FAILURE, ClientError.MESSAGE.DATABASE_FAILURE);
      })
      .then(clientRecord => {
        if (typeof clientRecord === 'string') {
          this.logger.warn('No local client found in database');
          throw new ClientError(ClientError.TYPE.CLIENT_NOT_SET, ClientError.MESSAGE.CLIENT_NOT_SET);
        }

        const currentClient = ClientMapper.mapClient(clientRecord, true, clientRecord.domain);
        this.clientState.currentClient = currentClient;
        return this.clientState.currentClient;
      });
  }

  /**
   * Save a client into the database.
   *
   * @param userId ID of user client to be stored belongs to
   * @param clientPayload Client data to be stored in database
   * @returns Resolves with the record stored in database
   */
  saveClientInDb(userId: QualifiedId, clientPayload: ClientRecord): Promise<ClientRecord> {
    const primaryKey = constructClientId(userId, clientPayload.id);
    return this.clientService.saveClientInDb(primaryKey, clientPayload);
  }

  /**
   * Updates properties for a client record in database.
   *
   * @todo Merge "meta" property before updating it, Object.assign(payload.meta, changes.meta)
   * @param userId Qualified User ID of the client owner
   * @param clientId Client ID which needs to get updated
   * @param changes New values which should be updated on the client
   * @returns Number of updated records
   */
  private updateClientInDb(primaryKey: string, changes: Partial<ClientRecord>): Promise<number> {
    // Preserve primary key on update
    changes.meta = {...changes.meta, primary_key: primaryKey};
    return this.clientService.updateClientInDb(primaryKey, changes);
  }

  /**
   * Change verification state of client.
   *
   * @param userId User ID of the client owner
   * @param clientEntity Client which needs to get updated
   * @param isVerified New state to apply
   * @returns Resolves when the verification state has been updated
   */
  async verifyClient(userId: QualifiedId, clientEntity: ClientEntity, isVerified: boolean): Promise<void> {
    const primaryKey = clientEntity.meta.primaryKey ?? constructClientId(userId, clientEntity.id);
    await this.updateClientInDb(primaryKey, {meta: {is_verified: isVerified}});
    clientEntity.meta.isVerified(isVerified);
    amplify.publish(WebAppEvents.CLIENT.VERIFICATION_STATE_CHANGED, userId, clientEntity, isVerified);
  }

  /**
   * Updates a client payload if it does not fit the current database structure.
   *
   * @param userId User ID of the client owner
   * @param clientPayload Client data to be stored in database
   * @returns Resolves with the record stored in database
   */
  private updateClientSchemaInDb(userId: QualifiedId, clientPayload: PublicClient): Promise<ClientRecord> {
    const clientRecord: ClientRecord = {
      ...clientPayload,
      domain: userId.domain,
      meta: {
        is_verified: false,
        is_mls_verified: false,
        primary_key: constructClientId(userId, clientPayload.id),
      },
    };
    return this.saveClientInDb(userId, clientRecord);
  }

  //##############################################################################
  // Login and registration
  //##############################################################################

  /**
   * Constructs the key for a cookie label.
   * @param login Email or phone number of the user
   * @param clientType Temporary or permanent client type
   * @returns Cookie label key
   */
  constructCookieLabelKey(
    login: Maybe<string>,
    clientType: ClientType = this.loadCurrentClientType() ?? ClientType.PERMANENT,
  ): string {
    const loginValue = login.unwrapOr('');
    const loginHash = murmurhash.v3(isNonEmptyString(loginValue) ? loginValue : this.selfUser().id, loginHashSeed);
    return `${StorageKey.AUTH.COOKIE_LABEL}@${loginHash}@${clientType}`;
  }

  /**
   * Get and validate the local client.
   * @returns Resolves with an observable containing the client if valid
   */
  async getValidLocalClient(): Promise<ClientEntity> {
    try {
      const clientEntity = await this.getCurrentClientFromDb();
      await this.getClientByIdFromBackend(clientEntity.id);
      const currentClient = this.clientState.currentClient;

      if (isNullOrUndefined(currentClient)) {
        throw new ClientError(ClientError.TYPE.CLIENT_NOT_SET, ClientError.MESSAGE.CLIENT_NOT_SET);
      }

      return currentClient;
    } catch (error: unknown) {
      const clientNotValidated = isErrorWithType(error) && error.type === ClientError.TYPE.NO_VALID_CLIENT;
      if (!clientNotValidated) {
        const errorMessage = isErrorWithCode(error) ? String(error.code) : toError(error).message;
        this.logger.error(`Getting valid local client failed: ${errorMessage}`, {error});
      }

      throw error;
    }
  }

  /**
   * Load current client type from amplify store.
   * @returns Type of current client
   */
  private loadCurrentClientType(): ClientType.PERMANENT | ClientType.TEMPORARY | undefined {
    if (!isNullOrUndefined(this.clientState.currentClient)) {
      return this.clientState.currentClient.type;
    }
    const isPermanent = loadValue(StorageKey.AUTH.PERSIST);
    const hasTruthyPersistValue = isTruthy(isPermanent);
    const type = hasTruthyPersistValue ? ClientType.PERMANENT : ClientType.TEMPORARY;
    return Runtime.isDesktopApp() ? ClientType.PERMANENT : type;
  }

  //##############################################################################
  // Client handling
  //##############################################################################

  /**
   * Delete client of a user on backend and removes it locally.
   *
   * @param clientId ID of the client that should be deleted
   * @param password Password entered by user
   * @returns Resolves with the remaining user devices
   */
  async deleteClient(clientId: string, password?: string): Promise<ClientEntity[]> {
    const selfUser = this.selfUser();
    const coreServices = this.core.service;
    if (isUndefined(coreServices)) {
      throw new Error('Core services are not initialized');
    }
    await coreServices.client.deleteClient(clientId, password);
    selfUser.removeClient(clientId);
    amplify.publish(WebAppEvents.USER.CLIENT_REMOVED, selfUser.qualifiedId, clientId);
    return selfUser.devices();
  }

  logoutClient = async (): Promise<void> => {
    if (!isNullOrUndefined(this.clientState.currentClient)) {
      if (this.clientState.currentClient.isTemporary()) {
        await this.deleteLocalTemporaryClient();
        amplify.publish(WebAppEvents.LIFECYCLE.SIGN_OUT, SIGN_OUT_REASON.USER_REQUESTED, true);
      } else {
        const pendingMessages = this.countPendingMessages();
        PrimaryModal.show(
          PrimaryModal.type.OPTION,
          {
            preventClose: true,
            primaryAction: {
              action: (clearData: boolean) => {
                return amplify.publish(WebAppEvents.LIFECYCLE.SIGN_OUT, SIGN_OUT_REASON.USER_REQUESTED, clearData);
              },
              text: this.translate('modalAccountLogoutAction'),
            },
            text: {
              option: this.getLogoutOptionText(pendingMessages),
              title: this.translate('modalAccountLogoutHeadline'),
            },
          },
          undefined,
          this.translate,
        );
      }
    }
  };

  private getLogoutOptionText(pendingMessages: number): string {
    if (pendingMessages === 0) {
      return this.translate('modalAccountLogoutOption');
    }
    return pendingMessages === 1
      ? this.translate('modalAccountLogoutOptionWithPendingMessage')
      : this.translate('modalAccountLogoutOptionWithPendingMessagesPlural', {count: pendingMessages});
  }

  /**
   * Removes a stored client and the session connected with it.
   *
   * @param userId ID of user
   * @param clientId ID of client to be deleted
   * @returns Resolves when a client and its session have been deleted
   */
  async removeClient(userId: QualifiedId, clientId: string): Promise<string> {
    await this.cryptographyRepository.deleteSession(userId, clientId);
    return this.deleteClientFromDb(userId, clientId);
  }

  /**
   * Retrieves meta information about all the clients of a given user.
   * @note If you want to get very detailed information about the devices from the own user, then use `getClients()`.
   *
   * @param userIds User IDs to retrieve client information for
   * @param updateClients Automatically update the clients
   * @returns Resolves with an array of client entities
   */
  async getClientsByUserIds(userIds: QualifiedId[], updateClients: boolean): Promise<QualifiedUserClientEntityMap> {
    const clientEntityMap: QualifiedUserClientEntityMap = {};
    const qualifiedUserClientsMap = await this.clientService.getClientsByUserIds(userIds);

    await Promise.all(
      Object.entries(qualifiedUserClientsMap).map(([domain, userClientMap]) => {
        return Promise.all(
          Object.entries(userClientMap).map(async ([userId, clients]) => {
            const isSelfClient = matchQualifiedIds({domain, id: userId}, this.selfUser().qualifiedId);
            clientEntityMap[domain] ||= {};
            clientEntityMap[domain][userId] = updateClients
              ? await this.updateUserClients({domain, id: userId}, clients, true)
              : ClientMapper.mapClients(clients, isSelfClient, domain);
          }),
        );
      }),
    );

    return clientEntityMap;
  }

  private async getClientByUserIdFromDb(userQualifiedId: QualifiedId): Promise<ClientRecord[]> {
    const clients = await this.clientService.loadAllClientsFromDb();
    return clients.filter(client => {
      const primaryKey = client.meta.primary_key;
      if (primaryKey === undefined) {
        return false;
      }
      const {userId, domain} = parseClientId(primaryKey);
      return matchQualifiedIds({domain: domain ?? null, id: userId ?? ''}, userQualifiedId);
    });
  }

  /**
   * Retrieves meta information about all other locally known clients of the self user.
   * @returns Resolves with all locally known clients except the current one
   */
  async getClientsForSelf(): Promise<ClientEntity[]> {
    const {domain, id} = this.selfUser();
    const clientRecords = await this.getClientByUserIdFromDb({domain, id});
    const clientEntities = ClientMapper.mapClients(clientRecords, true, domain);
    clientEntities.forEach(clientEntity => {
      this.selfUser().addClient(clientEntity);
    });
    return this.selfUser().devices();
  }

  /**
   * Is the current client permanent.
   * @returns Type of current client is permanent
   */
  isCurrentClientPermanent(): boolean {
    if (isNullOrUndefined(this.clientState.currentClient)) {
      throw new ClientError(ClientError.TYPE.CLIENT_NOT_SET, ClientError.MESSAGE.CLIENT_NOT_SET);
    }
    return Runtime.isDesktopApp() || this.clientState.currentClient.isPermanent();
  }

  /**
   * Update clients of the self user.
   * @returns Resolves when the clients have been updated
   */
  async updateClientsForSelf(): Promise<ClientEntity[]> {
    const clientsData = await this.getAllSelfClients();
    const {domain, id} = this.selfUser();
    return this.updateUserClients({domain, id}, clientsData, false);
  }

  /**
   * Fetches metadata of all the self user's clients.
   */
  public async getAllSelfClients(): Promise<RegisteredClient[]> {
    return this.clientService.getClients();
  }

  /**
   * Update clients of a user with the given backend data.
   * @note This function matches clients retrieved from the backend with the data stored in the local database.
   *   Clients will then be updated with the backend payload in the database and mapped into entities.
   *
   * @param userId ID of user whose clients are updated
   * @param clientsData Clients data from backend
   * @param publish Change clients using amplify
   * @returns Resolves with the entities once clients have been updated
   */
  private async updateUserClients(
    userId: QualifiedId,
    clientsData: RegisteredClient[] | PublicClient[],
    publish: boolean = true,
  ): Promise<ClientEntity[]> {
    const clientsFromBackend: {[clientId: string]: RegisteredClient | PublicClient} = {};
    const clientsStoredInDb: ClientRecord[] = [];
    const isSelfUser = matchQualifiedIds(userId, this.selfUser());

    for (const client of clientsData) {
      clientsFromBackend[client.id] = client;
    }

    // Find clients in database
    return this.getClientByUserIdFromDb(userId)
      .then(async clientsFromDatabase => {
        const promises = [];

        for (const databaseClient of clientsFromDatabase) {
          const clientId = databaseClient.id;
          const backendClient = clientsFromBackend[clientId];

          if (!isNullOrUndefined(backendClient)) {
            const {client, wasUpdated} = ClientMapper.updateClient(databaseClient, {
              ...backendClient,
              domain: userId.domain,
            });

            delete clientsFromBackend[clientId];

            if (!isNullOrUndefined(this.clientState.currentClient) && this.isCurrentClient(userId, clientId)) {
              this.logger.warn(`Removing duplicate local self client`);
              await this.removeClient(userId, clientId);
            }

            // Locally known client changed on backend
            if (wasUpdated) {
              // Clear the previous client in DB (in case the domain changes the primary key will also change, thus invalidating the previous client)
              if (client.meta.primary_key !== undefined) {
                await this.clientService.deleteClientFromDb(client.meta.primary_key);
              }
              this.logger.debug(`Updating local client`);
              promises.push(this.saveClientInDb(userId, client));
              continue;
            }

            // Locally known client unchanged on backend
            clientsStoredInDb.push(client);
            continue;
          }

          // Locally known client deleted on backend
          this.logger.warn(`Removing local client`);
          await this.removeClient(userId, clientId);
        }

        for (const clientId in clientsFromBackend) {
          const clientPayload = clientsFromBackend[clientId];

          if (!isNullOrUndefined(this.clientState.currentClient) && this.isCurrentClient(userId, clientId)) {
            continue;
          }

          // Locally unknown client new on backend
          this.logger.debug(`New client will be stored locally`);
          if (matchQualifiedIds(this.selfUser(), userId)) {
            this.onClientAdd({client: clientPayload as RegisteredClient});
          }
          promises.push(this.updateClientSchemaInDb(userId, clientPayload));
        }

        return Promise.all(promises);
      })
      .then(newRecords => {
        return ClientMapper.mapClients(clientsStoredInDb.concat(newRecords), isSelfUser, userId.domain);
      })
      .then(clientEntities => {
        if (publish) {
          amplify.publish(WebAppEvents.CLIENT.UPDATE, userId, clientEntities);
        }
        return clientEntities;
      })
      .catch((error: unknown) => {
        this.logger.error(`Unable to retrieve clients for user '${userId}': ${toError(error).message}`, {error});
        throw error;
      });
  }

  /**
   * Check if client is current local client.
   *
   * @param userId User ID to be checked
   * @param clientId ID of client to be checked
   * @returns Is the client the current local client
   */
  private isCurrentClient(userId: QualifiedId, clientId: string): boolean {
    if (isNullOrUndefined(this.clientState.currentClient)) {
      throw new ClientError(ClientError.TYPE.CLIENT_NOT_SET, ClientError.MESSAGE.CLIENT_NOT_SET);
    }
    if (isNullOrUndefined(userId)) {
      throw new ClientError(ClientError.TYPE.NO_USER_ID, ClientError.MESSAGE.NO_USER_ID);
    }
    if (!isNonEmptyString(clientId)) {
      throw new ClientError(ClientError.TYPE.NO_CLIENT_ID, ClientError.MESSAGE.NO_CLIENT_ID);
    }
    return matchQualifiedIds(userId, this.selfUser()) && clientId === this.clientState.currentClient.id;
  }

  //##############################################################################
  // Conversation Events
  //##############################################################################

  /**
   * Listener for incoming user events.
   *
   * @param eventJson JSON data for event
   */
  private readonly onUserEvent = async (
    eventJson: UserClientAddEvent | UserClientRemoveEvent,
    source: EventSource,
  ): Promise<void> => {
    if (eventJson.type === USER_EVENT.CLIENT_ADD) {
      return this.onClientAdd(eventJson);
    }

    if (eventJson.type === USER_EVENT.CLIENT_REMOVE) {
      return this.onClientRemove(eventJson, source);
    }
  };

  /**
   * A client was added by the self user.
   * @param eventJson JSON data of 'user.client-add' event
   */
  private onClientAdd(eventJson: Pick<UserClientAddEvent, 'client'>): void {
    this.logger.debug('Client of self user added');
    amplify.publish(WebAppEvents.CLIENT.ADD, this.selfUser().qualifiedId, eventJson.client, true);
  }

  /**
   * A client was removed by the self user.
   * @param JSON data of 'user.client-remove' event
   * @returns Resolves when the event has been handled
   */
  private async onClientRemove(eventJson: UserClientRemoveEvent, source: EventSource): Promise<void> {
    const clientId = !isNullOrUndefined(eventJson?.client) ? eventJson.client.id : undefined;
    if (clientId === undefined || clientId === '') {
      return;
    }

    const currentClientId = this.clientState.currentClient?.id;
    const isCurrentClient = currentClientId !== undefined && clientId === currentClientId;
    if (isCurrentClient) {
      // If the current client has been removed, we need to sign out
      amplify.publish(WebAppEvents.LIFECYCLE.SIGN_OUT, SIGN_OUT_REASON.CLIENT_REMOVED, true);
      return;
    }
    const localClients = await this.getClientsForSelf();
    const removedClient = localClients.find(client => {
      return client.id === clientId;
    });
    if (removedClient?.isLegalHold() === true) {
      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          text: {
            message: this.translate('modalLegalHoldDeactivatedMessage'),
            title: this.translate('modalLegalHoldDeactivatedTitle'),
          },
        },
        'legalHoldDeactivated',
        this.translate,
      );
    }
    amplify.publish(WebAppEvents.CLIENT.REMOVE, this.selfUser().qualifiedId, clientId, source);
  }

  public async haveAllActiveSelfClientsRegisteredMLSDevice(): Promise<boolean> {
    const selfClients = await this.getAllSelfClients();
    //we consider client active if it was active within last 4 weeks
    const activeClients = selfClients.filter(wasClientActiveWithinLast4Weeks);
    return activeClients.every(isClientMLSCapable);
  }
}
