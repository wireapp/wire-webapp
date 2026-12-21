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

import '../../../../../test/vitest/reactTestSetup';

import type {ReactElement} from 'react';

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {ThemeProvider} from '../../identity/theme/theme';

import {Tooltip, isTextTruncated} from './tooltip';

describe('isTextTruncated', () => {
  it('only considers text truncated when its rendered content exceeds the available width', () => {
    expect(isTextTruncated(10, 10)).toBe(false);
    expect(isTextTruncated(11, 10)).toBe(true);
  });

  it('handles zero-width content and available space', () => {
    expect(isTextTruncated(0, 0)).toBe(false);
    expect(isTextTruncated(1, 0)).toBe(true);
  });
});

describe('Tooltip', () => {
  it('updates visible legacy tooltip content when its body changes', () => {
    const result = render(renderTooltip('Previous tooltip content'));
    result.container.id = 'wire-app';

    fireEvent.mouseEnter(screen.getByRole('presentation'));
    expect(screen.getByRole('tooltip').textContent).toBe('Previous tooltip content');

    result.rerender(renderTooltip('Updated tooltip content'));

    expect(screen.getByRole('tooltip').textContent).toBe('Updated tooltip content');
  });

  it('remeasures changed name text when an explicit tooltip title stays the same', async () => {
    const result = render(renderNameTooltip('Long conversation name', false));
    result.container.id = 'wire-app';

    const nameLabel = screen.getByText('Long conversation name');
    Object.defineProperties(nameLabel, {
      scrollWidth: {
        configurable: true,
        get: () => {
          return nameLabel.textContent === 'Long conversation name' ? 120 : 32;
        },
      },
      clientWidth: {configurable: true, value: 48},
    });

    result.rerender(renderNameTooltip('Long conversation name', true));

    expect(screen.queryByRole('tooltip')).toBeNull();

    await waitFor(() => {
      expect(screen.getByRole('tooltip').textContent).toBe('Fixed tooltip title');
    });

    result.rerender(renderNameTooltip('Short name', true));

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).toBeNull();
    });
  });

  it('does not forward name tooltip configuration to its DOM wrapper', () => {
    render(renderNameTooltip('Long conversation name', false));

    expect(screen.getByRole('presentation').hasAttribute('truncatednametooltip')).toBe(false);
  });

  it('opens only truncated names after the delay and cancels opening when the pointer leaves', async () => {
    const result = render(renderNameTooltip('Long conversation name', false));
    result.container.id = 'wire-app';
    let isNameTruncated = false;
    const nameLabel = screen.getByText('Long conversation name');
    Object.defineProperties(nameLabel, {
      scrollWidth: {
        configurable: true,
        get: () => {
          return isNameTruncated ? 120 : 32;
        },
      },
      clientWidth: {configurable: true, value: 48},
    });
    const wrapper = screen.getByRole('presentation');
    vi.useFakeTimers();

    try {
      fireEvent.mouseEnter(wrapper);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.queryByRole('tooltip')).toBeNull();

      fireEvent.mouseLeave(wrapper);
      isNameTruncated = true;
      fireEvent.mouseEnter(wrapper);
      expect(screen.queryByRole('tooltip')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(screen.queryByRole('tooltip')).toBeNull();
      fireEvent.mouseLeave(wrapper);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.queryByRole('tooltip')).toBeNull();

      fireEvent.mouseEnter(wrapper);
      expect(screen.queryByRole('tooltip')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(499);
      });
      expect(screen.queryByRole('tooltip')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(screen.queryByRole('tooltip')).not.toBeNull();
    } finally {
      result.unmount();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('clears the previous horizontal positioning when a visible tooltip changes its anchor', async () => {
    const result = render(renderNameTooltip('Long conversation name', false));
    result.container.id = 'wire-app';
    const nameLabel = screen.getByText('Long conversation name');
    Object.defineProperties(nameLabel, {
      scrollWidth: {configurable: true, value: 120},
      clientWidth: {configurable: true, value: 48},
    });

    fireEvent.mouseEnter(screen.getByRole('presentation'), {clientX: 1010, clientY: 80});

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeNull();
    });

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.style.right).toBe('8px');
    Object.defineProperty(tooltip, 'getBoundingClientRect', {
      configurable: true,
      value: () => {
        const hasStaleHorizontalOffset = tooltip.style.left !== '' || tooltip.style.right !== '';
        return new DOMRect(0, 0, hasStaleHorizontalOffset ? 600 : 300, 40);
      },
    });
    Object.defineProperty(tooltip, 'scrollWidth', {configurable: true, value: 300});
    Object.defineProperty(screen.getByRole('presentation'), 'getBoundingClientRect', {
      configurable: true,
      value: () => {
        return new DOMRect(760, 80, 48, 20);
      },
    });

    result.rerender(renderNameTooltip('Long conversation name', true));

    const repositionedTooltip = screen.getByRole('tooltip');
    expect(repositionedTooltip.style.left).toBe('634px');
    expect(repositionedTooltip.style.right).toBe('');

    const arrow = repositionedTooltip.querySelector<HTMLDivElement>('.tooltip-arrow');
    expect(arrow?.style.left).toBe('50%');
    expect(arrow?.style.right).toBe('');
    expect(arrow?.style.transform).toBe('translateX(-50%)');
  });
});

function renderTooltip(body: string): ReactElement {
  return (
    <ThemeProvider>
      <Tooltip body={body}>
        <button type="button">Trigger</button>
      </Tooltip>
    </ThemeProvider>
  );
}

function renderNameTooltip(name: string, isNameFocusVisible: boolean): ReactElement {
  return (
    <ThemeProvider>
      <Tooltip body="Fixed tooltip title" truncatedNameTooltip={{isNameFocusVisible}}>
        <span>{name}</span>
      </Tooltip>
    </ThemeProvider>
  );
}
