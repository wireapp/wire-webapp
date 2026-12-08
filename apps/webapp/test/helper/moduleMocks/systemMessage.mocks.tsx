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

declare const vi: typeof import('vitest').vi;

function createIconMockModule(): Readonly<Record<string, unknown>> {
  return {
    EditIcon: () => {
      return <span data-uie-name="editicon" className="editicon"></span>;
    },
    InfoIcon: () => {
      return <span data-uie-name="infoicon" className="infoicon"></span>;
    },
    ReadIcon: () => {
      return <span data-uie-name="readicon" className="readicon"></span>;
    },
    TimerIcon: () => {
      return <span data-uie-name="timericon" className="timericon"></span>;
    },
    __esModule: true,
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/icon', createIconMockModule);
} else {
  vi.doMock('../../../src/script/components/icon', createIconMockModule);
}

export {};
