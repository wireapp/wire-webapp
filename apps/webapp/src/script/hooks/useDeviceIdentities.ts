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

import {useCallback, useEffect, useState} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString, isTruthy, isUndefined} from '@sindresorhus/is';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';

import {QualifiedId} from '../apiClient/user/qualifiedId';
import {stringifyQualifiedId} from '../core/util/qualifiedIdUtil';
import {E2EIHandler} from '../e2eIdentity/e2eIdentityEnrollment';
import {getUsersIdentities, type WireIdentity} from '../e2eIdentity/e2eIdentityVerification';
import {MLSStatuses} from '../e2eIdentity/mlsStatus';
import {Core} from '../service/coreSingleton';

type UserIdentityState = {
  deviceIdentities: WireIdentity[] | undefined;
  status: MLSStatuses.VALID | MLSStatuses.NOT_ACTIVATED | undefined;
  getDeviceIdentity: (deviceId: string) => WireIdentity | undefined;
};

type UseUserIdentityOptions = {
  readonly userId: QualifiedId;
  readonly groupId?: string;
  readonly updateAfterEnrollment?: boolean;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};

export function useUserIdentity(options: UseUserIdentityOptions): UserIdentityState {
  const {userId, groupId, updateAfterEnrollment, fireAndForgetInvoker} = options;
  const core = isNonEmptyString(groupId) ? container.resolve(Core) : undefined;
  const [deviceIdentities, setDeviceIdentities] = useState<WireIdentity[] | undefined>();
  const getDeviceIdentity = (deviceId: string): WireIdentity | undefined => {
    return deviceIdentities?.find(identity => {
      return identity.deviceId === deviceId;
    });
  };

  const refreshDeviceIdentities = useCallback(async () => {
    if (!isNonEmptyString(groupId)) {
      return;
    }

    if (isUndefined(core)) {
      return;
    }

    if (!isTruthy(core.isMLSActiveForClient())) {
      return;
    }

    const qualifiedId: QualifiedId = {id: userId.id, domain: userId.domain};
    const userIdentities = await getUsersIdentities(groupId, [qualifiedId]);
    setDeviceIdentities(userIdentities?.get(stringifyQualifiedId(qualifiedId)) ?? undefined);
    /**
     * Dont check the userId directly, as it is a object that changes on every render, will cause infinite loop
     */
  }, [core, groupId, userId.id, userId.domain]);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(refreshDeviceIdentities);
  }, [fireAndForgetInvoker, refreshDeviceIdentities]);

  useEffect(() => {
    if (updateAfterEnrollment !== true) {
      return noop;
    }

    function refreshAfterEnrollment(): void {
      fireAndForgetInvoker.fireAndForget(refreshDeviceIdentities);
    }

    const enrollmentHandler = E2EIHandler.getInstance();
    enrollmentHandler.on('deviceStatusUpdated', refreshAfterEnrollment);

    return () => {
      enrollmentHandler.off('deviceStatusUpdated', refreshAfterEnrollment);
    };
  }, [fireAndForgetInvoker, refreshDeviceIdentities, updateAfterEnrollment]);

  let status: MLSStatuses | undefined;
  if (isUndefined(deviceIdentities)) {
    status = undefined;
  } else if (
    deviceIdentities.length > 0 &&
    deviceIdentities.every(identity => {
      return identity.status === MLSStatuses.VALID;
    })
  ) {
    status = MLSStatuses.VALID;
  } else {
    status = MLSStatuses.NOT_ACTIVATED;
  }

  return {
    deviceIdentities,
    status,
    getDeviceIdentity,
  };
}
