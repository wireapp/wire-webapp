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

import {isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';

import * as Icon from '../../../../components/icon';
import type {MenuItem} from '../../../../components/panel/panelActions/panelActions';
import {Config} from '../../../../config';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import * as UserPermission from '../../../../repositories/user/userPermission';
import {ActionsViewModel} from '../../../../viewModel/actionsViewModel';
import {WebAppEvents} from '../../../../webAppEvents';
import type {RootContextValue} from '../../../rootProvider';

interface GetConversationActionsParams {
  conversationEntity: Conversation;
  actionsViewModel: ActionsViewModel;
  conversationRepository: ConversationRepository;
  teamRole: UserPermission.ROLE;
  isServiceMode?: boolean;
  isTeam?: boolean;
  isParticipantBlocked?: boolean;
  translate: RootContextValue['translate'];
  fireAndForgetInvoker: RootContextValue['fireAndForgetInvoker'];
}

const getConversationActions = ({
  conversationEntity,
  actionsViewModel,
  conversationRepository,
  teamRole,
  isServiceMode = false,
  isTeam = false,
  isParticipantBlocked = false,
  translate,
  fireAndForgetInvoker,
}: GetConversationActionsParams): MenuItem[] => {
  if (isNullOrUndefined(conversationEntity) || conversationEntity.isMeeting()) {
    return [];
  }

  const roleRepository = conversationRepository.conversationRoleRepository;

  const is1to1Action = conversationEntity.is1to1();
  const isSingleUser = is1to1Action || conversationEntity.isRequest();
  const userEntity = conversationEntity.firstUserEntity();

  const getNextConversation = (): Conversation | undefined => {
    return conversationRepository.getNextConversation(conversationEntity);
  };
  const userPermissions = UserPermission.generatePermissionHelpers(teamRole);

  const allMenuElements: {item: MenuItem; condition: boolean}[] = [
    {
      condition: userPermissions.canCreateGroupConversation() && is1to1Action && !isServiceMode,
      item: {
        click: () => {
          return amplify.publish(WebAppEvents.CONVERSATION.CREATE_GROUP, 'conversation_details', userEntity);
        },
        Icon: Icon.GroupIcon,
        identifier: 'go-create-group',
        label: translate('conversationDetailsActionCreateGroup'),
      },
    },
    {
      condition: !conversationEntity.is_archived(),
      item: {
        click: async () => {
          return actionsViewModel.archiveConversation(conversationEntity);
        },
        Icon: Icon.ArchiveIcon,
        identifier: 'do-archive',
        label: translate('conversationDetailsActionArchive'),
      },
    },
    {
      condition: conversationEntity.is_archived(),
      item: {
        click: async () => {
          return actionsViewModel.unarchiveConversation(conversationEntity);
        },
        Icon: Icon.ArchiveIcon,
        identifier: 'do-unarchive',
        label: translate('conversationsPopoverUnarchive'),
      },
    },
    {
      condition: conversationEntity.isRequest(),
      item: {
        click: async () => {
          if (isNullOrUndefined(userEntity)) {
            return;
          }
          fireAndForgetInvoker.fireAndForget(async () => {
            await actionsViewModel.cancelConnectionRequest(userEntity, true, getNextConversation());
          });
        },
        Icon: Icon.CloseIcon,
        identifier: 'do-cancel-request',
        label: translate('conversationDetailsActionCancelRequest'),
      },
    },
    {
      condition: conversationEntity.isClearable(),
      item: {
        click: () => {
          return actionsViewModel.clearConversation(conversationEntity);
        },
        Icon: Icon.EraserIcon,
        identifier: 'do-clear',
        label: translate('conversationDetailsActionClear'),
      },
    },
    {
      condition: isSingleUser && (userEntity?.isConnected() === true || userEntity?.isRequest() === true),
      item: {
        click: () => {
          if (isNullOrUndefined(userEntity)) {
            return;
          }
          fireAndForgetInvoker.fireAndForget(async () => {
            await actionsViewModel.blockUser(userEntity);
          });
        },
        Icon: Icon.BlockIcon,
        identifier: 'do-block',
        label: translate('conversationDetailsActionBlock'),
      },
    },
    {
      condition: isSingleUser && isParticipantBlocked,
      item: {
        click: () => {
          if (isNullOrUndefined(userEntity)) {
            return;
          }
          fireAndForgetInvoker.fireAndForget(async () => {
            await actionsViewModel.unblockUser(userEntity);
          });
        },
        Icon: Icon.BlockIcon,
        identifier: 'do-unblock',
        label: translate('conversationDetailsActionUnblock'),
      },
    },
    {
      condition: conversationEntity.isLeavable() && roleRepository.canLeaveGroup(conversationEntity),
      item: {
        click: async () => {
          return actionsViewModel.leaveConversation(conversationEntity);
        },
        Icon: Icon.LeaveIcon,
        identifier: 'do-leave',
        label: conversationEntity.isChannel()
          ? translate('channelDetailsActionLeave')
          : translate('groupDetailsActionLeave'),
      },
    },
    {
      condition:
        !isSingleUser &&
        isTeam &&
        roleRepository.canDeleteGroup(conversationEntity) &&
        !conversationEntity.isSelfUserRemoved() &&
        conversationEntity.inTeam(),
      item: {
        click: () => {
          return actionsViewModel.deleteConversation(conversationEntity);
        },
        Icon: Icon.DeleteIcon,
        identifier: 'do-delete',
        label: conversationEntity.isChannel()
          ? translate('channelDetailsActionDelete')
          : translate('groupDetailsActionDelete'),
      },
    },
    {
      condition:
        conversationEntity.isGroupOrChannel() &&
        conversationEntity.isSelfUserRemoved() &&
        Config.getConfig().FEATURE.ENABLE_REMOVE_GROUP_CONVERSATION,
      item: {
        click: () => {
          return actionsViewModel.removeConversation(conversationEntity);
        },
        Icon: Icon.CloseIcon,
        identifier: 'do-remove',
        label: translate('conversationDetailsActionDeleteForMe'),
      },
    },
  ];

  return allMenuElements
    .filter(menuElement => {
      return menuElement.condition;
    })
    .map(menuElement => {
      return menuElement.item;
    });
};

export {getConversationActions};
