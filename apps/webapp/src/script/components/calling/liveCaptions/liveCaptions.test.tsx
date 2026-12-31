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
import 'core-js/full/reflect';
import '../../../util/test/mock/wireEnvMock';
import '../../../../../test/vitest/testIdAttributeTestSetup';
import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {fireEvent, render} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {createStore} from 'zustand/vanilla';

import {LiveCaptionsBanner} from './liveCaptionsBanner';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import type {Call} from '../../../repositories/calling/call';
import type {
  LiveCaptionsController,
  LiveCaptionsState,
} from '../../../repositories/calling/liveCaptions/liveCaptionsController';
import {liveCaptionsLanguages} from '../../../repositories/calling/liveCaptions/liveCaptionsLanguage';
import {LiveCaptionsControl} from '../videoControls/videoControls';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import {translateForTest} from '../../../util/test/translateForTest';

const wrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
const call = {} as Call;

const createController = (state: Partial<LiveCaptionsState> = {}): LiveCaptionsController => {
  return {
    store: createStore<LiveCaptionsState>(() => {
      return {status: 'off', language: liveCaptionsLanguages[0], captions: [], ...state};
    }),
    toggle: vi.fn(),
    selectLanguage: vi.fn(),
    stopForCall: vi.fn(),
    attachView: vi.fn(() => {
      return vi.fn();
    }),
  };
};

describe('LiveCaptionsBanner', () => {
  it('is hidden while captions are off', () => {
    const {queryByTestId} = render(
      <LiveCaptionsBanner translate={translateForTest} liveCaptions={createController()} />,
      {wrapper},
    );
    expect(queryByTestId('live-captions-banner')).toBeNull();
  });

  it('shows the status until someone speaks', () => {
    const {getByRole} = render(
      <LiveCaptionsBanner translate={translateForTest} liveCaptions={createController({status: 'loading'})} />,
      {wrapper},
    );
    expect(getByRole('status')).toHaveTextContent('liveCaptionsLoading');
  });

  it('prefixes captions with the speaker when known', () => {
    const caption = {committedText: 'Hello', pendingText: 'there', updatedAt: 0};
    const liveCaptions = createController({
      status: 'active',
      captions: [
        {...caption, sessionId: '1', speakerName: 'Alice'},
        {...caption, sessionId: '2', speakerName: undefined},
      ],
    });
    const {getAllByTestId} = render(<LiveCaptionsBanner translate={translateForTest} liveCaptions={liveCaptions} />, {
      wrapper,
    });
    const [known, unknown] = getAllByTestId('live-caption');
    expect(known).toHaveTextContent('Alice:Hello there');
    expect(unknown).toHaveTextContent(/^Hello there$/);
  });
});

describe('LiveCaptionsControl', () => {
  it('toggles captions', () => {
    const liveCaptions = createController();
    const {getByRole} = render(
      <ThemeProvider>
        <LiveCaptionsControl call={call} liveCaptions={liveCaptions} />
      </ThemeProvider>,
      {wrapper},
    );
    const toggle = getByRole('switch', {name: 'liveCaptionsTitle'});
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(liveCaptions.toggle).toHaveBeenCalledWith(call);
  });

  it('selects the spoken language from the menu', () => {
    const liveCaptions = createController();
    const {getByRole, getByText} = render(
      <ThemeProvider>
        <LiveCaptionsControl call={call} liveCaptions={liveCaptions} />
      </ThemeProvider>,
      {wrapper},
    );
    fireEvent.click(getByRole('button', {name: 'liveCaptionsSelectLanguage'}));
    fireEvent.click(getByText('Deutsch'));
    expect(liveCaptions.selectLanguage).toHaveBeenCalledWith(call, liveCaptionsLanguages[2]);
    expect(getByRole('button', {name: 'liveCaptionsSelectLanguage'})).toHaveAttribute('aria-expanded', 'false');
  });
});
