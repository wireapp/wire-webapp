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
import '@testing-library/jest-dom/vitest';

import '../../../../test/vitest/testIdAttributeTestSetup';
import '../../../../test/vitest/intersectionObserverTestSetup';

import {translate as translateForRootContext} from '../../util/localizerUtil/translate';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import '../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import React from 'react';

import {render, waitFor} from '@testing-library/react';

import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {translateForTest} from '../../util/test/translateForTest';

import {EmojiPicker} from './emojiPicker';

import {handleClickOutsideOfInputBar} from '../inputBar/util/clickHandlers';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

describe('EmojiPicker', () => {
  it('marks the dialog as ignored for input bar outside-click handling', async () => {
    const wrapperRef = React.createRef<HTMLDivElement>();
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <div ref={wrapperRef}>
              <EmojiPicker
                translate={translateForTest}
                posX={100}
                posY={100}
                onKeyPress={() => {
                  return undefined;
                }}
                resetActionMenuStates={() => {
                  return undefined;
                }}
                wrapperRef={wrapperRef}
                handleReactionClick={() => {
                  return undefined;
                }}
              />
            </div>
          ),
        })}
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('emoji-picker-dialog')).toBeDefined();
    });

    expect(getByTestId('emoji-picker-dialog')).toHaveAttribute('data-outside-click-ignore');
  });

  it('does not treat emoji picker clicks as outside input bar clicks', async () => {
    const wrapperRef = React.createRef<HTMLDivElement>();
    const handleOutsideClick = vi.fn();
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <div ref={wrapperRef}>
              <EmojiPicker
                translate={translateForTest}
                posX={100}
                posY={100}
                onKeyPress={() => {
                  return undefined;
                }}
                resetActionMenuStates={() => {
                  return undefined;
                }}
                wrapperRef={wrapperRef}
                handleReactionClick={() => {
                  return undefined;
                }}
              />
            </div>
          ),
        })}
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('emoji-picker-dialog')).toBeDefined();
    });

    handleClickOutsideOfInputBar({target: getByTestId('emoji-picker-dialog')} as unknown as Event, handleOutsideClick);

    expect(handleOutsideClick).not.toHaveBeenCalled();
  });
});
