/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {nodePlatform} from '../../shims/node/platform';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {AxiosResponse} from 'axios';

import {randomUUID} from 'crypto';

import {ConversationAPI} from './conversationApi';

import {AccessTokenStore} from '../../auth/accessTokenStore';
import {HttpClient} from '../../http/httpClient';

const reportedDetachedErrors: unknown[] = [];
const fireAndForgetInvokerForTest = createFireAndForgetInvoker({
  reportError(error: unknown) {
    reportedDetachedErrors.push(error);
  },
});

const domain = 'https://test.zinfra.io';
const testConfig = {urls: {rest: domain, ws: '', name: 'test'}};
const mockedAccessTokenStore: Partial<AccessTokenStore> = {
  accessTokenData: {
    access_token: 'test',
    expires_in: 900,
    token_type: 'Bearer',
    user: 'aaf9a833-ef30-4c22-86a0-9adc8a15b3b4',
  },
};

function generateQualifiedId(): {domain: string; id: ReturnType<typeof randomUUID>} {
  return {domain, id: randomUUID()};
}

function createConversationApiWithClientForTest(): {client: HttpClient; conversationApi: ConversationAPI} {
  const client = new HttpClient(testConfig, mockedAccessTokenStore as AccessTokenStore, {
    cookie: nodePlatform.cookie,
    fireAndForgetInvoker: fireAndForgetInvokerForTest,
  });

  vi.spyOn(client, 'sendJSON').mockImplementation(() => {
    return Promise.resolve<AxiosResponse>({
      status: 200,
      data: {},
    } as AxiosResponse);
  });

  const conversationApi = new ConversationAPI(client, {
    domain,
    version: 5,
    federationEndpoints: true,
    isFederated: true,
    supportsGuestLinksWithPassword: true,
    supportsMLS: true,
  });

  return {client, conversationApi};
}

function createConversationApiForTest(): ConversationAPI {
  return createConversationApiWithClientForTest().conversationApi;
}

describe('ConversationAPI', () => {
  afterEach(async () => {
    await fireAndForgetInvokerForTest.waitUntilAllSettled();
    expect(reportedDetachedErrors.splice(0)).toEqual([]);
  });

  describe('getConversationList', () => {
    it('returns a full list of conversations', async () => {
      const conversationApi = createConversationApiForTest();
      const allIds = Array.from({length: 10}, generateQualifiedId);
      vi.spyOn(conversationApi, 'getQualifiedConversationIds').mockResolvedValueOnce(allIds);
      vi.spyOn(conversationApi, 'getConversationsByQualifiedIds');

      await conversationApi.getConversationList();

      expect(conversationApi.getConversationsByQualifiedIds).toHaveBeenCalledWith(allIds);
    });

    it('filters out conversation ids that should be skipped', async () => {
      const conversationApi = createConversationApiForTest();
      const idsToSkip = [generateQualifiedId(), generateQualifiedId()];
      const ids = Array.from({length: 10}, generateQualifiedId);
      const allIds = [...idsToSkip, ...ids];
      vi.spyOn(conversationApi, 'getQualifiedConversationIds').mockResolvedValueOnce(allIds);
      vi.spyOn(conversationApi, 'getConversationsByQualifiedIds');

      await conversationApi.getConversationList(idsToSkip);

      expect(conversationApi.getConversationsByQualifiedIds).toHaveBeenCalledWith(ids);
    });
  });

  describe('message posts', () => {
    let client: HttpClient;
    let conversationApi: ConversationAPI;

    beforeEach(() => {
      ({client, conversationApi} = createConversationApiWithClientForTest());
    });

    const otrMessage = {recipients: [], sender: {client: 0}} as unknown as Parameters<
      typeof conversationApi.postOTRMessage
    >[2];

    it.each([
      [
        'Proteus',
        () => {
          return conversationApi.postOTRMessage('conversation-id', 'domain', otrMessage);
        },
        'sendProtocolBuffer',
      ],
      [
        'MLS',
        () => {
          return conversationApi.postMlsMessage(new Uint8Array([1]));
        },
        'sendProtocolMls',
      ],
    ] as const)('keeps the default retries for %s messages', async (_protocol, post, method) => {
      const send = vi.spyOn(client, method).mockResolvedValue({data: {}} as AxiosResponse);

      await post();

      const [config] = send.mock.calls[0];
      expect(config['axios-retry']).toBeUndefined();
      expect(config.requestOptions).toBeUndefined();
    });

    it.each([
      [
        'Proteus',
        () => {
          return conversationApi.postOTRMessage('conversation-id', 'domain', otrMessage, {failFast: true});
        },
        'sendProtocolBuffer',
      ],
      [
        'MLS',
        () => {
          return conversationApi.postMlsMessage(new Uint8Array([1]), {failFast: true});
        },
        'sendProtocolMls',
      ],
    ] as const)('makes a single attempt for fail-fast %s messages', async (_protocol, post, method) => {
      const send = vi.spyOn(client, method).mockResolvedValue({data: {}} as AxiosResponse);

      await post();

      const [config] = send.mock.calls[0];
      expect(config['axios-retry']).toEqual({retries: 0});
      expect(config.requestOptions).toEqual({skipIncrementalRetryBackoff: true});
    });
  });
});
