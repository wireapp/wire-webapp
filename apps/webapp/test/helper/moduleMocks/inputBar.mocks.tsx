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

import type {ReactElement} from 'react';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

type AvatarMockModule = {
  readonly AVATAR_SIZE: {readonly X_LARGE: string};
  readonly Avatar: () => ReactElement;
};

function renderAvatarMock(): ReactElement {
  return <div data-uie-name="mock-avatar" />;
}

function createAvatarMock(): AvatarMockModule {
  return {
    AVATAR_SIZE: {X_LARGE: 'avatar-xl'},
    Avatar: renderAvatarMock,
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/avatar/avatar', createAvatarMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/components/avatar/avatar', createAvatarMock);
} else {
  throw new Error('Expected Jest or Vitest to register the avatar mock');
}
