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

import {useCallback, useEffect, useMemo, useRef, useState, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {partition} from 'underscore';
import {useDebouncedCallback} from 'use-debounce';

import {ContactSearchSection} from './components/contactSearchSection';
import {TopPeople} from './components/topPeople';

import {BackendErrorLabel} from '../../../../apiClient/http/backendErrorLabel';
import * as Icon from '../../../../components/icon';
import {UserList, UserlistMode} from '../../../../components/userList/userList';
import {getManageTeamUrl} from '../../../../externalRoute';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import {User} from '../../../../repositories/entity/user/user';
import {SearchRepository} from '../../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../../repositories/team/teamRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {UserRepository} from '../../../../repositories/user/userRepository';
import {UserState} from '../../../../repositories/user/userState';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {getLogger} from '../../../../util/logger';
import {safeWindowOpen} from '../../../../util/sanitizationUtil';
import {sortByPriority} from '../../../../util/stringUtil';
import {isBackendError} from '../../../../util/typePredicateUtil';
import {useApplicationContext} from '../../../rootProvider';

export type SearchResultsData = {contacts: User[]; others: User[]};

const TOP_PEOPLE_LIMIT = 6;
const SEARCH_DEBOUNCE_MILLISECONDS = 300;

const logger = getLogger('PeopleSearch');

export interface PeopleTabProps {
  canInviteTeamMembers: boolean;
  canSearchUnconnectedUsers: boolean;
  conversationRepository: ConversationRepository;
  conversationState: ConversationState;
  isFederated: boolean;
  isTeam: boolean;
  onClickApp: (user: User) => void;
  onClickContact: (user: User) => void;
  onClickUser: (user: User) => void;
  onSearchResults: (results: SearchResultsData | undefined) => void;
  searchQuery: string;
  searchRepository: SearchRepository;
  teamRepository: TeamRepository;
  teamState: TeamState;
  userRepository: UserRepository;
  userState: UserState;
  selfUser: User;
}

export const PeopleTab: FunctionComponent<PeopleTabProps> = ({
  searchQuery,
  isTeam,
  isFederated,
  teamRepository,
  teamState,
  userState,
  selfUser,
  canInviteTeamMembers,
  canSearchUnconnectedUsers,
  conversationState,
  searchRepository,
  conversationRepository,
  userRepository,
  onClickApp,
  onClickContact,
  onClickUser,
  onSearchResults,
}: PeopleTabProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [topPeople, setTopPeople] = useState<User[]>([]);
  const teamSize = teamState.teamSize();
  const [hasFederationError, setHasFederationError] = useState(false);
  const currentSearchQuery = useRef('');

  const inTeam = teamState.isInTeam(selfUser);

  const {teamApps} = useKoSubscribableChildren(teamState, ['teamApps']);
  const teamId = teamState.team()?.id;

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

  const filteredApps = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    if (normalizedQuery === '') {
      return teamApps;
    }
    return teamApps.filter(app => {
      return (
        app.name().toLowerCase().includes(normalizedQuery) || app.username().toLowerCase().includes(normalizedQuery)
      );
    });
  }, [teamApps, searchQuery]);

  const getLocalUsers = (): User[] => {
    const connectedUsers = conversationState.connectedUsers();
    if (!canSearchUnconnectedUsers) {
      return connectedUsers;
    }

    let contacts: User[] = [];

    if (!isTeam) {
      contacts = userState.connectedUsers();
    } else {
      // Includes all teammates and connected users, even without an existing conversation.
      contacts = teamState.teamUsers();
    }

    return contacts.filter(user => {
      return (
        user.isAvailable() &&
        !user.isMe &&
        !user.isDeleted &&
        !user.isBlocked() &&
        (!teamState.isExternal(user.id) ||
          conversationState.hasConversationWith(user) ||
          teamRepository.isSelfConnectedTo(user.id))
      );
    });
  };

  const [results, setResults] = useState<SearchResultsData>({contacts: getLocalUsers(), others: []});
  const hasResults = results.contacts.length + results.others.length + filteredApps.length > 0;

  const manageTeamUrl = getManageTeamUrl('client_landing');

  const organizeTeamSearchResults = async (
    remoteUsers: User[],
    searchResults: SearchResultsData,
    query: string,
  ): Promise<SearchResultsData> => {
    const selfTeamId = selfUser.teamId;
    const [contacts, others] = partition(remoteUsers, user => {
      return user.teamId === selfTeamId;
    });
    const nonExternalContacts = await teamRepository.filterExternals(contacts);
    const externalUsers = contacts.filter(user => {
      return !nonExternalContacts.some(contact => {
        return contact.id === user.id && contact.domain === user.domain;
      });
    });
    const [connectedOthers, publicUsers] = partition(others, user => {
      return user.isConnected();
    });
    return {
      ...searchResults,
      contacts: [...searchResults.contacts, ...nonExternalContacts, ...connectedOthers].toSorted((userA, userB) => {
        return sortByPriority(userA.name(), userB.name(), query);
      }),
      others: [...externalUsers, ...publicUsers],
    };
  };

  const getTopPeople = useCallback(() => {
    return conversationRepository
      .getMostActiveConversations()
      .then(conversationEntities => {
        return conversationEntities
          .filter(conversation => {
            return conversation.is1to1();
          })
          .slice(0, TOP_PEOPLE_LIMIT)
          .map(conversation => {
            return conversation.participating_user_ids()[0];
          });
      })
      .then(userIds => {
        return userRepository.getUsersById(userIds);
      })
      .then(userEntities => {
        return userEntities.filter(user => {
          return !user.isBlocked();
        });
      });
  }, [conversationRepository, userRepository]);

  useEffect(() => {
    if (!isTeam) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await getTopPeople().then(setTopPeople);
      });
    }
  }, [fireAndForgetInvoker, getTopPeople, isTeam]);

  const debouncedSearch = useDebouncedCallback(async () => {
    setHasFederationError(false);
    const {query} = searchRepository.normalizeQuery(searchQuery);
    if (query.length === 0) {
      setResults({contacts: getLocalUsers(), others: []});
      onSearchResults(undefined);
      return;
    }
    const localSearchSources = getLocalUsers();

    const contactResults = searchRepository.searchUserInSet(searchQuery, localSearchSources);

    const localSearchResults: SearchResultsData = {
      contacts: contactResults,
      others: [],
    };
    setResults(localSearchResults);
    onSearchResults(localSearchResults);
    if (canSearchUnconnectedUsers) {
      try {
        const userEntities = await searchRepository.searchByName(searchQuery, selfUser.teamId);
        const onlyRemoteUsers = userEntities.filter(user => {
          return !localSearchResults.contacts.some(contact => {
            return contact.id === user.id && contact.domain === user.domain;
          });
        });
        const results = inTeam
          ? await organizeTeamSearchResults(onlyRemoteUsers, localSearchResults, query)
          : {...localSearchResults, others: onlyRemoteUsers};

        if (currentSearchQuery.current === searchQuery) {
          // Only update the results if the query that has been processed correspond to the current search query
          onSearchResults(results);
          setResults(results);
        }
      } catch (error: unknown) {
        if (currentSearchQuery.current !== searchQuery) {
          return;
        }
        if (isBackendError(error)) {
          if (error.code === HTTP_STATUS.UNPROCESSABLE_ENTITY) {
            return setHasFederationError(true);
          }
          if (error.code === HTTP_STATUS.BAD_REQUEST && error.label === BackendErrorLabel.FEDERATION_NOT_ALLOWED) {
            return logger.warn(`Error searching for contacts: ${error.message}`);
          }
        }
        logger.error(`Error searching for contacts: ${(error as any).message}`, {error});
      }
    }
  }, SEARCH_DEBOUNCE_MILLISECONDS);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await debouncedSearch();
    });
  }, [debouncedSearch, fireAndForgetInvoker, searchQuery]);

  useEffect(() => {
    // keep track of the most up to date value of the search query (in order to cancel outdated queries)
    currentSearchQuery.current = searchQuery;
    return () => {
      currentSearchQuery.current = '';
      onSearchResults(undefined);
    };
  }, [onSearchResults, searchQuery]);

  return (
    <>
      {hasFederationError && (
        <div className="start-ui-fed-domain-unavailable">
          <div className="start-ui-fed-domain-unavailable__head">{translate('searchConnectWithOtherDomain')}</div>
          <span className="start-ui-fed-domain-unavailable__text">
            {translate('searchFederatedDomainNotAvailable')}
          </span>
          {/*@todo: re-enable when federation article is available
                <a className="start-ui-fed-domain-unavailable__link" rel="nofollow noopener noreferrer" target="_blank" data-bind="attr: {href: ''}, text: translate('searchFederatedDomainNotAvailableLearnMore')}"></a>
            */}
        </div>
      )}

      {searchQuery.length === 0 && (
        <>
          <ul className="start-ui-list left-list-items">
            {teamSize === 1 && canInviteTeamMembers && isNonEmptyString(manageTeamUrl) && (
              <li className="left-list-item">
                <button
                  className="left-list-item-button"
                  type="button"
                  onClick={() => {
                    return safeWindowOpen(manageTeamUrl);
                  }}
                  data-uie-name="do-invite-member"
                >
                  <span className="left-column-icon icon-envelope"></span>
                  <span className="column-center">{translate('searchMemberInvite')}</span>
                </button>
              </li>
            )}
          </ul>
          {topPeople.length > 0 && (
            <div className="start-ui-list-top-people" data-uie-name="status-top-people">
              <h3 className="start-ui-list-header start-ui-list-header-top-people">{translate('searchTopPeople')}</h3>
              <div className="search-list-theme-black">
                <div className="top-people">
                  <TopPeople
                    users={topPeople}
                    clickOnUser={onClickContact}
                    fireAndForgetInvoker={fireAndForgetInvoker}
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}
      {!hasFederationError && !hasResults && (
        <>
          {!canSearchUnconnectedUsers && (
            <div className="start-ui-no-search-results__content">
              <span className="start-ui-no-search-results__icon">
                <Icon.MessageIcon />
              </span>
              <p className="start-ui-no-search-results__text" data-uie-name="label-no-search-result">
                {translate('searchNoMatchesPartner')}
              </p>
            </div>
          )}
          {canSearchUnconnectedUsers && isFederated && (
            <div className="start-ui-fed-wrapper">
              <span className="start-ui-fed-wrapper__icon">
                <Icon.ProfileIcon />
              </span>
              <div className="start-ui-fed-wrapper__text">{translate('searchTrySearchFederation')}</div>
              <div className="start-ui-fed-wrapper__button">
                {/*@todo: re-enable when federation article is available
                <button type="button" data-bind="click: () => {}" data-uie-name="do-search-learn-more">
                  {translate('searchTrySearchLearnMore')}
                </button>
          */}
              </div>
            </div>
          )}
          {canSearchUnconnectedUsers && !isFederated && (
            <p className="start-ui-no-search-results">{translate('searchTrySearch')}</p>
          )}
        </>
      )}
      <div className="start-ui-list-search-results">
        <ContactSearchSection
          title={translate('searchYourContacts')}
          description={translate(isTeam ? 'searchYourContactsDescription' : 'searchConnectionsDescription')}
          count={results.contacts.length}
          defaultExpanded
        >
          <UserList
            onClick={onClickContact}
            conversationRepository={conversationRepository}
            mode={UserlistMode.COMPACT}
            users={results.contacts}
            selfUser={selfUser}
            showPendingOnboarding
            noUnderline
            showTeamProfileArrows
            conversationState={conversationState}
          />
          {searchQuery.trim().length > 0 && results.contacts.length === 0 && (
            <p className="connect-search-empty">
              {translate(isTeam ? 'searchNoTeamMatches' : 'searchNoContactMatches')}
            </p>
          )}
        </ContactSearchSection>

        {searchQuery.trim().length > 0 && results.others.length > 0 && (
          <ContactSearchSection
            title={translate('searchPublicWire')}
            description={translate('searchPublicWireDescription')}
            count={results.others.length}
          >
            <UserList
              users={results.others}
              onClick={onClickUser}
              mode={UserlistMode.CONNECT}
              conversationRepository={conversationRepository}
              selfUser={selfUser}
              showPendingOnboarding
              noUnderline
            />
          </ContactSearchSection>
        )}

        {filteredApps.length > 0 && (
          <div className="apps" data-uie-name="status-search-apps">
            <h3 className="start-ui-list-header start-ui-list-header-apps">{translate('searchApps')}</h3>
            <div className="search-list-theme-black">
              <UserList
                users={filteredApps}
                onClick={onClickApp}
                mode={UserlistMode.OTHERS}
                conversationRepository={conversationRepository}
                selfUser={selfUser}
              />
            </div>
          </div>
        )}
      </div>
    </>
  );
};
