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

import '../../../../test/vitest/reactTestSetup';

import {createElement} from 'react';

import {configure, getConfig} from '@testing-library/dom';
import {render, screen} from '@testing-library/react';
import {isDefined} from 'ts-extras';

import {registerTestIdAttributeForEachTest} from './registerTestIdAttributeForEachTest';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

const initialTestIdAttribute = getConfig().testIdAttribute;

describe('registerTestIdAttributeForEachTest', () => {
  describe('when each test uses data-uie-name', () => {
    beforeEach(() => {
      expect(getConfig().testIdAttribute).toBe(initialTestIdAttribute);
    });

    afterEach(() => {
      expect(getConfig().testIdAttribute).toBe(initialTestIdAttribute);
    });

    describe('for a test', () => {
      registerTestIdAttributeForEachTest({afterEach, beforeEach, testIdAttribute: 'data-uie-name'});

      it('temporarily uses data-uie-name', () => {
        render(createElement('div', {'data-uie-name': 'query-target'}, 'query content'));

        expect(getConfig().testIdAttribute).toBe('data-uie-name');
        expect(screen.getByTestId('query-target').textContent).toBe('query content');
      });

      it('starts with data-uie-name after the previous test restored the initial configuration', () => {
        expect(getConfig().testIdAttribute).toBe('data-uie-name');
      });
    });
  });

  describe('when the previous configuration uses a non-default attribute', () => {
    const nonDefaultTestIdAttribute = 'data-previous-test-id';
    let originalTestIdAttribute: string | undefined;

    beforeEach(() => {
      originalTestIdAttribute = getConfig().testIdAttribute;
      configure({testIdAttribute: nonDefaultTestIdAttribute});
    });

    afterEach(() => {
      const actualTestIdAttribute = getConfig().testIdAttribute;
      const restoredTestIdAttribute = originalTestIdAttribute;
      originalTestIdAttribute = undefined;

      try {
        expect(actualTestIdAttribute).toBe(nonDefaultTestIdAttribute);
      } finally {
        if (isDefined(restoredTestIdAttribute)) {
          configure({testIdAttribute: restoredTestIdAttribute});
        }
      }
    });

    describe('for a test', () => {
      registerTestIdAttributeForEachTest({afterEach, beforeEach, testIdAttribute: 'data-uie-name'});

      it('restores the non-default attribute after the test', () => {
        expect(getConfig().testIdAttribute).toBe('data-uie-name');
      });
    });
  });
});
