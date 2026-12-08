/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {fn} from '@vitest/spy';
import type {ReactNode} from 'react';

declare const vi: typeof import('vitest').vi;

function createAccountPreferencesMockModule(): Readonly<Record<string, unknown>> {
  return {
    AccountPreferences: () => {
      return <span>AccountPreferences</span>;
    },
    __esModule: true,
  };
}

function createAutoAnimateMockModule(): Readonly<Record<string, unknown>> {
  return {
    __esModule: true,
    useAutoAnimate: fn(),
  };
}

function createReactTransitionGroupMockModule(): Readonly<Record<string, unknown>> {
  return {
    CSSTransition: (options: {readonly children: ReactNode}) => {
      return options.children;
    },
    SwitchTransition: (options: {readonly children: ReactNode}) => {
      return options.children;
    },
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock(
    '../../../src/script/page/mainContent/panels/preferences/accountPreferences',
    createAccountPreferencesMockModule,
  );
  jest.doMock('@formkit/auto-animate/react', createAutoAnimateMockModule);
  jest.doMock('react-transition-group', createReactTransitionGroupMockModule);
} else {
  vi.doMock('@wireapp/core-crypto', async () => {
    return import('../../../__mocks__/@wireapp/core-crypto');
  });
  vi.doMock(
    '../../../src/script/page/mainContent/panels/preferences/accountPreferences',
    createAccountPreferencesMockModule,
  );
  vi.doMock('@formkit/auto-animate/react', createAutoAnimateMockModule);
  vi.doMock('react-transition-group', createReactTransitionGroupMockModule);
}

export {};
