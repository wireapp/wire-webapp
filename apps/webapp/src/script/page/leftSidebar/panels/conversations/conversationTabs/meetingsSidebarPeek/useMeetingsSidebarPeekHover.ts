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

import {type PointerEvent, useCallback, useEffect, useRef, useState} from 'react';

import type {Clock} from '@enormora/clock/clock';
import {Maybe, maybe} from 'true-myth';

/** Resting time on the entry before the peek opens, so moving across the sidebar does not open it. */
export const meetingsSidebarPeekOpenDelayInMilliseconds = 300;

/** Grace time to move the pointer from the entry into the peek, or back. */
export const meetingsSidebarPeekCloseDelayInMilliseconds = 150;

/** Why the peek is open. A keyboard-opened peek ignores the pointer; every other close path still applies. */
export type MeetingsSidebarPeekOpening = 'closed' | 'pointer' | 'keyboard';

export interface MeetingsSidebarPeekHover {
  readonly opening: MeetingsSidebarPeekOpening;
  readonly openWithKeyboard: () => void;
  readonly close: () => void;
  readonly onPointerEnter: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerLeave: (event: PointerEvent<HTMLElement>) => void;
}

/** Open state of the peek, driven by a resting mouse or by the keyboard. */
export const useMeetingsSidebarPeekHover = (clock: Clock): MeetingsSidebarPeekHover => {
  const [opening, setOpening] = useState<MeetingsSidebarPeekOpening>('closed');
  const openingRef = useRef<MeetingsSidebarPeekOpening>('closed');
  const pendingTimeout = useRef<Maybe<ReturnType<typeof clock.setTimeout>>>(Maybe.nothing());

  const applyOpening = useCallback((next: MeetingsSidebarPeekOpening): void => {
    openingRef.current = next;
    setOpening(next);
  }, []);

  const cancelPending = useCallback((): void => {
    if (maybe.isJust(pendingTimeout.current)) {
      clock.clearTimeout(pendingTimeout.current.value);
      pendingTimeout.current = Maybe.nothing();
    }
  }, [clock]);

  const schedule = useCallback(
    (next: MeetingsSidebarPeekOpening, delay: number): void => {
      cancelPending();
      pendingTimeout.current = Maybe.just(
        clock.setTimeout(() => {
          pendingTimeout.current = Maybe.nothing();
          applyOpening(next);
        }, delay),
      );
    },
    [applyOpening, cancelPending, clock],
  );

  useEffect((): (() => void) => {
    return cancelPending;
  }, [cancelPending]);

  const openWithKeyboard = useCallback((): void => {
    cancelPending();
    applyOpening('keyboard');
  }, [applyOpening, cancelPending]);

  const close = useCallback((): void => {
    cancelPending();
    applyOpening('closed');
  }, [applyOpening, cancelPending]);

  const onPointerEnter = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      if (event.pointerType !== 'mouse' || openingRef.current === 'keyboard') {
        return;
      }

      if (openingRef.current === 'pointer') {
        cancelPending();
        return;
      }

      schedule('pointer', meetingsSidebarPeekOpenDelayInMilliseconds);
    },
    [cancelPending, schedule],
  );

  const onPointerLeave = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      if (event.pointerType !== 'mouse' || openingRef.current === 'keyboard') {
        return;
      }

      if (openingRef.current === 'closed') {
        cancelPending();
        return;
      }

      schedule('closed', meetingsSidebarPeekCloseDelayInMilliseconds);
    },
    [cancelPending, schedule],
  );

  return {opening, openWithKeyboard, close, onPointerEnter, onPointerLeave};
};
