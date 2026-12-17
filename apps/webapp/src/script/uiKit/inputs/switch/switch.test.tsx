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

import '../../../../../test/vitest/reactTestSetup';

import type {ComponentProps} from 'react';

import {render} from '@testing-library/react';
import {noop} from 'noop-esm';

import {getCssDeclarationForTest} from '../../../util/test/getCssDeclarationForTest';

import {Switch} from './switch';

import {THEME_ID, type Theme, themes} from '../../identity/theme/theme';
import {StyledApp} from '../../layout/styledApp/styledApp';
import {describe, expect, it} from 'vitest';

type SwitchTestProps = ComponentProps<typeof Switch>;

const renderSwitch = (props: SwitchTestProps, themeId = THEME_ID.LIGHT): ReturnType<typeof render> => {
  return render(
    <StyledApp themeId={themeId}>
      <Switch {...props} />
    </StyledApp>,
  );
};

const renderSwitchWithTheme = (props: SwitchTestProps, theme: Theme): ReturnType<typeof render> => {
  return render(
    <StyledApp theme={theme}>
      <Switch {...props} />
    </StyledApp>,
  );
};

const getTrack = (container: HTMLElement): HTMLElement => {
  const track = container.querySelector('label span');
  if (!track) {
    throw new Error('Switch track not found.');
  }
  return track as HTMLElement;
};

function expectTrackBeforeBackgroundColor(track: HTMLElement, expectedColor: string): void {
  const colorSample = track.ownerDocument.createElement('span');
  colorSample.style.backgroundColor = expectedColor;
  const actualColor = getCssDeclarationForTest({element: track, property: 'background-color', pseudoElement: 'before'});

  expect(actualColor).toBe(colorSample.style.backgroundColor);
}

describe('"Switch"', () => {
  it('resolves light theme props', () => {
    const {container} = renderSwitch(
      {
        id: '1',
        checked: true,
        onToggle: noop,
        activatedColor: '#0a5fb3',
        deactivatedColor: '#c2c2c2',
      },
      THEME_ID.LIGHT,
    );

    const track = getTrack(container);
    expectTrackBeforeBackgroundColor(track, '#0a5fb3');
  });

  it('resolves dark theme props', () => {
    const {container} = renderSwitch(
      {
        id: '2',
        checked: false,
        onToggle: noop,
        deactivatedColorDark: '#111111',
      },
      THEME_ID.DARK,
    );

    const track = getTrack(container);
    expectTrackBeforeBackgroundColor(track, '#111111');
  });

  it('resolves dark theme disabled props', () => {
    const {container} = renderSwitch(
      {
        id: '3',
        checked: false,
        onToggle: noop,
        disabled: true,
        disabledColorDark: '#222222',
      },
      THEME_ID.DARK,
    );

    const track = getTrack(container);
    expectTrackBeforeBackgroundColor(track, '#222222');
  });

  it('falls back to base props in dark theme', () => {
    const {container} = renderSwitch(
      {
        id: '4',
        checked: true,
        onToggle: noop,
        activatedColor: '#123456',
      },
      THEME_ID.DARK,
    );

    const track = getTrack(container);
    expectTrackBeforeBackgroundColor(track, '#123456');
  });

  it('falls back to theme Switch colors when props are missing', () => {
    const theme: Theme = {
      ...themes[THEME_ID.LIGHT],
      Switch: {
        activatedColor: '#098765',
        deactivatedColor: '#456789',
        disabledColor: '#888888',
      },
    };

    const {container} = renderSwitchWithTheme(
      {
        id: '5',
        checked: false,
        onToggle: noop,
        disabled: true,
      },
      theme,
    );

    const track = getTrack(container);
    expectTrackBeforeBackgroundColor(track, '#888888');
  });

  it('falls back to theme defaults when no props are provided', () => {
    const {container} = renderSwitch(
      {
        id: '6',
        checked: true,
        onToggle: noop,
      },
      THEME_ID.LIGHT,
    );

    const track = getTrack(container);
    expectTrackBeforeBackgroundColor(track, themes[THEME_ID.LIGHT].Switch.activatedColor);
  });
});
