/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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
import {isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {noop} from 'noop-esm';

import {CredentialType} from '@wireapp/core-crypto';

import {E2EIHandler} from '../e2eIdentity/e2eIdentityEnrollment';
import type {WireIdentity} from '../e2eIdentity/e2eIdentityVerification';
import {MLSStatuses} from '../e2eIdentity/mlsStatus';
import {TIME_IN_MILLIS} from '../util/timeUtil';

const getCertificateStatus = (identity?: WireIdentity, isSelfWithinGracePeriod: boolean = false): MLSStatuses => {
  if (isUndefined(identity) || identity.credentialType === CredentialType.Basic) {
    return MLSStatuses.NOT_ACTIVATED;
  }

  const certificate = identity.x509Identity?.certificate;
  const hasCertificate = isNonEmptyString(certificate);

  if (!hasCertificate) {
    return MLSStatuses.NOT_ACTIVATED;
  }

  if (identity.status === MLSStatuses.VALID && isSelfWithinGracePeriod) {
    return MLSStatuses.EXPIRES_SOON;
  }

  return identity.status;
};

type UseCertificateStatusOptions = {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly identity?: WireIdentity;
  readonly isCurrentDevice?: boolean;
};

export const useCertificateStatus = (options: UseCertificateStatusOptions): [string | null, MLSStatuses] => {
  const {fireAndForgetInvoker, identity, isCurrentDevice = false} = options;
  const [certificateStatus, setCertificateStatus] = useState<[string | null, MLSStatuses]>([
    null,
    MLSStatuses.NOT_ACTIVATED,
  ]);

  const refreshCertificateStatus = useCallback(async () => {
    const identityCertificate = identity?.x509Identity?.certificate;
    const certificate = isNonEmptyString(identityCertificate) ? identityCertificate : null;

    const hasGracePeriodStarted = isCurrentDevice
      ? await E2EIHandler.getInstance().hasGracePeriodStartedForSelfClient()
      : false;
    const status = getCertificateStatus(identity, hasGracePeriodStarted);

    setCertificateStatus(prev => {
      if (prev[0] === certificate && prev[1] === status) {
        return prev;
      }

      return [certificate, status];
    });
  }, [identity, isCurrentDevice]);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await refreshCertificateStatus();
    });

    // Refresh the certificate status every second if the device is the current device
    if (isCurrentDevice) {
      const tid = setInterval(() => {
        fireAndForgetInvoker.fireAndForget(async () => {
          await refreshCertificateStatus();
        });
      }, TIME_IN_MILLIS.SECOND);

      return () => {
        clearTimeout(tid);
      };
    }

    return noop;
  }, [fireAndForgetInvoker, refreshCertificateStatus, isCurrentDevice]);

  return certificateStatus;
};
