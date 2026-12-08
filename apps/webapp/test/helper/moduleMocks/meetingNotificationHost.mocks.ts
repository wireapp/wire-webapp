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

import {fn} from '@vitest/spy';
import type {Mock} from '@vitest/spy';

import type {useJoinMeetingCall} from '../../../src/script/components/meeting/useJoinMeetingCall';

type VitestMockingApi = typeof import('vitest').vi;
type JoinMeetingCallResult = ReturnType<typeof useJoinMeetingCall>;
type JoinMeetingFunction = JoinMeetingCallResult['joinMeeting'];

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

function createJoinMeetingCallResult(): JoinMeetingCallResult {
  return {
    joinMeeting: fn<JoinMeetingFunction>(),
    isJoinDisabled: false,
    isCallActive: false,
    isCallConnecting: false,
    isJoining: false,
  };
}

function createJoinMeetingCallMock(): {readonly useJoinMeetingCall: Mock<typeof useJoinMeetingCall>} {
  const useJoinMeetingCallMock = fn<typeof useJoinMeetingCall>();
  useJoinMeetingCallMock.mockReturnValue(createJoinMeetingCallResult());

  return {useJoinMeetingCall: useJoinMeetingCallMock};
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/meeting/useJoinMeetingCall', createJoinMeetingCallMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/components/meeting/useJoinMeetingCall', createJoinMeetingCallMock);
} else {
  throw new Error('Expected Jest or Vitest to register the meeting call hook mock');
}
