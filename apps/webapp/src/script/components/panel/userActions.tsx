/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {useId, type FunctionComponent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {container} from 'tsyringe';

import type {MenuItem} from './panelActions/panelActions';
import {PanelActions} from './panelActions/panelActions';
import {listCSS} from './panelActions/panelActions.styles';
import {SingleAction} from './singleAction/singleAction';
import {
  pendingOnboardingInfoStyle,
  pendingOnboardingMessageStyle,
  pendingOnboardingTitleStyle,
} from './userActions.styles';

import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {ClientMLSError, ClientMLSErrorLabel} from '../../core/messagingProtocols/mls/mlsService/clientMlsError';
import {pendingOnboardingStatusFeatureToggleName} from '../../featureToggles/startupFeatureToggleNames';
import {SidebarTabs, useSidebarStore} from '../../page/leftSidebar/panels/conversations/useSidebarStore';
import {useApplicationContext} from '../../page/rootProvider';
import {ACCESS_STATE} from '../../repositories/conversation/accessState';
import type {ConversationRoleRepository} from '../../repositories/conversation/conversationRoleRepository';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {Conversation} from '../../repositories/entity/conversation';
import type {User} from '../../repositories/entity/user/user';
import {TeamState} from '../../repositories/team/teamState';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {matchQualifiedIds} from '../../util/qualifiedId';
import type {ActionsViewModel} from '../../viewModel/actionsViewModel';
import {WebAppEvents} from '../../webAppEvents';
import * as Icon from '../icon';
import {PrimaryModal} from '../modals/primaryModal';

export enum Actions {
  ACCEPT_REQUEST = 'UserActions.ACCEPT_REQUEST',
  BLOCK = 'UserActions.BLOCK',
  CANCEL_REQUEST = 'UserActions.CANCEL_REQUEST',
  IGNORE_REQUEST = 'UserActions.IGNORE_REQUEST',
  LEAVE = 'UserActions.LEAVE',
  OPEN_CONVERSATION = 'UserActions.OPEN_CONVERSATION',
  START_CONVERSATION = 'UserActions.START_CONVERSATION',
  OPEN_PROFILE = 'UserActions.OPEN_PROFILE',
  REMOVE = 'UserActions.REMOVE',
  SEND_REQUEST = 'UserActions.SEND_REQUEST',
  UNBLOCK = 'UserActions.UNBLOCK',
}

export const ActionIdentifier = {
  [Actions.ACCEPT_REQUEST]: 'do-accept-request',
  [Actions.BLOCK]: 'do-block',
  [Actions.CANCEL_REQUEST]: 'do-cancel-request',
  [Actions.IGNORE_REQUEST]: 'do-ignore-request',
  [Actions.LEAVE]: 'do-leave',
  [Actions.OPEN_CONVERSATION]: 'go-conversation',
  [Actions.START_CONVERSATION]: 'start-conversation',
  [Actions.OPEN_PROFILE]: 'go-profile',
  [Actions.REMOVE]: 'do-remove',
  [Actions.SEND_REQUEST]: 'do-send-request',
  [Actions.UNBLOCK]: 'do-unblock',
};

interface UserActionsProps {
  actionsViewModel: ActionsViewModel;
  conversation?: Conversation;
  conversationRoleRepository?: ConversationRoleRepository;
  isSelfActivated: boolean;
  onAction: (action: Actions) => void;
  selfUser: User;
  user: User;
  isModal?: boolean;
  teamState?: TeamState;
  conversationState?: ConversationState;
}

function createPlaceholder1to1Conversation(
  user: User,
  selfUser: User,
  translate: ReturnType<typeof useApplicationContext>['translate'],
): Conversation {
  const userConnection = user.connection();

  if (isNullOrUndefined(userConnection)) {
    throw new Error(`There's no connection with user ${user.qualifiedId.id}.`);
  }

  const {id, domain} = userConnection.conversationId;
  const conversation = new Conversation(id, domain, CONVERSATION_PROTOCOL.PROTEUS, translate);
  conversation.name(user.name());
  conversation.selfUser(selfUser);
  conversation.type(CONVERSATION_TYPE.CONNECT);
  conversation.participating_user_ids([user.qualifiedId]);
  conversation.participating_user_ets([user]);
  conversation.accessState(ACCESS_STATE.PERSONAL.ONE2ONE);
  conversation.last_event_timestamp(Date.now());
  conversation.connection(userConnection);
  return conversation;
}

const UserActions: FunctionComponent<UserActionsProps> = ({
  actionsViewModel,
  isSelfActivated,
  user,
  conversation,
  onAction,
  conversationRoleRepository,
  selfUser,
  isModal = false,
  teamState = container.resolve(TeamState),
  conversationState = container.resolve(ConversationState),
}: UserActionsProps) => {
  const {fireAndForgetInvoker, translate, isFeatureToggleEnabled} = useApplicationContext();
  const {
    isAvailable,
    isBlocked,
    isCanceled,
    isRequest,
    isTemporaryGuest,
    isUnknown,
    isConnected,
    isOutgoingRequest,
    isIncomingRequest,
    isPendingOnboarding,
  } = useKoSubscribableChildren(user, [
    'isAvailable',
    'isTemporaryGuest',
    'isBlocked',
    'isOutgoingRequest',
    'isIncomingRequest',
    'isRequest',
    'isCanceled',
    'isUnknown',
    'isConnected',
    'isPendingOnboarding',
  ]);
  const pendingOnboardingInfoId = useId();
  const isPendingOnboardingShown =
    isPendingOnboarding && isFeatureToggleEnabled(pendingOnboardingStatusFeatureToggleName);
  const isTeamMember = teamState.isInTeam(user);

  const {setCurrentTab: setCurrentSidebarTab} = useSidebarStore();

  const has1to1Conversation = conversationState.has1to1ConversationWithUser(user.qualifiedId);

  const isNotMe = !user.isMe && isSelfActivated;

  const create1to1Conversation = async (userEntity: User, showConversation: boolean): Promise<void> => {
    const conversationEntity = await actionsViewModel.getOrCreate1to1Conversation(userEntity);
    if (showConversation) {
      setCurrentSidebarTab(SidebarTabs.RECENT);
      fireAndForgetInvoker.fireAndForget(async () => {
        await actionsViewModel.open1to1Conversation(conversationEntity);
      });
    }
  };

  const openSelfProfile: MenuItem | undefined = user.isMe
    ? {
        click: () => {
          amplify.publish(WebAppEvents.PREFERENCES.MANAGE_ACCOUNT);
          onAction(Actions.OPEN_PROFILE);
        },
        Icon: Icon.ProfileIcon,
        identifier: ActionIdentifier[Actions.OPEN_PROFILE],
        label: translate('groupParticipantActionSelfProfile'),
      }
    : undefined;

  const leaveConversation: MenuItem | undefined =
    user.isMe &&
    isSelfActivated &&
    conversation?.isGroupOrChannel() === true &&
    !conversation.isSelfUserRemoved() &&
    conversationRoleRepository?.canLeaveGroup(conversation) === true
      ? {
          click: async () => {
            await actionsViewModel.leaveConversation(conversation);
            onAction(Actions.LEAVE);
          },
          Icon: Icon.LeaveIcon,
          identifier: ActionIdentifier[Actions.LEAVE],
          label: conversation.isChannel()
            ? translate('channelParticipantActionLeave')
            : translate('groupParticipantActionLeave'),
        }
      : undefined;

  const open1To1Conversation: MenuItem | undefined =
    isNotMe && isAvailable && (isConnected || isTeamMember) && has1to1Conversation
      ? {
          click: async () => {
            await create1to1Conversation(user, true);
            onAction(Actions.OPEN_CONVERSATION);
          },
          Icon: Icon.MessageIcon,
          identifier: ActionIdentifier[Actions.OPEN_CONVERSATION],
          label: translate('groupParticipantActionOpenConversation'),
        }
      : undefined;

  const start1To1Conversation: MenuItem | undefined =
    isNotMe && isAvailable && (isConnected || isTeamMember) && !has1to1Conversation
      ? {
          click: async () => {
            try {
              await create1to1Conversation(user, true);
              onAction(Actions.START_CONVERSATION);
            } catch (error: unknown) {
              if (error instanceof ClientMLSError && error.label === ClientMLSErrorLabel.NO_KEY_PACKAGES_AVAILABLE) {
                return PrimaryModal.show(
                  PrimaryModal.type.ACKNOWLEDGE,
                  {
                    text: {
                      title: translate('modal1To1ConversationCreateErrorNoKeyPackagesHeadline'),
                      translatedMessage: {
                        compatibilityReplacements: [],
                        components: [{kind: 'line-break', legacyTokens: ['<br/>'], markerName: 'br'}],
                        kind: 'translation',
                        layout: 'default',
                        translationKey: 'modal1To1ConversationCreateErrorNoKeyPackagesMessage',
                        values: [
                          {
                            alternatePlaceholders: [],
                            placeholder: 'name',
                            runtimeText: user.name(),
                          },
                        ],
                      },
                    },
                  },
                  undefined,
                  translate,
                );
              }
              throw error;
            }
          },
          Icon: Icon.MessageIcon,
          identifier: ActionIdentifier[Actions.START_CONVERSATION],
          label: translate('groupParticipantActionStartConversation'),
          ...(isPendingOnboardingShown && {
            disabled: true,
            descriptionId: pendingOnboardingInfoId,
          }),
        }
      : undefined;

  const acceptConnectionRequest: MenuItem | undefined =
    isNotMe && isAvailable && isIncomingRequest
      ? {
          click: async () => {
            await actionsViewModel.acceptConnectionRequest(user);
            await create1to1Conversation(user, true);
            onAction(Actions.ACCEPT_REQUEST);
          },
          Icon: Icon.CheckIcon,
          identifier: ActionIdentifier[Actions.ACCEPT_REQUEST],
          label: translate('groupParticipantActionIncomingRequest'),
        }
      : undefined;

  const ignoreConnectionRequest: MenuItem | undefined =
    isNotMe && isIncomingRequest
      ? {
          click: async () => {
            await actionsViewModel.ignoreConnectionRequest(user);
            onAction(Actions.IGNORE_REQUEST);
          },
          Icon: Icon.CloseIcon,
          identifier: ActionIdentifier[Actions.IGNORE_REQUEST],
          label: translate('groupParticipantActionIgnoreRequest'),
        }
      : undefined;

  const cancelConnectionRequest: MenuItem | undefined =
    isNotMe && isOutgoingRequest
      ? {
          click: async () => {
            await actionsViewModel.cancelConnectionRequest(user);
            await create1to1Conversation(user, false);
            onAction(Actions.CANCEL_REQUEST);
          },
          Icon: Icon.UndoIcon,
          identifier: ActionIdentifier[Actions.CANCEL_REQUEST],
          label: translate('groupParticipantActionCancelRequest'),
        }
      : undefined;

  const isNotConnectedUser = isCanceled || isUnknown;
  const canConnect = !isTeamMember && !isTemporaryGuest;

  const sendConnectionRequest: MenuItem | undefined =
    isNotMe && isAvailable && isNotConnectedUser && canConnect
      ? {
          click: async () => {
            const connectionData = await actionsViewModel.sendConnectionRequest(user);

            if (isNullOrUndefined(connectionData)) {
              // Sending the connection failed, there is nothing more to do
              return;
            }

            const {connectionStatus, conversationId} = connectionData;

            // If connection's state is SENT, we create a local 1:1 conversation that will act as a placeholder
            // before the other user has accepted the request.
            const connectionConversation =
              connectionStatus === ConnectionStatus.SENT
                ? createPlaceholder1to1Conversation(user, selfUser, translate)
                : await actionsViewModel.getConversationById(conversationId);

            const savedConversation = await actionsViewModel.saveConversation(connectionConversation);
            if (isNullOrUndefined(conversation)) {
              // Only open the new conversation if we aren't currently in a conversation context
              await actionsViewModel.open1to1Conversation(savedConversation);
              setCurrentSidebarTab(SidebarTabs.RECENT);
            }
            onAction(Actions.SEND_REQUEST);
          },
          Icon: Icon.PlusIcon,
          identifier: ActionIdentifier[Actions.SEND_REQUEST],
          label: translate('groupParticipantActionSendRequest'),
          ...(isPendingOnboardingShown && {
            disabled: true,
            descriptionId: pendingOnboardingInfoId,
          }),
        }
      : undefined;

  const blockUser: MenuItem | undefined =
    isNotMe && isAvailable && (isConnected || isRequest)
      ? {
          click: async () => {
            await actionsViewModel.blockUser(user);
            await create1to1Conversation(user, false);
            onAction(Actions.BLOCK);
          },
          Icon: Icon.BlockIcon,
          identifier: ActionIdentifier[Actions.BLOCK],
          label: translate('groupParticipantActionBlock'),
        }
      : undefined;

  const unblockUser: MenuItem | undefined =
    isNotMe && isAvailable && isBlocked
      ? {
          click: async () => {
            await actionsViewModel.unblockUser(user);
            await create1to1Conversation(user, isNullOrUndefined(conversation));
            onAction(Actions.UNBLOCK);
          },
          Icon: Icon.BlockIcon,
          identifier: ActionIdentifier[Actions.UNBLOCK],
          label: translate('groupParticipantActionUnblock'),
        }
      : undefined;

  const removeUserFromConversation: MenuItem | undefined =
    isNotMe &&
    !isNullOrUndefined(conversation) &&
    !conversation.isSelfUserRemoved() &&
    conversation.participating_user_ids().some(userId => {
      return matchQualifiedIds(userId, user);
    }) &&
    conversationRoleRepository?.canRemoveParticipants(conversation) === true
      ? {
          click: async () => {
            await actionsViewModel.removeFromConversation(conversation, user);
            onAction(Actions.REMOVE);
          },
          Icon: Icon.MinusIcon,
          identifier: 'do-remove',
          label: translate('groupParticipantActionRemove'),
        }
      : undefined;

  const items = [
    openSelfProfile,
    leaveConversation,
    open1To1Conversation,
    start1To1Conversation,
    acceptConnectionRequest,
    ignoreConnectionRequest,
    cancelConnectionRequest,
    sendConnectionRequest,
    blockUser,
    unblockUser,
    removeUserFromConversation,
  ].filter((item): item is MenuItem => {
    return !isNullOrUndefined(item);
  });

  const isStartConversationBlockedByOnboarding = start1To1Conversation?.disabled === true;
  const isConnectBlockedByOnboarding = sendConnectionRequest?.disabled === true;
  const pendingOnboardingInfo = (isStartConversationBlockedByOnboarding || isConnectBlockedByOnboarding) && (
    <div id={pendingOnboardingInfoId} css={pendingOnboardingInfoStyle} data-uie-name="status-pending-onboarding-info">
      <p css={pendingOnboardingTitleStyle}>{translate('userOnboardingPending')}</p>
      <p css={pendingOnboardingMessageStyle}>
        {translate(
          isStartConversationBlockedByOnboarding
            ? 'userOnboardingPendingStartConversationInfo'
            : 'userOnboardingPendingConnectInfo',
        )}
      </p>
    </div>
  );

  return (
    <>
      {pendingOnboardingInfo}
      {items.length === 1 && isModal ? (
        <SingleAction
          oneButtonPerRow={items[0].identifier === ActionIdentifier[Actions.START_CONVERSATION]}
          item={items[0]}
          onCancel={onAction}
        />
      ) : (
        <ul css={listCSS}>
          <PanelActions items={items} />
        </ul>
      )}
    </>
  );
};

export {UserActions};
