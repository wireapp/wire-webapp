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
import {useEffect, type ReactNode} from 'react';

import {vi} from 'vitest';

export const mockCallAlertState = {
  clearShowAlert: vi.fn(),
  showAlert: false,
};

vi.doMock('../../src/script/components/calling/useCallAlertState', () => {
  return {
    useCallAlertState: vi.fn(() => {
      return mockCallAlertState;
    }),
  };
});

vi.doMock('../../src/script/components/inViewport/inViewport', () => {
  return {
    InViewport: ({onVisible, children}: {onVisible: () => void; children: ReactNode}) => {
      useEffect(() => {
        onVisible();
      }, [onVisible]);

      return <div>{children}</div>;
    },
    __esModule: true,
  };
});
