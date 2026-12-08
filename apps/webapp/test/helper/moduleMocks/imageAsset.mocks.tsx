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

import {useEffect, type KeyboardEventHandler, type MouseEventHandler, type ReactElement, type ReactNode} from 'react';
import type {CSSObject} from '@emotion/react';

declare const vi: typeof import('vitest').vi;

function createInViewportMockModule(): Readonly<Record<string, unknown>> {
  type MockInViewportProps = {
    readonly 'aria-label'?: string;
    readonly children: ReactNode;
    readonly className?: string;
    readonly css?: CSSObject;
    readonly 'data-uie-name'?: string;
    readonly 'data-uie-status'?: string;
    readonly 'data-uie-visible'?: boolean;
    readonly onClick?: MouseEventHandler<HTMLDivElement>;
    readonly onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
    readonly onVisible: () => void;
    readonly role?: string;
    readonly tabIndex?: number;
  };

  function MockInViewport(properties: MockInViewportProps): ReactElement {
    const {
      'aria-label': ariaLabel,
      children,
      className,
      'data-uie-name': dataUieName,
      'data-uie-status': dataUieStatus,
      'data-uie-visible': dataUieVisible,
      onClick,
      onKeyDown,
      onVisible,
      role,
      tabIndex,
    } = properties;
    useEffect(() => {
      const visibilityFrame = window.requestAnimationFrame(onVisible);

      return () => {
        window.cancelAnimationFrame(visibilityFrame);
      };
    }, [onVisible]);

    return (
      <div
        aria-label={ariaLabel}
        className={className}
        data-uie-name={dataUieName}
        data-uie-status={dataUieStatus}
        data-uie-visible={dataUieVisible}
        onClick={onClick}
        onKeyDown={onKeyDown}
        role={role}
        tabIndex={tabIndex}
      >
        {children}
      </div>
    );
  }

  return {
    InViewport: MockInViewport,
    __esModule: true,
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/inViewport/inViewport', createInViewportMockModule);
} else {
  vi.doMock('../../../src/script/components/inViewport/inViewport', createInViewportMockModule);
}

export {};
