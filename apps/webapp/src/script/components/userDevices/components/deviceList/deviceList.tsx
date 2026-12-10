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

import cx from 'classnames';

import {Config} from '../../../../config';
import type {WireIdentity} from '../../../../e2eIdentity/e2eIdentityVerification';
import {useApplicationContext} from '../../../../page/rootProvider';
import type {ClientEntity} from '../../../../repositories/client/clientEntity';
import type {User} from '../../../../repositories/entity/user/user';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {DeviceCard} from '../deviceCard/deviceCard';

interface DeviceListProps {
  clickOnDevice: (client: ClientEntity) => void;
  getDeviceIdentity?: (deviceId: string) => WireIdentity | undefined;
  clients: ClientEntity[];
  noPadding: boolean;
  user: User;
}

export const DeviceList: FunctionComponent<DeviceListProps> = ({
  user,
  getDeviceIdentity,
  noPadding,
  clients,
  clickOnDevice,
}: DeviceListProps) => {
  const {translate} = useApplicationContext();
  const {name: userName} = useKoSubscribableChildren(user, ['name']);

  return (
    <>
      <div className={cx('participant-devices__header', {'participant-devices__header--padding': !noPadding})}>
        <p className="participant-devices__text-block panel__info-text" data-uie-name="status-devices-headline">
          {translate('participantDevicesHeadline', {brandName: Config.getConfig().BRAND_NAME, user: userName})}
        </p>

        <a
          className="participant-devices__link accent-text"
          href={Config.getConfig().URL.SUPPORT.PRIVACY_WHY}
          rel="nofollow noopener noreferrer"
          target="_blank"
        >
          {translate('participantDevicesWhyVerify')}
        </a>
      </div>

      <ul className="participant-devices__device-list">
        {clients.map(client => {
          return (
            <li
              key={client.id}
              className={cx('participant-devices__device-item', {
                'participant-devices__device-item--padding': !noPadding,
              })}
              data-uie-name="item-device"
            >
              <DeviceCard
                getDeviceIdentity={getDeviceIdentity}
                device={client}
                click={() => {
                  return clickOnDevice(client);
                }}
                showIcon
              />
            </li>
          );
        })}
      </ul>
    </>
  );
};
