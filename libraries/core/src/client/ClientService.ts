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

import {LoginData} from '@wireapp/api-client/lib/auth/';
import {
  ClientCapability,
  ClientCapabilityData,
  ClientType,
  CreateClientPayload,
  RegisteredClient,
} from '@wireapp/api-client/lib/client/';
import {QualifiedId} from '@wireapp/api-client/lib/user';

import {APIClient} from '@wireapp/api-client';
import {LogFactory} from '@wireapp/commons';
import {CRUDEngine, error as StoreEngineError} from '@wireapp/store-engine';

import {ClientRemovedError} from './ClientRemovedError';

import type {ProteusService} from '../messagingProtocols/proteus';
import {InitialPrekeys} from '../messagingProtocols/proteus/ProteusService/CryptoClient';

import {ClientInfo, ClientBackendRepository, ClientDatabaseRepository} from './';

export interface MetaClient extends RegisteredClient {
  domain?: string;
  meta: {
    is_verified?: boolean;
    is_mls_verified?: boolean;
    primary_key: string;
  };
}

export class ClientService {
  private readonly database: ClientDatabaseRepository;
  private readonly backend: ClientBackendRepository;
  private readonly logger = LogFactory.getLogger('@wireapp/core/Client');

  constructor(
    private readonly apiClient: APIClient,
    private readonly proteusService: ProteusService,
    private readonly storeEngine: CRUDEngine,
  ) {
    this.database = new ClientDatabaseRepository(this.storeEngine);
    this.backend = new ClientBackendRepository(this.apiClient);
  }

  public getClients(): Promise<RegisteredClient[]> {
    return this.backend.getClients();
  }

  /**
   * Will delete the given client from backend and will also delete it from the local database
   *
   * note: use deleteLocalClient if you wish to delete the client currently used by the user
   *
   * @param clientId The id of the client to delete
   * @param password? Password of the owning user. Can be omitted for temporary devices
   */
  public async deleteClient(clientId: string, password?: string): Promise<unknown> {
    const userId: QualifiedId = {id: this.apiClient.userId as string, domain: this.apiClient.domain || ''};
    await this.backend.deleteClient(clientId, password);
    return this.database.deleteClient(this.proteusService.constructSessionId(userId, clientId));
  }

  /**
   * Will delete the local client (client currently in use by the user) from backend and will also delete it from the local database
   * @param password? Password of the owning user. Can be omitted for temporary devices
   */
  public async deleteLocalClient(password?: string): Promise<string> {
    const localClientId = this.apiClient.context?.clientId;
    if (!localClientId) {
      // No client in context -> there's nothing to delete on backend, just drop local state
      this.logger.warn('No local client id in context; deleting local client data from DB only.');
      return this.database.deleteLocalClient();
    }
    try {
      await this.backend.deleteClient(localClientId, password);
    } catch (error) {
      this.logger.warn('Failed to delete client on backend', error);
    }
    return this.database.deleteLocalClient();
  }

  private async getLocalClient(): Promise<MetaClient | undefined> {
    try {
      return await this.database.getLocalClient();
    } catch (error) {
      const isRecordNotFound =
        error instanceof StoreEngineError.RecordNotFoundError ||
        (error as Error).constructor.name === StoreEngineError.RecordNotFoundError.name;
      if (isRecordNotFound) {
        return undefined;
      }
      throw error;
    }
  }

  /**
   * Will try to load the local client from the database into memory and refresh it from the backend.
   *
   * @return the loaded client, or undefined if there is no usable local client in the database
   * @throws {ClientRemovedError} after wiping the local identity, if the backend's list of self clients does not contain the local client
   * @throws any local read error or backend error as is, without wiping anything
   */
  public async loadClient(): Promise<MetaClient | undefined> {
    const loadedClient = await this.getLocalClient();

    if (!loadedClient) {
      return undefined;
    }

    if (typeof loadedClient.id !== 'string' || loadedClient.id.trim() === '') {
      this.logger.warn('The local client record has no valid id');
      return undefined;
    }

    const remoteClients = await this.backend.getClients();
    const remoteClient = remoteClients.find(({id}) => id === loadedClient.id);
    if (!remoteClient) {
      await this.wipeRemovedClient(loadedClient);
      throw new ClientRemovedError(loadedClient.id);
    }

    return this.database.updateLocalClient(remoteClient);
  }

  private async wipeRemovedClient(removedClient: MetaClient): Promise<void> {
    const shouldDeleteWholeDatabase = removedClient.type === ClientType.TEMPORARY;
    await this.proteusService.wipe();
    if (shouldDeleteWholeDatabase) {
      await this.storeEngine.clearTables();
    }
    this.logger.warn(
      `No valid client on backend, deleting identity (deleting content: ${shouldDeleteWholeDatabase ? 'yes' : 'no'})`,
    );
  }

  private createLocalClient(client: RegisteredClient, domain?: string): Promise<MetaClient> {
    return this.database.createLocalClient(client, domain);
  }

  public putClientCapabilities(clientId: string, capabilities: ClientCapabilityData): Promise<void> {
    return this.backend.putClientCapabilities(clientId, capabilities);
  }

  /**
   * Will download all the clients of the self user (excluding the current client) and will store them in the database
   * @param currentClient - the id of the current client (to be excluded from the list)
   */
  public async synchronizeClients(currentClient: string): Promise<MetaClient[]> {
    const registeredClients = await this.backend.getClients();
    const filteredClients = registeredClients.filter(client => client.id !== currentClient);
    return this.database.createClientList(
      {id: this.apiClient.context!.userId, domain: this.apiClient.context!.domain ?? ''},
      filteredClients,
    );
  }

  // TODO: Split functionality into "create" and "register" client
  public async register(
    loginData: LoginData,
    clientInfo: ClientInfo,
    {prekeys, lastPrekey}: InitialPrekeys,
    useLegacyNotificationStream: boolean = true,
  ): Promise<RegisteredClient> {
    if (!this.apiClient.context) {
      throw new Error('Context is not set.');
    }

    if (loginData.clientType === ClientType.NONE) {
      throw new Error(`Can't register client of type "${ClientType.NONE}"`);
    }

    const capabilities: ClientCapability[] = [ClientCapability.LEGAL_HOLD_IMPLICIT_CONSENT];
    if (!useLegacyNotificationStream) {
      capabilities.push(ClientCapability.CONSUMABLE_NOTIFICATIONS);
    }

    const newClient: CreateClientPayload = {
      class: clientInfo.classification,
      capabilities,
      cookie: clientInfo.cookieLabel,
      label: clientInfo.label,
      lastkey: lastPrekey,
      location: clientInfo.location,
      model: clientInfo.model,
      password: loginData.password ? String(loginData.password) : undefined,
      verification_code: loginData.verificationCode,
      prekeys: prekeys,
      type: loginData.clientType,
    };

    const client = await this.backend.postClient(newClient);

    await this.createLocalClient(client, this.apiClient.context.domain);

    return client;
  }
}
