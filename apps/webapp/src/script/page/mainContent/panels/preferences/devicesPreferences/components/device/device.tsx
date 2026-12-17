/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {MouseEvent, KeyboardEvent, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';

import {DeviceVerificationBadges} from '../../../../../../../components/badge/components/verificationBadges/verificationBadges';
import * as Icon from '../../../../../../../components/icon';
import type {WireIdentity} from '../../../../../../../e2eIdentity/e2eIdentityVerification';
import {ClientEntity} from '../../../../../../../repositories/client/clientEntity';
import {TabIndex} from '../../../../../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../../../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../../../../../util/keyboardUtil';
import {splitFingerprint} from '../../../../../../../util/stringUtil';
import {useApplicationContext} from '../../../../../../rootProvider';
import {FormattedId} from '../formattedId';

interface DeviceProps {
  device: ClientEntity;
  isSSO: boolean;
  getDeviceIdentity?: (deviceId: string) => WireIdentity | undefined;
  onRemove: (device: ClientEntity) => void;
  onSelect: (device: ClientEntity, currentDeviceIdentity?: WireIdentity) => void;
  deviceNumber: number;
}

export const Device: FunctionComponent<DeviceProps> = ({
  device,
  isSSO,
  onSelect,
  onRemove,
  getDeviceIdentity,
  deviceNumber,
}: DeviceProps) => {
  const {translate} = useApplicationContext();
  const {isVerified} = useKoSubscribableChildren(device.meta, ['isVerified']);
  const verifiedLabel = isVerified
    ? translate('preferencesDevicesVerification')
    : translate('preferencesDeviceNotVerified');
  const deviceAriaLabel = `${translate('preferencesDevice')} ${deviceNumber}, ${device.getName()}, ${verifiedLabel}`;

  const deviceIdentity = getDeviceIdentity?.(device.id);

  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onRemove(device);
  };

  const handleKeyPress = (event: KeyboardEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
  };

  const onDeviceSelect = (): void => {
    return onSelect(device);
  };

  return (
    <div
      className="preferences-devices-card"
      onClick={onDeviceSelect}
      onKeyDown={event => {
        return handleKeyDown({
          event,
          callback: onDeviceSelect,
          keys: [KEY.ENTER, KEY.SPACE],
        });
      }}
      role="button"
      aria-label={translate('accessibility.headings.preferencesDeviceDetails')}
      tabIndex={TabIndex.FOCUSABLE}
    >
      <div className="preferences-devices-card-info">
        <div
          className="preferences-devices-model"
          data-uie-name="preferences-device-active-model"
          aria-label={deviceAriaLabel}
        >
          {device.getName()}
          <DeviceVerificationBadges device={device} getIdentity={getDeviceIdentity} />
        </div>

        {isNonEmptyString(deviceIdentity?.thumbprint) && (
          <p className="preferences-devices-id">
            <span>{translate('preferencesMLSThumbprint')}</span>

            <span className="preferences-formatted-id" data-uie-name="preferences-device-active-id">
              <FormattedId idSlices={splitFingerprint(deviceIdentity.thumbprint)} smallPadding />
            </span>
          </p>
        )}

        <p className="preferences-devices-id">
          <span>{translate('preferencesDevicesId')}</span>

          <span className="preferences-formatted-id" data-uie-name="preferences-device-active-id">
            <FormattedId idSlices={device.formatId()} smallPadding />
          </span>
        </p>
      </div>

      <div className="preferences-devices-card-action">
        {!device.isLegalHold() && (
          <button
            aria-label={translate('preferencesDevicesRemove')}
            type="button"
            className={`preferences-devices-card-action__delete ${isSSO && 'svg-red'}`}
            onClick={handleClick}
            onKeyDown={handleKeyPress}
            data-uie-name="do-device-remove"
          >
            <Icon.DeleteIcon />
          </button>
        )}

        <button
          className="icon-forward preferences-devices-card-action__forward"
          data-uie-name="go-device-details"
          aria-label={translate('accessibility.headings.preferencesDeviceDetails')}
          aria-hidden
        />
      </div>
    </div>
  );
};
