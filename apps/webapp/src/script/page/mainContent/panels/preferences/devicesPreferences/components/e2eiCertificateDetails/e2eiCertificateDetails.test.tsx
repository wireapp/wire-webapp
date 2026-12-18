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
import '../../../../../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../../../../test/vitest/reactActTestSetup';

import {act, render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE, MLSConversation} from '../../../../../../../apiClient/conversation/conversation';
import {CredentialType} from '@wireapp/core-crypto';
import {container} from 'tsyringe';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {task} from 'true-myth';

import {User} from '../../../../../../../repositories/entity/user/user';
import {UserState} from '../../../../../../../repositories/user/userState';
import {ThemeProvider} from '../../../../../../../uiKit/identity/theme/theme';

import {E2EIHandler} from '../../../../../../../e2eIdentity/e2eIdentityEnrollment';
import {MLSStatuses} from '../../../../../../../e2eIdentity/mlsStatus';
import type {WireIdentity} from '../../../../../../../e2eIdentity/e2eIdentityVerification';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../../../../../testSupport/rootContextTestSupport';
import {Core} from '../../../../../../../service/coreSingleton';
import {createCoreTestFixture} from '../../../../../../../util/test/createCoreTestFixture';
import {generateAPIConversation} from '../../../../../../../../../test/helper/conversationGenerator';

import {E2EICertificateDetails} from './e2eiCertificateDetails';
import {translateForTest} from '../../../../../../../util/test/translateForTest';

const generateIdentity = (status: MLSStatuses, credentialType = CredentialType.X509): WireIdentity => {
  return {
    status,
    x509Identity: {
      certificate: 'certificate',
      displayName: '',
      domain: '',
      handle: '',
      notAfter: new Date(0),
      notBefore: new Date(0),
      serialNumber: '',
    },
    credentialType,
    deviceId: '',
    clientId: '',
    thumbprint: '',
    qualifiedUserId: {
      domain: '',
      id: '',
    },
  };
};

describe('E2EICertificateDetails', () => {
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const rootContextValue = createRootContextValueForTest({translate: translateForTest, fireAndForgetInvoker});
  const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

  beforeEach(async () => {
    const core = createCoreTestFixture({
      backendFeatures: {domain: 'domain'},
      service: {
        conversation: {getMLSSelfConversation: vi.fn()},
        e2eIdentity: {
          initialize: vi.fn(),
          isEnrollmentInProgress: vi.fn(),
          isFreshMLSSelfClient: vi.fn().mockReturnValue(task.resolve(false)),
          getAllGroupUsersIdentities: vi.fn().mockResolvedValue(new Map()),
        },
      },
    });
    container.registerInstance(Core, core);
    E2EIHandler.resetInstance();
    vi.spyOn(requireValueForTest(core.service?.conversation), 'getMLSSelfConversation').mockResolvedValue(
      generateAPIConversation({
        id: {id: 'id', domain: 'domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        overwites: {group_id: 'groupId'},
      }) as MLSConversation,
    );

    const selfUser = new User('id', 'domain', translateForTest);
    container.resolve(UserState).self(selfUser);

    const handler = E2EIHandler.getInstance();
    await handler.initialize({
      discoveryUrl: '',
      gracePeriodInSeconds: 100,
      clock: createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
      fireAndForgetInvoker,
    });
  });

  afterEach(() => {
    E2EIHandler.resetInstance();
    container.clearInstances();
  });

  describe('idicates the state of the e2ei identity', () => {
    it('is e2ei identity not downloaded', async () => {
      const {getByTestId} = render(
        <ThemeProvider>{rootProviderWrapper({children: <E2EICertificateDetails />})}</ThemeProvider>,
      );

      const E2EIdentityStatus = getByTestId('e2ei-identity-status');
      expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.NOT_ACTIVATED);
    });

    it('is e2ei identity not downloaded for basic MLS device', async () => {
      const identity = generateIdentity(MLSStatuses.VALID, CredentialType.Basic);

      const {getByTestId} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <E2EICertificateDetails identity={identity} />})}
        </ThemeProvider>,
      );

      const E2EIdentityStatus = getByTestId('e2ei-identity-status');
      expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.NOT_ACTIVATED);
    });

    it('is e2ei identity expired', async () => {
      const identity = generateIdentity(MLSStatuses.EXPIRED);

      const {getByTestId} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <E2EICertificateDetails identity={identity} />})}
        </ThemeProvider>,
      );

      const E2EIdentityStatus = getByTestId('e2ei-identity-status');
      expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.EXPIRED);
    });

    it('is e2ei identity revoked', async () => {
      const identity = generateIdentity(MLSStatuses.REVOKED);

      const {getByTestId} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <E2EICertificateDetails identity={identity} />})}
        </ThemeProvider>,
      );

      const E2EIdentityStatus = getByTestId('e2ei-identity-status');
      expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.REVOKED);
    });

    it('is e2ei identity verified', async () => {
      const identity = generateIdentity(MLSStatuses.VALID);

      const {getByTestId} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <E2EICertificateDetails identity={identity} />})}
        </ThemeProvider>,
      );

      const E2EIdentityStatus = getByTestId('e2ei-identity-status');
      expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.VALID);
    });
  });

  describe('shows the update certificate button for the current device', () => {
    it.each([
      ['valid', MLSStatuses.VALID],
      ['expired', MLSStatuses.EXPIRED],
      ['revoked', MLSStatuses.REVOKED],
      ['expires soon', MLSStatuses.EXPIRES_SOON],
    ])('for %s certificate', async (_label, status) => {
      const identity = generateIdentity(status);

      const {getByText} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <E2EICertificateDetails identity={identity} isCurrentDevice />})}
        </ThemeProvider>,
      );

      await waitFor(() => {
        const updateCertificateButton = getByText('E2EI.updateCertificate');
        expect(updateCertificateButton).toBeDefined();
      });
    });

    it('does not show update certificate button when certificate is not activated', async () => {
      const {queryByText} = render(
        <ThemeProvider>{rootProviderWrapper({children: <E2EICertificateDetails isCurrentDevice />})}</ThemeProvider>,
      );

      expect(queryByText('E2EI.updateCertificate')).toBeNull();
    });

    it('shows get certificate button when certificate is not activated', async () => {
      const identity = generateIdentity(MLSStatuses.NOT_ACTIVATED);

      const {getByText} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <E2EICertificateDetails identity={identity} isCurrentDevice />})}
        </ThemeProvider>,
      );

      await act(async () => {
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      const getCertificateButton = getByText('E2EI.getCertificate');
      expect(getCertificateButton).toBeDefined();
    });
  });
});
