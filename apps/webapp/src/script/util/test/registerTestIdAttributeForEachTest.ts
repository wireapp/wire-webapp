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

import {isUndefined} from '@sindresorhus/is';
import {configure, getConfig} from '@testing-library/dom';

type TestLifecycleHookRegistrar = (lifecycleHook: () => void) => void;

export type RegisterTestIdAttributeForEachTestOptions = Readonly<{
  afterEach: TestLifecycleHookRegistrar;
  beforeEach: TestLifecycleHookRegistrar;
  testIdAttribute: string;
}>;

export function registerTestIdAttributeForEachTest(options: RegisterTestIdAttributeForEachTestOptions): void {
  const {afterEach, beforeEach, testIdAttribute} = options;
  let previousTestIdAttribute: string | undefined;

  beforeEach(() => {
    previousTestIdAttribute = getConfig().testIdAttribute;
    configure({testIdAttribute});
  });

  afterEach(() => {
    const restoredTestIdAttribute = previousTestIdAttribute;
    previousTestIdAttribute = undefined;

    if (isUndefined(restoredTestIdAttribute)) {
      return;
    }

    configure({testIdAttribute: restoredTestIdAttribute});
  });
}
