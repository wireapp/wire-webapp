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

import {TextDecoder, TextEncoder} from 'node:util';
import type {TextEncoderEncodeIntoResult} from 'node:util';

import {fn} from '@vitest/spy';

import '../../src/script/util/test/mock/cryptoMock';
import '../../src/script/util/test/mock/resizeObserver.mock';
import '../../src/script/util/test/mock/webRtcMock';
import './intersectionObserverMock';

type BrowserTextEncoderResult = {
  readonly encoding: string;
  encode(input?: string): Uint8Array<ArrayBuffer>;
  encodeInto(source: string, destination: Uint8Array): TextEncoderEncodeIntoResult;
};

function createBrowserTextEncoder(): BrowserTextEncoderResult {
  const textEncoder = new TextEncoder();

  return {
    get encoding() {
      return textEncoder.encoding;
    },
    encode(input?: string) {
      return Uint8Array.from(textEncoder.encode(input));
    },
    encodeInto(source: string, destination: Uint8Array) {
      return textEncoder.encodeInto(source, destination);
    },
  };
}

const textEncodingProperties = {
  TextDecoder: {
    configurable: true,
    value: TextDecoder,
    writable: true,
  },
  TextEncoder: {
    configurable: true,
    value: createBrowserTextEncoder,
    writable: true,
  },
};

Object.defineProperties(globalThis, textEncodingProperties);
Object.defineProperties(window, textEncodingProperties);

window.z = {userPermission: {}};

Object.defineProperty(window.URL, 'createObjectURL', {
  value: fn(),
  writable: true,
});

Object.defineProperty(window.URL, 'revokeObjectURL', {
  value: fn(),
  writable: true,
});

Object.defineProperty(window, 'scrollTo', {
  value: fn(),
  writable: true,
});

Object.defineProperty(document, 'elementFromPoint', {
  value: fn().mockReturnValue(null),
  writable: true,
});

Object.defineProperty(window, 'matchMedia', {
  value: fn((query: string) => {
    return {
      addEventListener: fn(),
      addListener: fn(),
      dispatchEvent: fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: fn(),
      removeListener: fn(),
    };
  }),
  writable: true,
});

Object.defineProperty(window.navigator, 'mediaDevices', {
  value: {
    enumerateDevices: fn().mockResolvedValue([
      {
        deviceId: '',
        groupId: '87ea57a1cef35b7614c579fa44c2e0417c7cf906f8eec46d1d783b94e9b5e5d0',
        kind: 'audioinput',
        label: '',
      },
    ]),
    getUserMedia: fn().mockResolvedValue(undefined),
  },
});

Object.defineProperty(window.navigator, 'permissions', {
  value: {
    query: fn().mockResolvedValue(undefined),
  },
  writable: true,
});

Object.defineProperty(window, 'Response', {
  value: class ResponseMock {
    public responseString: string | undefined;
    public ok = true;

    constructor(responseString?: string) {
      this.responseString = responseString;
    }

    json = fn(() => {
      return this.responseString !== undefined ? JSON.parse(this.responseString) : {};
    });

    text = fn(() => {
      return this.responseString ?? '';
    });
  },
  writable: true,
});
