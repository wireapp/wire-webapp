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

import {fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';
import {toBeDisabled, toBeEnabled, toBeVisible} from '@testing-library/jest-dom/matchers';
import type {ReactNode} from 'react';
import {fn, spyOn, type Mock} from '@vitest/spy';

import type {GiphyRepository} from '../../repositories/extension/giphyRepository';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {translateForTest} from '../../util/test/translateForTest';
import {
  createExecutingFireAndForgetInvokerForTest,
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import {Giphy, GiphyState} from '.';

expect.extend({toBeDisabled, toBeEnabled, toBeVisible} as unknown as Parameters<typeof expect.extend>[0]);

const inputValue = 'Yammy yammy';
type GetDefaultPropsResult = {giphyRepository: GiphyRepository; inputValue: string; onClose: Mock};
const getDefaultProps = (): GetDefaultPropsResult => {
  return {
    giphyRepository: {getGifs: fn().mockResolvedValue([]), resetOffset: fn()} as unknown as GiphyRepository,
    inputValue,
    onClose: fn(),
  };
};

function renderGiphy(component: ReactNode): RenderResult {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      translate: translateForTest,
    }),
  );

  return render(<StyledApp themeId={THEME_ID.DEFAULT}>{rootProviderWrapper({children: component})}</StyledApp>);
}

describe('Giphy', () => {
  it('rendered modal', async () => {
    const {getByText, findByRole} = renderGiphy(<Giphy {...getDefaultProps()} defaultGiphyState={GiphyState.RESULT} />);
    await findByRole('button', {name: 'accessibility.giphyModal.close'});
    expect(getByText(inputValue)).not.toBeNull();
  });

  it('closes giphy modal', async () => {
    const requestAnimationFrameSpy = spyOn(window, 'requestAnimationFrame').mockImplementation(
      animationFrameCallback => {
        animationFrameCallback(0);

        return 0;
      },
    );

    try {
      const properties = getDefaultProps();
      const {findByRole, unmount} = renderGiphy(<Giphy {...properties} />);
      const closeButton = await findByRole('button', {name: 'accessibility.giphyModal.close'});

      fireEvent.click(closeButton);

      await waitFor(() => {
        expect(properties.onClose).toHaveBeenCalledTimes(1);
      });
      expect(properties.giphyRepository.resetOffset).toHaveBeenCalledTimes(1);
      unmount();
    } finally {
      requestAnimationFrameSpy.mockRestore();
    }
  });

  it('shows a message and disables GIF actions when a search returns no results', async () => {
    const props = {...getDefaultProps(), inputValue: 'int aa'};
    const {findByText, getByRole} = renderGiphy(<Giphy {...props} />);

    expect(await findByText('extensionsGiphyNoGifs')).toBeVisible();
    expect(props.giphyRepository.getGifs).toHaveBeenCalledWith('int aa');
    expect(getByRole('button', {name: 'accessibility.giphyModal.tryAnother'})).toBeDisabled();
    expect(getByRole('button', {name: 'accessibility.giphyModal.sendGif'})).toBeDisabled();
    expect(getByRole('button', {name: 'accessibility.giphyModal.close'})).toBeEnabled();
  });

  it('shows a message in the error state', async () => {
    const {getByText, findByRole} = renderGiphy(<Giphy {...getDefaultProps()} defaultGiphyState={GiphyState.ERROR} />);

    await findByRole('button', {name: 'accessibility.giphyModal.close'});
    expect(getByText('extensionsGiphyNoGifs')).not.toBeNull();
  });
});
