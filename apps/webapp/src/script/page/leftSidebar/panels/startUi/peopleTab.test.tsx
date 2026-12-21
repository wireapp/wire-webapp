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
import '../../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../../../../test/vitest/testIdAttributeTestSetup';
import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';

import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import ko from 'knockout';

import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import {pendingOnboardingStatusFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import {User} from '../../../../repositories/entity/user/user';
import {SearchRepository} from '../../../../repositories/search/searchRepository';
import {TeamEntity} from '../../../../repositories/team/teamEntity';
import {TeamRepository} from '../../../../repositories/team/teamRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {UserState} from '../../../../repositories/user/userState';
import {ROLE} from '../../../../repositories/user/userPermission';
import {translateForTest} from '../../../../util/test/translateForTest';

import {PeopleTab, PeopleTabProps, SearchResultsData} from './peopleTab';

type UserDefinition = {
  id: string;
  name: string;
  username: string;
};
type MinimalSearchRepository = Pick<SearchRepository, 'normalizeQuery' | 'searchUserInSet'>;
type MinimalTeamRepository = Pick<TeamRepository, 'isSelfConnectedTo' | 'loadTeamAppsAndCollaborators'>;
type MinimalConversationRepository = Pick<PeopleTabProps['conversationRepository'], never>;
type MinimalUserRepository = Pick<PeopleTabProps['userRepository'], never>;

function createUser(userDefinition: UserDefinition): User {
  const {id, name, username} = userDefinition;
  const user = new User(id, 'example.com', translateForTest);
  user.name(name);
  user.username(username);

  return user;
}

function searchUsersByQuery(query: string, users: User[]): User[] {
  const normalizedQuery = query.trim().toLowerCase();

  return users.filter(user => {
    return (
      user.name().toLowerCase().includes(normalizedQuery) || user.username().toLowerCase().includes(normalizedQuery)
    );
  });
}

function createConversationState(localUsers: User[], teamState: TeamState): ConversationState {
  const conversationState = new ConversationState(new UserState(), teamState);

  Object.defineProperty(conversationState, 'connectedUsers', {
    value: ko.pureComputed(() => {
      return localUsers;
    }),
  });
  conversationState.hasConversationWith = () => {
    return true;
  };

  return conversationState;
}

function createTeamState(): TeamState {
  const teamState = new TeamState(new UserState());

  Object.defineProperty(teamState, 'teamSize', {
    value: ko.pureComputed(() => {
      return 3;
    }),
  });
  teamState.isInTeam = () => {
    return true;
  };

  return teamState;
}

describe('PeopleTab', () => {
  it('updates the visible people list when the search query changes', async () => {
    const aliceExample = createUser({
      id: 'alice-id',
      name: 'Alice Example',
      username: 'aliceexample',
    });
    const bobTest = createUser({
      id: 'bob-id',
      name: 'Bob Test',
      username: 'bobtest',
    });
    const charlieExample = createUser({
      id: 'charlie-id',
      name: 'Charlie Example',
      username: 'charlieexample',
    });
    const localUsers = [aliceExample, bobTest, charlieExample];
    const selfUser = createUser({
      id: 'self-id',
      name: 'Self User',
      username: 'selfuser',
    });
    const teamState = createTeamState();
    const conversationState = createConversationState(localUsers, teamState);
    const searchRepositoryDouble = {
      normalizeQuery: (query: string) => {
        return {query: query.trim().toLowerCase(), isHandleQuery: false};
      },
      searchUserInSet: (query: string, users: User[]) => {
        return searchUsersByQuery(query, users);
      },
    } satisfies MinimalSearchRepository;
    const teamRepositoryDouble = {
      isSelfConnectedTo: () => {
        return false;
      },
      loadTeamAppsAndCollaborators: async () => {
        return undefined;
      },
    } satisfies MinimalTeamRepository;
    const conversationRepositoryDouble = {} satisfies MinimalConversationRepository;
    const userRepositoryDouble = {} satisfies MinimalUserRepository;
    const onSearchResults = vi.fn<(...invocationArguments: [SearchResultsData | undefined]) => void>();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker,
        translate: translateForTest,
      }),
    );

    const properties: PeopleTabProps = {
      canInviteTeamMembers: false,
      canSearchUnconnectedUsers: false,
      conversationRepository: conversationRepositoryDouble as PeopleTabProps['conversationRepository'],
      conversationState,
      isFederated: false,
      isTeam: true,
      onClickApp: vi.fn(),
      onClickContact: vi.fn(),
      onClickUser: vi.fn(),
      onSearchResults,
      searchQuery: '',
      searchRepository: searchRepositoryDouble as PeopleTabProps['searchRepository'],
      selfUser,
      teamRepository: teamRepositoryDouble as unknown as PeopleTabProps['teamRepository'],
      teamState,
      userRepository: userRepositoryDouble as PeopleTabProps['userRepository'],
      userState: new UserState(),
    };

    const {rerender} = render(
      <ThemeProvider>{rootProviderWrapper({children: <PeopleTab {...properties} searchQuery="" />})}</ThemeProvider>,
    );

    expect(screen.getByText('Alice Example')).toBeInTheDocument();
    expect(screen.getByText('Bob Test')).toBeInTheDocument();
    expect(screen.getByText('Charlie Example')).toBeInTheDocument();

    await waitFor(() => {
      expect(onSearchResults).toHaveBeenCalledWith(undefined);
    });

    onSearchResults.mockClear();

    rerender(
      <ThemeProvider>
        {rootProviderWrapper({children: <PeopleTab {...properties} searchQuery="test" />})}
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Alice Example')).toBeNull();
      expect(screen.queryByText('Charlie Example')).toBeNull();
    });

    expect(screen.getByText('Bob Test')).toBeInTheDocument();
  });

  it('groups teammates and connected guests separately from public results, with collapsible sections', async () => {
    const teammate = createUser({id: 'team-user', name: 'Marie Team', username: 'marie_team'});
    const connectedGuest = createUser({id: 'connected-user', name: 'Marie Contact', username: 'marie_contact'});
    const unconnectedTeammate = createUser({
      id: 'unconnected',
      name: 'Marie Unconnected',
      username: 'marie_unconnected',
    });
    const publicUser = createUser({id: 'public-user', name: 'Marie Public', username: 'marie_public'});
    const selfUser = createUser({id: 'self', name: 'Self', username: 'self'});
    selfUser.teamId = 'team-id';
    teammate.teamId = 'team-id';
    unconnectedTeammate.teamId = 'team-id';
    const teamState = createTeamState();
    Object.defineProperty(teamState, 'teamUsers', {
      value: ko.pureComputed(() => {
        return [teammate, connectedGuest, unconnectedTeammate];
      }),
    });
    const userState = new UserState();
    Object.defineProperty(userState, 'connectedUsers', {
      value: ko.pureComputed(() => {
        return [connectedGuest];
      }),
    });
    const conversationState = createConversationState([], teamState);
    conversationState.hasConversationWith = user => {
      return user.id === teammate.id;
    };
    const onClickContact = vi.fn();
    const onClickUser = vi.fn();
    const onSearchResults = vi.fn();
    const properties: PeopleTabProps = {
      canInviteTeamMembers: false,
      canSearchUnconnectedUsers: true,
      conversationRepository: {} as PeopleTabProps['conversationRepository'],
      conversationState,
      isFederated: false,
      isTeam: true,
      onClickApp: vi.fn(),
      onClickContact,
      onClickUser,
      onSearchResults,
      searchQuery: 'marie',
      searchRepository: {
        normalizeQuery: (query: string) => {
          return {query};
        },
        searchUserInSet: searchUsersByQuery,
        searchByName: vi.fn().mockResolvedValue([teammate, connectedGuest, publicUser]),
      } as unknown as PeopleTabProps['searchRepository'],
      selfUser,
      teamRepository: {
        isSelfConnectedTo: (id: string) => {
          return id === connectedGuest.id;
        },
        filterExternals: async (users: User[]) => {
          return users;
        },
      } as unknown as PeopleTabProps['teamRepository'],
      teamState,
      userRepository: {} as PeopleTabProps['userRepository'],
      userState,
    };
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        translate: translateForTest,
      }),
    );
    const {rerender} = render(withThemeAndRootContext(<PeopleTab {...properties} />, wrapper));
    const publicSection = await screen.findByRole('button', {name: /searchPublicWire/});
    expect(publicSection).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Marie Public')).not.toBeInTheDocument();
    expect(onSearchResults).toHaveBeenLastCalledWith({
      contacts: expect.arrayContaining([teammate, connectedGuest, unconnectedTeammate]),
      others: [publicUser],
    });
    expect(screen.getByText('Marie Unconnected')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Marie Team'));
    expect(onClickContact).toHaveBeenCalledWith(teammate, expect.anything());
    fireEvent.click(publicSection);
    fireEvent.click(screen.getByText('Marie Public'));
    expect(onClickUser).toHaveBeenCalledWith(publicUser, expect.anything());
    const contactsSection = screen.getByRole('button', {name: /searchYourContacts/});
    fireEvent.click(contactsSection);
    expect(screen.queryByText('Marie Team')).not.toBeInTheDocument();
    expect(contactsSection).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(contactsSection);
    expect(screen.getByText('Marie Team')).toBeInTheDocument();
    rerender(withThemeAndRootContext(<PeopleTab {...properties} searchQuery="" />, wrapper));
    await waitFor(() => {
      return expect(screen.queryByRole('button', {name: /searchPublicWire/})).not.toBeInTheDocument();
    });
    expect(screen.getByText('Marie Team')).toBeInTheDocument();
    expect(screen.getByText('Marie Contact')).toBeInTheDocument();
    expect(screen.getByText('Marie Unconnected')).toBeInTheDocument();
  });

  it.each([
    {hasConversation: true, isConnected: false, visible: true},
    {hasConversation: false, isConnected: true, visible: true},
    {hasConversation: false, isConnected: false, visible: false},
    {hasConversation: false, isConnected: false, visible: false, query: 'external_contact'},
    {hasConversation: false, isConnected: false, visible: false, query: 'External Contact'},
  ])(
    'filters external contacts by existing relationship: %j',
    async ({hasConversation, isConnected, visible, query = 'external'}) => {
      const external = createUser({id: 'external', name: 'External Contact', username: 'external_contact'});
      const selfUser = createUser({id: 'self', name: 'Self', username: 'self'});
      selfUser.teamId = 'team-id';
      external.teamId = 'team-id';
      const teamState = createTeamState();
      teamState.memberRoles({[external.id]: ROLE.PARTNER});
      Object.defineProperty(teamState, 'teamUsers', {
        value: ko.pureComputed(() => {
          return [external];
        }),
      });
      const conversationState = createConversationState([], teamState);
      conversationState.hasConversationWith = () => {
        return hasConversation;
      };
      const onSearchResults = vi.fn();
      const onClickContact = vi.fn();
      const properties: PeopleTabProps = {
        canInviteTeamMembers: false,
        canSearchUnconnectedUsers: true,
        conversationRepository: {} as PeopleTabProps['conversationRepository'],
        conversationState,
        isFederated: false,
        isTeam: true,
        onClickApp: vi.fn(),
        onClickContact,
        onClickUser: vi.fn(),
        onSearchResults,
        searchQuery: '',
        searchRepository: {
          normalizeQuery: (query: string) => {
            return {query};
          },
          searchUserInSet: searchUsersByQuery,
          searchByName: vi.fn().mockResolvedValue([external]),
        } as unknown as PeopleTabProps['searchRepository'],
        selfUser,
        teamRepository: {
          isSelfConnectedTo: () => {
            return isConnected;
          },
          filterExternals: vi.fn().mockResolvedValue([]),
        } as unknown as PeopleTabProps['teamRepository'],
        teamState,
        userRepository: {} as PeopleTabProps['userRepository'],
        userState: new UserState(),
      };
      const wrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({
          fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
          translate: translateForTest,
        }),
      );
      const {rerender} = render(withThemeAndRootContext(<PeopleTab {...properties} />, wrapper));
      expect(screen.queryByText('External Contact') !== null).toBe(visible);

      rerender(withThemeAndRootContext(<PeopleTab {...properties} searchQuery={query} />, wrapper));
      await waitFor(() => {
        expect(properties.teamRepository.filterExternals).toHaveBeenCalled();
        expect(onSearchResults).toHaveBeenLastCalledWith({
          contacts: visible ? [external] : [],
          others: visible ? [] : [external],
        });
      });
      expect(screen.queryByText('External Contact') !== null).toBe(visible);
      if (visible) {
        fireEvent.click(screen.getByText('External Contact'));
        expect(onClickContact).toHaveBeenCalledWith(external, expect.anything());
      } else {
        fireEvent.click(screen.getByRole('button', {name: /searchPublicWire/}));
        fireEvent.click(screen.getByText('External Contact'));
        expect(properties.onClickUser).toHaveBeenCalledWith(external, expect.anything());
        expect(onClickContact).not.toHaveBeenCalled();
      }
    },
  );

  it('renders team apps from teamState.teamApps, filters them by the search query, and routes clicks through onClickApp', async () => {
    const emmaApp = createUser({id: 'emma-app-id', name: 'Emma App', username: 'emmaapp'});
    const oliviaApp = createUser({id: 'olivia-app-id', name: 'Olivia App', username: 'oliviaapp'});
    const selfUser = createUser({id: 'self-id', name: 'Self User', username: 'selfuser'});

    const teamState = createTeamState();
    teamState.team(new TeamEntity('team-id'));
    teamState.teamApps([emmaApp, oliviaApp]);

    const conversationState = createConversationState([], teamState);
    const searchRepositoryDouble = {
      normalizeQuery: (query: string) => {
        return {query: query.trim().toLowerCase(), isHandleQuery: false};
      },
      searchUserInSet: (query: string, users: User[]): User[] => {
        return searchUsersByQuery(query, users);
      },
    } satisfies MinimalSearchRepository;
    const loadTeamAppsAndCollaborators = vi.fn(async () => {
      return undefined;
    });
    const teamRepositoryDouble = {
      isSelfConnectedTo: () => {
        return false;
      },
      loadTeamAppsAndCollaborators,
    } satisfies MinimalTeamRepository;
    const conversationRepositoryDouble = {} satisfies MinimalConversationRepository;
    const userRepositoryDouble = {} satisfies MinimalUserRepository;
    const onClickApp = vi.fn();
    const onSearchResults = vi.fn<(...invocationArguments: [SearchResultsData | undefined]) => void>();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker,
        translate: translateForTest,
      }),
    );

    const properties: PeopleTabProps = {
      canInviteTeamMembers: false,
      canSearchUnconnectedUsers: false,
      conversationRepository: conversationRepositoryDouble as PeopleTabProps['conversationRepository'],
      conversationState,
      isFederated: false,
      isTeam: true,
      onClickApp,
      onClickContact: vi.fn(),
      onClickUser: vi.fn(),
      onSearchResults,
      searchQuery: '',
      searchRepository: searchRepositoryDouble as PeopleTabProps['searchRepository'],
      selfUser,
      teamRepository: teamRepositoryDouble as unknown as PeopleTabProps['teamRepository'],
      teamState,
      userRepository: userRepositoryDouble as PeopleTabProps['userRepository'],
      userState: new UserState(),
    };

    const {rerender} = render(
      <ThemeProvider>{rootProviderWrapper({children: <PeopleTab {...properties} searchQuery="" />})}</ThemeProvider>,
    );

    // TeamRepository.loadTeamAppsAndCollaborators is triggered on mount so TeamState.teamApps gets populated
    await waitFor(() => {
      expect(loadTeamAppsAndCollaborators).toHaveBeenCalledWith('team-id', expect.any(AbortController));
    });

    expect(screen.getByText('Emma App')).toBeInTheDocument();
    expect(screen.getByText('Olivia App')).toBeInTheDocument();

    // Clicking an app routes through onClickApp (opens the service detail modal), not a 1:1 conversation
    fireEvent.click(screen.getByText('Emma App'));
    expect(onClickApp).toHaveBeenCalledWith(emmaApp, expect.anything());

    rerender(
      <ThemeProvider>
        {rootProviderWrapper({children: <PeopleTab {...properties} searchQuery="olivia" />})}
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByText('Emma App')).toBeNull();
      expect(screen.getByText('Olivia App')).toBeInTheDocument();
      expect(onSearchResults).toHaveBeenLastCalledWith({contacts: [], others: []});
    });
  });
  it('shows the pending onboarding badge for federated search results that have not onboarded yet', async () => {
    const selfUser = createUser({id: 'self-id', name: 'Self User', username: 'selfuser'});
    selfUser.teamId = 'self-team-id';
    const pendingFederatedUser = new User('pending-federated-id', 'remote.example.com', translateForTest);
    pendingFederatedUser.name('Pending Federated');
    pendingFederatedUser.username('pendingfederated');
    pendingFederatedUser.teamId = 'remote-team-id';
    pendingFederatedUser.isPendingOnboarding(true);
    const onboardedFederatedUser = new User('onboarded-federated-id', 'remote.example.com', translateForTest);
    onboardedFederatedUser.name('Onboarded Federated');
    onboardedFederatedUser.username('onboardedfederated');
    onboardedFederatedUser.teamId = 'remote-team-id';

    const teamState = createTeamState();
    const conversationState = createConversationState([], teamState);
    const searchRepositoryDouble = {
      normalizeQuery: (query: string) => {
        return {query: query.trim().toLowerCase(), isHandleQuery: false};
      },
      searchUserInSet: (query: string, users: User[]): User[] => {
        return searchUsersByQuery(query, users);
      },
      searchByName: async () => {
        return [pendingFederatedUser, onboardedFederatedUser];
      },
    } satisfies MinimalSearchRepository & Pick<SearchRepository, 'searchByName'>;
    const teamRepositoryDouble = {
      filterExternals: async (users: User[]) => {
        return users;
      },
      isSelfConnectedTo: () => {
        return false;
      },
      loadTeamAppsAndCollaborators: async () => {
        return undefined;
      },
    } satisfies MinimalTeamRepository & Pick<TeamRepository, 'filterExternals'>;
    const conversationRepositoryDouble = {} satisfies MinimalConversationRepository;
    const userRepositoryDouble = {} satisfies MinimalUserRepository;
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker,
        translate: translateForTest,
        isFeatureToggleEnabled: featureName => {
          return featureName === pendingOnboardingStatusFeatureToggleName;
        },
      }),
    );

    const properties: PeopleTabProps = {
      canInviteTeamMembers: false,
      canSearchUnconnectedUsers: true,
      conversationRepository: conversationRepositoryDouble as PeopleTabProps['conversationRepository'],
      conversationState,
      isFederated: true,
      isTeam: true,
      onClickApp: vi.fn(),
      onClickContact: vi.fn(),
      onClickUser: vi.fn(),
      onSearchResults: vi.fn(),
      searchQuery: 'federated',
      searchRepository: searchRepositoryDouble as unknown as PeopleTabProps['searchRepository'],
      selfUser,
      teamRepository: teamRepositoryDouble as unknown as PeopleTabProps['teamRepository'],
      teamState,
      userRepository: userRepositoryDouble as PeopleTabProps['userRepository'],
      userState: new UserState(),
    };

    render(<ThemeProvider>{rootProviderWrapper({children: <PeopleTab {...properties} />})}</ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', {name: /searchPublicWire/}));

    const findUserItem = async (userName: string): Promise<HTMLElement> => {
      const userItems = await screen.findAllByTestId('item-user');
      const userItem = userItems.find(item => {
        return item.getAttribute('data-uie-value') === userName;
      });
      if (userItem === undefined) {
        throw new Error(`No list item rendered for ${userName}`);
      }
      return userItem;
    };

    const pendingItem = await findUserItem('Pending Federated');
    const onboardedItem = await findUserItem('Onboarded Federated');

    expect(within(pendingItem).getByTestId('status-pending-onboarding')).toBeInTheDocument();
    expect(within(onboardedItem).queryByTestId('status-pending-onboarding')).toBeNull();
  });
});
