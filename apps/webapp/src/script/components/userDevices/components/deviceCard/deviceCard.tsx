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

import type {FunctionComponent} from 'react';

import cx from 'classnames';

import {ClientClassification} from '../../../../apiClient/client/clientClassification';
import type {WireIdentity} from '../../../../e2eIdentity/e2eIdentityVerification';
import {FormattedId} from '../../../../page/mainContent/panels/preferences/devicesPreferences/components/formattedId';
import {useApplicationContext} from '../../../../page/rootProvider';
import {type ClientEntity} from '../../../../repositories/client/clientEntity';
import {handleKeyDown, KEY} from '../../../../util/keyboardUtil';
import {splitFingerprint} from '../../../../util/stringUtil';
import {DeviceVerificationBadges} from '../../../badge/components/verificationBadges/verificationBadges';
import * as Icon from '../../../icon';
import {LegalHoldDot} from '../../../legalHoldDot/legalHoldDot';
import {useMessageFocusedTabIndex} from '../../../messagesList/message/util';

interface DeviceCardProps {
  click?: (device: ClientEntity) => void;
  getDeviceIdentity?: (deviceId: string) => WireIdentity | undefined;
  device: ClientEntity;
  showIcon?: boolean;
  showVerified?: boolean;
}

const DeviceCard: FunctionComponent<DeviceCardProps> = ({
  click,
  getDeviceIdentity,
  device: clientEntity,
  showIcon = false,
}: DeviceCardProps) => {
  const {translate} = useApplicationContext();
  const messageFocusedTabIndex = useMessageFocusedTabIndex(click !== undefined);
  const {class: deviceClass = '?', id = '', label = '?'} = clientEntity;
  const name = clientEntity.getName();
  const clickable = click !== undefined;

  const deviceIdentity = getDeviceIdentity?.(clientEntity.id);

  const showLegalHoldIcon = showIcon && deviceClass === ClientClassification.LEGAL_HOLD;

  const clickOnDevice = (): void => {
    if (clickable) {
      click(clientEntity);
    }
  };

  return (
    <div
      role={clickable ? 'button' : undefined}
      tabIndex={messageFocusedTabIndex}
      className={cx('device-card', {'device-card__no-hover': !clickable})}
      onClick={clickOnDevice}
      onKeyDown={event => {
        return handleKeyDown({
          event,
          callback: clickOnDevice,
          keys: [KEY.ENTER, KEY.SPACE],
        });
      }}
      data-uie-uid={id}
      data-uie-name="device-card"
    >
      {showLegalHoldIcon && (
        <LegalHoldDot
          className="device-card__icon device-card__legal_hold_icon"
          dataUieName="status-legal-hold-device"
        />
      )}

      <div className="device-card__info" data-uie-name="device-card-info" data-uie-value={label}>
        <div className="device-card__name">
          <span className="device-card__model">{name}</span>
          <DeviceVerificationBadges device={clientEntity} getIdentity={getDeviceIdentity} />
        </div>

        {deviceIdentity?.thumbprint !== undefined && deviceIdentity.thumbprint !== '' && (
          <p className="text-background device-card__id">
            <span>{translate('preferencesMLSThumbprint')}</span>

            <span data-uie-name="device-id" className="formatted-id">
              <FormattedId idSlices={splitFingerprint(deviceIdentity.thumbprint)} smallPadding />
            </span>
          </p>
        )}

        <p className="text-background device-card__id">
          <span>{translate('preferencesDevicesId')}</span>

          <span data-uie-name="device-id" className="formatted-id">
            <FormattedId idSlices={splitFingerprint(id)} smallPadding />
          </span>
        </p>
      </div>

      {clickable && <Icon.ChevronRight className="disclose-icon" data-uie-name="disclose-icon" />}
    </div>
  );
};

export {DeviceCard};
