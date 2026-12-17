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

import '../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../test/vitest/reactTestSetup';

import {act, fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {RootProvider} from '../../../../rootProvider';
import {createRootContextValueForTest} from '../../../../testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../../../uiKit/layout/styledApp/styledApp';
import {translateForTest} from '../../../../../util/test/translateForTest';

import type {MediaConstraintsHandler} from '../../../../../repositories/media/mediaConstraintsHandler';
import type {PropertiesRepository} from '../../../../../repositories/properties/propertiesRepository';

import {CallOptions} from './callOptions';

type RenderCallOptions = {
  readonly hasActiveCall?: boolean;
  readonly agcPreference?: boolean;
  readonly refreshAudioInput?: Mock<() => Promise<MediaStream>>;
};

function createPropertiesRepositoryForTest(): PropertiesRepository {
  return {
    properties: {
      settings: {
        call: {
          enable_press_space_to_unmute: false,
          enable_soundless_incoming_calls: false,
          enable_vbr_encoding: true,
        },
      },
    },
    savePreference: vi.fn(),
  } as unknown as PropertiesRepository;
}

type RenderCallOptionsResult = {
  constraintsHandler: MediaConstraintsHandler;
  refreshAudioInput: Mock<() => Promise<MediaStream>>;
};
function renderCallOptions(options: RenderCallOptions = {}): RenderCallOptionsResult {
  const {hasActiveCall = false, agcPreference = false} = options;
  const constraintsHandler = {
    getAgcPreference: vi.fn(() => {
      return agcPreference;
    }),
    setAgcPreference: vi.fn(),
  } as unknown as MediaConstraintsHandler;
  const propertiesRepository = createPropertiesRepositoryForTest();
  const refreshAudioInput =
    options.refreshAudioInput ??
    vi.fn(async (): Promise<MediaStream> => {
      return {} as MediaStream;
    });
  render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <RootProvider value={createRootContextValueForTest({translate: translateForTest})}>
        <CallOptions
          constraintsHandler={constraintsHandler}
          hasActiveCall={() => {
            return hasActiveCall;
          }}
          propertiesRepository={propertiesRepository}
          refreshAudioInput={refreshAudioInput}
        />
      </RootProvider>
    </StyledApp>,
  );

  return {constraintsHandler, refreshAudioInput};
}

function getAgcCheckbox(): HTMLInputElement {
  return screen.getByLabelText(translateForTest('preferencesOptionsEnableAgcCheckbox')) as HTMLInputElement;
}

describe('CallOptions', () => {
  it('shows AGC as enabled by default when the stored AGC preference is enabled', () => {
    renderCallOptions({
      agcPreference: true,
    });

    expect(getAgcCheckbox().checked).toBe(true);
  });

  it('stores the AGC preference when the AGC checkbox changes', () => {
    const {constraintsHandler} = renderCallOptions();

    fireEvent.click(getAgcCheckbox());

    expect(constraintsHandler.setAgcPreference).toHaveBeenCalledWith(true);
  });

  it('refreshes active audio input after AGC changes during an active call', async () => {
    const {refreshAudioInput} = renderCallOptions({
      hasActiveCall: true,
    });

    await act(async () => {
      fireEvent.click(getAgcCheckbox());
    });

    expect(refreshAudioInput).toHaveBeenCalledTimes(1);
  });

  it('does not refresh active audio input after AGC changes when there is no active call', () => {
    const {refreshAudioInput} = renderCallOptions({
      hasActiveCall: false,
    });

    fireEvent.click(getAgcCheckbox());

    expect(refreshAudioInput).not.toHaveBeenCalled();
  });

  it('handles audio input refresh failures after AGC changes', async () => {
    const refreshAudioInput = vi.fn(async (): Promise<MediaStream> => {
      throw new Error('refresh failed');
    });

    renderCallOptions({
      hasActiveCall: true,
      refreshAudioInput,
    });

    await act(async () => {
      fireEvent.click(getAgcCheckbox());
    });

    expect(refreshAudioInput).toHaveBeenCalledTimes(1);
  });
});
