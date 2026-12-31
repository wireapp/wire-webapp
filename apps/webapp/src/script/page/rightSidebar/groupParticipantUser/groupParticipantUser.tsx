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

import {FC, useCallback, useEffect} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {amplify} from 'amplify';

import {DefaultConversationRoleName as DefaultRole} from '../../../apiClient/conversation/conversationRole';
import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import * as Icon from '../../../components/icon';
import {EnrichedFields} from '../../../components/panel/enrichedFields';
import {UserActions, Actions} from '../../../components/panel/userActions';
import {UserDetails} from '../../../components/panel/userDetails';
import {BaseToggle} from '../../../components/toggle/baseToggle';
import {ConversationRoleRepository} from '../../../repositories/conversation/conversationRoleRepository';
import type {
  MemberLeaveEvent,
  TeamMemberLeaveEvent,
} from '../../../repositories/conversation/eventBuilder/eventBuilder';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {ClientEvent} from '../../../repositories/event/client';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {TeamState} from '../../../repositories/team/teamState';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../util/keyboardUtil';
import {ActionsViewModel} from '../../../viewModel/actionsViewModel';
import {WebAppEvents} from '../../../webAppEvents';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';
import {PanelEntity} from '../rightSidebar';

interface GroupParticipantUserProps {
  onBack: (entity: PanelEntity) => void;
  onClose: () => void;
  showDevices: (entity: User) => void;
  goToRoot: () => void;
  currentUser: User;
  actionsViewModel: ActionsViewModel;
  activeConversation: Conversation;
  conversationRoleRepository: ConversationRoleRepository;
  teamRepository: TeamRepository;
  teamState: TeamState;
  selfUser: User;
  isFederated?: boolean;
}

const GroupParticipantUser: FC<GroupParticipantUserProps> = ({
  onBack,
  onClose,
  goToRoot,
  showDevices,
  currentUser,
  actionsViewModel,
  activeConversation,
  conversationRoleRepository,
  teamRepository,
  teamState,
  selfUser,
  isFederated = false,
}) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {isGroupOrChannel, isMeeting, roles} = useKoSubscribableChildren(activeConversation, [
    'isGroupOrChannel',
    'isMeeting',
    'roles',
  ]);
  const {isTemporaryGuest, isAvailable} = useKoSubscribableChildren(currentUser, ['isTemporaryGuest', 'isAvailable']);
  const {classifiedDomains, team, isTeam} = useKoSubscribableChildren(teamState, [
    'classifiedDomains',
    'team',
    'isTeam',
  ]);
  const {isActivatedAccount} = useKoSubscribableChildren(selfUser, ['isActivatedAccount']);

  const canChangeRole =
    !isMeeting &&
    conversationRoleRepository.canChangeParticipantRoles(activeConversation) &&
    !currentUser.isMe &&
    !isTemporaryGuest;

  const isAdmin = isGroupOrChannel && conversationRoleRepository.isUserGroupAdmin(activeConversation, currentUser);

  const toggleAdmin = async (): Promise<void> => {
    if (currentUser.isFederated) {
      return;
    }

    const newRole = isAdmin ? DefaultRole.WIRE_MEMBER : DefaultRole.WIRE_ADMIN;
    await conversationRoleRepository.setMemberConversationRole(activeConversation, currentUser.qualifiedId, newRole);

    roles[currentUser.id] = newRole;
    activeConversation.roles(roles);
  };

  const onUserAction = (action: Actions): void => {
    if (action === Actions.REMOVE) {
      onBack(activeConversation);
    }
  };

  const checkMemberLeave = useCallback(
    ({type, data}: MemberLeaveEvent | TeamMemberLeaveEvent) => {
      if (type === ClientEvent.CONVERSATION.TEAM_MEMBER_LEAVE && data.user_ids.includes(currentUser.id)) {
        goToRoot();
      }
    },
    [currentUser.id, goToRoot],
  );

  useEffect(() => {
    amplify.subscribe(WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND, checkMemberLeave);
  }, [checkMemberLeave]);

  useEffect(() => {
    if (currentUser.isDeleted) {
      goToRoot();
    }
  }, [currentUser, goToRoot]);

  useEffect(() => {
    const teamId = team.id;
    if (isNonEmptyString(teamId)) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await teamRepository.updateTeamMembersByIds(teamId, [currentUser.id], true);
      });
    }
  }, [currentUser, teamRepository, team, fireAndForgetInvoker]);

  useEffect(() => {
    if (isTemporaryGuest) {
      currentUser.checkGuestExpiration();
    }
  }, [isTemporaryGuest, currentUser]);

  return (
    <div id="group-participant-user" className="panel__page group-participant">
      <PanelHeader
        showBackArrow
        goBackUie="go-back-group-participant"
        onGoBack={() => {
          return onBack(activeConversation);
        }}
        onClose={onClose}
      />

      <FadingScrollbar className="panel__content">
        <UserDetails
          groupId={activeConversation?.groupId}
          participant={currentUser}
          badge={teamRepository.getRoleBadge(currentUser.id)}
          isGroupAdmin={isAdmin}
          classifiedDomains={classifiedDomains}
        />

        {!currentUser.isMe && isAvailable && (
          <div className="conversation-details__devices">
            <button
              className="panel__action-item"
              onClick={() => {
                return showDevices(currentUser);
              }}
              aria-label={translate('accessibility.conversationDetailsActionDevicesLabel')}
              data-uie-name="go-devices"
              type="button"
            >
              <span className="panel__action-item__icon">
                <Icon.DevicesIcon />
              </span>

              <span className="panel__action-item__text">{translate('conversationDetailsActionDevices')}</span>

              <Icon.ChevronRight className="chevron-right-icon" />
            </button>
          </div>
        )}

        {canChangeRole && isAvailable && (
          <>
            <div className="conversation-details__admin">
              <div
                tabIndex={TabIndex.FOCUSABLE}
                role="button"
                className="panel__action-item modal-style panel__action-button"
                data-uie-name="toggle-admin"
                aria-label={translate('accessibility.conversationDetailsActionGroupAdminLabel')}
                aria-pressed={isAdmin}
                onClick={toggleAdmin}
                onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
                  return handleKeyDown({
                    event,
                    callback: toggleAdmin,
                    keys: [KEY.ENTER, KEY.SPACE],
                  });
                }}
              >
                <span className="panel__action-item__icon">
                  <Icon.GroupAdminIcon />
                </span>

                <BaseToggle
                  isChecked={isAdmin}
                  setIsChecked={toggleAdmin}
                  toggleName={translate('conversationDetailsGroupAdmin')}
                  toggleId="admin"
                  isDisabled={currentUser.isFederated}
                />
              </div>
            </div>

            <p className="panel__info-text panel__item-offset" css={{padding: '16px'}} tabIndex={TabIndex.FOCUSABLE}>
              {translate('conversationDetailsGroupAdminInfo')}
            </p>
          </>
        )}

        {!isTemporaryGuest && (
          <EnrichedFields
            user={currentUser}
            showDomain={isFederated}
            showAvailability={isTeam && teamState.isInTeam(currentUser)}
          />
        )}

        <UserActions
          user={currentUser}
          conversation={activeConversation}
          actionsViewModel={actionsViewModel}
          onAction={onUserAction}
          isSelfActivated={isActivatedAccount}
          conversationRoleRepository={conversationRoleRepository}
          selfUser={selfUser}
        />
      </FadingScrollbar>
    </div>
  );
};

export {GroupParticipantUser};
