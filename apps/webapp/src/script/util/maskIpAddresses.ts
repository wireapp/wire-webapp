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

const maskIpv6Address = (address: string): string => {
  try {
    // URL parses IPv6 locally; no network request is performed.
    const parsed = new URL(`http://[${address}]/`);
    const ipv6 = address.includes('.') ? parsed.hostname.slice(1, -1) : address;
    const [head, tail] = ipv6.split('::');
    const headBlocks = head === '' ? [] : head.split(':');
    const tailBlocks = isUndefined(tail) || tail === '' ? [] : tail.split(':');
    const totalBlocks = 8;
    const visibleBlocks = 3;
    const hiddenZeroBlocks = totalBlocks - headBlocks.length - tailBlocks.length;
    const maskBlock = (block: string, index: number): string => {
      return index < visibleBlocks ? block : block.replace(/[\da-f]/gi, 'x');
    };
    const maskedHead = headBlocks.map(maskBlock).join(':');
    if (isUndefined(tail)) {
      return maskedHead;
    }
    const maskedTail = tailBlocks
      .map((block, index) => {
        return maskBlock(block, headBlocks.length + hiddenZeroBlocks + index);
      })
      .join(':');
    return `${maskedHead}::${maskedTail}`;
  } catch {
    return address;
  }
};

/** Masks IPv4 after two octets and IPv6 after three blocks, including addresses embedded in text. */
export const maskIpAddresses = (text: string): string => {
  const maskedIpv6 = text.replace(/(?<![\w.])[\da-f]*:[\da-f:.]+(?![\w.])/gi, (address: string) => {
    const trailingPeriod = address.endsWith('.') ? '.' : '';
    const candidate = trailingPeriod === '' ? address : address.slice(0, -1);
    return maskIpv6Address(candidate) + trailingPeriod;
  });
  return maskedIpv6.replace(/(?<![\w.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\w|\.\d)/g, (address: string) => {
    const octets = address.split('.');
    const maximumOctet = 255;
    if (
      octets.some(octet => {
        return Number(octet) > maximumOctet;
      })
    ) {
      return address;
    }
    const visibleOctets = 2;
    return octets
      .map((octet, index) => {
        return index < visibleOctets ? octet : octet.replace(/\d/g, 'x');
      })
      .join('.');
  });
};
