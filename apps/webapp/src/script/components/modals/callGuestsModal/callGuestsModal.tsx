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

import React, {type FunctionComponent, useEffect, useId, useMemo, useState} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {getCallGuestsErrorKey, getInvitableUsers} from './callGuestsModalUtil';
import {
  buttonStyles,
  checkboxStyles,
  errorStyles,
  iconButtonStyles,
  modalBodyStyles,
  modalCloseButtonStyles,
  modalHeaderStyles,
  modalTitleStyles,
  searchInputStyles,
  sectionTitleStyles,
  textStyles,
  userListStyles,
  userNameStyles,
  userRowStyles,
} from './styles';
import {useCallGuestsModalStore} from './useCallGuestsModalStore';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {getRemainingCallGuestSlots} from '../../../repositories/calling/callGuestRules';
import {
  appCallGuestState,
  type CallGuestState,
  serializeCallGuestConversationId,
} from '../../../repositories/calling/callGuestState';
import type {CallingRepository} from '../../../repositories/calling/callingRepository';
import {CallState} from '../../../repositories/calling/callState';
import type {User} from '../../../repositories/entity/user/user';
import {TeamState} from '../../../repositories/team/teamState';
import type {UserRepository} from '../../../repositories/user/userRepository';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {handleEscDown} from '../../../util/keyboardUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import * as Icon from '../../icon';
import {ModalComponent} from '../modalComponent/modalComponent';

type CallGuestsModalProps = {
  readonly translate: Translate;
  readonly callingRepository: Pick<
    CallingRepository,
    'addCallGuests' | 'removeCallGuest' | 'getModalContainerAndRestoreFocusCallback'
  >;
  readonly userRepository: Pick<UserRepository, 'findUserById'>;
  readonly callGuestState?: CallGuestState;
  readonly teamState?: TeamState;
  readonly callState?: CallState;
};

type CallGuestsModalContentProps = Omit<CallGuestsModalProps, 'callGuestState' | 'teamState' | 'callState'> & {
  readonly conversationId: QualifiedId;
  readonly callGuestState: CallGuestState;
  readonly teamState: TeamState;
  readonly callState: CallState;
  readonly onClose: () => void;
};

const CallGuestsModalContent: FunctionComponent<CallGuestsModalContentProps> = ({
  translate,
  callingRepository,
  userRepository,
  callGuestState,
  teamState,
  callState,
  conversationId,
  onClose,
}) => {
  const searchInputId = useId();
  const [query, setQuery] = useState('');
  const [selectedUsers, setSelectedUsers] = useState<readonly User[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<ReturnType<typeof getCallGuestsErrorKey> | null>(null);

  // Re-renders whenever guests are added or removed, by anyone
  useKoSubscribableChildren(callGuestState, ['guestsByConversation']);
  const {teamUsers, maxCallGuests} = useKoSubscribableChildren(teamState, ['teamUsers', 'maxCallGuests']);

  // Subscribing to the calls closes the modal as soon as the call ends
  const {calls} = useKoSubscribableChildren(callState, ['calls']);
  const call = calls.find(candidate => {
    return matchQualifiedIds(candidate.conversation.qualifiedId, conversationId);
  });
  const conversationUsers = call?.conversation.participating_user_ets() ?? [];
  const guests = callGuestState.getGuests(conversationId);
  const remainingSlots = getRemainingCallGuestSlots(maxCallGuests, guests.length);
  const invitableUsers = getInvitableUsers({users: teamUsers, conversationUsers, guests, query});
  const canSelectMore = selectedUsers.length < remainingSlots;

  useEffect(() => {
    // The modal is only meaningful while the call goes on
    if (isNullOrUndefined(call)) {
      onClose();
    }
  }, [call, onClose]);

  const toggleUser = (user: User): void => {
    setSelectedUsers(previousUsers => {
      const isSelected = previousUsers.some(selectedUser => {
        return matchQualifiedIds(selectedUser.qualifiedId, user.qualifiedId);
      });
      if (isSelected) {
        return previousUsers.filter(selectedUser => {
          return !matchQualifiedIds(selectedUser.qualifiedId, user.qualifiedId);
        });
      }
      return previousUsers.length < remainingSlots ? [...previousUsers, user] : previousUsers;
    });
  };

  const runRequest = async (request: () => Promise<void>): Promise<void> => {
    setIsLoading(true);
    setErrorKey(null);
    try {
      await request();
    } catch (error: unknown) {
      setErrorKey(getCallGuestsErrorKey(error));
    } finally {
      setIsLoading(false);
    }
  };

  const addSelectedUsers = async (): Promise<void> => {
    await runRequest(async () => {
      await callingRepository.addCallGuests(
        conversationId,
        selectedUsers.map(user => {
          return user.qualifiedId;
        }),
      );
      setSelectedUsers([]);
      setQuery('');
    });
  };

  const removeGuest = async (guestId: QualifiedId): Promise<void> => {
    await runRequest(async () => {
      await callingRepository.removeCallGuest(conversationId, guestId);
    });
  };

  return (
    <>
      <div style={modalHeaderStyles}>
        <h2 style={modalTitleStyles} data-uie-name="call-guests-modal-title">
          {translate('callGuestsModalTitle')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          style={modalCloseButtonStyles}
          data-uie-name="do-close"
          aria-label={translate('callGuestsModalClose')}
        >
          <Icon.CloseIcon aria-hidden="true" />
        </button>
      </div>

      <div style={modalBodyStyles}>
        <p style={textStyles}>{translate('callGuestsDescription', {max: String(maxCallGuests)})}</p>

        <h3 style={sectionTitleStyles}>{translate('callGuestsCurrentGuests')}</h3>
        {guests.length === 0 ? (
          <p style={textStyles} data-uie-name="call-guests-empty">
            {translate('callGuestsNoGuests')}
          </p>
        ) : (
          <ul style={userListStyles} data-uie-name="call-guests-list">
            {guests.map(guest => {
              const name = userRepository.findUserById(guest.qualified_id)?.name() ?? '';
              return (
                <li key={serializeCallGuestConversationId(guest.qualified_id)} style={userRowStyles}>
                  <span style={userNameStyles} data-uie-name="call-guest-name">
                    {name}
                  </span>
                  <button
                    type="button"
                    style={iconButtonStyles}
                    disabled={isLoading}
                    onClick={async () => {
                      await removeGuest(guest.qualified_id);
                    }}
                    aria-label={translate('callGuestsRemoveAction', {name})}
                    title={translate('callGuestsRemoveAction', {name})}
                    data-uie-name="do-remove-call-guest"
                  >
                    <Icon.CloseIcon aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {remainingSlots > 0 && (
          <>
            <label htmlFor={searchInputId} style={sectionTitleStyles}>
              {translate('callGuestsSearchPlaceholder')}
            </label>
            <input
              id={searchInputId}
              type="search"
              style={searchInputStyles}
              value={query}
              placeholder={translate('callGuestsSearchPlaceholder')}
              onChange={event => {
                setQuery(event.target.value);
              }}
              data-uie-name="call-guests-search"
            />
            <ul style={userListStyles} data-uie-name="call-guests-candidates">
              {invitableUsers.map(user => {
                const isSelected = selectedUsers.some(selectedUser => {
                  return matchQualifiedIds(selectedUser.qualifiedId, user.qualifiedId);
                });
                const checkboxId = `call-guest-candidate-${user.qualifiedId.domain}-${user.qualifiedId.id}`;
                return (
                  <li key={serializeCallGuestConversationId(user.qualifiedId)} style={userRowStyles}>
                    <input
                      id={checkboxId}
                      type="checkbox"
                      style={checkboxStyles}
                      checked={isSelected}
                      disabled={isLoading || (!isSelected && !canSelectMore)}
                      onChange={() => {
                        toggleUser(user);
                      }}
                      data-uie-name="do-select-call-guest"
                    />
                    <label htmlFor={checkboxId} style={userNameStyles}>
                      {user.name()}
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {remainingSlots === 0 && <p style={textStyles}>{translate('callGuestsErrorLimitReached')}</p>}

        {errorKey !== null && (
          <p style={errorStyles} role="alert" data-uie-name="call-guests-error">
            {translate(errorKey)}
          </p>
        )}

        <Button
          type="button"
          disabled={isLoading || selectedUsers.length === 0}
          onClick={addSelectedUsers}
          style={buttonStyles}
          data-uie-name="do-add-call-guests"
        >
          {translate('callGuestsAddAction')}
        </Button>
        <Button
          type="button"
          variant={ButtonVariant.SECONDARY}
          onClick={onClose}
          style={buttonStyles}
          data-uie-name="do-close-call-guests"
        >
          {translate('callGuestsModalClose')}
        </Button>
      </div>
    </>
  );
};

/** Lets a member of a 1:1 call invite people into the call, or remove them from it */
export const CallGuestsModal: FunctionComponent<CallGuestsModalProps> = ({
  translate,
  callingRepository,
  userRepository,
  callGuestState = appCallGuestState,
  teamState = container.resolve(TeamState),
  callState = container.resolve(CallState),
}) => {
  const {conversationId, hide} = useCallGuestsModalStore();

  // The call may be shown in a detached window, the modal goes where the call is
  // Focus goes back to where it was (e.g. the call control) once the modal is closed
  const modalContext = useMemo(() => {
    return isNullOrUndefined(conversationId) ? undefined : callingRepository.getModalContainerAndRestoreFocusCallback();
  }, [callingRepository, conversationId]);
  const close = useMemo(() => {
    return modalContext?.restoreFocusCallback(hide) ?? hide;
  }, [modalContext, hide]);

  if (isNullOrUndefined(conversationId)) {
    return null;
  }

  return (
    <ModalComponent
      isShown
      container={modalContext?.container}
      onBgClick={close}
      data-uie-name="call-guests-modal"
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        return handleEscDown(event, close);
      }}
    >
      <CallGuestsModalContent
        key={serializeCallGuestConversationId(conversationId)}
        translate={translate}
        callingRepository={callingRepository}
        userRepository={userRepository}
        callGuestState={callGuestState}
        teamState={teamState}
        callState={callState}
        conversationId={conversationId}
        onClose={close}
      />
    </ModalComponent>
  );
};
