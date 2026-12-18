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

import {cloneElement, FC, isValidElement, ReactNode, useCallback, useEffect, useRef, useState} from 'react';

import {isNonEmptyArray, isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {CSSTransition, TransitionGroup} from 'react-transition-group';
import {container} from 'tsyringe';

import {Access} from './access/access';
import {AddParticipants} from './addParticipants/addParticipants';
import {ConversationDetails} from './conversationDetails/conversationDetails';
import {ConversationHistory} from './conversationHistory/conversationHistory';
import {ConversationParticipants} from './conversationParticipants/conversationParticipants';
import {GroupParticipantService} from './groupParticipantService/groupParticipantService';
import {GroupParticipantUser} from './groupParticipantUser/groupParticipantUser';
import {GuestServicesOptions} from './guestServicesOptions/guestServicesOptions';
import {MessageDetails} from './messageDetails/messageDetails';
import {Notifications} from './notifications/notifications';
import {ParticipantDevices} from './participantDevices/participantDevices';
import {SharedDrive} from './sharedDrive/sharedDrive';
import {TimedMessages} from './timedMessages/timedMessages';

import {isReadableMessage} from '../../guards/message';
import {isUserAppOrServiceEntity, isUserEntity} from '../../guards/panel';
import {isAppOrServiceEntity} from '../../guards/service';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {Conversation} from '../../repositories/entity/conversation';
import {Message} from '../../repositories/entity/message/message';
import {User} from '../../repositories/entity/user/user';
import {ServiceEntity} from '../../repositories/integration/serviceEntity';
import {TeamState} from '../../repositories/team/teamState';
import {UserState} from '../../repositories/user/userState';
import {Core} from '../../service/coreSingleton';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {ActionsViewModel} from '../../viewModel/actionsViewModel';
import {ViewModelRepositories} from '../../viewModel/mainViewModel';
import {WebAppEvents} from '../../webAppEvents';
import {RightSidebarParams} from '../appMain';
import {useAppMainState} from '../state';
import {ContentState} from '../useAppState';

export const OPEN_CONVERSATION_DETAILS = WebAppEvents.RIGHT_SIDEBAR.OPEN_CONVERSATION_DETAILS;
export const rightPanelAnimationTimeout = 350; // ms

interface AnimatedProps {
  children: ReactNode;
  classNames?: string;
  timeout?: number;
}

const Animated: FC<AnimatedProps> = ({children, ...rest}) => {
  const nodeRef = useRef<HTMLDivElement>(null);

  return (
    <CSSTransition classNames="right-to-left" nodeRef={nodeRef} timeout={rightPanelAnimationTimeout} {...rest}>
      <div ref={nodeRef} style={{height: '100%', width: '100%'}}>
        {children}
      </div>
    </CSSTransition>
  );
};

export enum PanelState {
  ADD_PARTICIPANTS = 'ADD_PARTICIPANTS',
  CONVERSATION_DETAILS = 'CONVERSATION_DETAILS',
  CONVERSATION_PARTICIPANTS = 'CONVERSATION_PARTICIPANTS',
  GROUP_PARTICIPANT_SERVICE = 'GROUP_PARTICIPANT_SERVICE',
  GROUP_PARTICIPANT_USER = 'GROUP_PARTICIPANT_USER',
  GUEST_OPTIONS = 'GUEST_OPTIONS',
  MESSAGE_DETAILS = 'MESSAGE_DETAILS',
  NOTIFICATIONS = 'NOTIFICATIONS',
  PARTICIPANT_DEVICES = 'DEVICES',
  SERVICES_OPTIONS = 'SERVICES_OPTIONS',
  SHARED_DRIVE = 'SHARED_DRIVE',
  TIMED_MESSAGES = 'TIMED_MESSAGES',
  ACCESS = 'ACCESS',
  CONVERSATION_HISTORY = 'CONVERSATION_HISTORY',
}

export type PanelEntity = Conversation | User | Message | ServiceEntity;

interface RightSidebarProps {
  currentEntity?: RightSidebarParams['entity'];
  actionsViewModel: ActionsViewModel;
  repositories: ViewModelRepositories;
  teamState: TeamState;
  userState: UserState;
  selfUser: User;
  isFederated: boolean;
  lastViewedMessageDetailsEntity: Message | null;
  core?: Core;
}

const RightSidebar: FC<RightSidebarProps> = ({
  currentEntity,
  actionsViewModel,
  repositories,
  teamState,
  userState,
  selfUser,
  isFederated,
  lastViewedMessageDetailsEntity,
  core = container.resolve(Core),
}) => {
  const {
    conversation: conversationRepository,
    integration: integrationRepository,
    search: searchRepository,
    team: teamRepository,
    user: userRepository,
  } = repositories;
  const {conversationRoleRepository} = conversationRepository;
  const conversationState = container.resolve(ConversationState);
  const {activeConversation} = useKoSubscribableChildren(conversationState, ['activeConversation']);

  const [animatePanelToLeft, setAnimatePanelToLeft] = useState<boolean>(true);

  const {rightSidebar} = useAppMainState.getState();
  const lastItem = rightSidebar.history.length - 1;
  const currentState = rightSidebar.history[lastItem];

  const userEntity = !isNullOrUndefined(currentEntity) && isUserEntity(currentEntity) ? currentEntity : null;
  const userServiceEntity =
    !isNullOrUndefined(currentEntity) && isUserAppOrServiceEntity(currentEntity) ? currentEntity : null;
  const messageEntity = !isNullOrUndefined(currentEntity) && isReadableMessage(currentEntity) ? currentEntity : null;
  const serviceEntity = !isNullOrUndefined(currentEntity) && isAppOrServiceEntity(currentEntity) ? currentEntity : null;

  const goToRoot = (): void => {
    return rightSidebar.goToRoot(isNullOrUndefined(activeConversation) ? null : activeConversation);
  };

  const closePanel = (): void => {
    return rightSidebar.close();
  };

  const togglePanel = (newState: PanelState, entity: PanelEntity | null, isAddMode: boolean = false): void => {
    setAnimatePanelToLeft(true);
    rightSidebar.goTo(newState, {entity, isAddMode});
  };

  const onBackClick = (
    entity: PanelEntity | null = isNullOrUndefined(activeConversation) ? null : activeConversation,
  ): void => {
    const previousHistory = rightSidebar.history.slice(0, -1);
    const hasPreviousHistory = isNonEmptyArray(previousHistory);
    setAnimatePanelToLeft(false);

    if (hasPreviousHistory && previousHistory.length === 1 && previousHistory[0] === PanelState.MESSAGE_DETAILS) {
      rightSidebar.goBack(lastViewedMessageDetailsEntity);

      return;
    }

    if (hasPreviousHistory) {
      rightSidebar.goBack(entity);

      return;
    }

    rightSidebar.goTo(PanelState.CONVERSATION_DETAILS, {entity});
  };

  const showDevices = (entity: User): void => {
    rightSidebar.goTo(PanelState.PARTICIPANT_DEVICES, {entity});
    setAnimatePanelToLeft(true);
  };

  const switchContent = (newContentState: string): void => {
    const isCollectionState = newContentState === ContentState.COLLECTION;

    if (isCollectionState && isNonEmptyString(currentState)) {
      closePanel();
    }
  };

  useEffect(() => {
    amplify.subscribe(WebAppEvents.CONTENT.SWITCH, switchContent);
    amplify.subscribe(OPEN_CONVERSATION_DETAILS, goToRoot);
    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.UPDATED, (oldId: string, updatedMessageEntity: Message) => {
      if (currentState === PanelState.MESSAGE_DETAILS && oldId === currentEntity?.id) {
        rightSidebar.updateEntity(updatedMessageEntity);
      }
    });
  }, []);

  const containerRef = useCallback(
    (element: HTMLDivElement | null) => {
      return element?.focus();
    },
    [currentState],
  );

  if (isNullOrUndefined(activeConversation)) {
    return null;
  }

  const shouldRenderGroupParticipantService =
    currentState === PanelState.GROUP_PARTICIPANT_SERVICE &&
    !isNullOrUndefined(serviceEntity) &&
    !isNullOrUndefined(userServiceEntity);

  const groupParticipantService = shouldRenderGroupParticipantService ? (
    <GroupParticipantService
      activeConversation={activeConversation}
      actionsViewModel={actionsViewModel}
      integrationRepository={integrationRepository}
      conversationRepository={conversationRepository}
      teamRepository={teamRepository}
      enableRemove={conversationRoleRepository.canRemoveParticipants(activeConversation)}
      goToRoot={goToRoot}
      onBack={onBackClick}
      onClose={closePanel}
      serviceEntity={serviceEntity}
      selfUser={selfUser}
      isAddMode={rightSidebar.isAddMode}
    />
  ) : null;

  return (
    <TransitionGroup
      id="right-column"
      component="aside"
      className="right-column"
      childFactory={child => {
        if (!isValidElement<AnimatedProps>(child)) {
          return child;
        }

        return cloneElement(child, {
          classNames: animatePanelToLeft ? 'right-to-left' : 'left-to-right',
          timeout: rightPanelAnimationTimeout,
        });
      }}
    >
      <Animated key={currentState}>
        <>
          {currentState === PanelState.CONVERSATION_DETAILS && (
            <ConversationDetails
              ref={containerRef}
              onClose={closePanel}
              togglePanel={togglePanel}
              activeConversation={activeConversation}
              actionsViewModel={actionsViewModel}
              conversationRepository={conversationRepository}
              integrationRepository={integrationRepository}
              teamRepository={teamRepository}
              teamState={teamState}
              selfUser={selfUser}
              isFederated={isFederated}
            />
          )}

          {currentState === PanelState.GROUP_PARTICIPANT_USER &&
            (isNullOrUndefined(userEntity) ? null : (
              <GroupParticipantUser
                key={userEntity.id}
                onBack={onBackClick}
                onClose={closePanel}
                goToRoot={goToRoot}
                showDevices={showDevices}
                currentUser={userEntity}
                activeConversation={activeConversation}
                actionsViewModel={actionsViewModel}
                conversationRoleRepository={conversationRoleRepository}
                teamRepository={teamRepository}
                teamState={teamState}
                selfUser={selfUser}
                isFederated={isFederated}
              />
            ))}

          {currentState === PanelState.NOTIFICATIONS && (
            <Notifications
              activeConversation={activeConversation}
              repositories={repositories}
              onClose={closePanel}
              onGoBack={onBackClick}
            />
          )}

          {currentState === PanelState.PARTICIPANT_DEVICES &&
            (isNullOrUndefined(userEntity) ? null : (
              <ParticipantDevices
                groupId={activeConversation.groupId}
                repositories={repositories}
                onClose={closePanel}
                onGoBack={onBackClick}
                user={userEntity}
              />
            ))}

          {currentState === PanelState.TIMED_MESSAGES && (
            <TimedMessages
              teamState={teamState}
              activeConversation={activeConversation}
              repositories={repositories}
              onClose={closePanel}
              onGoBack={onBackClick}
            />
          )}

          {currentState === PanelState.SHARED_DRIVE && (
            <SharedDrive activeConversation={activeConversation} onClose={closePanel} onBack={onBackClick} />
          )}

          {(currentState === PanelState.GUEST_OPTIONS || currentState === PanelState.SERVICES_OPTIONS) && (
            <GuestServicesOptions
              isPasswordSupported={core?.backendFeatures.supportsGuestLinksWithPassword}
              isGuest={currentState === PanelState.GUEST_OPTIONS}
              activeConversation={activeConversation}
              conversationRepository={conversationRepository}
              teamRepository={teamRepository}
              onClose={closePanel}
              onBack={onBackClick}
              teamState={teamState}
            />
          )}

          {groupParticipantService}

          {currentState === PanelState.ADD_PARTICIPANTS && (
            <AddParticipants
              activeConversation={activeConversation}
              onBack={onBackClick}
              onClose={closePanel}
              conversationRepository={conversationRepository}
              integrationRepository={integrationRepository}
              searchRepository={searchRepository}
              togglePanel={togglePanel}
              teamRepository={teamRepository}
              teamState={teamState}
              userState={userState}
              selfUser={selfUser}
            />
          )}

          {currentState === PanelState.MESSAGE_DETAILS &&
            (isNullOrUndefined(messageEntity) ? null : (
              <MessageDetails
                activeConversation={activeConversation}
                selfUser={selfUser}
                conversationRepository={conversationRepository}
                messageEntity={messageEntity}
                showReactions={rightSidebar.showReactions}
                userRepository={userRepository}
                onClose={closePanel}
                togglePanel={togglePanel}
              />
            ))}

          {currentState === PanelState.CONVERSATION_PARTICIPANTS && (
            <ConversationParticipants
              activeConversation={activeConversation}
              conversationRepository={conversationRepository}
              searchRepository={searchRepository}
              teamRepository={teamRepository}
              togglePanel={togglePanel}
              highlightedUsers={isNullOrUndefined(rightSidebar.highlightedUsers) ? [] : rightSidebar.highlightedUsers}
              onBack={onBackClick}
              onClose={closePanel}
            />
          )}

          {currentState === PanelState.ACCESS && (
            <Access
              onClose={closePanel}
              onGoBack={onBackClick}
              activeConversation={activeConversation}
              conversationRepository={conversationRepository}
              conversationRoleRepository={conversationRoleRepository}
            />
          )}
          {currentState === PanelState.CONVERSATION_HISTORY && (
            <ConversationHistory
              onClose={closePanel}
              onGoBack={onBackClick}
              selfUser={selfUser}
              teamState={teamState}
            />
          )}
        </>
      </Animated>
    </TransitionGroup>
  );
};

export {RightSidebar};
