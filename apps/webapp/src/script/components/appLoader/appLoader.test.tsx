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

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactTestSetup';

import {act, render} from '@testing-library/react';
import {noop} from 'noop-esm';
import {describe, expect, it, vi} from 'vitest';

import {User} from '../../repositories/entity/user/user';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';

import {AppLoader} from './appLoader';
import {translateForTest} from '../../util/test/translateForTest';

describe('AppLoader', () => {
  it('triggers loading of the app once mounted', async () => {
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const initialization = Promise.withResolvers<User>();
    let nextStep: (message: string) => void = noop;
    const init = vi.fn(async (onProgress: (message: string) => void) => {
      nextStep = (message: string) => {
        return onProgress(message);
      };

      return initialization.promise;
    });

    const {queryByText, getByText} = render(
      <AppLoader fireAndForgetInvoker={fireAndForgetInvoker} init={init}>
        {() => {
          return <div>LoadedApp</div>;
        }}
      </AppLoader>,
    );

    try {
      act(() => {
        return nextStep('first');
      });
      expect(getByText('first')).not.toBe(null);
      expect(queryByText('LoadedApp')).toBe(null);
      act(() => {
        return nextStep('second');
      });
      expect(getByText('second')).not.toBe(null);
      expect(queryByText('LoadedApp')).toBe(null);
    } finally {
      await act(async () => {
        initialization.resolve(new User('', '', translateForTest));
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    }

    expect(getByText('LoadedApp')).not.toBe(null);
    expect(queryByText('first')).toBe(null);
    expect(queryByText('second')).toBe(null);
  });
});
