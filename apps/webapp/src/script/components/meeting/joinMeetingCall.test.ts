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
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {STATE as CALL_STATE, CALL_TYPE, CONV_TYPE} from '@wireapp/avs';
import {asyncNoop} from 'noop-esm';
import {task} from 'true-myth';

import {joinMeetingCall, joinMeetingCallErrors, type JoinMeetingCallDeps} from './joinMeetingCall';
import {unwrapErr} from '../../util/test/resultTestSupport';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';
import {Call} from '../../repositories/calling/call';
import type {Conversation} from '../../repositories/entity/conversation';
import type {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import type {ConversationState} from '../../repositories/conversation/conversationState';
import type {CallingRepository} from '../../repositories/calling/callingRepository';
import type {CallingViewModel} from '../../viewModel/callingViewModel';
import {createMediaDevicesHandlerForTest} from '../../repositories/media/testSupport/mediaDevicesHandlerTestSupport';
import {createConversationForTest} from '../../repositories/entity/testSupport/conversationEntityTestSupport';
import {Participant} from '../../repositories/calling/participant';
import {User} from '../../repositories/entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';

const qualifiedConversationId = {domain: 'example.com', id: 'meeting-conversation-id'};
const media = {cameraEnabled: true, microphoneEnabled: false};

const createMeetingConversation = (): Conversation => {
  return createConversationForTest({
    conversationType: CONVERSATION_TYPE.REGULAR,
    protocol: CONVERSATION_PROTOCOL.MLS,
    conversationId: qualifiedConversationId,
    groupId: 'meeting-group-id',
  });
};

const createIncomingCall = (conversation: Conversation): Call => {
  const selfUser = new User('', '', translateForTest);
  selfUser.isMe = true;
  const selfParticipant = new Participant(selfUser, 'client1');
  const call = new Call(
    {domain: 'caller.com', id: 'caller-id'},
    conversation,
    CONV_TYPE.CONFERENCE_MLS,
    selfParticipant,
    CALL_TYPE.NORMAL,
    createMediaDevicesHandlerForTest(),
  );
  call.state(CALL_STATE.INCOMING);
  return call;
};

const createDeps = (overrides: Partial<JoinMeetingCallDeps> = {}): JoinMeetingCallDeps => {
  const conversation = createMeetingConversation();

  const conversationState = {
    findConversation: () => {
      return conversation;
    },
  } as unknown as ConversationState;

  const conversationRepository = {
    safeGetConversationById: () => {
      return task.reject('not found');
    },
    safeEnsureConversationExists: () => {
      return task.resolve(undefined);
    },
  } as unknown as ConversationRepository;

  const callingRepository = {
    findCall: () => {
      return undefined;
    },
  } as unknown as CallingRepository;

  const callingViewModel = {
    callActions: {
      answer: asyncNoop,
      startAudio: asyncNoop,
    },
  } as unknown as CallingViewModel;

  return {
    conversationState,
    conversationRepository,
    callingRepository,
    callingViewModel,
    ...overrides,
  };
};

describe('joinMeetingCall', () => {
  registerCallCanvasContextForTest({afterEach, beforeEach});

  it('starts an outgoing call when the meeting conversation is found locally and no incoming call exists', async () => {
    const startAudio = vi.fn().mockResolvedValue(true);
    const answer = vi.fn().mockResolvedValue(true);
    const deps = createDeps({
      callingViewModel: {
        callActions: {answer, startAudio},
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isOk && result.value).toBe(true);
    expect(startAudio).toHaveBeenCalledTimes(1);
    expect(answer).not.toHaveBeenCalled();
  });

  it('ensures the MLS group exists locally before starting the call', async () => {
    const conversation = createMeetingConversation();
    const startAudio = vi.fn().mockResolvedValue(true);
    const safeEnsureConversationExists = vi.fn(() => {
      return task.resolve(undefined);
    });

    const deps = createDeps({
      conversationState: {
        findConversation: () => {
          return conversation;
        },
      } as unknown as ConversationState,
      conversationRepository: {
        safeGetConversationById: () => {
          return task.reject('not found');
        },
        safeEnsureConversationExists,
      } as unknown as ConversationRepository,
      callingViewModel: {
        callActions: {answer: vi.fn(), startAudio},
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isOk && result.value).toBe(true);
    expect(safeEnsureConversationExists).toHaveBeenCalledWith({
      conversationId: conversation.qualifiedId,
      groupId: conversation.groupId,
    });
    expect(startAudio).toHaveBeenCalledWith(conversation, media);
  });

  it('returns joinFailed when ensuring the MLS group fails', async () => {
    const conversation = createMeetingConversation();
    const startAudio = vi.fn().mockResolvedValue(true);

    const deps = createDeps({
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
          return task.reject(new Error('mls missing'));
        },
      } as unknown as ConversationRepository,
      callingViewModel: {
        callActions: {answer: vi.fn(), startAudio},
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(joinMeetingCallErrors.joinFailed);
    expect(startAudio).not.toHaveBeenCalled();
  });

  it('answers an incoming call when one exists in the meeting conversation', async () => {
    const conversation = createMeetingConversation();
    const incomingCall = createIncomingCall(conversation);
    const startAudio = vi.fn().mockResolvedValue(true);
    const answer = vi.fn().mockResolvedValue(true);

    const deps = createDeps({
      conversationState: {
        findConversation: () => {
          return conversation;
        },
      } as unknown as ConversationState,
      callingRepository: {
        findCall: () => {
          return incomingCall;
        },
      } as unknown as CallingRepository,
      callingViewModel: {
        callActions: {answer, startAudio},
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isOk && result.value).toBe(true);
    expect(answer).toHaveBeenCalledWith(incomingCall, media);
    expect(startAudio).not.toHaveBeenCalled();
  });

  it('fetches the conversation when it is not available locally', async () => {
    const conversation = createMeetingConversation();
    const startAudio = vi.fn().mockResolvedValue(true);
    const findConversation = vi.fn(() => {
      return undefined;
    });
    const safeGetConversationById = vi.fn(() => {
      return task.resolve(conversation);
    });
    const safeEnsureConversationExists = vi.fn(() => {
      return task.resolve(undefined);
    });

    const deps = createDeps({
      conversationState: {
        findConversation,
      } as unknown as ConversationState,
      conversationRepository: {
        safeGetConversationById,
        safeEnsureConversationExists,
      } as unknown as ConversationRepository,
      callingViewModel: {
        callActions: {answer: vi.fn(), startAudio},
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isOk && result.value).toBe(true);
    expect(findConversation).toHaveBeenCalledWith(qualifiedConversationId);
    expect(safeGetConversationById).toHaveBeenCalledWith(qualifiedConversationId);
    expect(safeEnsureConversationExists).toHaveBeenCalledWith({
      conversationId: conversation.qualifiedId,
      groupId: conversation.groupId,
    });
    expect(startAudio).toHaveBeenCalledWith(conversation, media);
  });

  it('returns conversationNotFound when the conversation cannot be resolved', async () => {
    const deps = createDeps({
      conversationState: {
        findConversation: () => {
          return undefined;
        },
      } as unknown as ConversationState,
      conversationRepository: {
        safeGetConversationById: () => {
          return task.reject('not found');
        },
      } as unknown as ConversationRepository,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(joinMeetingCallErrors.conversationNotFound);
  });

  it('reports that the call was not joined when startAudio resolves without starting one', async () => {
    const deps = createDeps({
      callingViewModel: {
        callActions: {
          answer: vi.fn(),
          startAudio: vi.fn().mockResolvedValue(false),
        },
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isOk && result.value).toBe(false);
  });

  it('returns joinFailed when startAudio rejects', async () => {
    const deps = createDeps({
      callingViewModel: {
        callActions: {
          answer: vi.fn(),
          startAudio: vi.fn(async () => {
            throw new Error('start failed');
          }),
        },
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(joinMeetingCallErrors.joinFailed);
  });

  it('returns joinFailed when answer rejects', async () => {
    const conversation = createMeetingConversation();
    const incomingCall = createIncomingCall(conversation);

    const deps = createDeps({
      callingRepository: {
        findCall: () => {
          return incomingCall;
        },
      } as unknown as CallingRepository,
      callingViewModel: {
        callActions: {
          answer: vi.fn(async () => {
            throw new Error('answer failed');
          }),
          startAudio: vi.fn(),
        },
      } as unknown as CallingViewModel,
    });

    const result = await joinMeetingCall(deps, qualifiedConversationId, media);

    expect(result.isErr).toBe(true);
    expect(unwrapErr(result)).toBe(joinMeetingCallErrors.joinFailed);
  });
});
