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

import 'core-js/full/reflect';

import '../../util/test/mock/wireEnvMock';

import {MemoryEngine} from '../../core/storage/engine/memoryEngine';

import {StorageService} from '../storage/storageService';
import {StorageSchemata} from '../storage/storageSchemata';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {APIClient} from '../../service/apiClientSingleton';

import {NotificationService} from './notificationService';
import {describe, expect, it} from 'vitest';

describe('NotificationService persisted cursor', () => {
  it.each([
    {value: undefined, expectedCursor: undefined},
    {value: null, expectedCursor: undefined},
    {value: false, expectedCursor: undefined},
    {value: 0, expectedCursor: undefined},
    {value: NaN, expectedCursor: undefined},
    {value: '', expectedCursor: undefined},
    {value: 'cursor-id', expectedCursor: 'cursor-id'},
  ])('preserves legacy cursor truthiness for $value', async options => {
    const {value, expectedCursor} = options;
    const engine = new MemoryEngine();
    await engine.init('notification-cursor-test');
    const storageService = new StorageService();
    storageService.init(engine);
    await engine.create(StorageSchemata.OBJECT_STORE.AMPLIFY, NotificationService.CONFIG.PRIMARY_KEY_MISSED, {value});
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const service = new NotificationService(storageService, apiClient);

    const actualCursor = await service.getMissedIdFromDb();

    expect(actualCursor).toBe(expectedCursor);
  });

  it('returns undefined when the cursor record is missing', async () => {
    const engine = new MemoryEngine();
    await engine.init('notification-cursor-test');
    const storageService = new StorageService();
    storageService.init(engine);
    using apiClient = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});
    const service = new NotificationService(storageService, apiClient);

    const actualCursor = await service.getMissedIdFromDb();

    expect(actualCursor).toBeUndefined();
  });
});
