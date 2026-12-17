/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import {describe, expect, it, vi} from 'vitest';
import {act, render} from '@testing-library/react';
import {noop} from 'noop-esm';

import {SelectText} from './selectText';

describe('SelectText', () => {
  it('displays the given text', () => {
    const text = 'please copy this';

    const {getByText} = render(<SelectText text={text} />);

    expect(getByText(text)).not.toBeNull();
  });

  it('selects the whole text when clicked', () => {
    const text = 'please copy this';

    const {getByRole} = render(<SelectText text={text} />);

    const textField = getByRole('button');
    const selection = window.getSelection();

    if (selection === null) {
      throw new Error('The browser did not provide a text selection');
    }

    const removeAllRangesSpy = vi.spyOn(selection, 'removeAllRanges').mockImplementation(noop);
    const addRangeSpy = vi.spyOn(selection, 'addRange').mockImplementation(noop);

    try {
      act(() => {
        textField.click();
      });

      expect(removeAllRangesSpy).toHaveBeenCalled();
      expect(addRangeSpy).toHaveBeenCalled();
    } finally {
      addRangeSpy.mockRestore();
      removeAllRangesSpy.mockRestore();
    }
  });
});
