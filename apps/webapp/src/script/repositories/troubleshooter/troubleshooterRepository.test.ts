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

import {describe, expect, it, vi} from 'vitest';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {Maybe, result, task} from 'true-myth';

import {createTroubleshooterRepository} from './troubleshooterRepository';
import {
  createMockTroubleshooterService,
  MOCK_CONNECTION_DELAY_MILLISECONDS,
  MOCK_SCAN_DELAY_MILLISECONDS,
} from './troubleshooterService';

import {maskIpAddresses} from '../../util/maskIpAddresses';

describe('troubleshooterRepository', () => {
  it.each([
    ['192.168.178.33', '192.168.xxx.xx'],
    ['10.0.1.255:3478', '10.0.x.xxx:3478'],
    ['Address 192.168.178.33.', 'Address 192.168.xxx.xx.'],
    ['turn:192.168.178.33:3478?transport=udp', 'turn:192.168.xxx.xx:3478?transport=udp'],
    ['2001:db8:abcd:1234:5678:9abc:def0:1234', '2001:db8:abcd:xxxx:xxxx:xxxx:xxxx:xxxx'],
    ['2001:db8:abcd::1234', '2001:db8:abcd::xxxx'],
    ['2001:db8::abcd:1234', '2001:db8::xxxx:xxxx'],
    ['[fe80::1234%en0]:3478', '[fe80::xxxx%en0]:3478'],
    ['https://[2001:db8:abcd::1234]:443/', 'https://[2001:db8:abcd::xxxx]:443/'],
    ['::1', '::x'],
    ['::ffff:192.168.178.33', '::xxxx:xxxx:xxxx'],
    ['256.1.2.3 server.example.com 12:34:56 1.2.3', '256.1.2.3 server.example.com 12:34:56 1.2.3'],
  ])('masks addresses in %s', (input, expected) => {
    expect(maskIpAddresses(input)).toBe(expected);
  });

  it('masks nested report strings without changing stored measurements or numeric ports', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const repository = createTroubleshooterRepository(createMockTroubleshooterService(clock), clock);
    const data = {
      checks: [
        {
          id: 'ipv4' as const,
          status: 'available' as const,
          value: 'candidate 192.168.178.33 via [2001:db8:abcd::1234]:3478',
          address: '192.168.178.33',
          port: 3478,
        },
      ],
    };
    repository.store.setState({scan: Maybe.just({data, completedAt: 0, durationMilliseconds: 0})});
    const report = JSON.parse(repository.getReport('test-version'));
    expect(report.scan[0].data.checks[0]).toMatchObject({
      address: '192.168.xxx.xx',
      port: 3478,
      value: 'candidate 192.168.xxx.xx via [2001:db8:abcd::xxxx]:3478',
    });
    expect(repository.store.getState().scan.unwrapOr({data}).data).toEqual(data);
  });
  it('discards a test that finishes after reset and allows a fresh test afterward', async () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const repository = createTroubleshooterRepository(createMockTroubleshooterService(clock), clock);
    const oldTest = repository.testConnection();
    repository.reset();
    expect((await repository.testConnection()).isErr).toBe(true);
    clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    await oldTest;
    expect(repository.store.getState().connection.isNothing).toBe(true);
    expect(repository.store.getState().running).toBe('idle');

    const newTest = repository.testConnection();
    clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    await newTest;
    expect(repository.store.getState().connection.isJust).toBe(true);
  });

  it('blocks concurrent tests, stores both results and shares them in one report', async () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const repository = createTroubleshooterRepository(createMockTroubleshooterService(clock), clock);
    expect(repository.store.getState().connection.isNothing).toBe(true);
    const connection = repository.testConnection();
    expect(repository.store.getState().running).toBe('connection');
    expect((await repository.runFullScan()).isErr).toBe(true);
    clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    expect((await connection).isOk).toBe(true);
    expect(repository.store.getState().running).toBe('idle');
    expect(repository.store.getState().connection.unwrapOr({})).toMatchObject({
      durationMilliseconds: MOCK_CONNECTION_DELAY_MILLISECONDS,
      data: {route: 'relay'},
    });
    const scan = repository.runFullScan();
    clock.advanceByMilliseconds(MOCK_SCAN_DELAY_MILLISECONDS);
    await scan;
    const report = JSON.parse(repository.getReport('test-version'));
    expect(report).toMatchObject({simulated: true, version: 'test-version', includesMessagesOrCallContent: false});
    expect(report.connection).toHaveLength(1);
    expect(report.connection[0].data.qualityChecks).toEqual(
      expect.arrayContaining([expect.objectContaining({id: 'roundTrip', value: '42 ms'})]),
    );
    expect(report.scan).toHaveLength(1);
    expect(report.scan[0].data.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({id: 'udp', status: 'blocked', address: 'mock-relay.example.invalid', port: 3478}),
      ]),
    );
  });

  it('uses monotonic time for duration even when wall time changes', async () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const repository = createTroubleshooterRepository(createMockTroubleshooterService(clock), clock);
    const connection = repository.testConnection();
    clock.setCurrentUnixEpochMicroseconds(1_000_000_000n);
    clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    await connection;
    expect(repository.store.getState().connection.unwrapOr({})).toMatchObject({
      durationMilliseconds: MOCK_CONNECTION_DELAY_MILLISECONDS,
    });
  });

  it('exposes a failed test, unlocks the actions, and allows retry', async () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const error = new Error('Test failed');
    const service = createMockTroubleshooterService(clock);
    const execute = vi.spyOn(service, 'testConnection').mockReturnValueOnce(task.reject(error));
    const repository = createTroubleshooterRepository(service, clock);
    expect(await repository.testConnection()).toEqual(result.err(error));
    expect(repository.store.getState().running).toBe('idle');
    expect(repository.store.getState().error.isJust).toBe(true);
    const retry = repository.testConnection();
    clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    await retry;
    expect(repository.store.getState().error.isNothing).toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
