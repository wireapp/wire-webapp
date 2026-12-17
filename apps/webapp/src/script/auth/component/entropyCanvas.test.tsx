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

/** @vitest-environment jsdom */

import '../../../../test/vitest/reactTestSetup';

import {fireEvent, render, screen, act} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';

import {EntropyCanvas} from './entropyCanvas';

import type {EntropyData} from '../../util/entropy';

type ProgressSnapshot = {
  entropyFrameCount: number;
  percent: number;
  isPaused: boolean;
};

describe('EntropyCanvas', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 256, 256));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reacts to drawing', async () => {
    const progressSnapshots: ProgressSnapshot[] = [];
    const onProgress = vi.fn((entropyData: EntropyData, percent: number, isPaused: boolean): void => {
      progressSnapshots.push({entropyFrameCount: entropyData.length, percent, isPaused});
    });

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <EntropyCanvas onProgress={onProgress} sizeX={256} sizeY={256} minEntropyBits={3000} minFrames={300} />
      </StyledApp>,
    );
    const canvas = screen.getByRole('img');
    await act(async () => {
      fireEvent.mouseEnter(canvas);
      fireEvent.mouseMove(canvas, {clientX: 64, clientY: 64});
      fireEvent.mouseLeave(canvas);
    });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(progressSnapshots).toEqual([{entropyFrameCount: 1, percent: 0, isPaused: true}]);
  });

  it('starts drawing again after leaving canvas', async () => {
    const progressSnapshots: ProgressSnapshot[] = [];
    const onProgress = vi.fn((entropyData: EntropyData, percent: number, isPaused: boolean): void => {
      progressSnapshots.push({entropyFrameCount: entropyData.length, percent, isPaused});
    });

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <EntropyCanvas onProgress={onProgress} sizeX={256} sizeY={256} minEntropyBits={3000} minFrames={300} />
      </StyledApp>,
    );
    const canvas = screen.getByRole('img');
    await act(async () => {
      fireEvent.mouseEnter(canvas);
      fireEvent.mouseMove(canvas, {clientX: 64, clientY: 64});
      fireEvent.mouseLeave(canvas);
      fireEvent.mouseEnter(canvas);
      fireEvent.mouseMove(canvas, {clientX: 128, clientY: 128});
      fireEvent.mouseLeave(canvas);
    });
    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(progressSnapshots).toEqual([
      {entropyFrameCount: 1, percent: 0, isPaused: true},
      {entropyFrameCount: 2, percent: 0, isPaused: true},
    ]);
  });
});
