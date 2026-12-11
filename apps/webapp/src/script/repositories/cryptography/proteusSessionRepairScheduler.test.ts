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

import {ProteusSessionRepairScheduler, proteusSessionRepairAttemptsKey} from './proteusSessionRepairScheduler';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {DecryptionError} from '../../core/errors/decryptionError';
import {MemoryEngine} from '../../core/storage/engine/memoryEngine';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {StorageSchemata} from '../storage/storageSchemata';
import {StorageService} from '../storage/storageService';

describe('ProteusSessionRepairScheduler', () => {
  const sender = {id: 'sender', domain: 'remote'};
  const clientId = 'client1';
  const brokenSession = new DecryptionError('broken session', 406);
  let storage: StorageService;
  let now: number;
  let repair: jest.Mock<Promise<void>, []>;
  let prepareRepair: jest.Mock<(() => Promise<void>) | undefined, [QualifiedId, string]>;

  const makeScheduler = (): ProteusSessionRepairScheduler => {
    return new ProteusSessionRepairScheduler(
      prepareRepair,
      async () => {
        const record = await storage.load<{value: Record<string, number>}>(
          StorageSchemata.OBJECT_STORE.AMPLIFY,
          proteusSessionRepairAttemptsKey,
        );
        return record?.value;
      },
      attempts => {
        return storage.save(StorageSchemata.OBJECT_STORE.AMPLIFY, proteusSessionRepairAttemptsKey, {value: attempts});
      },
      () => {
        return now;
      },
    );
  };

  beforeEach(async () => {
    now = Date.UTC(2026, 11, 4);
    repair = jest.fn().mockResolvedValue(undefined);
    prepareRepair = jest.fn().mockReturnValue(repair);
    const engine = new MemoryEngine();
    await engine.initWithObject('session-repair', {amplify: {}});
    storage = new StorageService();
    storage.init(engine);
  });

  it.each([202, 406, 212])('repairs for code %s without requiring session-existence information', async code => {
    await makeScheduler().scheduleRepairIfNeeded(new DecryptionError('broken', code), sender, clientId);
    expect(prepareRepair).toHaveBeenCalledWith(sender, clientId);
    expect(repair).toHaveBeenCalledTimes(1);
  });

  it.each([102, 201, 204, 207, 208, 209, 999, undefined])('does not repair for code %s', async code => {
    await makeScheduler().scheduleRepairIfNeeded(new DecryptionError('other', code), sender, clientId);
    expect(prepareRepair).not.toHaveBeenCalled();
  });

  it('persists the cooldown across scheduler instances and allows another attempt after 24 hours', async () => {
    await makeScheduler().scheduleRepairIfNeeded(brokenSession, sender, clientId);
    now += TIME_IN_MILLIS.DAY - 1;
    await makeScheduler().scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).toHaveBeenCalledTimes(1);
    now += 1;
    await makeScheduler().scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).toHaveBeenCalledTimes(2);
  });

  it('does not let a clock rollback suppress repair indefinitely', async () => {
    const scheduler = makeScheduler();
    await scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId);
    now -= 1;
    await scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).toHaveBeenCalledTimes(2);
  });

  it('deduplicates simultaneous failures and retains cooldown after a failed reset', async () => {
    repair.mockRejectedValue(new Error('offline'));
    const scheduler = makeScheduler();
    await Promise.all([
      scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId),
      scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId),
    ]);
    await makeScheduler().scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).toHaveBeenCalledTimes(1);
  });

  it('keeps cooldowns separate for different devices and federated users', async () => {
    const scheduler = makeScheduler();
    await Promise.all([
      scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId),
      scheduler.scheduleRepairIfNeeded(brokenSession, sender, 'client2'),
      scheduler.scheduleRepairIfNeeded(brokenSession, {...sender, domain: 'other-domain'}, clientId),
    ]);
    await makeScheduler().scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).toHaveBeenCalledTimes(3);
  });

  it('does not consume the cooldown when there is no eligible client or conversation', async () => {
    prepareRepair.mockReturnValueOnce(undefined);
    const scheduler = makeScheduler();
    await scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).not.toHaveBeenCalled();
    await scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).toHaveBeenCalledTimes(1);
  });

  it('prunes expired cooldowns when recording an attempt', async () => {
    const scheduler = makeScheduler();
    await scheduler.scheduleRepairIfNeeded(brokenSession, sender, 'old-client');
    now += TIME_IN_MILLIS.DAY;
    await scheduler.scheduleRepairIfNeeded(brokenSession, sender, clientId);
    const attempts = await storage.load(StorageSchemata.OBJECT_STORE.AMPLIFY, proteusSessionRepairAttemptsKey);
    expect(attempts).toEqual({value: {[JSON.stringify([sender.domain, sender.id, clientId])]: now}});
  });

  it('does not replace the session if persisting the cooldown fails', async () => {
    jest.spyOn(storage, 'save').mockRejectedValue(new Error('storage unavailable'));
    await makeScheduler().scheduleRepairIfNeeded(brokenSession, sender, clientId);
    expect(repair).not.toHaveBeenCalled();
  });
});
