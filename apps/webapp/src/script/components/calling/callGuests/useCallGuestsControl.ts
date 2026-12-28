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

import type ko from 'knockout';

import type {CONV_TYPE} from '@wireapp/avs';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {canManageCallGuests} from '../../../repositories/calling/callGuestRules';
import {appCallGuestState, type CallGuestState} from '../../../repositories/calling/callGuestState';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {useCallGuestsModalStore} from '../../modals/callGuestsModal/useCallGuestsModalStore';

/**
 * The parts of a call the control needs.
 * Structural types keep this module out of the dependency cycles of the call and team entities.
 */
type CallGuestsControlCall = {
  readonly conversationType: CONV_TYPE;
  readonly isSelfCallGuest: boolean;
  readonly conversation: {
    readonly qualifiedId: QualifiedId;
    readonly is1to1: ko.Subscribable<boolean>;
  };
};

type CallGuestsControlTeamState = {
  readonly isCallInvitationsEnabled: ko.Subscribable<boolean>;
};

type CallGuestsControl = {
  /** Whether the self user can add or remove guests of the call */
  readonly isVisible: boolean;
  readonly hasGuests: boolean;
  readonly openCallGuests: () => void;
};

/** State and action of the call control that lets the members of a 1:1 call invite guests into it */
export const useCallGuestsControl = (
  call: CallGuestsControlCall,
  teamState: CallGuestsControlTeamState,
  callGuestState: CallGuestState = appCallGuestState,
): CallGuestsControl => {
  const {conversation} = call;
  const {is1to1} = useKoSubscribableChildren(conversation, ['is1to1']);
  const {isCallInvitationsEnabled} = useKoSubscribableChildren(teamState, ['isCallInvitationsEnabled']);
  // Subscribing to the guests re-renders the control whenever guests are added or removed
  const {isSupportedByBackend} = useKoSubscribableChildren(callGuestState, [
    'guestsByConversation',
    'isSupportedByBackend',
  ]);

  const isVisible = canManageCallGuests({
    conversationType: call.conversationType,
    isOneToOneConversation: is1to1,
    isSelfCallGuest: call.isSelfCallGuest,
    isCallInvitationsEnabled,
    isSupportedByBackend,
  });
  return {
    isVisible,
    hasGuests: callGuestState.getGuests(conversation.qualifiedId).length > 0,
    openCallGuests: () => {
      useCallGuestsModalStore.getState().show(conversation.qualifiedId);
    },
  };
};
