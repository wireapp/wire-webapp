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
import '../../../util/test/mock/wireEnvMock';

import {act, renderHook} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {CONV_TYPE} from '@wireapp/avs';

import {useCallGuestsControl} from './useCallGuestsControl';

import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import {type CallGuestState, createCallGuestState} from '../../../repositories/calling/callGuestState';
import {Conversation} from '../../../repositories/entity/conversation';
import {TeamState} from '../../../repositories/team/teamState';
import {UserState} from '../../../repositories/user/userState';
import {translateForTest} from '../../../util/test/translateForTest';
import {useCallGuestsModalStore} from '../../modals/callGuestsModal/useCallGuestsModalStore';

const conversationId = {domain: 'wire.example', id: 'conversation-id'};

function createCallForTest({
  conversationType = CONV_TYPE.CONFERENCE_MLS,
  type = CONVERSATION_TYPE.ONE_TO_ONE,
  isSelfCallGuest = false,
}: {conversationType?: CONV_TYPE; type?: CONVERSATION_TYPE; isSelfCallGuest?: boolean} = {}): {
  conversation: Conversation;
  conversationType: CONV_TYPE;
  isSelfCallGuest: boolean;
} {
  const conversation = new Conversation(
    conversationId.id,
    conversationId.domain,
    CONVERSATION_PROTOCOL.MLS,
    translateForTest,
  );
  conversation.type(type);
  return {conversation, conversationType, isSelfCallGuest};
}

function createTeamState(status = FEATURE_STATUS.ENABLED): TeamState {
  const teamState = new TeamState(new UserState());
  teamState.teamFeatures({callInvitations: {status, config: {maxGuests: 2}}});
  return teamState;
}

function createSupportedCallGuestState(): CallGuestState {
  const callGuestState = createCallGuestState();
  callGuestState.isSupportedByBackend(true);
  return callGuestState;
}

describe('useCallGuestsControl', () => {
  it('is shown in a 1:1 conference when call invitations are enabled', () => {
    const call = createCallForTest();
    const teamState = createTeamState();
    const callGuestState = createSupportedCallGuestState();
    const {result} = renderHook(() => {
      return useCallGuestsControl(call, teamState, callGuestState);
    });

    expect(result.current.isVisible).toBe(true);
    expect(result.current.hasGuests).toBe(false);
  });

  it.each([
    ['the feature is disabled', createCallForTest(), FEATURE_STATUS.DISABLED],
    ['the call is direct', createCallForTest({conversationType: CONV_TYPE.ONEONONE}), FEATURE_STATUS.ENABLED],
    ['the conversation is a group', createCallForTest({type: CONVERSATION_TYPE.REGULAR}), FEATURE_STATUS.ENABLED],
  ])('is hidden when %s', (_reason, call, status) => {
    const teamState = createTeamState(status);
    const callGuestState = createSupportedCallGuestState();
    const {result} = renderHook(() => {
      return useCallGuestsControl(call, teamState, callGuestState);
    });

    expect(result.current.isVisible).toBe(false);
  });

  it('is hidden when the backend does not support call guests', () => {
    const call = createCallForTest();
    const teamState = createTeamState();
    const callGuestState = createCallGuestState();
    const {result} = renderHook(() => {
      return useCallGuestsControl(call, teamState, callGuestState);
    });

    expect(result.current.isVisible).toBe(false);
  });

  it('is hidden for a call guest', () => {
    const call = createCallForTest({isSelfCallGuest: true});
    const callGuestState = createSupportedCallGuestState();
    const teamState = createTeamState();

    const {result} = renderHook(() => {
      return useCallGuestsControl(call, teamState, callGuestState);
    });

    expect(result.current.isVisible).toBe(false);
  });

  it('reflects added guests and opens the guest management', () => {
    const call = createCallForTest();
    const callGuestState = createSupportedCallGuestState();
    const teamState = createTeamState();
    const {result} = renderHook(() => {
      return useCallGuestsControl(call, teamState, callGuestState);
    });

    act(() => {
      callGuestState.addGuests(conversationId, [
        {
          qualified_id: {domain: 'wire.example', id: 'guest-id'},
          inviter: {domain: 'wire.example', id: 'inviter-id'},
          created_at: '2026-12-22T10:00:00.000Z',
          expires_at: '2026-12-22T11:00:00.000Z',
        },
      ]);
    });
    act(() => {
      result.current.openCallGuests();
    });

    expect(result.current.hasGuests).toBe(true);
    expect(useCallGuestsModalStore.getState().conversationId).toEqual(conversationId);
    useCallGuestsModalStore.getState().hide();
  });
});
