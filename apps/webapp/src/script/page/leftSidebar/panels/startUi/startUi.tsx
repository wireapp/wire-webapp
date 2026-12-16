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

import {useEffect, useMemo, useRef, useState, type FunctionComponent} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {container} from 'tsyringe';

import {PeopleTab, SearchResultsData} from './peopleTab';
import {ServicesTab} from './servicesTab';

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {showInviteModal} from '../../../../components/modals/inviteModal/inviteModal';
import {showServiceModal} from '../../../../components/modals/serviceModal/serviceModal';
import {showUserModal} from '../../../../components/modals/userModal/userModal.state';
import {SearchInput} from '../../../../components/searchInput/searchInput';
import {Config} from '../../../../config';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import {User} from '../../../../repositories/entity/user/user';
import {IntegrationRepository} from '../../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../../repositories/integration/serviceEntity';
import {SearchRepository} from '../../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../../repositories/team/teamRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {generatePermissionHelpers} from '../../../../repositories/user/userPermission';
import {UserRepository} from '../../../../repositories/user/userRepository';
import {UserState} from '../../../../repositories/user/userState';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {getLogger} from '../../../../util/logger';
import {MainViewModel} from '../../../../viewModel/mainViewModel';
import {useApplicationContext} from '../../../rootProvider';
import {SidebarTabs, useSidebarStore} from '../conversations/useSidebarStore';
import {ListWrapper} from '../listWrapper';

type StartUIProps = {
  conversationRepository: ConversationRepository;
  conversationState?: ConversationState;
  integrationRepository: IntegrationRepository;
  isFederated: boolean;
  mainViewModel: MainViewModel;
  searchRepository: SearchRepository;
  teamRepository: TeamRepository;
  selfUser: User;
  teamState?: TeamState;
  userRepository: UserRepository;
  userState?: UserState;
};

const logger = getLogger('StartUI');

const enum Tabs {
  PEOPLE,
  SERVICES,
}

const StartUI: FunctionComponent<StartUIProps> = ({
  userState = container.resolve(UserState),
  teamState = container.resolve(TeamState),
  conversationState = container.resolve(ConversationState),
  conversationRepository,
  searchRepository,
  integrationRepository,
  teamRepository,
  mainViewModel,
  userRepository,
  isFederated,
  selfUser,
}: StartUIProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const brandName = Config.getConfig().BRAND_NAME;
  const {canInviteTeamMembers, canSearchUnconnectedUsers, canManageServices, canChatWithServices} =
    generatePermissionHelpers(selfUser.teamRole());

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await conversationRepository.loadMissingConversations();
    });
  }, [conversationRepository, fireAndForgetInvoker]);

  const actions = mainViewModel.actions;
  const isTeam = teamState.isTeam();
  const defaultProtocol = teamState.teamFeatures()?.mls?.config.defaultProtocol;
  const isProteus = defaultProtocol !== CONVERSATION_PROTOCOL.MLS;
  const {isAppsEnabled, teamApps} = useKoSubscribableChildren(teamState, ['isAppsEnabled', 'teamApps']);
  const teamId = teamState.team()?.id;

  // Proteus teams list the whitelisted (legacy) services, MLS teams list the team's apps.
  const showServiceTab =
    isTeam && canChatWithServices() && (isProteus ? teamState.hasWhitelistedServices() : isAppsEnabled);
  const showAppsInTab = showServiceTab && !isProteus;

  useEffect(() => {
    if (!isTeam || teamId === undefined) {
      return undefined;
    }

    const abortController = new AbortController();

    fireAndForgetInvoker.fireAndForget(async () => {
      await teamRepository.loadTeamAppsAndCollaborators(teamId, abortController).catch((error: unknown) => {
        if (!abortController.signal.aborted) {
          logger.error('Failed to load team apps and collaborators', {error});
        }
      });
    });

    return () => {
      abortController.abort();
    };
  }, [fireAndForgetInvoker, isTeam, teamId, teamRepository]);

  const [searchQuery, setSearchQuery] = useState('');

  const apps = useMemo(() => {
    if (!showAppsInTab) {
      return undefined;
    }

    return integrationRepository.filterServices(
      teamApps.map(app => {
        return integrationRepository.mapServiceFromUser(app);
      }),
      searchQuery,
    );
  }, [integrationRepository, searchQuery, showAppsInTab, teamApps]);
  const [activeTab, setActiveTab] = useState(Tabs.PEOPLE);

  const {setCurrentTab: setCurrentSidebarTab} = useSidebarStore();

  const peopleSearchResults = useRef<SearchResultsData | undefined>(undefined);

  const openFirstConversation = async (): Promise<void> => {
    if (!isNullOrUndefined(peopleSearchResults.current)) {
      const {contacts} = peopleSearchResults.current;
      if (contacts.length > 0) {
        return openContact(contacts[0]);
      }
    }
  };

  const openContact = async (user: User): Promise<void> => {
    const isSameTeam =
      isNonEmptyString(user.teamId) && isNonEmptyString(selfUser.teamId) && user.teamId === selfUser.teamId;
    const has1to1Conversation = conversationState.has1to1ConversationWithUser(user.qualifiedId);

    if (isSameTeam && !has1to1Conversation) {
      return showUserModal({domain: user.domain, id: user.id});
    }

    const conversationEntity = await actions.getOrCreate1to1Conversation(user);
    setCurrentSidebarTab(SidebarTabs.RECENT);
    return actions.open1to1Conversation(conversationEntity);
  };

  const openOther = (user: User): void | Promise<void> => {
    if (user.isOutgoingRequest()) {
      return openContact(user);
    }

    return showUserModal({domain: user.domain, id: user.id});
  };

  const openService = (service: ServiceEntity): void => {
    showServiceModal({
      translate,
      actionsViewModel: mainViewModel.actions,
      integrationRepository: integrationRepository,
      service: service,
      fireAndForgetInvoker,
    });
  };

  const openApp = (user: User): void => {
    return openService(integrationRepository.mapServiceFromUser(user));
  };
  const openInviteModal = (): void => {
    return showInviteModal({translate, selfUser});
  };

  const before = (
    <div id="start-ui-header" className={cx('start-ui-header', {'start-ui-header-integrations': isTeam})}>
      <div className="start-ui-header-user-input" data-uie-name="enter-search">
        <SearchInput
          input={searchQuery}
          placeholder={translate('searchPeopleOnlyPlaceholder')}
          setInput={setSearchQuery}
          onEnter={openFirstConversation}
          forceDark
        />
      </div>
      {showServiceTab && (
        <ul className="start-ui-list-tabs">
          <li className={`start-ui-list-tab ${activeTab === Tabs.PEOPLE ? 'active' : ''}`}>
            <button
              className="start-ui-list-tab-button"
              type="button"
              disabled={activeTab === Tabs.PEOPLE}
              onClick={() => {
                return setActiveTab(Tabs.PEOPLE);
              }}
              data-uie-name="do-add-people"
            >
              {translate('searchPeople')}
            </button>
          </li>
          <li className={`start-ui-list-tab ${activeTab === Tabs.SERVICES ? 'active' : ''}`}>
            <button
              className="start-ui-list-tab-button"
              type="button"
              disabled={activeTab === Tabs.SERVICES}
              onClick={() => {
                return setActiveTab(Tabs.SERVICES);
              }}
              data-uie-name="do-add-services"
            >
              {translate('searchApps')}
            </button>
          </li>
        </ul>
      )}
    </div>
  );

  const content =
    activeTab === Tabs.PEOPLE ? (
      <>
        <h2 className="visually-hidden">{translate('conversationFooterContacts')}</h2>

        <PeopleTab
          searchQuery={searchQuery}
          isTeam={isTeam}
          isFederated={isFederated}
          teamRepository={teamRepository}
          teamState={teamState}
          selfUser={selfUser}
          userState={userState}
          canSearchUnconnectedUsers={canSearchUnconnectedUsers()}
          conversationState={conversationState}
          searchRepository={searchRepository}
          conversationRepository={conversationRepository}
          canInviteTeamMembers={canInviteTeamMembers()}
          userRepository={userRepository}
          showApps={!showAppsInTab}
          onClickApp={openApp}
          onClickContact={openContact}
          onClickUser={openOther}
          onSearchResults={searchResult => {
            return (peopleSearchResults.current = searchResult);
          }}
        />
      </>
    ) : (
      <ServicesTab
        apps={apps}
        searchQuery={searchQuery}
        canManageServices={canManageServices()}
        integrationRepository={integrationRepository}
        onClickService={openService}
      />
    );

  const footer = !isTeam ? (
    <button className="start-ui-import" onClick={openInviteModal} data-uie-name="show-invite-modal">
      <span className="icon-invite start-ui-import-icon"></span>
      <span>{translate('searchInvite', {brandName})}</span>
    </button>
  ) : undefined;

  return (
    <ListWrapper
      id="start-ui"
      headerUieName="status-team-name-search"
      before={before}
      footer={footer}
      hasHeader={false}
    >
      {content}
    </ListWrapper>
  );
};

export {StartUI};
