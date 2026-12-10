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

import {beforeEach, describe, expect, it, vi} from 'vitest';
import {nodePlatform} from '../../shims/node/platform';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {AxiosResponse, CanceledError, InternalAxiosRequestConfig} from 'axios';

import {ConversationAPI} from './conversationApi';

import {AccessTokenStore} from '../../auth/accessTokenStore';
import {HttpClient} from '../../http/httpClient';

const domain = 'https://test.zinfra.io';
const testConfig = {urls: {rest: domain, ws: '', name: 'test'}};
const accessTokenStore = {
  accessTokenData: {access_token: 'test', expires_in: 900, token_type: 'Bearer', user: 'user'},
} as AccessTokenStore;

const otrMessage = {recipients: [], sender: {client: 0}} as unknown as Parameters<ConversationAPI['postOTRMessage']>[2];

type HeldRequest = {
  url: string;
  answer: () => void;
};

/** The network: every request stays open until the test answers it, and an aborted one is cancelled as by axios */
function holdRequests(client: HttpClient): HeldRequest[] {
  const held: HeldRequest[] = [];
  client.client.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    return new Promise<AxiosResponse>((resolve, reject) => {
      const signal = config.signal as AbortSignal | undefined;
      signal?.addEventListener(
        'abort',
        () => {
          reject(new CanceledError(undefined, undefined, config));
        },
        {once: true},
      );
      held.push({
        url: config.url ?? '',
        answer: () => {
          resolve({config, data: {time: '2026-01-01T00:00:00.000Z'}, headers: {}, status: 201, statusText: 'Created'});
        },
      });
    });
  };
  return held;
}

async function settle(): Promise<void> {
  await new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}

describe('ConversationAPI message posts with an abort signal', () => {
  let held: HeldRequest[];
  let conversationApi: ConversationAPI;

  beforeEach(() => {
    const client = new HttpClient(testConfig, accessTokenStore, {
      cookie: nodePlatform.cookie,
      fireAndForgetInvoker: createFireAndForgetInvoker({reportError: vi.fn()}),
    });
    held = holdRequests(client);
    conversationApi = new ConversationAPI(client, {
      domain,
      version: 5,
      federationEndpoints: true,
      isFederated: true,
      supportsGuestLinksWithPassword: true,
      supportsMLS: true,
    });
  });

  const posts = [
    [
      'Proteus',
      (api: ConversationAPI, abortSignal?: AbortSignal) => {
        return api.postOTRMessage('conversation-id', 'domain', otrMessage, {failFast: true}, abortSignal);
      },
    ],
    [
      'MLS',
      (api: ConversationAPI, abortSignal?: AbortSignal) => {
        return api.postMlsMessage(new Uint8Array([1]), {failFast: true}, abortSignal);
      },
    ],
  ] as const;

  it.each(posts)(
    'cancels a %s post that never settles, and lets the post waiting behind it go out',
    async (_protocol, post) => {
      const hungPost = new AbortController();
      const first = post(conversationApi, hungPost.signal);
      const second = post(conversationApi);
      await settle();
      expect(held).toHaveLength(1);

      hungPost.abort();

      await expect(first).rejects.toBeInstanceOf(CanceledError);
      await settle();
      expect(held).toHaveLength(2);
      held[1].answer();
      await expect(second).resolves.toBeDefined();
    },
  );

  it.each(posts)(
    'rejects a %s post that is aborted while it waits, without sending it or holding the posts behind it',
    async (_protocol, post) => {
      const waitingPost = new AbortController();
      const first = post(conversationApi);
      const aborted = post(conversationApi, waitingPost.signal);
      const third = post(conversationApi);
      await settle();

      waitingPost.abort();
      held[0].answer();

      await expect(first).resolves.toBeDefined();
      await expect(aborted).rejects.toBeInstanceOf(CanceledError);
      await settle();
      expect(held).toHaveLength(2);
      held[1].answer();
      await expect(third).resolves.toBeDefined();
    },
  );
});
