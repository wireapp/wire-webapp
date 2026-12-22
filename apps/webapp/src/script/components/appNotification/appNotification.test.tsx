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

import {act, renderHook} from '@testing-library/react';
import {toast} from 'sonner';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {useAppNotification} from './appNotification';

const ACTION_DELAY_MS = 100;

describe('useAppNotification', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    container.id = 'app-notification';
    document.body.appendChild(container);
  });

  afterEach(() => {
    toast.dismiss();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('dismisses pending toasts when the notification roots are cleared, so a new Toaster cannot replay them', () => {
    const {result: firstNotification} = renderHook(() => {
      return useAppNotification();
    });
    act(() => {
      vi.advanceTimersByTime(ACTION_DELAY_MS);
    });

    act(() => {
      firstNotification.current.show({message: 'A raised their hand'});
      vi.advanceTimersByTime(ACTION_DELAY_MS);
    });
    expect(toast.getToasts()).toHaveLength(1);

    // Mounting another consumer (e.g. a new call view) clears the roots before the first toast's auto-close timer fired.
    renderHook(() => {
      return useAppNotification();
    });
    act(() => {
      vi.advanceTimersByTime(ACTION_DELAY_MS);
    });

    expect(toast.getToasts()).toHaveLength(0);
  });

  it('renders a toast queued while the notification roots were cleared', async () => {
    const {result: notification} = renderHook(() => {
      return useAppNotification();
    });

    // A second consumer mounts right before the toast is shown, so its clearRoots() fires inside show()'s delay.
    renderHook(() => {
      return useAppNotification();
    });
    act(() => {
      notification.current.show({message: 'B raised their hand'});
    });
    // Let the delayed toast fire and the <Toaster /> render it, well before its auto-close timeout.
    for (let step = 0; step < 5; step++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ACTION_DELAY_MS);
      });
    }

    expect(document.getElementById('app-notification')?.textContent).toContain('B raised their hand');
  });
});
