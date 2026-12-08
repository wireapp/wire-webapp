/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

declare const vi: typeof import('vitest').vi;

const modulePath = '../../../src/script/e2eIdentity/e2eIdentityVerification';

if (typeof jest !== 'undefined') {
  jest.doMock(modulePath, () => {
    return {
      ...jest.requireActual(modulePath),
      getActiveWireIdentity: fn(),
      getConversationVerificationState: fn(),
    };
  });
} else {
  vi.doMock(modulePath, async importOriginal => {
    const originalModule =
      await importOriginal<typeof import('../../../src/script/e2eIdentity/e2eIdentityVerification')>();

    return {
      ...originalModule,
      getActiveWireIdentity: fn(),
      getConversationVerificationState: fn(),
    };
  });
}
