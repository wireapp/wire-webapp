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

import {FC, useEffect} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {isDefined} from 'ts-extras';

import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import * as Icon from '../../../components/icon';
import {ServiceDetails} from '../../../components/panel/serviceDetails';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {IntegrationRepository} from '../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../repositories/integration/serviceEntity';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {generatePermissionHelpers} from '../../../repositories/user/userPermission';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../util/keyboardUtil';
import {ActionsViewModel} from '../../../viewModel/actionsViewModel';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';

interface GroupParticipantServiceProps {
  activeConversation: Conversation;
  actionsViewModel: ActionsViewModel;
  integrationRepository: IntegrationRepository;
  conversationRepository: ConversationRepository;
  teamRepository: TeamRepository;
  enableRemove: boolean;
  goToRoot: () => void;
  onBack: () => void;
  onClose: () => void;
  serviceEntity: ServiceEntity;
  selfUser: User;
  isAddMode?: boolean;
}

const GroupParticipantService: FC<GroupParticipantServiceProps> = ({
  activeConversation,
  actionsViewModel,
  integrationRepository,
  conversationRepository,
  teamRepository,
  enableRemove,
  goToRoot,
  onBack,
  onClose,
  serviceEntity,
  selfUser,
  isAddMode = false,
}) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    inTeam,
    isActiveParticipant,
    participating_user_ets: participatingUserEts,
  } = useKoSubscribableChildren(activeConversation, ['inTeam', 'isActiveParticipant', 'participating_user_ets']);
  const {teamRole} = useKoSubscribableChildren(selfUser, ['teamRole']);

  const {canChatWithServices} = generatePermissionHelpers(teamRole);

  const serviceUser = participatingUserEts.find(user => {
    if (serviceEntity.isService) {
      return user.serviceId === serviceEntity.id;
    }
    return user.id === serviceEntity.id;
  });

  const showActions = isActiveParticipant && serviceUser !== undefined && inTeam;

  const onOpen = (): void => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await actionsViewModel.open1to1ConversationWithService(serviceEntity);
    });
  };

  const onRemove = (user: User): void => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await actionsViewModel.removeFromConversation(activeConversation, user);
    });
    onBack();
  };

  const onAdd = (): void => {
    const serviceQualifiedId = serviceEntity.qualifiedId;
    if (serviceEntity.isService) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await integrationRepository.addServiceToExistingConversation(activeConversation, serviceEntity);
      });
    } else if (isDefined(serviceQualifiedId)) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await conversationRepository.addUsers(activeConversation, [{qualifiedId: serviceQualifiedId}]);
      });
    }
    goToRoot();
  };

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await integrationRepository.addProviderNameToParticipant(serviceEntity);
    });
  }, [integrationRepository, serviceEntity, fireAndForgetInvoker]);

  useEffect(() => {
    // Set the author of the Service / App to the name of the team the user is in
    const teamId = selfUser.teamId;
    const updateAuthor = serviceEntity.author;
    if (!isNullOrUndefined(teamId) && isDefined(updateAuthor)) {
      fireAndForgetInvoker.fireAndForget(async () => {
        const teamName = await teamRepository.getTeamNameById(teamId);
        updateAuthor(teamName);
      });
    }
  }, [serviceEntity, teamRepository, selfUser.teamId, fireAndForgetInvoker]);

  return (
    <div id="group-participant-service" className="panel__page group-participant">
      <PanelHeader onGoBack={onBack} goBackUie="go-back-group-participant" onClose={onClose} />

      <FadingScrollbar className="panel__content panel__content--fill">
        <ServiceDetails service={serviceEntity} />
      </FadingScrollbar>

      <div className="panel__footer">
        {showActions && (
          <>
            {canChatWithServices() && (
              <div
                role="button"
                tabIndex={TabIndex.FOCUSABLE}
                className="panel__action-item"
                data-uie-name="go-conversation"
                onClick={onOpen}
                onKeyDown={event => {
                  return handleKeyDown({
                    event,
                    callback: onOpen,
                    keys: [KEY.ENTER, KEY.SPACE],
                  });
                }}
              >
                <span className="panel__action-item__icon">
                  <Icon.MessageIcon />
                </span>

                <div className="panel__action-item__text">{translate('groupParticipantActionOpenConversation')}</div>
              </div>
            )}

            {enableRemove && (
              <div
                role="button"
                tabIndex={TabIndex.FOCUSABLE}
                className="panel__action-item"
                data-uie-name="do-remove"
                onClick={() => {
                  onRemove(serviceUser);
                }}
                onKeyDown={event => {
                  return handleKeyDown({
                    event,
                    callback: () => {
                      onRemove(serviceUser);
                    },
                    keys: [KEY.ENTER, KEY.SPACE],
                  });
                }}
              >
                <span className="panel__action-item__icon">
                  <Icon.MinusIcon />
                </span>

                <div className="panel__action-item__text">{translate('groupParticipantActionRemove')}</div>
              </div>
            )}
          </>
        )}

        {isAddMode && (
          <button
            className="button button-full button-text"
            onClick={onAdd}
            data-uie-name="do-add-service"
            type="button"
          >
            <span>{translate('addParticipantsConfirmLabel')}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export {GroupParticipantService};
