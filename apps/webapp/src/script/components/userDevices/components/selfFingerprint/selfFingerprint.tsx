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

import {useEffect, useState, type FunctionComponent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import cx from 'classnames';
import {container} from 'tsyringe';

import {FormattedId} from '../../../../page/mainContent/panels/preferences/devicesPreferences/components/formattedId';
import {useApplicationContext} from '../../../../page/rootProvider';
import {ClientState} from '../../../../repositories/client/clientState';
import type {CryptographyRepository} from '../../../../repositories/cryptography/cryptographyRepository';
import {splitFingerprint} from '../../../../util/stringUtil';
import {WebAppEvents} from '../../../../webAppEvents';
import {DeviceCard} from '../deviceCard/deviceCard';

interface SelfFingerprintProps {
  clientState?: ClientState;
  cryptographyRepository: CryptographyRepository;
  noPadding: boolean;
}

export const SelfFingerprint: FunctionComponent<SelfFingerprintProps> = ({
  cryptographyRepository,
  noPadding,
  clientState = container.resolve(ClientState),
}: SelfFingerprintProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [localFingerprint, setLocalFingerprint] = useState<string>('');
  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await cryptographyRepository.getLocalFingerprint().then(setLocalFingerprint);
    });
  }, [cryptographyRepository, fireAndForgetInvoker]);

  const currentClient = clientState.currentClient;

  return (
    <div className={cx('participant-devices__header', {'participant-devices__header--padding': !noPadding})}>
      {!isNullOrUndefined(currentClient) && <DeviceCard device={currentClient} />}
      <div className="participant-devices__fingerprint">
        <FormattedId idSlices={splitFingerprint(localFingerprint)} smallPadding />
      </div>

      <div>
        <button
          type="button"
          className="button-reset-default participant-devices__link accent-text"
          onClick={() => {
            return amplify.publish(WebAppEvents.PREFERENCES.MANAGE_DEVICES);
          }}
        >
          {translate('participantDevicesSelfAllDevices')}
        </button>
      </div>
    </div>
  );
};
