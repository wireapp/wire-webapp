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

declare const vi: typeof import('vitest').vi;

function createLocalStorageMockModule(): Readonly<Record<string, unknown>> {
  return {
    getStorage: fn(),
  };
}

function createVideoBackgroundEffectsMockModule(): Readonly<Record<string, unknown>> {
  return {
    BLUR_STRENGTHS: {high: 10},
    DEFAULT_BACKGROUND_EFFECT: {type: 'none'},
    DEFAULT_BUILTIN_BACKGROUND_ID: 'default-id',
    loadBackgroundSource: fn(),
  };
}

function createCapabilityMockModule(): Readonly<Record<string, unknown>> {
  return {
    detectCapabilities: fn(),
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/util/localStorage', createLocalStorageMockModule);
  jest.doMock('../../../src/script/repositories/media/videoBackgroundEffects', createVideoBackgroundEffectsMockModule);
  jest.doMock('../../../src/script/repositories/media/backgroundEffects/helper/capability', createCapabilityMockModule);
} else {
  vi.doMock('../../../src/script/util/localStorage', createLocalStorageMockModule);
  vi.doMock('../../../src/script/repositories/media/videoBackgroundEffects', createVideoBackgroundEffectsMockModule);
  vi.doMock('../../../src/script/repositories/media/backgroundEffects/helper/capability', createCapabilityMockModule);
}

export {};
