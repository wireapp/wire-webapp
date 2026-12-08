/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import type {ReactElement} from 'react';

declare const vi: typeof import('vitest').vi;

function createEnrichedFieldsMockModule(): Readonly<Record<string, unknown>> {
  return {
    useEnrichedFields: (): never[] => {
      return [];
    },
    EnrichedFields: function EnrichedFields(options: {readonly showAvailability?: boolean}): ReactElement | null {
      const {showAvailability = false} = options;

      if (!showAvailability) {
        return null;
      }

      return <div data-uie-name="item-enriched-value" />;
    },
    __esModule: true,
  };
}

function createUserDetailsMockModule(): Readonly<Record<string, unknown>> {
  return {
    UserDetails: () => {
      return <div />;
    },
    __esModule: true,
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/panel/enrichedFields', createEnrichedFieldsMockModule);
  jest.doMock('../../../src/script/components/panel/userDetails', createUserDetailsMockModule);
} else {
  vi.doMock('../../../src/script/components/panel/enrichedFields', createEnrichedFieldsMockModule);
  vi.doMock('../../../src/script/components/panel/userDetails', createUserDetailsMockModule);
}

export {};
