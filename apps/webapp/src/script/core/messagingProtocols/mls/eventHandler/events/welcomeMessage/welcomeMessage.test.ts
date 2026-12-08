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

import {describe, expect, it, vi} from 'vitest';
import {isNullOrUndefined} from '@sindresorhus/is';
import {ConversationMLSWelcomeEvent, CONVERSATION_EVENT} from '../../../../../../apiClient/event/conversationEvent';

import {ConversationId} from '@wireapp/core-crypto';

import {handleMLSWelcomeMessage} from './welcomeMessage';

import {NotificationSource} from '../../../../../notification/notificationSource.types';
import {MLSService, MLSServiceEvents} from '../../../mlsService/mlsService';

const mockParams = {
  event: {
    type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
    data: 'AQID',
  } as ConversationMLSWelcomeEvent,
  source: {} as NotificationSource,
  mlsService: {
    processWelcomeMessage: vi.fn().mockResolvedValue({
      copyBytes: vi.fn(() => {
        return Uint8Array.from([1, 2, 3]);
      }),
    } as unknown as ConversationId),
    scheduleKeyMaterialRenewal: vi.fn(),
    getEpoch: vi.fn(),
    emit: vi.fn(),
    logger: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  } as unknown as MLSService,
  dryRun: false,
};

describe('MLS welcomeMessage eventHandler', () => {
  describe('handleWelcomeMessage', () => {
    it('calls processWelcomeMessage and schedules periodic key material updates', async () => {
      await handleMLSWelcomeMessage(mockParams);
      expect(mockParams.mlsService.processWelcomeMessage).toHaveBeenCalledWith(Uint8Array.from([1, 2, 3]));
      expect(mockParams.mlsService.scheduleKeyMaterialRenewal).toHaveBeenCalled();
    });

    it('returns a eventHandlerResult', async () => {
      const eventHandlerResult = await handleMLSWelcomeMessage(mockParams);
      expect(eventHandlerResult).toBeDefined();
      if (isNullOrUndefined(eventHandlerResult)) {
        throw new Error('Expected an event handler result');
      }
      expect(eventHandlerResult.event).toEqual({data: 'AQID', type: 'conversation.mls-welcome'});
    });

    it('emits new epoch event after processing a welcome message', async () => {
      vi.spyOn(mockParams.mlsService, 'getEpoch').mockResolvedValue(1n);

      await handleMLSWelcomeMessage(mockParams);

      expect(mockParams.mlsService.emit).toHaveBeenCalledWith(MLSServiceEvents.NEW_EPOCH, {
        groupId: 'AQID',
        epoch: 1n,
      });
    });
  });
});
