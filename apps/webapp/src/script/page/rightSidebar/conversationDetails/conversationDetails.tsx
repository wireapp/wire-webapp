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

import {forwardRef, useEffect, useMemo, useState, type ReactElement} from 'react';

import {isNan, isNonEmptyArray, isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {noop} from 'noop-esm';

import {ConversationDetailsHeader} from './components/conversationDetailsHeader/conversationDetailsHeader';
import {ConversationDetailsOptions} from './components/conversationDetailsOptions/conversationDetailsOptions';
import {ConversationDetailsParticipants} from './components/conversationDetailsParticipants/conversationDetailsParticipants';

import {CONVERSATION_ACCESS, CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';
import {RECEIPT_MODE} from '../../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import type {
  ConversationRenameEvent,
  ConversationReceiptModeUpdateEvent,
} from '../../../apiClient/event/conversationEvent';
import {UserType} from '../../../apiClient/user/user';
import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import * as Icon from '../../../components/icon';
import {ManualMigrationProtocolDetails} from '../../../components/panel/conversationProtocolDetails/manualMigrationProtocolDetails';
import {EnrichedFields} from '../../../components/panel/enrichedFields';
import {ServiceDetails} from '../../../components/panel/serviceDetails';
import {UserDetails} from '../../../components/panel/userDetails';
import {isServiceEntity} from '../../../guards/service';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {ConversationVerificationState} from '../../../repositories/conversation/conversationVerificationState';
import {getNotificationText} from '../../../repositories/conversation/notificationSetting';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {IntegrationRepository} from '../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../repositories/integration/serviceEntity';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {TeamState} from '../../../repositories/team/teamState';
import {Shortcut} from '../../../ui/shortcut';
import {ShortcutType} from '../../../ui/shortcutType';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {sortUsersByPriority} from '../../../util/stringUtil';
import {formatDuration} from '../../../util/timeUtil';
import {ActionsViewModel} from '../../../viewModel/actionsViewModel';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';
import {PanelEntity, PanelState} from '../rightSidebar';

const CONFIG = {
  MAX_USERS_VISIBLE: 7,
  REDUCED_USERS_COUNT: 5,
};

interface ConversationDetailsProps {
  onClose?: () => void;
  togglePanel?: (panel: PanelState, entity: PanelEntity, addMode?: boolean, direction?: 'left' | 'right') => void;
  actionsViewModel: ActionsViewModel;
  activeConversation: Conversation;
  conversationRepository: ConversationRepository;
  integrationRepository: IntegrationRepository;
  teamRepository: TeamRepository;
  teamState: TeamState;
  selfUser: User;
  isFederated?: boolean;
}

interface ConversationDetailsParticipantProps {
  readonly activeConversation: Conversation;
  readonly classifiedDomains: string[] | undefined;
  readonly isFederated: boolean;
  readonly isTeam: boolean;
  readonly isVerified: boolean;
  readonly participant: User;
  readonly teamRepository: TeamRepository;
  readonly teamState: TeamState;
}

function ConversationDetailsParticipant({
  activeConversation,
  classifiedDomains,
  isFederated,
  isTeam,
  isVerified,
  participant,
  teamRepository,
  teamState,
}: ConversationDetailsParticipantProps): ReactElement {
  const {isTemporaryGuest} = useKoSubscribableChildren(participant, ['isTemporaryGuest']);

  return (
    <>
      <UserDetails
        groupId={activeConversation.groupId}
        participant={participant}
        isVerified={isVerified}
        badge={teamRepository.getRoleBadge(participant.id)}
        classifiedDomains={classifiedDomains}
      />

      <EnrichedFields
        user={participant}
        showDomain={isFederated}
        showAvailability={isTeam && !isTemporaryGuest && teamState.isInTeam(participant)}
      />
    </>
  );
}

const ConversationDetails = forwardRef<HTMLDivElement, ConversationDetailsProps>(
  (
    {
      onClose = noop,
      togglePanel = noop,
      actionsViewModel,
      activeConversation,
      conversationRepository,
      integrationRepository,
      teamRepository,
      teamState,
      selfUser,
      isFederated = false,
    },
    ref,
  ) => {
    const {fireAndForgetInvoker, translate} = useApplicationContext();
    const [selectedService, setSelectedService] = useState<ServiceEntity>();

    const roleRepository = conversationRepository.conversationRoleRepository;

    const {
      isMutable,
      showNotificationsNothing,
      verification_state: verificationState,
      isSelfUserRemoved,
      notificationState,
      hasGlobalMessageTimer,
      globalMessageTimer,
      isTeamOnly: isConversationTeamOnly,
      isServicesRoom: isConversationServicesRoomOnly,
      isGuestAndServicesRoom,
      is1to1,
      isRequest,
      participating_user_ets: participatingUserEts,
      firstUserEntity: firstParticipant,
      isGroupOrChannel,
      isMeeting,
      cellsState,
    } = useKoSubscribableChildren(activeConversation, [
      'isMutable',
      'showNotificationsNothing',
      'verification_state',
      'isSelfUserRemoved',
      'notificationState',
      'hasGlobalMessageTimer',
      'globalMessageTimer',
      'isTeamOnly',
      'isServicesRoom',
      'isGuestAndServicesRoom',
      'receiptMode',
      'is1to1',
      'isRequest',
      'participating_user_ets',
      'firstUserEntity',
      'isGroupOrChannel',
      'isMeeting',
      'cellsState',
    ]);

    const {isTeam, classifiedDomains, team, isSelfDeletingMessagesEnforced, getEnforcedSelfDeletingMessagesTimeout} =
      useKoSubscribableChildren(teamState, [
        'isTeam',
        'classifiedDomains',
        'isSelfDeletingMessagesEnforced',
        'getEnforcedSelfDeletingMessagesTimeout',
        'team',
      ]);

    const isActiveGroupParticipant = isGroupOrChannel && !isSelfUserRemoved;

    const showActionAddParticipants = isActiveGroupParticipant && roleRepository.canAddParticipants(activeConversation);

    const hasTimer = hasGlobalMessageTimer;

    const isTeamOnly = isConversationTeamOnly || isConversationServicesRoomOnly;
    const isServicesRoom = isConversationServicesRoomOnly || isGuestAndServicesRoom;

    const guestOptionsText = isTeamOnly ? translate('conversationDetailsOff') : translate('conversationDetailsOn');
    const servicesOptionsText = isServicesRoom
      ? translate('conversationDetailsOn')
      : translate('conversationDetailsOff');
    const isChannelPublic = activeConversation.accessModes?.includes(CONVERSATION_ACCESS.LINK);

    const isCellsConversation = isNonEmptyString(cellsState) && cellsState !== CONVERSATION_CELLS_STATE.DISABLED;

    const notificationStatusText = getNotificationText(notificationState, translate);
    function getTimedMessagesText(): string {
      if (isCellsConversation) {
        return translate('cells.selfDeletingMessage.info');
      }
      if (isSelfDeletingMessagesEnforced) {
        return formatDuration(getEnforcedSelfDeletingMessagesTimeout, translate).text;
      }
      if (
        hasTimer &&
        !isNullOrUndefined(globalMessageTimer) &&
        globalMessageTimer !== 0 &&
        !isNan(globalMessageTimer)
      ) {
        return formatDuration(globalMessageTimer, translate).text;
      }
      return translate('ephemeralUnitsNone');
    }

    const timedMessagesText = getTimedMessagesText();

    const showActionMute = isMutable && !isTeam;
    const isVerified = verificationState === ConversationVerificationState.VERIFIED;

    const canRenameGroup = !isMeeting && roleRepository.canRenameGroup(activeConversation);

    const userParticipants = useMemo(() => {
      const filteredUsers: User[] = participatingUserEts.flatMap(user => {
        const isUser = user.type === UserType.REGULAR;
        return isUser ? [user] : [];
      });

      if (!isSelfUserRemoved) {
        return [...filteredUsers, selfUser].toSorted(sortUsersByPriority);
      }

      return filteredUsers;
    }, [participatingUserEts, isSelfUserRemoved, selfUser]);

    const usersCount = userParticipants.length;
    const exceedsMaxUserCount = usersCount > CONFIG.MAX_USERS_VISIBLE;
    const allUsersCount = exceedsMaxUserCount ? usersCount : 0;

    const serviceParticipants: ServiceEntity[] = useMemo(() => {
      return participatingUserEts.flatMap(participant => {
        if (isServiceEntity(participant)) {
          return [participant];
        }

        if (participant.type === UserType.APP) {
          return [integrationRepository.mapServiceFromUser(participant)];
        }

        return [];
      });
    }, [integrationRepository, participatingUserEts]);

    const toggleMute = (): Promise<void> => {
      return actionsViewModel.toggleMuteConversation(activeConversation);
    };

    const updateConversationName = (conversationName: string): Promise<ConversationRenameEvent | undefined> => {
      return conversationRepository.renameConversation(activeConversation, conversationName);
    };

    const openAddParticipants = (): void => {
      return togglePanel(PanelState.ADD_PARTICIPANTS, activeConversation);
    };

    const showUser = (userEntity: User): void => {
      return togglePanel(PanelState.GROUP_PARTICIPANT_USER, userEntity);
    };

    const showService = async (entity: ServiceEntity): Promise<void> => {
      if (entity.isService) {
        const serviceEntity = await integrationRepository.getServiceFromUser(entity);
        if (serviceEntity === undefined) {
          return;
        }
        togglePanel(PanelState.GROUP_PARTICIPANT_SERVICE, serviceEntity);
        return;
      }

      const user = participatingUserEts.find(participant => {
        return participant.id === entity.id;
      });

      if (!isNullOrUndefined(user)) {
        const serviceEntity = integrationRepository.mapServiceFromUser(user);
        togglePanel(PanelState.GROUP_PARTICIPANT_SERVICE, serviceEntity);
      }
    };

    const showAllParticipants = (): void => {
      return togglePanel(PanelState.CONVERSATION_PARTICIPANTS, activeConversation);
    };

    const updateConversationReceiptMode = (receiptMode: RECEIPT_MODE): Promise<ConversationReceiptModeUpdateEvent> => {
      return conversationRepository.updateConversationReceiptMode(activeConversation, {receipt_mode: receiptMode});
    };

    const isSingleUserMode = is1to1 || isRequest;
    const isServiceMode = isSingleUserMode && !isUndefined(firstParticipant) && firstParticipant.isService;

    useEffect(() => {
      fireAndForgetInvoker.fireAndForget(async () => {
        await conversationRepository.refreshUnavailableParticipants(activeConversation);
      });
    }, [activeConversation, conversationRepository, fireAndForgetInvoker]);

    useEffect(() => {
      const teamId = team.id;
      if (isNonEmptyString(teamId) && isSingleUserMode && !isUndefined(firstParticipant)) {
        const firstParticipantId = firstParticipant.id;
        fireAndForgetInvoker.fireAndForget(async () => {
          await teamRepository.updateTeamMembersByIds(teamId, [firstParticipantId], true);
        });
      }
    }, [firstParticipant, isSingleUserMode, team, teamRepository, fireAndForgetInvoker]);

    useEffect(() => {
      const getService = async (): Promise<void> => {
        if (!isUndefined(firstParticipant)) {
          const serviceEntity = await integrationRepository.getServiceFromUser(firstParticipant);

          if (!isNullOrUndefined(serviceEntity)) {
            setSelectedService(serviceEntity);
            await integrationRepository.addProviderNameToParticipant(serviceEntity);
          }
        }
      };

      fireAndForgetInvoker.fireAndForget(async () => {
        await getService();
      });
    }, [firstParticipant, integrationRepository, fireAndForgetInvoker]);

    return (
      <div
        id="conversation-details"
        className="panel__page conversation-details"
        ref={ref}
        tabIndex={TabIndex.FOCUSABLE}
      >
        <h2 className="visually-hidden">{translate('tooltipConversationInfo')}</h2>

        <PanelHeader
          isReverse
          showBackArrow={false}
          onClose={onClose}
          showActionMute={showActionMute}
          showNotificationsNothing={showNotificationsNothing}
          onToggleMute={toggleMute}
        />

        <FadingScrollbar className="panel__content">
          {isSingleUserMode &&
            isServiceMode &&
            (isUndefined(selectedService) ? undefined : <ServiceDetails service={selectedService} />)}

          {isSingleUserMode &&
            !isServiceMode &&
            (isUndefined(firstParticipant) ? undefined : (
              <ConversationDetailsParticipant
                activeConversation={activeConversation}
                classifiedDomains={classifiedDomains}
                isFederated={isFederated}
                isTeam={isTeam}
                isVerified={isVerified}
                participant={firstParticipant}
                teamRepository={teamRepository}
                teamState={teamState}
              />
            ))}

          {!isSingleUserMode && (
            <>
              <ConversationDetailsHeader
                isActiveGroupParticipant={isActiveGroupParticipant || (isMeeting && !isSelfUserRemoved)}
                canRenameGroup={canRenameGroup}
                updateConversationName={updateConversationName}
                userParticipants={userParticipants}
                serviceParticipants={serviceParticipants}
                allUsersCount={allUsersCount}
                isTeam={isTeam}
                conversation={activeConversation}
              />

              {showActionAddParticipants && (
                <div className="conversation-details__participant-options">
                  <button
                    className="panel__action-item"
                    type="button"
                    title={translate('tooltipConversationDetailsAddPeople', {
                      shortcut: Shortcut.getShortcutTooltip(ShortcutType.ADD_PEOPLE),
                    })}
                    onClick={openAddParticipants}
                    data-uie-name="go-add-people"
                  >
                    <span className="panel__action-item__icon">
                      <Icon.PlusIcon />
                    </span>

                    <span className="panel__action-item__text">
                      {translate('conversationDetailsActionAddParticipants')}
                    </span>

                    <Icon.ChevronRight className="chevron-right-icon" />
                  </button>
                </div>
              )}

              {(isGroupOrChannel || isMeeting) &&
                (isNonEmptyArray(userParticipants) || isNonEmptyArray(serviceParticipants)) && (
                  <ConversationDetailsParticipants
                    activeConversation={activeConversation}
                    allUsersCount={allUsersCount}
                    conversationRepository={conversationRepository}
                    selfUser={selfUser}
                    serviceParticipants={serviceParticipants}
                    showAllParticipants={showAllParticipants}
                    showService={showService}
                    showUser={showUser}
                    userParticipants={userParticipants}
                  />
                )}
            </>
          )}

          <ConversationDetailsOptions
            actionsViewModel={actionsViewModel}
            activeConversation={activeConversation}
            conversationRepository={conversationRepository}
            togglePanel={togglePanel}
            guestOptionsText={guestOptionsText}
            notificationStatusText={notificationStatusText}
            roleRepository={conversationRepository.conversationRoleRepository}
            selfUser={selfUser}
            servicesOptionsText={servicesOptionsText}
            teamState={teamState}
            timedMessagesText={timedMessagesText}
            updateConversationReceiptMode={updateConversationReceiptMode}
            isChannelPublic={isChannelPublic}
          />

          <ManualMigrationProtocolDetails
            key={JSON.stringify(activeConversation.qualifiedId)}
            conversation={activeConversation}
            selfUser={selfUser}
            teamState={teamState}
            repository={conversationRepository}
          />
        </FadingScrollbar>
      </div>
    );
  },
);

ConversationDetails.displayName = 'ConversationDetails';

export {ConversationDetails};
