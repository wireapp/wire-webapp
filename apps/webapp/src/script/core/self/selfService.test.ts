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

import {nodePlatform} from '../../apiClient/shims/node/platform';

import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

import {APIClient} from '../../apiClient/apiClient';

import {SelfService} from './selfService';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../commons/util/testUtils';

const BASE_URL = 'mock-backend.wire.com';
const MOCK_BACKEND = {
  name: 'mock',
  rest: `https://${BASE_URL}`,
  ws: `wss://${BASE_URL}`,
};

describe('SelfService', () => {
  describe('putSupportedProtocols', () => {
    let apiClient: APIClient;

    beforeEach(() => {
      apiClient = new APIClient({
        platform: nodePlatform,
        urls: MOCK_BACKEND,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
      });
      apiClient.backendFeatures.supportsMLS = true;
    });

    afterEach(() => {
      apiClient.dispose();
    });

    it('updates the list of self supported protocols', async () => {
      const selfService = new SelfService(apiClient);

      const supportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      vi.spyOn(apiClient.api.self, 'putSupportedProtocols').mockResolvedValue(undefined);

      await selfService.putSupportedProtocols(supportedProtocols);

      expect(apiClient.api.self.putSupportedProtocols).toHaveBeenCalledWith(supportedProtocols);
    });

    it('throws if supported protocols list is not provided', async () => {
      const selfService = new SelfService(apiClient);

      const supportedProtocols = undefined as any;

      vi.spyOn(apiClient.api.self, 'putSupportedProtocols').mockResolvedValue(undefined);

      await expect(() => {
        return selfService.putSupportedProtocols(supportedProtocols);
      }).rejects.toThrow('Supported protocols must be a non-empty protocols list');
    });

    it('throws if supported protocols list is empty', async () => {
      const selfService = new SelfService(apiClient);

      const supportedProtocols: CONVERSATION_PROTOCOL[] = [];

      vi.spyOn(apiClient.api.self, 'putSupportedProtocols').mockResolvedValue(undefined);

      await expect(() => {
        return selfService.putSupportedProtocols(supportedProtocols);
      }).rejects.toThrow('Supported protocols must be a non-empty protocols list');
    });
  });
});
