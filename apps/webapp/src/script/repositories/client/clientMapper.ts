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

import {ClientEntity} from './clientEntity';
import {parseClientId} from './clientIdUtil';

import type {PublicClient} from '../../apiClient/client/publicClient';
import type {RegisteredClient} from '../../apiClient/client/registeredClient';
import {isClientRecord, isClientWithMLSPublicKeys} from '../../util/typePredicateUtil';
import type {ClientRecord} from '../storage/record/clientRecord';

type ClientMapperConfig = {CLIENT_PAYLOAD: string[]; SELF_CLIENT_PAYLOAD: string[]};
type ClientMappingResult<T> = {client: T; wasUpdated: boolean};

export class ClientMapper {
  static get CONFIG(): ClientMapperConfig {
    return {
      CLIENT_PAYLOAD: ['class', 'id', 'domain'],
      SELF_CLIENT_PAYLOAD: ['address', 'cookie', 'label', 'model', 'time', 'type'],
    };
  }

  /**
   * Maps a JSON into a Client entity.
   *
   * @param isSelfClient Creating self client
   * @returns Mapped client entity
   */
  static mapClient(
    clientPayload: ClientRecord | PublicClient | RegisteredClient,
    isSelfClient: boolean,
    domain: string = '',
  ): ClientEntity {
    const clientEntity = new ClientEntity(isSelfClient, domain);

    ClientMapper.CONFIG.CLIENT_PAYLOAD.forEach(name => {
      ClientMapper._mapMember(clientEntity, clientPayload, name);
    });

    if (isSelfClient) {
      ClientMapper.CONFIG.SELF_CLIENT_PAYLOAD.forEach(name => {
        ClientMapper._mapMember(clientEntity, clientPayload, name);
      });
    }

    if (isClientRecord(clientPayload)) {
      clientEntity.meta.isVerified?.(clientPayload.meta.is_verified === true);

      const primaryKey = clientPayload.meta.primary_key;
      if (primaryKey === undefined) {
        return clientEntity;
      }
      const {userId} = parseClientId(primaryKey);

      clientEntity.meta.primaryKey = primaryKey;
      clientEntity.meta.userId = userId;
    }

    if (isClientWithMLSPublicKeys(clientPayload)) {
      clientEntity.mlsPublicKeys = clientPayload.mls_public_keys;
    }

    return clientEntity;
  }

  /**
   * Maps an object of client IDs with their payloads to client entities.
   *
   * @param clientRecords Clients data
   * @param isSelfClient Creating self client
   * @returns Mapped client entities
   */
  static mapClients(
    clientRecords: ClientRecord[] | PublicClient[] | RegisteredClient[],
    isSelfClient: boolean,
    domain: string | undefined = undefined,
  ): ClientEntity[] {
    return clientRecords.map(clientRecord => {
      return ClientMapper.mapClient(clientRecord, isSelfClient, domain);
    });
  }

  /**
   * Update a client entity or object from JSON.
   *
   * @param clientData Client data as entity or object
   * @param updatePayload JSON possibly containing updates
   * @returns Contains the client and whether there was a change
   */
  static updateClient<T extends ClientRecord | ClientEntity>(
    clientData: T,
    updatePayload: Partial<T>,
  ): ClientMappingResult<T> {
    let containsUpdate = false;

    for (const member in updatePayload) {
      const isDataChange = JSON.stringify(clientData[member]) !== JSON.stringify(updatePayload[member]);

      if (isDataChange) {
        containsUpdate = true;
        (clientData as unknown as Record<string, unknown>)[member] = updatePayload[member];
      }
    }

    return {client: clientData, wasUpdated: containsUpdate};
  }

  static _mapMember(clientEntity: any, clientPayload: any, memberName: string): void {
    const payloadValue = clientPayload[memberName];
    const isMemberUndefined = payloadValue === undefined;
    if (!isMemberUndefined) {
      clientEntity[memberName] = payloadValue;
    }
  }
}
