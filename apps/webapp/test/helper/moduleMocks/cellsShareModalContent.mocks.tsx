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

type PasswordGeneratorButtonProps = {
  readonly onGeneratePassword: (password: string) => void;
};

function renderCellsShareExpirationFields(): ReactElement {
  return <div data-uie-name="expiration-fields">Expiration Fields Mock</div>;
}

function renderCellsTableLoader(): ReactElement {
  return <div data-uie-name="cells-table-loader">Loading...</div>;
}

function renderPasswordGeneratorButton(options: PasswordGeneratorButtonProps): ReactElement {
  const {onGeneratePassword} = options;

  return (
    <button
      data-uie-name="do-generate-password"
      onClick={() => {
        onGeneratePassword('generated-password');
      }}
    >
      Generate Password
    </button>
  );
}

function createCellsShareContentMocks(): {
  readonly expirationFields: {readonly CellsShareExpirationFields: typeof renderCellsShareExpirationFields};
  readonly tableLoader: {readonly CellsTableLoader: typeof renderCellsTableLoader};
  readonly passwordGenerator: {readonly PasswordGeneratorButton: typeof renderPasswordGeneratorButton};
} {
  return {
    expirationFields: {CellsShareExpirationFields: renderCellsShareExpirationFields},
    tableLoader: {CellsTableLoader: renderCellsTableLoader},
    passwordGenerator: {PasswordGeneratorButton: renderPasswordGeneratorButton},
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/cells/shareModal/cellsShareExpirationFields', () => {
    return createCellsShareContentMocks().expirationFields;
  });
  jest.doMock(
    '../../../src/script/components/conversation/conversationCells/common/cellsTableLoader/cellsTableLoader',
    () => {
      return createCellsShareContentMocks().tableLoader;
    },
  );
  jest.doMock('../../../src/script/components/passwordGeneratorButton/passwordGeneratorButton', () => {
    return createCellsShareContentMocks().passwordGenerator;
  });
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/components/cells/shareModal/cellsShareExpirationFields', () => {
    return createCellsShareContentMocks().expirationFields;
  });
  vitestMockingApi.doMock(
    '../../../src/script/components/conversation/conversationCells/common/cellsTableLoader/cellsTableLoader',
    () => {
      return createCellsShareContentMocks().tableLoader;
    },
  );
  vitestMockingApi.doMock('../../../src/script/components/passwordGeneratorButton/passwordGeneratorButton', () => {
    return createCellsShareContentMocks().passwordGenerator;
  });
} else {
  throw new Error('Expected Jest or Vitest to register Cells share content mocks');
}
