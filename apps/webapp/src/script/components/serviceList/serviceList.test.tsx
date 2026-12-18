/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';
import '../../../../test/vitest/intersectionObserverTestSetup';
import '../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactActTestSetup';
import '../../../../test/vitest/reactCleanupTestSetup';

import {render} from '@testing-library/react';
import {noop} from 'noop-esm';

import {ServiceEntity} from '../../repositories/integration/serviceEntity';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {createUuid} from '../../util/uuid';

import {ServiceList} from './serviceList';
import {translateForTest} from '../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

describe('ServiceList', () => {
  it('lists the services', () => {
    const serviceEntity1 = new ServiceEntity({id: createUuid()});
    const serviceEntity2 = new ServiceEntity({id: createUuid()});

    const props = {
      onServiceClick: noop,
      isSearching: false,
      services: [serviceEntity1, serviceEntity2],
    };

    const {getByTestId} = render(<ServiceList {...props} />, {wrapper: rootProviderWrapper});

    expect(expect(getByTestId(`service-list-service-${serviceEntity1.id}`))).not.toBeNull();
    expect(expect(getByTestId(`service-list-service-${serviceEntity2.id}`))).not.toBeNull();
  });

  it('shows the "no results found" element when there are no services', () => {
    const props = {
      onServiceClick: noop,
      isSearching: true,
      services: [] as ServiceEntity[],
    };

    const {getByTestId} = render(<ServiceList {...props} />, {wrapper: rootProviderWrapper});

    expect(getByTestId('service-list-no-results')).not.toBeNull();
  });
});
