/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {describe, expect, it, vi} from 'vitest';
import {
  FEATURE_KEY,
  FEATURE_STATUS,
  CONVERSATION_PROTOCOL,
  type FeatureList,
} from '../../apiClient/team/feature/featureList.types';
import {getE2EIConfig} from '../../e2eIdentity/e2eIdentityConfig';
import {Runtime} from '../../commons/util/runtime';

import {getClientMLSConfig} from './clientMlsConfig';

describe('getClientMLSConfig', () => {
  it('returns undefined when MLS configuration is missing', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    expect(getClientMLSConfig({} as FeatureList, clock)).toBeUndefined();
  });

  it.each(['', 'https://identity.example.com'])('preserves enrollment selection for discovery URL %p', discoveryUrl => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const teamFeatures = {
      [FEATURE_KEY.MLS]: {
        status: FEATURE_STATUS.ENABLED,
        config: {
          defaultProtocol: CONVERSATION_PROTOCOL.MLS,
          defaultCipherSuite: 1,
          allowedCipherSuites: [1],
        },
      },
      [FEATURE_KEY.MLSE2EID]: {
        status: FEATURE_STATUS.ENABLED,
        config: {verificationExpiration: 0, acmeDiscoveryUrl: discoveryUrl},
      },
    } as FeatureList;
    const actualConfiguration = getClientMLSConfig(teamFeatures, clock);

    expect(actualConfiguration).toMatchObject({
      defaultCiphersuite: 1,
      ciphersuites: [1],
      skipInitIdentity: discoveryUrl.length > 0,
    });
  });

  it('does not select E2EI when MLS is disabled', () => {
    const teamFeatures = createEnabledTeamFeatures();
    teamFeatures[FEATURE_KEY.MLS] = {
      status: FEATURE_STATUS.DISABLED,
      config: {
        defaultProtocol: CONVERSATION_PROTOCOL.MLS,
        defaultCipherSuite: 1,
        allowedCipherSuites: [1],
        protocolToggleUsers: [],
        supportedProtocols: [CONVERSATION_PROTOCOL.MLS],
      },
    };

    expect(getE2EIConfig(teamFeatures)).toBeUndefined();
  });

  it('does not select E2EI when E2EI is disabled', () => {
    const teamFeatures = createEnabledTeamFeatures();
    teamFeatures[FEATURE_KEY.MLSE2EID] = {
      status: FEATURE_STATUS.DISABLED,
      config: {verificationExpiration: 0, acmeDiscoveryUrl: 'https://identity.example.com'},
    };

    expect(getE2EIConfig(teamFeatures)).toBeUndefined();
  });

  it('evaluates MLS capability when selecting E2EI configuration', () => {
    const teamFeatures = createEnabledTeamFeatures();
    const systemCryptoDescriptor = Object.getOwnPropertyDescriptor(window, 'systemCrypto');
    Object.defineProperty(window, 'systemCrypto', {configurable: true, value: undefined});
    const desktopAppCapability = vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);

    try {
      expect(getE2EIConfig(teamFeatures)).toBeUndefined();

      desktopAppCapability.mockReturnValue(false);

      expect(getE2EIConfig(teamFeatures)).toEqual(teamFeatures[FEATURE_KEY.MLSE2EID]);
    } finally {
      desktopAppCapability.mockRestore();

      if (systemCryptoDescriptor === undefined) {
        Reflect.deleteProperty(window, 'systemCrypto');
      } else {
        Object.defineProperty(window, 'systemCrypto', systemCryptoDescriptor);
      }
    }
  });

  it('does not select E2EI without an MLS default protocol', () => {
    const teamFeatures = createEnabledTeamFeatures();
    teamFeatures[FEATURE_KEY.MLS] = {
      status: FEATURE_STATUS.ENABLED,
      config: {
        defaultCipherSuite: 1,
        allowedCipherSuites: [1],
      },
    } as FeatureList[FEATURE_KEY.MLS];

    expect(getE2EIConfig(teamFeatures)).toBeUndefined();
  });

  it('does not select E2EI without a verification expiration', () => {
    const teamFeatures = createEnabledTeamFeatures();
    teamFeatures[FEATURE_KEY.MLSE2EID] = {
      status: FEATURE_STATUS.ENABLED,
      config: {acmeDiscoveryUrl: 'https://identity.example.com'},
    } as FeatureList[FEATURE_KEY.MLSE2EID];

    expect(getE2EIConfig(teamFeatures)).toBeUndefined();
  });

  it('does not select E2EI without an ACME discovery URL', () => {
    const teamFeatures = createEnabledTeamFeatures();
    teamFeatures[FEATURE_KEY.MLSE2EID] = {
      status: FEATURE_STATUS.ENABLED,
      config: {verificationExpiration: 0, acmeDiscoveryUrl: ''},
    };

    expect(getE2EIConfig(teamFeatures)).toBeUndefined();
  });
});

function createEnabledTeamFeatures(): FeatureList {
  return {
    [FEATURE_KEY.MLS]: {
      status: FEATURE_STATUS.ENABLED,
      config: {
        defaultProtocol: CONVERSATION_PROTOCOL.MLS,
        defaultCipherSuite: 1,
        allowedCipherSuites: [1],
      },
    },
    [FEATURE_KEY.MLSE2EID]: {
      status: FEATURE_STATUS.ENABLED,
      config: {verificationExpiration: 0, acmeDiscoveryUrl: 'https://identity.example.com'},
    },
  } as FeatureList;
}
