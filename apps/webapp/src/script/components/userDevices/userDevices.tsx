/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import {useEffect, useMemo, useState, type FunctionComponent} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';

import {DeviceDetails} from './components/deviceDetails/deviceDetails';
import {DeviceList} from './components/deviceList/deviceList';
import {NoDevicesFound} from './components/noDevicesFound/noDevicesFound';
import {SelfFingerprint} from './components/selfFingerprint/selfFingerprint';
import {FIND_MODE, UserDevicesState} from './userDevices.types';

import {ClientClassification} from '../../apiClient/client/clientClassification';
import {useUserIdentity} from '../../hooks/useDeviceIdentities';
import {useApplicationContext} from '../../page/rootProvider';
import {ClientEntity} from '../../repositories/client/clientEntity';
import {ClientRepository} from '../../repositories/client/clientRepository';
import {MessageRepository} from '../../repositories/conversation/messageRepository';
import {CryptographyRepository} from '../../repositories/cryptography/cryptographyRepository';
import {User} from '../../repositories/entity/user/user';
import {partition} from '../../util/arrayUtil';
import {getLogger} from '../../util/logger';
import {capitalizeFirstChar} from '../../util/stringUtil';

export interface UserDevicesHistoryEntry {
  headline: string;
  state: UserDevicesState;
}

const sortUserDevices = (devices: ClientEntity[]): ClientEntity[] => {
  const [legalholdDevices, otherDevices] = partition(devices, device => {
    return device.class === ClientClassification.LEGAL_HOLD;
  });
  return legalholdDevices.concat(otherDevices);
};

interface UserDevicesProps {
  clientRepository: ClientRepository;
  cryptographyRepository: CryptographyRepository;
  current: UserDevicesHistoryEntry;
  goTo: (state: UserDevicesState, headline: string) => void;
  messageRepository: MessageRepository;
  noPadding?: boolean;
  user: User;
  groupId?: string;
}

export const UserDevices: FunctionComponent<UserDevicesProps> = ({
  noPadding = false,
  current,
  user,
  clientRepository,
  goTo,
  messageRepository,
  cryptographyRepository,
  groupId,
}: UserDevicesProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [selectedClient, setSelectedClient] = useState<ClientEntity>();
  const {getDeviceIdentity} = useUserIdentity({userId: user.qualifiedId, groupId, fireAndForgetInvoker});
  const [deviceMode, setDeviceMode] = useState(FIND_MODE.REQUESTING);
  const [clients, setClients] = useState<ClientEntity[]>([]);
  const logger = useMemo(() => {
    return getLogger('UserDevicesComponent');
  }, []);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await (async () => {
        try {
          const qualifiedUsersMap = Object.values(await clientRepository.getClientsByUserIds([user], true));
          for (const qualifiedUsersMaps of qualifiedUsersMap) {
            for (const clientEntities of Object.values(qualifiedUsersMaps)) {
              setClients(sortUserDevices(clientEntities));
              const hasDevices = clientEntities.length > 0;
              const deviceMode = hasDevices ? FIND_MODE.FOUND : FIND_MODE.NOT_FOUND;
              setDeviceMode(deviceMode);
            }
          }
        } catch (error: unknown) {
          const errorMessage = (error as Error).message;
          logger.error(
            `Unable to retrieve clients for user '${user.id}': ${isNonEmptyString(errorMessage) ? errorMessage : error}`,
          );
        }
      })();
    });
  }, [clientRepository, fireAndForgetInvoker, logger, user]);

  const clickOnDevice = (clientEntity: ClientEntity): void => {
    setSelectedClient(clientEntity);
    const headline = user.isMe
      ? (clientEntity.label ?? clientEntity.model ?? '')
      : capitalizeFirstChar(clientEntity.class);
    goTo(UserDevicesState.DEVICE_DETAILS, headline !== '' ? headline : '');
  };

  const clickToShowSelfFingerprint = (): void => {
    goTo(UserDevicesState.SELF_FINGERPRINT, translate('participantDevicesSelfFingerprint'));
  };

  const showDeviceList = current.state === UserDevicesState.DEVICE_LIST;

  return (
    <div>
      {showDeviceList && deviceMode === FIND_MODE.FOUND && (
        <DeviceList {...{getDeviceIdentity, clickOnDevice, clients, noPadding, user}} />
      )}

      {showDeviceList && deviceMode === FIND_MODE.NOT_FOUND && <NoDevicesFound {...{noPadding, user}} />}

      {current.state === UserDevicesState.DEVICE_DETAILS && !isNullOrUndefined(selectedClient) && (
        <DeviceDetails
          {...{
            getDeviceIdentity,
            clickToShowSelfFingerprint,
            clientRepository,
            cryptographyRepository,
            logger,
            messageRepository,
            noPadding,
            device: selectedClient,
            user,
          }}
        />
      )}

      {current.state === UserDevicesState.SELF_FINGERPRINT && (
        <SelfFingerprint {...{cryptographyRepository, noPadding}} />
      )}
    </div>
  );
};
