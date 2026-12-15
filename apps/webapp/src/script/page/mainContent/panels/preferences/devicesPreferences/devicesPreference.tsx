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

import {useEffect, useState, type FunctionComponent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {DetailedDevice} from './components/detailedDevice';
import {Device} from './components/device/device';
import {DeviceDetailsPreferences} from './components/deviceDetailsPreferences/deviceDetailsPreferences';

import {QualifiedId} from '../../../../../apiClient/user/qualifiedId';
import {useUserIdentity} from '../../../../../hooks/useDeviceIdentities';
import {ClientEntity} from '../../../../../repositories/client/clientEntity';
import {ClientState} from '../../../../../repositories/client/clientState';
import {ConversationState} from '../../../../../repositories/conversation/conversationState';
import {CryptographyRepository} from '../../../../../repositories/cryptography/cryptographyRepository';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {useKoSubscribableChildren} from '../../../../../util/componentUtil';
import {useApplicationContext} from '../../../../rootProvider';
import {PreferencesPage} from '../components/preferencesPage';

interface DevicesPreferencesProps {
  clientState: ClientState;
  conversationState: ConversationState;
  cryptographyRepository: CryptographyRepository;
  selfUser: User;
  removeDevice: (device: ClientEntity) => Promise<unknown>;
  resetSession: (userId: QualifiedId, device: ClientEntity, conversation: Conversation) => Promise<void>;
  verifyDevice: (userId: QualifiedId, device: ClientEntity, isVerified: boolean) => void;
}

export const DevicesPreferences: FunctionComponent<DevicesPreferencesProps> = ({
  clientState = container.resolve(ClientState),
  conversationState = container.resolve(ConversationState),
  cryptographyRepository,
  selfUser,
  removeDevice,
  verifyDevice,
  resetSession,
}: DevicesPreferencesProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [selectedDevice, setSelectedDevice] = useState<ClientEntity | undefined>();
  const [localFingerprint, setLocalFingerprint] = useState('');

  const {devices} = useKoSubscribableChildren(selfUser, ['devices']);
  const {getDeviceIdentity} = useUserIdentity({
    userId: selfUser.qualifiedId,
    groupId: conversationState.selfMLSConversation()?.groupId,
    updateAfterEnrollment: true,
    fireAndForgetInvoker,
  });
  const currentClient = clientState.currentClient;

  const isSSO = selfUser.isNoPasswordSSO;
  const getFingerprint = (device: ClientEntity): Promise<string> => {
    return cryptographyRepository.getRemoteFingerprint(selfUser.qualifiedId, device.id);
  };

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await cryptographyRepository.getLocalFingerprint().then(setLocalFingerprint);
    });
  }, [cryptographyRepository, fireAndForgetInvoker]);

  if (selectedDevice !== undefined) {
    return (
      <DeviceDetailsPreferences
        getDeviceIdentity={getDeviceIdentity}
        device={selectedDevice}
        getFingerprint={getFingerprint}
        onRemove={async device => {
          await removeDevice(device);
          setSelectedDevice(undefined);
        }}
        onClose={() => {
          return setSelectedDevice(undefined);
        }}
        onVerify={(device, verified) => {
          return verifyDevice(selfUser.qualifiedId, device, verified);
        }}
        onResetSession={device => {
          return resetSession(selfUser.qualifiedId, device, conversationState.getSelfProteusConversation());
        }}
      />
    );
  }

  return (
    <PreferencesPage title={translate('preferencesDevices')}>
      <fieldset className="preferences-section" data-uie-name="preferences-device-current">
        <legend className="preferences-header">{translate('preferencesDevicesCurrent')}</legend>
        {!isNullOrUndefined(currentClient) && (
          <DetailedDevice
            isCurrentDevice
            device={currentClient}
            fingerprint={localFingerprint}
            getDeviceIdentity={getDeviceIdentity}
          />
        )}
      </fieldset>

      <hr className="preferences-devices-separator preferences-separator" />

      {devices.length > 0 && (
        <fieldset className="preferences-section">
          <legend className="preferences-header">{translate('preferencesDevicesActive')}</legend>
          {devices.map((device, index) => {
            return (
              <Device
                device={device}
                key={device.id}
                isSSO={isSSO}
                onSelect={setSelectedDevice}
                onRemove={removeDevice}
                deviceNumber={++index}
                getDeviceIdentity={getDeviceIdentity}
              />
            );
          })}
          <p className="preferences-detail">{translate('preferencesDevicesActiveDetail')}</p>
        </fieldset>
      )}
    </PreferencesPage>
  );
};
