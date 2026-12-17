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

import '../../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';

import {renderHook} from '@testing-library/react';
import ko from 'knockout';
import {container} from 'tsyringe';

import type {
  FilterConfig,
  PopoverFilterConfig,
} from '../../../conversation/conversationCells/common/cellsFiltersBar/filterConfig';
import type {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import type {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {Core} from '../../../../service/coreSingleton';
import {translateForTest} from '../../../../util/test/translateForTest';

import {useGlobalDriveFilters} from './useGlobalDriveFilters';
import {beforeEach, describe, expect, it} from 'vitest';

const expectedFileTypeFilterItemIds = [
  'pdfs',
  'documents',
  'pictures',
  'spreadsheets',
  'presentations',
  'videos',
  'audio',
  'archives',
  'text',
];

const isFileTypePopoverFilter = (filter: FilterConfig): filter is PopoverFilterConfig => {
  return filter.id === 'fileType' && filter.type === 'popover';
};

const cellsRepository = {} as CellsRepository;

const conversationRepository = {
  getAllCellEnabledGroupConversations: () => {
    return [];
  },
} as unknown as ConversationRepository;
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

describe('useGlobalDriveFilters', () => {
  beforeEach(() => {
    container.clearInstances();
    container.registerInstance(TeamState, {
      selfRole: ko.pureComputed(() => {
        return undefined;
      }),
      teamFeatures: ko.observable(undefined),
    } as unknown as TeamState);
    container.registerInstance(ConversationState, {
      channelConversations: ko.pureComputed(() => {
        return [];
      }),
    } as unknown as ConversationState);
    container.registerInstance(Core, {
      backendFeatures: {version: 0},
    } as unknown as Core);
  });

  it('exposes file type filter items in the required display order', () => {
    const {result} = renderHook(
      () => {
        return useGlobalDriveFilters({
          cellsRepository,
          conversationRepository,
          fireAndForgetInvoker,
          translate: translateForTest,
        });
      },
      {
        wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest})),
      },
    );

    const fileTypeFilter = result.current.filters.find(isFileTypePopoverFilter);

    expect(
      fileTypeFilter?.items.map(({id}) => {
        return id;
      }),
    ).toEqual(expectedFileTypeFilterItemIds);
  });
});
