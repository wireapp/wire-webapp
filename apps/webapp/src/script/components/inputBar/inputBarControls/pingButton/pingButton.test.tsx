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

import '../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {act, fireEvent, render} from '@testing-library/react';

import {pendingOfflineMessagesFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../../../util/localizerUtil/translate';
import {useWarningsState} from '../../../../viewModel/warningsContainer/warningsState';
import {TYPE} from '../../../../viewModel/warningsContainer/warningsTypes';
import en from '../../../../../i18n/en-US.json';

import {PingButton} from './pingButton';

const createWrapper = (isOutboxEnabled: boolean): ReturnType<typeof createRootProviderWrapperForTest> => {
  return createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate,
      isFeatureToggleEnabled: featureName => {
        return isOutboxEnabled && featureName === pendingOfflineMessagesFeatureToggleName;
      },
    }),
  );
};

describe('PingButton', () => {
  beforeEach(() => {
    setStrings({en});
    useWarningsState.setState({name: '', warnings: []});
  });

  afterEach(() => {
    act(() => {
      useWarningsState.setState({name: '', warnings: []});
    });
  });

  it('is enabled online and sends the ping on click', () => {
    const onClick = vi.fn();
    const {getByRole} = render(<PingButton isDisabled={false} onClick={onClick} />, {wrapper: createWrapper(true)});

    const button = getByRole('button', {name: 'Ping'});
    fireEvent.click(button);

    expect(button).not.toHaveAttribute('aria-disabled');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('queues the ping on click while offline with the outbox on', () => {
    act(() => {
      useWarningsState.setState({warnings: [TYPE.NO_INTERNET]});
    });
    const onClick = vi.fn();
    const {getByRole} = render(<PingButton isDisabled={false} onClick={onClick} />, {wrapper: createWrapper(true)});

    const button = getByRole('button', {name: 'Ping'});
    fireEvent.click(button);

    expect(button).not.toHaveAttribute('aria-disabled');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not change offline when the outbox is off', () => {
    act(() => {
      useWarningsState.setState({warnings: [TYPE.NO_INTERNET]});
    });
    const onClick = vi.fn();
    const {getByRole} = render(<PingButton isDisabled={false} onClick={onClick} />, {wrapper: createWrapper(false)});

    const button = getByRole('button', {name: 'Ping'});
    fireEvent.click(button);

    expect(button).not.toHaveAttribute('aria-disabled');
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
