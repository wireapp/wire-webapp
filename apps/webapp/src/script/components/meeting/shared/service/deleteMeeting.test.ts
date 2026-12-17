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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {task} from 'true-myth';

import type {MeetingServiceDeps} from '../../meetingStore/meetingStoreDeps';
import {meetingSubmitErrors} from '../../meetingSubmitErrors';
import type {CallingRepository} from '../../../../repositories/calling/callingRepository';
import type {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import type {MeetingsRepository} from '../../../../repositories/meetings/meetingsRepository';
import {unwrapErr} from '../../../../util/test/resultTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';

import {deleteMeetingForAll, deleteMeetingForMe} from './deleteMeeting';

const meetingId = {id: 'meeting-id', domain: 'example.com'};
const qualifiedConversation = {id: 'conversation-id', domain: 'example.com'};
const command = {meetingId, qualifiedConversation};

const clock = createDeterministicClock({
  initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-15T13:00:00.000Z')) * 1_000n,
});

const createConversation = (): Conversation => {
  const conversation = new Conversation(
    qualifiedConversation.id,
    qualifiedConversation.domain,
    CONVERSATION_PROTOCOL.MLS,
    translateForTest,
  );
  conversation.groupId = 'group-id';
  return conversation;
};

const createDeps = ({
  safeGetConversationById = vi.fn().mockReturnValue(task.resolve(createConversation())),
  leaveConversation = vi.fn().mockResolvedValue(undefined),
  deleteConversationLocally = vi.fn().mockResolvedValue(undefined),
  deleteMeeting = vi.fn().mockReturnValue(task.resolve(undefined)),
  findCall = vi.fn().mockReturnValue(undefined),
  leaveCall = vi.fn(),
}: {
  safeGetConversationById?: Mock;
  leaveConversation?: Mock;
  deleteConversationLocally?: Mock;
  deleteMeeting?: Mock;
  findCall?: Mock;
  leaveCall?: Mock;
} = {}): {
  deps: MeetingServiceDeps;
  leaveCall: Mock;
  leaveConversation: Mock;
  deleteConversationLocally: Mock;
  deleteMeeting: Mock;
  safeGetConversationById: Mock;
} => {
  const conversationRepository = {
    safeGetConversationById,
    leaveConversation,
    deleteConversationLocally,
  } as unknown as ConversationRepository;

  const callingRepository = {
    findCall,
    leaveCall,
  } as unknown as CallingRepository;

  const meetingsRepository = {
    deleteMeeting,
  } as unknown as MeetingsRepository;

  return {
    deps: {
      conversationRepository,
      callingRepository,
      meetingsRepository,
      clock,
      deviceTimeZone: {ianaTimeZoneId: 'Europe/Berlin'},
    },
    leaveCall,
    leaveConversation,
    deleteConversationLocally,
    deleteMeeting,
    safeGetConversationById,
  };
};

describe('deleteMeetingForMe', () => {
  it('leaves the call before leaving the conversation when in a call', async () => {
    const leaveConversation = vi.fn().mockResolvedValue(undefined);
    const leaveCall = vi.fn();
    const callOrder: string[] = [];

    leaveCall.mockImplementation(() => {
      callOrder.push('leaveCall');
    });
    leaveConversation.mockImplementation(async () => {
      callOrder.push('leaveConversation');
    });

    const {deps} = createDeps({
      findCall: vi.fn().mockReturnValue({}),
      leaveCall,
      leaveConversation,
    });

    const result = await deleteMeetingForMe(command, deps);

    expect(result.isOk).toBe(true);
    expect(callOrder).toEqual(['leaveCall', 'leaveConversation']);
  });

  it('skips leaveCall when not in a call', async () => {
    const leaveCall = vi.fn();
    const {deps} = createDeps({leaveCall});

    const result = await deleteMeetingForMe(command, deps);

    expect(result.isOk).toBe(true);
    expect(leaveCall).not.toHaveBeenCalled();
  });

  it('leaves the conversation for the command qualifiedConversation', async () => {
    const leaveConversation = vi.fn().mockResolvedValue(undefined);
    const conversation = createConversation();
    const {deps, safeGetConversationById} = createDeps({
      safeGetConversationById: vi.fn().mockReturnValue(task.resolve(conversation)),
      leaveConversation,
    });

    const result = await deleteMeetingForMe(command, deps);

    expect(result.isOk).toBe(true);
    expect(safeGetConversationById).toHaveBeenCalledWith(qualifiedConversation);
    expect(leaveConversation).toHaveBeenCalledWith(conversation);
  });

  it('returns leaveConversationFailed when leaving the conversation fails', async () => {
    const {deps} = createDeps({
      leaveConversation: vi.fn().mockRejectedValue(new Error('leave failed')),
    });

    const result = await deleteMeetingForMe(command, deps);

    expect(unwrapErr(result)).toBe(meetingSubmitErrors.leaveConversationFailed);
  });

  it('returns leaveConversationFailed when remote conversation fetch fails', async () => {
    const leaveConversation = vi.fn().mockResolvedValue(undefined);
    const {deps} = createDeps({
      safeGetConversationById: vi.fn().mockReturnValue(task.reject(new Error('not found'))),
      leaveConversation,
    });

    const result = await deleteMeetingForMe(command, deps);

    expect(unwrapErr(result)).toBe(meetingSubmitErrors.leaveConversationFailed);
    expect(leaveConversation).not.toHaveBeenCalled();
  });
});

describe('deleteMeetingForAll', () => {
  it('deletes the meeting then removes the conversation locally', async () => {
    const {deps, deleteConversationLocally, deleteMeeting} = createDeps();

    const result = await deleteMeetingForAll(command, deps);

    expect(result.isOk).toBe(true);
    expect(deleteMeeting).toHaveBeenCalledWith(meetingId);
    expect(deleteConversationLocally).toHaveBeenCalledWith(qualifiedConversation, true);
  });

  it('leaves the call before deleting when in a call', async () => {
    const leaveCall = vi.fn();
    const callOrder: string[] = [];
    const deleteMeeting = vi.fn().mockImplementation(() => {
      callOrder.push('deleteMeeting');
      return task.resolve(undefined);
    });
    leaveCall.mockImplementation(() => {
      callOrder.push('leaveCall');
    });

    const {deps} = createDeps({
      findCall: vi.fn().mockReturnValue({}),
      leaveCall,
      deleteMeeting,
    });

    const result = await deleteMeetingForAll(command, deps);

    expect(result.isOk).toBe(true);
    expect(callOrder).toEqual(['leaveCall', 'deleteMeeting']);
  });

  it('calls deleteMeeting before removing the conversation locally', async () => {
    const callOrder: string[] = [];
    const deleteMeeting = vi.fn().mockImplementation(() => {
      callOrder.push('deleteMeeting');
      return task.resolve(undefined);
    });
    const deleteConversationLocally = vi.fn().mockImplementation(async () => {
      callOrder.push('deleteConversationLocally');
    });

    const {deps} = createDeps({deleteMeeting, deleteConversationLocally});

    const result = await deleteMeetingForAll(command, deps);

    expect(result.isOk).toBe(true);
    expect(callOrder).toEqual(['deleteMeeting', 'deleteConversationLocally']);
  });

  it('does not remove the conversation locally when deleteMeeting fails', async () => {
    const deleteConversationLocally = vi.fn().mockResolvedValue(undefined);
    const {deps} = createDeps({
      deleteConversationLocally,
      deleteMeeting: vi.fn().mockReturnValue(task.reject(new Error('delete failed'))),
    });

    const result = await deleteMeetingForAll(command, deps);

    expect(unwrapErr(result)).toBe(meetingSubmitErrors.deleteFailed);
    expect(deleteConversationLocally).not.toHaveBeenCalled();
  });

  it('returns deleteSucceededButLocalCleanupFailed when deleteMeeting succeeds but local cleanup fails', async () => {
    const {deps} = createDeps({
      deleteConversationLocally: vi.fn().mockRejectedValue(new Error('local cleanup failed')),
    });

    const result = await deleteMeetingForAll(command, deps);

    expect(unwrapErr(result)).toBe(meetingSubmitErrors.deleteSucceededButLocalCleanupFailed);
  });
});
