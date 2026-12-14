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

import type {FunctionComponent} from 'react';

import {MLSDeviceDetails} from './mlsDeviceDetails/mlsDeviceDetails';
import {ProteusDeviceDetails} from './proteusDeviceDetails';

import {DeviceVerificationBadges} from '../../../../../../components/badge/components/verificationBadges/verificationBadges';
import {E2EIHandler} from '../../../../../../e2eIdentity/e2eIdentityEnrollment';
import type {WireIdentity} from '../../../../../../e2eIdentity/e2eIdentityVerification';
import {ClientEntity} from '../../../../../../repositories/client/clientEntity';

export interface DeviceProps {
  device: ClientEntity;
  fingerprint: string;
  isCurrentDevice?: boolean;
  getDeviceIdentity?: (deviceId: string) => WireIdentity | undefined;
  isProteusVerified?: boolean;
}

export const DetailedDevice: FunctionComponent<DeviceProps> = ({
  device,
  fingerprint,
  isCurrentDevice,
  getDeviceIdentity,
  isProteusVerified,
}: DeviceProps) => {
  const isE2eiEnabled = E2EIHandler.getInstance().isE2EIEnabled();
  const getIdentity = (): WireIdentity | undefined => {
    return getDeviceIdentity?.(device.id);
  };

  return (
    <>
      <h3 className="preferences-devices-model preferences-devices-model-name" data-uie-name="device-model">
        <span>{device.model}</span>
        <DeviceVerificationBadges device={device} getIdentity={getIdentity} isE2EIEnabled={isE2eiEnabled} />
      </h3>

      {getIdentity() !== undefined && (
        <MLSDeviceDetails
          isCurrentDevice={isCurrentDevice}
          identity={getIdentity()}
          isSelfUser
          cipherSuite={device.getCipherSuite()}
        />
      )}

      <ProteusDeviceDetails device={device} fingerprint={fingerprint} isProteusVerified={isProteusVerified} />
    </>
  );
};
