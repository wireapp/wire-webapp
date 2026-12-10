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

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString, isUndefined} from '@sindresorhus/is';

import type {FeatureList} from '../../../../../apiClient/team/feature/featureList.types';
import {getE2EIConfig} from '../../../../../e2eIdentity/e2eIdentityConfig';
import {E2EIHandler} from '../../../../../e2eIdentity/e2eIdentityEnrollment';

type ConfigureE2EIOptions = {
  readonly teamFeatures: FeatureList;
  readonly clock: Clock;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};

export const configureE2EI = (options: ConfigureE2EIOptions): undefined | Promise<E2EIHandler> => {
  const {teamFeatures, clock, fireAndForgetInvoker} = options;
  // Either get the current E2EIdentity handler instance or create a new one
  const e2eiConfig = getE2EIConfig(teamFeatures);
  if (isUndefined(e2eiConfig)) {
    return undefined;
  }
  const discoveryUrl = e2eiConfig.config.acmeDiscoveryUrl;
  if (isUndefined(discoveryUrl)) {
    throw new Error('E2EI configuration is missing the ACME discovery URL');
  }
  return E2EIHandler.getInstance().initialize({
    discoveryUrl,
    gracePeriodInSeconds: e2eiConfig.config.verificationExpiration,
    // `useProxyOnMobile` only applies to mobile clients. In the browser the proxy is the only
    // reachable CRL endpoint, so it is always preferred when the deployment provides one.
    crlProxy: isNonEmptyString(e2eiConfig.config.crlProxy) ? e2eiConfig.config.crlProxy : undefined,
    clock,
    fireAndForgetInvoker,
  });
};
