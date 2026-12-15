/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {createCustomEncryptedStore, createEncryptedStore} from './encryptedStore';
import {describe, expect, it} from 'vitest';

describe('encryptedStore', () => {
  describe('Store and restore secret values with default encryption', () => {
    it('Stores secret values', async () => {
      const store = await createEncryptedStore('test');

      try {
        const value = Uint8Array.from([1, 2, 3]);
        await store.saveSecretValue('test', value);
        const result = await store.getSecretValue('test');
        expect(result).toEqual(value);
      } finally {
        await store.wipe();
      }
    });
  });

  describe('Store and restore secret values with custom encryption', () => {
    it('Stores secret values', async () => {
      const store = await createCustomEncryptedStore('test-custom', {
        encrypt: (value: Uint8Array) => {
          return Promise.resolve(value);
        },
        decrypt: (value: Uint8Array) => {
          return Promise.resolve(value);
        },
      });
      try {
        const value = Uint8Array.from([1, 2, 3]);
        await store.saveSecretValue('test', value);
        const result = await store.getSecretValue('test');
        expect(result).toEqual(value);
      } finally {
        await store.wipe();
      }
    });
  });
});
