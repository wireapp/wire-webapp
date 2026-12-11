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

import {describe, expect, it} from 'vitest';

import {maskIpAddresses} from './maskIpAddresses';

describe('maskIpAddresses', () => {
  it.each([
    ['', ''],
    ['No addresses found', 'No addresses found'],
    ['0.0.0.0', '0.0.x.x'],
    ['255.255.255.255', '255.255.xxx.xxx'],
    ['192.168.178.33', '192.168.xxx.xx'],
    ['192.168.178.33/24', '192.168.xxx.xx/24'],
    ['10.0.1.255:3478', '10.0.x.xxx:3478'],
    ['Address 192.168.178.33.', 'Address 192.168.xxx.xx.'],
    ['turn:192.168.178.33:3478?transport=udp', 'turn:192.168.xxx.xx:3478?transport=udp'],
    ['2001:db8:abcd:1234:5678:9abc:def0:1234', '2001:db8:abcd:xxxx:xxxx:xxxx:xxxx:xxxx'],
    ['2001:db8:abcd::1234', '2001:db8:abcd::xxxx'],
    ['2001:db8::abcd:1234', '2001:db8::xxxx:xxxx'],
    ['[fe80::1234%en0]:3478', '[fe80::xxxx%en0]:3478'],
    ['https://[2001:db8:abcd::1234]:443/', 'https://[2001:db8:abcd::xxxx]:443/'],
    ['::1', '::x'],
    ['::', '::'],
    ['2001:DB8:ABCD:00EF:1234:5678:9ABC:DEF0', '2001:DB8:ABCD:xxxx:xxxx:xxxx:xxxx:xxxx'],
    ['2001:db8:abcd::', '2001:db8:abcd::'],
    ['2001:db8:abcd:1234::', '2001:db8:abcd:xxxx::'],
    ['2001::abcd:1234:5678', '2001::xxxx:xxxx:xxxx'],
    ['Address 2001:db8:abcd::1234.', 'Address 2001:db8:abcd::xxxx.'],
    ['2001:db8:abcd:1234::/64', '2001:db8:abcd:xxxx::/64'],
    ['::ffff:192.168.178.33', '::xxxx:xxxx:xxxx'],
    ['256.1.2.3 server.example.com 12:34:56 1.2.3', '256.1.2.3 server.example.com 12:34:56 1.2.3'],
    ['192.168.1.999 1.2.3.4.5 prefix192.168.1.2', '192.168.1.999 1.2.3.4.5 prefix192.168.1.2'],
    ['2001:db8:abcd:1234 2001::abcd::1234', '2001:db8:abcd:1234 2001::abcd::1234'],
    ['192.168.178.33 and 10.1.2.3; [2001:db8:abcd::1]', '192.168.xxx.xx and 10.1.x.x; [2001:db8:abcd::x]'],
  ])('masks addresses in %s', (input, expected) => {
    expect(maskIpAddresses(input)).toBe(expected);
  });

  it('does not change addresses that are already masked', () => {
    const masked = maskIpAddresses('192.168.178.33 and [2001:db8:abcd::1234]:3478');
    expect(maskIpAddresses(masked)).toBe(masked);
  });
});
