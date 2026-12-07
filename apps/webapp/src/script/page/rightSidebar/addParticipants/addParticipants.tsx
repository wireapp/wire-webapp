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

import {FC, useCallback, useEffect, useMemo, useState} from 'react';

import {isEmptyArray, isNonEmptyArray, isNonEmptyString} from '@sindresorhus/is';
import cx from 'classnames';

import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import * as Icon from '../../../components/icon';
import {SearchInput} from '../../../components/searchInput/searchInput';
import {ServiceList} from '../../../components/serviceList/serviceList';
import {UserSearchableList} from '../../../components/userSearchableList/userSearchableList';
import {getManageServicesUrl} from '../../../externalRoute';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {IntegrationRepository} from '../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../repositories/integration/serviceEntity';
import {SearchRepository} from '../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {TeamState} from '../../../repositories/team/teamState';
import {generatePermissionHelpers} from '../../../repositories/user/userPermission';
import {UserState} from '../../../repositories/user/userState';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {checkAppsFeatureAvailability} from '../../../util/featureUtil';
import {handleKeyDown, KEY} from '../../../util/keyboardUtil';
import {getLogger} from '../../../util/logger';
import {safeWindowOpen} from '../../../util/sanitizationUtil';
import {compareTransliteration, sortByPriority, sortUsersByPriority} from '../../../util/stringUtil';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';
import {PanelEntity, PanelState} from '../rightSidebar';

const ENABLE_ADD_ACTIONS_LENGTH = 0;
const ENABLE_IS_SEARCHING_LENGTH = 0;

const logger = getLogger('AddParticipants');

enum PARTICIPANTS_STATE {
  ADD_PEOPLE = 'ADD_PEOPLE',
  ADD_SERVICE = 'ADD_SERVICE',
}

interface AddParticipantsProps {
  activeConversation: Conversation;
  onBack: () => void;
  onClose: () => void;
  conversationRepository: ConversationRepository;
  integrationRepository: IntegrationRepository;
  searchRepository: SearchRepository;
  togglePanel: (panel: PanelState, entity: PanelEntity, addMode?: boolean) => void;
  teamRepository: TeamRepository;
  teamState: TeamState;
  userState: UserState;
  selfUser: User;
}
const AddParticipants: FC<AddParticipantsProps> = ({
  activeConversation,
  onBack,
  onClose,
  conversationRepository,
  integrationRepository,
  searchRepository,
  togglePanel,
  teamRepository,
  teamState,
  userState,
  selfUser,
}) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    firstUserEntity,
    inTeam,
    isGroupOrChannel,
    isGuestAndServicesRoom,
    isServicesRoom,
    isTeamOnly,
    participating_user_ids: participatingUserIds,
  } = useKoSubscribableChildren(activeConversation, [
    'firstUserEntity',
    'inTeam',
    'isGroupOrChannel',
    'isGuestAndServicesRoom',
    'isServicesRoom',
    'isTeamOnly',
    'participating_user_ids',
  ]);
  const {isTeam, teamMembers, teamUsers, isAppsEnabled, teamApps, teamCollaborators} = useKoSubscribableChildren(
    teamState,
    ['isTeam', 'teamMembers', 'teamUsers', 'isAppsEnabled', 'teamApps', 'teamCollaborators'],
  );
  const {connectedUsers} = useKoSubscribableChildren(userState, ['connectedUsers']);
  const {teamRole} = useKoSubscribableChildren(selfUser, ['teamRole']);
  const {services} = useKoSubscribableChildren(integrationRepository, ['services']);

  const {canManageServices} = generatePermissionHelpers(teamRole);

  const [currentState, setCurrentState] = useState<PARTICIPANTS_STATE>(PARTICIPANTS_STATE.ADD_PEOPLE);
  const isAddPeopleState = currentState === PARTICIPANTS_STATE.ADD_PEOPLE;
  const isAddServiceState = currentState === PARTICIPANTS_STATE.ADD_SERVICE;

  const [searchInput, setSearchInput] = useState<string>('');
  const [selectedContacts, setSelectedContacts] = useState<User[]>([]);

  const [isInitialServiceSearch, setIsInitialServiceSearch] = useState<boolean>(true);

  const teamId = teamState.team()?.id;

  useEffect(() => {
    if (!isTeam || teamId === undefined) {
      return undefined;
    }

    const abortController = new AbortController();

    fireAndForgetInvoker.fireAndForget(async () => {
      try {
        await teamRepository.loadTeamAppsAndCollaborators(teamId, abortController);
      } catch (error: unknown) {
        if (!abortController.signal.aborted) {
          logger.error('Failed to load team apps and collaborators', {error});
        }
      }
    });

    return () => {
      abortController.abort();
    };
  }, [fireAndForgetInvoker, isTeam, teamId, teamRepository]);

  const baseContacts = useMemo(() => {
    if (isTeam) {
      const isTeamOrServices = isTeamOnly || isServicesRoom;
      return isTeamOrServices ? teamMembers.toSorted(sortUsersByPriority) : teamUsers;
    }
    return connectedUsers;
  }, [connectedUsers, isServicesRoom, isTeam, isTeamOnly, teamMembers, teamUsers]);

  const contacts = useMemo(() => {
    if (isEmptyArray(teamCollaborators)) {
      return baseContacts;
    }

    const knownIds = new Set(
      baseContacts.map(contact => {
        return contact.id;
      }),
    );
    const newCollaborators = teamCollaborators.filter(collaborator => {
      return !knownIds.has(collaborator.id);
    });

    return [...baseContacts, ...newCollaborators];
  }, [baseContacts, teamCollaborators]);

  const apps = useMemo(() => {
    const normalizedQuery = searchInput.trim().toLowerCase();

    return teamApps
      .map(app => {
        return integrationRepository.mapServiceFromUser(app);
      })
      .filter(app => {
        return compareTransliteration(app.name(), normalizedQuery);
      })
      .toSorted((serviceA, serviceB) => {
        return sortByPriority(serviceA.name(), serviceB.name(), normalizedQuery);
      });
  }, [teamApps, integrationRepository, searchInput]);

  const servicesList = useMemo(() => {
    const allApps = activeConversation.protocol === CONVERSATION_PROTOCOL.MLS ? apps : services;
    return allApps.filter(app => {
      return !participatingUserIds.some(participant => {
        return participant.id === app.id;
      });
    }); // Make sure apps already added to the conversation don't show up again
  }, [activeConversation.protocol, apps, services, participatingUserIds]);

  const enabledAddAction = selectedContacts.length > ENABLE_ADD_ACTIONS_LENGTH;

  const headerText = isNonEmptyArray(selectedContacts)
    ? translate('addParticipantsHeaderWithCounter', {number: selectedContacts.length})
    : translate('addParticipantsHeader');

  const showIntegrations = useMemo(() => {
    const isServicesEnabled = isServicesRoom || isGuestAndServicesRoom;
    const isService = firstUserEntity?.isService === true;
    const allowIntegrations = isGroupOrChannel || isService;

    // Don't allow new apps to be added if the feature has been disabled
    const isAppFeatureEnabled = checkAppsFeatureAvailability({
      protocol: activeConversation.protocol,
      isAppsEnabled: isAppsEnabled,
    });

    return isTeam && allowIntegrations && inTeam && !isTeamOnly && isServicesEnabled && isAppFeatureEnabled;
  }, [
    firstUserEntity?.isService,
    inTeam,
    isGroupOrChannel,
    isGuestAndServicesRoom,
    isServicesRoom,
    isTeam,
    isTeamOnly,
    activeConversation.protocol,
    isAppsEnabled,
  ]);

  const manageServicesUrl = getManageServicesUrl('client_landing');
  const isSearching = searchInput.length > ENABLE_IS_SEARCHING_LENGTH;

  const onAddPeople = (): void => {
    return setCurrentState(PARTICIPANTS_STATE.ADD_PEOPLE);
  };

  const searchServices = useCallback(
    async (value: string): Promise<void> => {
      await integrationRepository.searchForServices(value);
      setIsInitialServiceSearch(false);
    },
    [integrationRepository],
  );

  const onAddServices = async (): Promise<void> => {
    setCurrentState(PARTICIPANTS_STATE.ADD_SERVICE);

    await searchServices(searchInput);
  };

  const openManageServices = (): void => {
    if (isNonEmptyString(manageServicesUrl)) {
      safeWindowOpen(manageServicesUrl);
    }
  };

  const onServiceSelect = (entity: ServiceEntity): void => {
    return togglePanel(PanelState.GROUP_PARTICIPANT_SERVICE, entity, true);
  };

  const addUsers = async (): Promise<void> => {
    const userEntities = selectedContacts.slice();

    await conversationRepository.addUsers(activeConversation, userEntities);
  };

  const onAddParticipants = async (): Promise<void> => {
    await addUsers();
    onBack();
  };

  const onSearchInput = useCallback(
    async (value: string): Promise<void> => {
      setSearchInput(value);

      if (isAddServiceState && activeConversation.protocol === CONVERSATION_PROTOCOL.PROTEUS) {
        await searchServices(value);
      }
    },
    [activeConversation.protocol, isAddServiceState, searchServices],
  );

  return (
    <div id="add-participants" className="add-participants panel__page">
      <PanelHeader
        showBackArrow
        goBackUie="go-back-add-participants"
        onGoBack={onBack}
        onClose={onClose}
        title={headerText}
        titleDataUieName="status-people-selected"
        shouldFocusFirstButton={false}
      />

      <div className="panel__content panel__content--fill">
        <SearchInput
          input={searchInput}
          setInput={onSearchInput}
          selectedUsers={selectedContacts}
          placeholder={translate('addParticipantsSearchPlaceholder')}
        />

        {showIntegrations && (
          <div className="panel__tabs">
            <div
              role="button"
              tabIndex={TabIndex.FOCUSABLE}
              className={cx('panel__tab', {'panel__tab--active': isAddPeopleState})}
              onClick={onAddPeople}
              onKeyDown={event => {
                return handleKeyDown({
                  event,
                  callback: onAddPeople,
                  keys: [KEY.ENTER, KEY.SPACE],
                });
              }}
              data-uie-name="do-add-people"
            >
              {translate('addParticipantsTabsPeople')}
            </div>

            <div
              role="button"
              tabIndex={TabIndex.FOCUSABLE}
              className={cx('panel__tab', {'panel__tab--active': isAddServiceState})}
              onClick={onAddServices}
              onKeyDown={event => {
                return handleKeyDown({
                  event,
                  callback: onAddServices,
                  keys: [KEY.ENTER, KEY.SPACE],
                });
              }}
              data-uie-name="do-add-services"
            >
              {translate('addParticipantsTabsApps')}
            </div>
          </div>
        )}

        <FadingScrollbar className="add-participants__list panel__content">
          {isAddPeopleState && (
            <UserSearchableList
              users={contacts}
              onUpdateSelectedUsers={setSelectedContacts}
              filter={searchInput}
              selected={selectedContacts}
              searchRepository={searchRepository}
              teamRepository={teamRepository}
              conversationRepository={conversationRepository}
              excludeUsers={participatingUserIds}
              selfUser={selfUser}
              isSelectable
              allowRemoteSearch
              filterRemoteTeamUsers
              showPendingOnboarding
            />
          )}

          {isAddServiceState && (
            <>
              {isNonEmptyArray(servicesList) && (
                <>
                  {canManageServices() && isNonEmptyString(manageServicesUrl) && (
                    <ul className="panel-manage-services left-list-items">
                      <li
                        role="presentation"
                        tabIndex={TabIndex.FOCUSABLE}
                        className="left-list-item left-list-item-clickable"
                        onClick={openManageServices}
                        onKeyDown={event => {
                          return handleKeyDown({
                            event,
                            callback: openManageServices,
                            keys: [KEY.ENTER, KEY.SPACE],
                          });
                        }}
                        data-uie-name="go-manage-services"
                      >
                        <div className="left-column-icon left-column-icon-dark">
                          <Icon.ServiceIcon />
                        </div>

                        <div className="column-center">{translate('addParticipantsManageApps')}</div>
                      </li>
                    </ul>
                  )}

                  <ServiceList services={servicesList} onServiceClick={onServiceSelect} isSearching={isSearching} />
                </>
              )}

              {isEmptyArray(servicesList) && !isInitialServiceSearch && (
                <div className="search__no-services">
                  <Icon.ServiceIcon className="search__no-services__icon" />

                  {canManageServices() && isNonEmptyString(manageServicesUrl) && (
                    <>
                      <div className="search__no-services__info" data-uie-name="label-no-services-enabled-manager">
                        {translate('addParticipantsNoAppsManager')}
                      </div>

                      <Button
                        variant={ButtonVariant.TERTIARY}
                        type="button"
                        tabIndex={TabIndex.FOCUSABLE}
                        onClick={openManageServices}
                        onKeyDown={event => {
                          return handleKeyDown({
                            event,
                            callback: openManageServices,
                            keys: [KEY.ENTER, KEY.SPACE],
                          });
                        }}
                        data-uie-name="go-enable-services"
                        style={{marginTop: '1em'}}
                      >
                        {translate('addParticipantsManageAppsNoResults')}
                      </Button>
                    </>
                  )}

                  {!canManageServices() && (
                    <div className="search__no-services__info" data-uie-name="label-no-services-enabled">
                      {translate('addParticipantsNoAppsMember')}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </FadingScrollbar>

        {isAddPeopleState && (
          <div className="add-participants__footer">
            <Button type="button" disabled={!enabledAddAction} onClick={onAddParticipants} data-uie-name="do-create">
              {translate('addParticipantsConfirmLabel')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export {AddParticipants};
