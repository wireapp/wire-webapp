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

import {translate as translateForRootContext} from '../../../../util/localizerUtil/translate';

import '../../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';

import {render} from '@testing-library/react';

import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import {MLSStatuses} from '../../../../e2eIdentity/mlsStatus';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';

import {VerificationBadges} from './verificationBadges';
import {translateForTest} from '../../../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

describe('VerificationBadges', () => {
  it('is mls verified', async () => {
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <VerificationBadges context="conversation" MLSStatus={MLSStatuses.VALID} />,
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );

    const E2EIdentityStatus = getByTestId('mls-conversation-status');
    expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.VALID);
  });

  it('is proteus verified', async () => {
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <VerificationBadges context="conversation" isProteusVerified />,
        })}
      </ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );

    const E2EIdentityStatus = getByTestId('proteus-verified');
    expect(E2EIdentityStatus).not.toBeNull();
  });

  it('is not downloaded', async () => {
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <VerificationBadges context="conversation" MLSStatus={MLSStatuses.NOT_ACTIVATED} />,
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );

    const E2EIdentityStatus = getByTestId('mls-conversation-status');
    expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.NOT_ACTIVATED);
  });

  it('is expired', async () => {
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <VerificationBadges context="conversation" MLSStatus={MLSStatuses.EXPIRED} />,
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );

    const E2EIdentityStatus = getByTestId('mls-conversation-status');
    expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.EXPIRED);
  });

  it('is revoked', async () => {
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <VerificationBadges context="conversation" MLSStatus={MLSStatuses.REVOKED} />,
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );

    const E2EIdentityStatus = getByTestId('mls-conversation-status');
    expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.REVOKED);
  });

  it('is expiring soon', async () => {
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <VerificationBadges context="conversation" MLSStatus={MLSStatuses.EXPIRES_SOON} />,
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );

    const E2EIdentityStatus = getByTestId('mls-conversation-status');
    expect(E2EIdentityStatus.getAttribute('data-uie-value')).toEqual(MLSStatuses.EXPIRES_SOON);
  });
});
