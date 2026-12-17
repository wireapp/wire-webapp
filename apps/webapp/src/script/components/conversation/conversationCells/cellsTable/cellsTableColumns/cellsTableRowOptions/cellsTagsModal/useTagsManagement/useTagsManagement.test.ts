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

/** @vitest-environment jsdom */

import '../../../../../../../../../../test/vitest/reactTestSetup';

import {act, renderHook} from '@testing-library/react';

import {CellsRepository} from '../../../../../../../../repositories/cells/cellsRepository';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../../../../../util/test/translateForTest';

import {useTagsManagement} from './useTagsManagement';

import {useAllCellsTagsStore} from '../../../../../common/useAllCellsTagsStore/useAllCellsTagsStore';
import {beforeEach, describe, expect, it} from 'vitest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('useTagsManagement', () => {
  beforeEach(() => {
    useAllCellsTagsStore.setState({
      tags: ['Alpha', 'Zulu'],
      isLoading: false,
      error: null,
      hasFetched: true,
    });
  });

  it('keeps a newly created tag appended to the selected tags', () => {
    const {result} = renderHook(
      () => {
        return useTagsManagement({
          cellsRepository: {} as CellsRepository,
          fetchTagsEnabled: true,
          initialSelectedTags: ['Alpha', 'Zulu'],
          commaValidationError: 'Tags cannot contain commas',
        });
      },
      {wrapper: rootProviderWrapper},
    );

    act(() => {
      return result.current.handleCreateOption('Beta');
    });

    expect(
      result.current.selectedTags.map(tag => {
        return tag.label;
      }),
    ).toEqual(['Alpha', 'Zulu', 'Beta']);
  });
});
