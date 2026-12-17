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

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/reactTestSetup';

import {beforeEach, describe, expect, it, vi} from 'vitest';
import nodeAssert from 'node:assert';
import {ReactElement} from 'react';

import {render} from '@testing-library/react';

import {usePrimaryModalState} from '../../../components/modals/primaryModal/primaryModalState';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import type {DeterministicClock} from '@enormora/clock/deterministic-clock';
import {MainViewModel} from '../../../viewModel/mainViewModel';
import {translate} from '../../../util/localizerUtil/translate';
import {TIME_IN_MILLIS} from '../../../util/timeUtil';

import {RootProvider} from '../../rootProvider';
import {createRootContextValueForTest} from '../../testSupport/rootContextTestSupport';
import {ForceReloadModal} from './forceReloadModal';
import {translateForTest} from '../../../util/test/translateForTest';

interface ForceReloadModalTestContextValue {
  readonly doesApplicationNeedForceReload: boolean;
  readonly reloadApplication: () => void;
  readonly clock?: DeterministicClock;
}

function isFeatureToggleDisabledForTest(): boolean {
  return false;
}

function createMainViewModelForTest(): MainViewModel {
  return {} as MainViewModel;
}

function resetPrimaryModalState(): void {
  usePrimaryModalState.setState({
    currentModalContent: {
      checkboxLabel: '',
      closeFn: () => {
        return undefined;
      },
      currentType: '',
      inputPlaceholder: '',
      message: '',
      modalUie: '',
      onBgClick: () => {
        return undefined;
      },
      primaryAction: null,
      secondaryAction: null,
      titleText: '',
    },
    currentModalId: null,
    errorMessage: null,
    queue: [],
  });
}

function createForceReloadModalTestElement(contextValue: ForceReloadModalTestContextValue): ReactElement {
  const {
    doesApplicationNeedForceReload,
    reloadApplication,
    clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(1_111) * 1_000n}),
  } = contextValue;

  return (
    <RootProvider
      value={createRootContextValueForTest({
        translate: translateForTest,
        doesApplicationNeedForceReload,
        isFeatureToggleEnabled: isFeatureToggleDisabledForTest,
        mainViewModel: createMainViewModelForTest(),
        clock,
      })}
    >
      <ForceReloadModal reloadApplication={reloadApplication} />
    </RootProvider>
  );
}

const forceReloadDelayInMilliseconds = TIME_IN_MILLIS.SECOND * 60;

describe('ForceReloadModal', () => {
  beforeEach(() => {
    resetPrimaryModalState();
  });

  it('does not open the modal while force reload is not required', () => {
    render(createForceReloadModalTestElement({doesApplicationNeedForceReload: false, reloadApplication: vi.fn()}));

    expect(usePrimaryModalState.getState().currentModalId).toBeNull();
    expect(usePrimaryModalState.getState().queue).toHaveLength(0);
  });

  it('opens the modal when force reload becomes required', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const reloadApplication = vi.fn();
    const {rerender} = render(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: false,
        reloadApplication,
        clock,
      }),
    );

    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );

    expect(usePrimaryModalState.getState().currentModalId).not.toBeNull();
    expect(usePrimaryModalState.getState().queue).toHaveLength(0);
  });

  it('does not open the modal repeatedly while force reload remains required', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const reloadApplication = vi.fn();
    const {rerender} = render(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );

    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );
    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );

    expect(usePrimaryModalState.getState().queue).toHaveLength(0);
  });

  it('opens the modal again after force reload status returns to false and then true', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const reloadApplication = vi.fn();
    const {rerender} = render(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: false,
        reloadApplication,
        clock,
      }),
    );

    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );
    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: false,
        reloadApplication,
        clock,
      }),
    );
    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );

    expect(usePrimaryModalState.getState().currentModalId).not.toBeNull();
    expect(usePrimaryModalState.getState().queue).toHaveLength(1);
  });

  it('configures a hard-blocking modal and wires the reload action', () => {
    const reloadApplication = vi.fn();

    render(createForceReloadModalTestElement({doesApplicationNeedForceReload: true, reloadApplication}));

    const {currentModalContent, currentModalId} = usePrimaryModalState.getState();
    const currentModalIdentifierBeforeBackgroundClick = currentModalId;

    expect(currentModalContent.hideCloseBtn).toBe(true);
    expect(currentModalContent.translatedMessage).toMatchObject({
      kind: 'translation',
      translationKey: 'forceReloadModalMessage',
    });
    expect(currentModalContent.primaryAction?.text).toBe(translate('forceReloadModalAction'));
    expect(currentModalContent.titleText).toBe(translate('forceReloadModalTitle'));

    currentModalContent.onBgClick();
    expect(usePrimaryModalState.getState().currentModalId).toBe(currentModalIdentifierBeforeBackgroundClick);

    nodeAssert(currentModalContent.primaryAction?.action);
    currentModalContent.primaryAction.action();

    expect(reloadApplication).toHaveBeenCalledTimes(1);
  });

  it('reloads automatically after 60 seconds when no user action is performed', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const reloadApplication = vi.fn();

    render(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );

    clock.advanceByMilliseconds(forceReloadDelayInMilliseconds - 1);
    expect(reloadApplication).not.toHaveBeenCalled();

    clock.advanceByMilliseconds(1);
    expect(reloadApplication).toHaveBeenCalledTimes(1);

    clock.advanceByMilliseconds(forceReloadDelayInMilliseconds);
    expect(reloadApplication).toHaveBeenCalledTimes(1);
  });

  it('cancels automatic reload if force reload requirement is removed before timeout', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const reloadApplication = vi.fn();
    const {rerender} = render(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: false,
        reloadApplication,
        clock,
      }),
    );

    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );
    rerender(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: false,
        reloadApplication,
        clock,
      }),
    );

    clock.advanceByMilliseconds(forceReloadDelayInMilliseconds);

    expect(reloadApplication).not.toHaveBeenCalled();
  });

  it('does not trigger reload twice if the user clicks reload before timeout', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const reloadApplication = vi.fn();

    render(
      createForceReloadModalTestElement({
        doesApplicationNeedForceReload: true,
        reloadApplication,
        clock,
      }),
    );

    const {currentModalContent} = usePrimaryModalState.getState();

    nodeAssert(currentModalContent.primaryAction?.action);
    currentModalContent.primaryAction.action();
    clock.advanceByMilliseconds(forceReloadDelayInMilliseconds);

    expect(reloadApplication).toHaveBeenCalledTimes(1);
  });
});
