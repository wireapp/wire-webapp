/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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
import '@testing-library/jest-dom/vitest';

import {setStrings, translate as translateForRootContext} from '../../util/localizerUtil/translate';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import '../../../../test/runnerFixtures/entropyContainer.mocks';

import {fireEvent, render, screen} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {EntropyContainer} from './entropyContainer';

import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import en from '../../../i18n/en-US.json';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);
describe('EntropyContainer', () => {
  const mockonSetEntropy = vi.fn<() => void>();

  beforeEach(() => {
    mockonSetEntropy.mockClear();
    setStrings({en});
  });

  it('renders elements', () => {
    const {getByText, queryByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <IntlProvider locale="en" messages={en}>
              <EntropyContainer onSetEntropy={mockonSetEntropy} />
            </IntlProvider>
          ),
        })}
      </ThemeProvider>,
    );
    expect(getByText(/Increase your account’s security/i)).toBeTruthy();
    expect(getByText(/move your mouse/i)).toBeTruthy();
    expect(queryByText(/success/i)).toBeNull();
  });

  it('exposes accessible labels for entropy input and progress bar', () => {
    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <IntlProvider locale="en" messages={en}>
              <EntropyContainer onSetEntropy={mockonSetEntropy} />
            </IntlProvider>
          ),
        })}
      </ThemeProvider>,
    );

    expect(
      screen.getByRole('button', {
        name: /move your mouse or finger on your trackpad as randomly as possible until the process is complete\./i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByRole('progressbar', {name: /entropy collection progress/i})).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
  });

  it('announces progress milestones when entropy collection advances', () => {
    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <IntlProvider locale="en" messages={en}>
              <EntropyContainer onSetEntropy={mockonSetEntropy} />
            </IntlProvider>
          ),
        })}
      </ThemeProvider>,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /move your mouse or finger on your trackpad as randomly as possible until the process is complete\./i,
      }),
    );

    expect(screen.getByRole('progressbar', {name: /entropy collection progress/i})).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
    expect(screen.getByText('Entropy collection progress 25%.')).toBeInTheDocument();
  });
});
