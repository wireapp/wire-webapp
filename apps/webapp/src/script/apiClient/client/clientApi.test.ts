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
import {ZodError} from 'zod';

import {ClientAPI} from './clientApi';

import type {HttpClient} from '../http/httpClient';

function createClientAPI(responseData: unknown): ClientAPI {
  const httpClient = {sendJSON: vi.fn().mockResolvedValue({data: responseData})} as unknown as HttpClient;
  return new ClientAPI(httpClient);
}

const minimalClient = {id: 'client-a', type: 'permanent', time: '2026-12-01T10:00:00.000Z'};

const fullClient = {
  ...minimalClient,
  class: 'desktop',
  capabilities: ['legalhold-implicit-consent', 'consumable-notifications'],
  cookie: 'webapp@1@permanent@1',
  label: 'macOS 15',
  model: 'Wire macOS',
  last_active: '2026-12-10T08:00:00Z',
  mls_public_keys: {ed25519: 'cHVibGljLWtleQ=='},
};

describe('ClientAPI', () => {
  describe('getClients', () => {
    it.each([
      ['a client with all fields', [fullClient]],
      ['a client with only the required fields', [minimalClient]],
      ['a legal hold device', [{...minimalClient, type: 'legalhold', class: 'legalhold'}]],
      ['a client with a field the schema does not know', [{...minimalClient, new_backend_field: true}]],
      ['an empty list, which means the local client was removed', []],
    ])('returns the response for %s', async (_, clients) => {
      await expect(createClientAPI(clients).getClients()).resolves.toBe(clients);
    });

    it.each([
      ['a non-array response', '<html>Maintenance</html>'],
      ['an empty object entry', [{}]],
      ['an error entry', [{error: 'Unavailable'}]],
      ['an entry with an empty id', [{...minimalClient, id: ''}]],
      ['an unknown client type', [{...minimalClient, type: 'robot'}]],
    ])('rejects %s', async (_, responseData) => {
      await expect(createClientAPI(responseData).getClients()).rejects.toBeInstanceOf(ZodError);
    });
  });
});
