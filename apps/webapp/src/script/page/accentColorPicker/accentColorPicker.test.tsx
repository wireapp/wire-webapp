/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';

import {act, render} from '@testing-library/react';
import ko from 'knockout';
import {noop} from 'noop-esm';

import {ACCENT_COLORS, BRIGHT_ORANGE} from '../../commons/util/accentColor';

import {User} from '../../repositories/entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';
import {createRootContextValueForTest, createRootProviderWrapperForTest} from '../testSupport/rootContextTestSupport';

import {AccentColorPicker, AccentColorPickerProps} from './accentColorPicker';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('AccentColorPicker', () => {
  it('shows expected accent colors', async () => {
    const props: AccentColorPickerProps = {
      doSetAccentColor: noop,
      user: {
        accent_id: ko.observable(BRIGHT_ORANGE.id),
      } as User,
    };
    const {container} = render(<AccentColorPicker {...props} />, {wrapper: rootProviderWrapper});

    expect(container.querySelectorAll('[data-uie-name="do-set-accent-color"]').length).toBe(ACCENT_COLORS.length);
  });

  it('selects users current accent color', async () => {
    const selectedAccentColorId = BRIGHT_ORANGE.id;
    const props = {
      doSetAccentColor: noop,
      user: {
        accent_id: ko.observable(selectedAccentColorId),
      } as User,
    };
    const {container} = render(<AccentColorPicker {...props} />, {wrapper: rootProviderWrapper});

    const input = container.querySelector<HTMLInputElement>(
      `[data-uie-name="do-set-accent-color"][data-uie-value="${selectedAccentColorId}"]`,
    );
    if (input === null) {
      throw new Error('Expected an accent color input');
    }

    expect(input.checked).toBe(true);
  });

  it('updates users accent color on click', async () => {
    const props = {
      doSetAccentColor: vi.fn(),
      user: {
        accent_id: ko.observable(0),
      } as User,
    };
    const {container} = render(<AccentColorPicker {...props} />, {wrapper: rootProviderWrapper});

    ACCENT_COLORS.forEach(accentColor => {
      act(() => {
        (
          container.querySelector(
            `[data-uie-name="do-set-accent-color"][data-uie-value="${accentColor.id}"]`,
          ) as HTMLInputElement
        ).click();
      });
      expect(props.doSetAccentColor).toHaveBeenCalledWith(accentColor.id);
    });
  });

  it('selects color on remote user accent color update', async () => {
    const props = {
      doSetAccentColor: vi.fn(),
      user: {
        accent_id: ko.observable(0),
      } as User,
    };
    const {container} = render(<AccentColorPicker {...props} />, {wrapper: rootProviderWrapper});

    ACCENT_COLORS.forEach(accentColor => {
      act(() => {
        props.user.accent_id(accentColor.id);
      });
      const input = container.querySelector<HTMLInputElement>(
        `[data-uie-name="do-set-accent-color"][data-uie-value="${accentColor.id}"]`,
      );
      if (input === null) {
        throw new Error('Expected an accent color input');
      }

      expect(input.checked).toBe(true);
    });
  });
});
