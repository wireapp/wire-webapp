/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import '../../../../../../../test/vitest/reactTestSetup';

import {render} from '@testing-library/react';

import type {Location} from '../../../../../repositories/entity/message/location';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../../../../page/testSupport/rootContextTestSupport';

import {LocationAsset} from './locationAsset';
import {translateForTest} from '../../../../../util/test/translateForTest';
import {registerTestIdAttributeForEachTest} from '../../../../../util/test/registerTestIdAttributeForEachTest';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

registerTestIdAttributeForEachTest({afterEach, beforeEach, testIdAttribute: 'data-uie-name'});

describe('LocationAsset', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );
  const location: Partial<Location> = {latitude: '52.31', longitude: '13.24', name: 'Berlin', zoom: '0'};

  it('sets the correct Google Maps link', () => {
    const {getByTestId} = render(<LocationAsset asset={location as Location} />, {wrapper: rootProviderWrapper});

    const mapsElement = getByTestId('location-asset-link');

    const mapsLink = mapsElement.getAttribute('href');
    expect(mapsLink).toContain(`${location.latitude},${location.longitude}`);
  });

  it('sets the correct location name', () => {
    const {queryByText} = render(<LocationAsset asset={location as Location} />, {wrapper: rootProviderWrapper});
    expect(queryByText(requireValueForTest(location.name))).not.toBeNull();
  });
});
