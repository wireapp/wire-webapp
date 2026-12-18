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

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactActTestSetup';
import '../../../../test/vitest/reactCleanupTestSetup';
import '../../../../test/vitest/testIdAttributeTestSetup';

import {render, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import type {RichInfo} from '../../apiClient/user/richInfo';

import {User} from '../../repositories/entity/user/user';
import {RichProfileRepository} from '../../repositories/user/richProfileRepository';
import {APIClient} from '../../service/apiClientSingleton';
import {translateForTest} from '../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {createUuid} from '../../util/uuid';

import {EnrichedFields} from './enrichedFields';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    translate: translateForTest,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
  }),
);

const richInfo: Partial<RichInfo> = {
  fields: [
    {type: 'field1', value: 'value1'},
    {type: 'field2', value: 'value2'},
  ],
};

const createRichProfileRepository = (apiClient: APIClient): RichProfileRepository => {
  const richProfileRepository = new RichProfileRepository(apiClient);
  vi.spyOn(richProfileRepository, 'getUserRichProfile').mockImplementation(() => {
    return Promise.resolve(richInfo as RichInfo);
  });
  return richProfileRepository;
};

describe('EnrichedFields', () => {
  it('displays all the given fields', async () => {
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const richProfileRepository = createRichProfileRepository(apiClient);
    const user = new User(createUuid(), '', translateForTest);

    const props = {richProfileRepository, user};

    const {getAllByTestId} = render(<EnrichedFields {...props} />, {wrapper: rootProviderWrapper});

    await waitFor(() => {
      return getAllByTestId('item-enriched-key');
    });

    expect(getAllByTestId('item-enriched-key')).toHaveLength(requireValueForTest(richInfo.fields).length);
  });

  it('displays the email if set on user', async () => {
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const richProfileRepository = createRichProfileRepository(apiClient);
    const user = new User(createUuid(), '', translateForTest);
    user.email('user@inter.net');

    const props = {richProfileRepository, user};

    const {getAllByTestId} = render(<EnrichedFields {...props} />, {wrapper: rootProviderWrapper});

    await waitFor(() => {
      return getAllByTestId('item-enriched-key');
    });

    expect(getAllByTestId('item-enriched-key')).toHaveLength(3);
  });

  it('displays the domain of a user when the federation feature flag is turned on', async () => {
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const richProfileRepository = createRichProfileRepository(apiClient);
    const domain = 'wire.com';
    const user = new User(createUuid(), domain, translateForTest);

    const props = {richProfileRepository, showDomain: true, user};

    const {container, getAllByTestId} = render(<EnrichedFields {...props} />, {wrapper: rootProviderWrapper});

    await waitFor(() => {
      return getAllByTestId('item-enriched-key');
    });

    const itemEnrichedValues = container.querySelectorAll(
      `[data-uie-name="item-enriched-value"][data-uie-value="${domain}"]`,
    );

    expect(itemEnrichedValues).toHaveLength(1);
  });

  it('does NOT display the domain of a user when the federation feature flag is turned off', async () => {
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const richProfileRepository = createRichProfileRepository(apiClient);
    const domain = 'wire.com';
    const user = new User(createUuid(), domain, translateForTest);

    const props = {richProfileRepository, user};

    const {container, getAllByTestId} = render(<EnrichedFields {...props} />, {wrapper: rootProviderWrapper});

    await waitFor(() => {
      return getAllByTestId('item-enriched-key');
    });

    const itemEnrichedValues = container.querySelectorAll(
      `[data-uie-name="item-enriched-value"][data-uie-value="${domain}"]`,
    );

    expect(itemEnrichedValues).toHaveLength(0);
  });

  it('calls the `onFieldsLoaded` function when fields are loaded', async () => {
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const richProfileRepository = createRichProfileRepository(apiClient);
    const user = new User(createUuid(), '', translateForTest);
    const onFieldsLoaded = vi.fn();

    const props = {onFieldsLoaded, richProfileRepository, user};

    const {getAllByTestId} = render(<EnrichedFields {...props} />, {wrapper: rootProviderWrapper});

    await waitFor(() => {
      return getAllByTestId('item-enriched-key');
    });

    expect(onFieldsLoaded).toHaveBeenCalledWith(richInfo.fields);
  });
});
