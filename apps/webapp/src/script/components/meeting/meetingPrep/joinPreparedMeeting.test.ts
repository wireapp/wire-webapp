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
import 'core-js/full/reflect';

import './../../../util/test/mock/wireEnvMock';

import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {task} from 'true-myth';

import type {JoinMeetingCallDeps} from '../joinMeetingCall';
import {joinPreparedMeeting} from './joinPreparedMeeting';
import type {CallingRepository} from '../../../repositories/calling/callingRepository';
import type {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import type {ConversationState} from '../../../repositories/conversation/conversationState';
import type {CallingViewModel} from '../../../viewModel/callingViewModel';
import {translateForTest} from '../../../util/test/translateForTest';
import {createConversationForTest} from '../../../repositories/entity/testSupport/conversationEntityTestSupport';

const qualifiedConversationId = {domain: 'example.com', id: 'meeting-conversation-id'};
const media = {cameraEnabled: false, microphoneEnabled: true};

const callNotEstablishedCopy = {
  description: 'offline',
  descriptionPoints: ['one', 'two', 'three'] as [string, string, string],
  title: 'not established',
  translate: translateForTest,
};

const createDeps = (startAudio: Mock): JoinMeetingCallDeps => {
  const conversation = createConversationForTest({
    conversationType: CONVERSATION_TYPE.REGULAR,
    protocol: CONVERSATION_PROTOCOL.MLS,
    conversationId: qualifiedConversationId,
    groupId: 'meeting-group-id',
  });

  return {
    conversationState: {
      findConversation: () => {
        return conversation;
      },
    } as unknown as ConversationState,
    conversationRepository: {
      safeGetConversationById: () => {
        return task.reject('not found');
      },
      safeEnsureConversationExists: () => {
        return task.resolve(undefined);
      },
    } as unknown as ConversationRepository,
    callingRepository: {
      findCall: () => {
        return undefined;
      },
    } as unknown as CallingRepository,
    callingViewModel: {
      callActions: {answer: vi.fn(), startAudio},
    } as unknown as CallingViewModel,
  };
};

describe('joinPreparedMeeting', () => {
  it('starts the call with the chosen camera and microphone', async () => {
    const startAudio = vi.fn().mockResolvedValue(true);

    const joined = await joinPreparedMeeting({
      deps: createDeps(startAudio),
      qualifiedConversationId,
      media,
      guardCall: startCall => {
        return startCall();
      },
      translate: translateForTest,
      callNotEstablishedCopy,
    });

    expect(joined).toBe(true);
    expect(startAudio).toHaveBeenCalledWith(expect.anything(), media);
  });

  it('does not start the call when the internet guard blocks it', async () => {
    const startAudio = vi.fn();

    const joined = await joinPreparedMeeting({
      deps: createDeps(startAudio),
      qualifiedConversationId,
      media,
      guardCall: () => {
        return undefined;
      },
      translate: translateForTest,
      callNotEstablishedCopy,
    });

    expect(joined).toBe(false);
    expect(startAudio).not.toHaveBeenCalled();
  });

  it('stays unjoined when starting the call resolves without a call', async () => {
    const startAudio = vi.fn().mockResolvedValue(false);

    const joined = await joinPreparedMeeting({
      deps: createDeps(startAudio),
      qualifiedConversationId,
      media,
      guardCall: startCall => {
        return startCall();
      },
      translate: translateForTest,
      callNotEstablishedCopy,
    });

    expect(joined).toBe(false);
    expect(startAudio).toHaveBeenCalledWith(expect.anything(), media);
  });
});
