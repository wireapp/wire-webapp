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

/** @vitest-environment jsdom */

import '../../../../test/vitest/reactTestSetup';

import {act, fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';
import {toBeDisabled, toBeEnabled, toBeVisible} from '@testing-library/jest-dom/matchers';
import type {ReactNode} from 'react';
import {describe, expect, it, type Mock, vi} from 'vitest';

import type {GiphyRepository} from '../../repositories/extension/giphyRepository';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {translateForTest} from '../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import {Giphy, GiphyState} from './giphy';

expect.extend({toBeDisabled, toBeEnabled, toBeVisible} as unknown as Parameters<typeof expect.extend>[0]);

const inputValue = 'Yammy yammy';
type GetDefaultPropsResult = {giphyRepository: GiphyRepository; inputValue: string; onClose: Mock};
const getDefaultProps = (): GetDefaultPropsResult => {
  return {
    giphyRepository: {getGifs: vi.fn().mockResolvedValue([]), resetOffset: vi.fn()} as unknown as GiphyRepository,
    inputValue,
    onClose: vi.fn(),
  };
};

type RenderGiphyResult = RenderResult & {
  readonly fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
};

function renderGiphy(component: ReactNode): RenderGiphyResult {
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      fireAndForgetInvoker,
      translate: translateForTest,
    }),
  );

  return {
    ...render(<StyledApp themeId={THEME_ID.DEFAULT}>{rootProviderWrapper({children: component})}</StyledApp>),
    fireAndForgetInvoker,
  };
}

async function completeGiphyEffects(fireAndForgetInvoker: RenderGiphyResult['fireAndForgetInvoker']): Promise<void> {
  await act(async () => {
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
    await fireAndForgetInvoker.waitUntilAllSettled();
  });
}

describe('Giphy', () => {
  it('rendered modal', async () => {
    const {getByText, findByRole, unmount, fireAndForgetInvoker} = renderGiphy(
      <Giphy {...getDefaultProps()} defaultGiphyState={GiphyState.RESULT} />,
    );

    try {
      await completeGiphyEffects(fireAndForgetInvoker);
      await findByRole('button', {name: 'accessibility.giphyModal.close'});
      expect(getByText(inputValue)).not.toBeNull();
    } finally {
      await completeGiphyEffects(fireAndForgetInvoker);
      unmount();
    }
  });

  it('closes giphy modal', async () => {
    const properties = getDefaultProps();
    const {findByRole, unmount, fireAndForgetInvoker} = renderGiphy(<Giphy {...properties} />);
    let closeRequested = false;
    let closeCompleted = false;
    properties.onClose.mockImplementation(() => {
      closeCompleted = true;
    });

    try {
      await completeGiphyEffects(fireAndForgetInvoker);
      const closeButton = await findByRole('button', {name: 'accessibility.giphyModal.close'});

      fireEvent.click(closeButton);
      closeRequested = true;

      await waitFor(() => {
        expect(properties.onClose).toHaveBeenCalledTimes(1);
      });
      expect(properties.giphyRepository.resetOffset).toHaveBeenCalledTimes(1);
    } finally {
      try {
        if (closeRequested) {
          await waitFor(() => {
            expect(closeCompleted).toBe(true);
          });
        }
      } finally {
        try {
          await completeGiphyEffects(fireAndForgetInvoker);
        } finally {
          unmount();
        }
      }
    }
  });

  it('shows a message and disables GIF actions when a search returns no results', async () => {
    const props = {...getDefaultProps(), inputValue: 'int aa'};
    const {findByText, getByRole, unmount, fireAndForgetInvoker} = renderGiphy(<Giphy {...props} />);

    try {
      await completeGiphyEffects(fireAndForgetInvoker);
      expect(await findByText('extensionsGiphyNoGifs')).toBeVisible();
      expect(props.giphyRepository.getGifs).toHaveBeenCalledWith('int aa');
      expect(getByRole('button', {name: 'accessibility.giphyModal.tryAnother'})).toBeDisabled();
      expect(getByRole('button', {name: 'accessibility.giphyModal.sendGif'})).toBeDisabled();
      expect(getByRole('button', {name: 'accessibility.giphyModal.close'})).toBeEnabled();
    } finally {
      await completeGiphyEffects(fireAndForgetInvoker);
      unmount();
    }
  });

  it('shows a message in the error state', async () => {
    const {getByText, findByRole, unmount, fireAndForgetInvoker} = renderGiphy(
      <Giphy {...getDefaultProps()} defaultGiphyState={GiphyState.ERROR} />,
    );

    try {
      await completeGiphyEffects(fireAndForgetInvoker);
      await findByRole('button', {name: 'accessibility.giphyModal.close'});
      expect(getByText('extensionsGiphyNoGifs')).not.toBeNull();
    } finally {
      await completeGiphyEffects(fireAndForgetInvoker);
      unmount();
    }
  });
});
