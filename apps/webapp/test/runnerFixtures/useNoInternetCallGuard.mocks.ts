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

import {vi, type Mock} from 'vitest';

import {TYPE} from '../../src/script/viewModel/warningsContainer/warningsTypes';

function createWarningsStateMock(): {readonly useWarningsState: Mock<() => TYPE[]>} {
  return {useWarningsState: vi.fn<() => TYPE[]>()};
}

function createPrimaryModalMock(): {
  readonly PrimaryModal: {
    readonly type: {readonly ACKNOWLEDGE: string};
    readonly show: ReturnType<typeof vi.fn>;
  };
} {
  return {PrimaryModal: {type: {ACKNOWLEDGE: 'ACKNOWLEDGE'}, show: vi.fn()}};
}

vi.doMock('../../src/script/viewModel/warningsContainer/warningsState', createWarningsStateMock);
vi.doMock('../../src/script/components/modals/primaryModal', createPrimaryModalMock);
