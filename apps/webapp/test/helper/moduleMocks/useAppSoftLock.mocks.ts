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

import {fn} from '@vitest/spy';
import type {Mock} from '@vitest/spy';

import type {E2EIHandler} from '../../../src/script/e2eIdentity/e2eIdentityEnrollment';
import type {isFreshMLSSelfClient} from '../../../src/script/e2eIdentity/e2eIdentityVerification';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

function createE2EIEnrollmentMock(): {
  readonly E2EIHandler: {readonly getInstance: Mock<typeof E2EIHandler.getInstance>};
} {
  return {E2EIHandler: {getInstance: fn<typeof E2EIHandler.getInstance>()}};
}

function createE2EIVerificationMock(): {
  readonly isFreshMLSSelfClient: Mock<typeof isFreshMLSSelfClient>;
} {
  return {isFreshMLSSelfClient: fn<typeof isFreshMLSSelfClient>()};
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/e2eIdentity/e2eIdentityEnrollment', createE2EIEnrollmentMock);
  jest.doMock('../../../src/script/e2eIdentity/e2eIdentityVerification', createE2EIVerificationMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/e2eIdentity/e2eIdentityEnrollment', createE2EIEnrollmentMock);
  vitestMockingApi.doMock('../../../src/script/e2eIdentity/e2eIdentityVerification', createE2EIVerificationMock);
} else {
  throw new Error('Expected Jest or Vitest to register the app soft lock mocks');
}
