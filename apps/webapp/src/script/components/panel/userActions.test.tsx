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
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../util/localizerUtil/translate';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {act, fireEvent, render, type RenderResult} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {ClientMLSError, ClientMLSErrorLabel} from '../../core/messagingProtocols/mls/mlsService/clientMlsError';
import {pendingOnboardingStatusFeatureToggleName} from '../../featureToggles/startupFeatureToggleNames';
import ko from 'knockout';
import {container} from 'tsyringe';

import {PrimaryModalComponent} from '../modals/primaryModal/primaryModal';
import {ConnectionEntity} from '../../repositories/connection/connectionEntity';
import {ConversationRoleRepository} from '../../repositories/conversation/conversationRoleRepository';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {TeamEntity} from '../../repositories/team/teamEntity';
import {TeamState} from '../../repositories/team/teamState';
import {UserState} from '../../repositories/user/userState';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {translateForTest} from '../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {ActionsViewModel} from '../../viewModel/actionsViewModel';
import {noop} from 'noop-esm';

import {ActionIdentifier, Actions, UserActions} from './userActions';
import {SidebarTabs, useSidebarStore} from '../../page/leftSidebar/panels/conversations/useSidebarStore';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const actionsViewModel = {
  open1to1Conversation: vi.fn(),
  getOrCreate1to1Conversation: vi.fn(),
  sendConnectionRequest: vi.fn(),
  saveConversation: vi.fn(),
} as unknown as ActionsViewModel;

const getAllActions = (queryFunction: (id: string) => HTMLElement | null): HTMLElement[] => {
  return Object.values(ActionIdentifier)
    .map(action => {
      return queryFunction(action);
    })
    .filter(action => {
      return action !== null;
    });
};

const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest, fireAndForgetInvoker}),
);

function renderWithRootProvider(node: React.ReactElement): RenderResult {
  return render(node, {wrapper: rootProviderWrapper});
}

describe('UserActions', () => {
  const conversationState = container.resolve(ConversationState);
  const teamState = container.resolve(TeamState);
  const userState = container.resolve(UserState);
  const initialTeam = teamState.team();
  const initialSelfUser = userState.self();
  const initialSetCurrentTab = useSidebarStore.getState().setCurrentTab;

  afterEach(async () => {
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
      conversationState.conversations.removeAll();
      teamState.team(initialTeam);
      userState.self(initialSelfUser);
      useSidebarStore.setState({setCurrentTab: initialSetCurrentTab});
    });
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('generates actions for self user profile', () => {
    const user = new User('', '', translateForTest);
    user.isMe = true;
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    vi.spyOn(conversation, 'isGroup').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canLeaveGroup: () => {
        return true;
      },
    };
    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser: user,
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);

    expect(allActions).toHaveLength(2);

    [Actions.OPEN_PROFILE, Actions.LEAVE].forEach(action => {
      const identifier = ActionIdentifier[action];
      expect(queryByTestId(identifier)).not.toBeNull();
    });
  });

  it('generates actions for self user profile when user is not activated', () => {
    const user = new User('', '', translateForTest);
    user.isMe = true;
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: {} as ConversationRoleRepository,
      isSelfActivated: false,
      onAction: noop,
      selfUser: user,
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(1);

    const identifier = ActionIdentifier[Actions.OPEN_PROFILE];
    expect(queryByTestId(identifier)).not.toBeNull();
  });

  it('generates actions for another user profile to which I am connected', () => {
    const user = new User('', '', translateForTest);
    const connection = new ConnectionEntity();

    user.connection(connection);
    user.teamId = 'teamId';

    const selfUser = new User('', '', translateForTest);
    selfUser.teamId = 'teamId2';

    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.connection(connection);
    vi.spyOn(conversation, 'isGroup').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    vi.spyOn(conversation, 'participating_user_ids').mockImplementation(
      ko.observableArray([new User('', '', translateForTest)]),
    );
    user.connection()?.status(ConnectionStatus.ACCEPTED);
    connection.userId = user.qualifiedId;

    conversationState.conversations.push(conversation);

    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return true;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser,
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(3);

    [Actions.OPEN_CONVERSATION, Actions.BLOCK].forEach(action => {
      const identifier = ActionIdentifier[action];
      expect(queryByTestId(identifier)).not.toBeNull();
    });
  });

  it('generates actions for another user profile that I have blocked', () => {
    const user = new User('', '', translateForTest);
    const connection = new ConnectionEntity();

    user.connection(connection);
    user.teamId = 'teamId';

    const selfUser = new User('', '', translateForTest);
    selfUser.teamId = 'teamId2';

    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
    conversation.connection(connection);

    vi.spyOn(conversation, 'participating_user_ids').mockImplementation(
      ko.observableArray([new User('', '', translateForTest)]),
    );
    user.connection()?.status(ConnectionStatus.BLOCKED);
    connection.userId = user.qualifiedId;

    conversationState.conversations.push(conversation);

    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return false;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser,
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(1);

    expect(queryByTestId(ActionIdentifier[Actions.UNBLOCK])).not.toBeNull();
  });

  it("shows start conversation if there's no existing conversation between two users from the same team", () => {
    const user = new User('', '', translateForTest);

    const team = new TeamEntity('teamId');
    teamState.team(team);

    user.teamId = team.id;

    const selfUser = new User('', '', translateForTest);
    selfUser.teamId = team.id;

    userState.self(selfUser);

    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.participating_user_ids([user]);

    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return true;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser,
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(2);

    [Actions.START_CONVERSATION, Actions.REMOVE].forEach(action => {
      const identifier = ActionIdentifier[action];
      expect(queryByTestId(identifier)).not.toBeNull();
    });
  });

  it('opens a no available keys modal if failed when trying to establish mls 1:1', async () => {
    const user = new User('', '', translateForTest);

    const team = new TeamEntity('teamId');
    teamState.team(team);

    user.teamId = team.id;

    const selfUser = new User('', '', translateForTest);
    selfUser.teamId = team.id;

    userState.self(selfUser);

    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.participating_user_ids([user]);

    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return true;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser,
      user,
    };

    vi.spyOn(actionsViewModel, 'getOrCreate1to1Conversation').mockRejectedValueOnce(
      new ClientMLSError(ClientMLSErrorLabel.NO_KEY_PACKAGES_AVAILABLE),
    );

    const {getByTestId, getByText} = renderWithRootProvider(
      <>
        <UserActions {...props} />
        <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
      </>,
    );

    const button = getByTestId(ActionIdentifier[Actions.START_CONVERSATION]);

    await act(async () => {
      return button?.click();
    });

    expect(getByText('modal1To1ConversationCreateErrorNoKeyPackagesHeadline')).toBeDefined();
    expect(getByText('modal1To1ConversationCreateErrorNoKeyPackagesMessage')).toBeDefined();
  });

  it("shows open conversation if there's an existing conversation between two users from the same team", () => {
    const teamDomain = 'team-domain';
    const user = new User('userid1', teamDomain, translateForTest);

    const team = new TeamEntity('teamId');
    teamState.team(team);

    user.teamId = team.id;

    const selfUser = new User('userid2', teamDomain, translateForTest);
    selfUser.teamId = team.id;

    userState.self(selfUser);

    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    vi.spyOn(conversation, 'participating_user_ids').mockImplementation(ko.observableArray([user]));

    const one2oneConversation = new Conversation('123', 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    one2oneConversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
    one2oneConversation.participating_user_ids.push(user.qualifiedId);
    one2oneConversation.participating_user_ets.push(user);

    conversationState.conversations.push(one2oneConversation);

    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return true;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser,
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(2);

    [Actions.OPEN_CONVERSATION, Actions.REMOVE].forEach(action => {
      const identifier = ActionIdentifier[action];
      expect(queryByTestId(identifier)).not.toBeNull();
    });
  });

  it('only generates remove participant action for an unavailable user', () => {
    const user = new User('', '', translateForTest);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    vi.spyOn(conversation, 'isGroup').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    vi.spyOn(conversation, 'participating_user_ids').mockImplementation(
      ko.observableArray([new User('', '', translateForTest)]),
    );
    user.connection()?.status(ConnectionStatus.ACCEPTED);
    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return true;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser: new User('', '', translateForTest),
      user,
    };

    const {queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(1);
  });

  it('displays buttons instead of a list when a single action is available in user modal', () => {
    const user = new User('', '', translateForTest);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const connection = new ConnectionEntity();
    user.connection(connection);
    conversation.connection(connection);
    user.connection()?.status(ConnectionStatus.UNKNOWN);
    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return false;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser: new User('', '', translateForTest),
      user,
      isModal: true,
    };

    const {queryByTestId} = renderWithRootProvider(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <UserActions {...props} />})}</ThemeProvider>,
    );

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(1);
    const identifier = ActionIdentifier[Actions.SEND_REQUEST];
    expect(queryByTestId(identifier)).not.toBeNull();
    expect(queryByTestId('do-close')).not.toBeNull();
  });

  describe('when the user is pending onboarding', () => {
    const createPendingTeamMember = (): {user: User; selfUser: User} => {
      const team = new TeamEntity('teamId');
      teamState.team(team);

      const user = new User('', '', translateForTest);
      user.teamId = team.id;
      user.isPendingOnboarding(true);
      vi.spyOn(user, 'isAvailable').mockImplementation(
        ko.pureComputed(() => {
          return true;
        }),
      );

      const selfUser = new User('', '', translateForTest);
      selfUser.teamId = team.id;
      userState.self(selfUser);

      return {user, selfUser};
    };

    const pendingOnboardingEnabledWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        translate: translateForTest,
        isFeatureToggleEnabled: featureName => {
          return featureName === pendingOnboardingStatusFeatureToggleName;
        },
      }),
    );

    const renderWithPendingOnboardingEnabled = (node: React.ReactElement): RenderResult => {
      return render(node, {wrapper: pendingOnboardingEnabledWrapper});
    };

    it('disables start conversation in the single action layout and explains why', () => {
      const {user, selfUser} = createPendingTeamMember();
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user, isModal: true};

      const {getByTestId} = render(
        <ThemeProvider>{pendingOnboardingEnabledWrapper({children: <UserActions {...props} />})}</ThemeProvider>,
      );

      const startConversationButton = getByTestId(ActionIdentifier[Actions.START_CONVERSATION]);
      const pendingOnboardingInfo = getByTestId('status-pending-onboarding-info');

      expect(startConversationButton).toBeDisabled();
      expect(startConversationButton.getAttribute('aria-describedby')).toBe(pendingOnboardingInfo.id);
      expect(pendingOnboardingInfo.textContent).toContain('userOnboardingPendingStartConversationInfo');
      expect(getByTestId('do-close')).not.toBeDisabled();
    });

    it('disables start conversation in the actions list and explains why', () => {
      const {user, selfUser} = createPendingTeamMember();
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user};

      const {getByTestId} = renderWithPendingOnboardingEnabled(<UserActions {...props} />);

      const startConversationButton = getByTestId(ActionIdentifier[Actions.START_CONVERSATION]);
      const pendingOnboardingInfo = getByTestId('status-pending-onboarding-info');

      expect(startConversationButton).toBeDisabled();
      expect(startConversationButton.getAttribute('aria-describedby')).toBe(pendingOnboardingInfo.id);
    });

    it('keeps start conversation enabled when the feature toggle is disabled', () => {
      const {user, selfUser} = createPendingTeamMember();
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user};

      const {getByTestId, queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

      expect(getByTestId(ActionIdentifier[Actions.START_CONVERSATION])).not.toBeDisabled();
      expect(queryByTestId('status-pending-onboarding-info')).toBeNull();
    });

    const createPendingUnconnectedUser = (): User => {
      const user = new User('', 'remote.example.com', translateForTest);
      user.isPendingOnboarding(true);
      user.connection(new ConnectionEntity());
      user.connection()?.status(ConnectionStatus.UNKNOWN);
      vi.spyOn(user, 'isAvailable').mockImplementation(
        ko.pureComputed(() => {
          return true;
        }),
      );
      return user;
    };

    it('disables connect in the single action layout and explains why', () => {
      const user = createPendingUnconnectedUser();
      const selfUser = new User('', '', translateForTest);
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user, isModal: true};

      const {getByTestId} = render(
        <ThemeProvider>{pendingOnboardingEnabledWrapper({children: <UserActions {...props} />})}</ThemeProvider>,
      );

      const connectButton = getByTestId(ActionIdentifier[Actions.SEND_REQUEST]);
      const pendingOnboardingInfo = getByTestId('status-pending-onboarding-info');

      expect(connectButton).toBeDisabled();
      expect(connectButton.getAttribute('aria-describedby')).toBe(pendingOnboardingInfo.id);
      expect(pendingOnboardingInfo.textContent).toContain('userOnboardingPendingConnectInfo');
      expect(getByTestId('do-close')).not.toBeDisabled();
    });

    it('disables connect in the actions list and explains why', () => {
      const user = createPendingUnconnectedUser();
      const selfUser = new User('', '', translateForTest);
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user};

      const {getByTestId} = renderWithPendingOnboardingEnabled(<UserActions {...props} />);

      const connectButton = getByTestId(ActionIdentifier[Actions.SEND_REQUEST]);
      const pendingOnboardingInfo = getByTestId('status-pending-onboarding-info');

      expect(connectButton).toBeDisabled();
      expect(connectButton.getAttribute('aria-describedby')).toBe(pendingOnboardingInfo.id);
    });

    it('keeps connect enabled for users who finished onboarding', () => {
      const user = createPendingUnconnectedUser();
      user.isPendingOnboarding(false);
      const selfUser = new User('', '', translateForTest);
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user};

      const {getByTestId, queryByTestId} = renderWithPendingOnboardingEnabled(<UserActions {...props} />);

      expect(getByTestId(ActionIdentifier[Actions.SEND_REQUEST])).not.toBeDisabled();
      expect(queryByTestId('status-pending-onboarding-info')).toBeNull();
    });

    it('keeps connect enabled when the feature toggle is disabled', () => {
      const user = createPendingUnconnectedUser();
      const selfUser = new User('', '', translateForTest);
      const props = {actionsViewModel, isSelfActivated: true, onAction: noop, selfUser, user};

      const {getByTestId, queryByTestId} = renderWithRootProvider(<UserActions {...props} />);

      expect(getByTestId(ActionIdentifier[Actions.SEND_REQUEST])).not.toBeDisabled();
      expect(queryByTestId('status-pending-onboarding-info')).toBeNull();
    });
  });

  it('displays a list when a single action is available in sidebar', () => {
    const user = new User('', '', translateForTest);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const connection = new ConnectionEntity();
    user.connection(connection);
    conversation.connection(connection);
    user.connection()?.status(ConnectionStatus.UNKNOWN);
    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return false;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser: new User('', '', translateForTest),
      user,
    };

    const {queryByTestId} = renderWithRootProvider(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <UserActions {...props} />})}</ThemeProvider>,
    );

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(1);
    const identifier = ActionIdentifier[Actions.SEND_REQUEST];
    expect(queryByTestId(identifier)).not.toBeNull();
    expect(queryByTestId('do-close')).toBeNull();
  });

  it('keeps the current conversation route when sending a connection request from a conversation', async () => {
    const user = new User('', '', translateForTest);
    const connection = new ConnectionEntity();
    user.connection(connection);
    user.connection()?.status(ConnectionStatus.UNKNOWN);
    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );

    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const selfUser = new User('', '', translateForTest);
    const originalSetCurrentTab = useSidebarStore.getState().setCurrentTab;
    const setCurrentTab = vi.fn();
    useSidebarStore.setState({setCurrentTab});
    const sendConnectionRequest = vi.spyOn(actionsViewModel, 'sendConnectionRequest').mockResolvedValue({
      connectionStatus: ConnectionStatus.SENT,
      conversationId: {id: 'conversation-id', domain: ''},
    });
    const saveConversation = vi.spyOn(actionsViewModel, 'saveConversation').mockResolvedValue(conversation);

    const {getByTestId} = renderWithRootProvider(
      <UserActions
        actionsViewModel={actionsViewModel}
        conversation={conversation}
        conversationRoleRepository={{} as ConversationRoleRepository}
        isSelfActivated
        onAction={noop}
        selfUser={selfUser}
        user={user}
      />,
    );

    await act(async () => {
      fireEvent.click(getByTestId(ActionIdentifier[Actions.SEND_REQUEST]));
    });

    expect(actionsViewModel.open1to1Conversation).not.toHaveBeenCalled();
    expect(setCurrentTab).not.toHaveBeenCalledWith(SidebarTabs.RECENT);
    await act(async () => {
      useSidebarStore.setState({setCurrentTab: originalSetCurrentTab});
    });
    sendConnectionRequest.mockReset();
    saveConversation.mockReset();
  });

  it('displays a list when multiple actions are available in user modal', () => {
    const user = new User('', '', translateForTest);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const connection = new ConnectionEntity();
    user.connection(connection);
    conversation.connection(connection);
    user.connection()?.status(ConnectionStatus.SENT);
    vi.spyOn(user, 'isAvailable').mockImplementation(
      ko.pureComputed(() => {
        return true;
      }),
    );
    const conversationRoleRepository: Partial<ConversationRoleRepository> = {
      canRemoveParticipants: () => {
        return false;
      },
    };

    const props = {
      actionsViewModel,
      conversation,
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
      isSelfActivated: true,
      onAction: noop,
      selfUser: new User('', '', translateForTest),
      user,
      isModal: true,
    };

    const {queryByTestId} = renderWithRootProvider(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <UserActions {...props} />})}</ThemeProvider>,
    );

    const allActions = getAllActions(queryByTestId);
    expect(allActions).toHaveLength(2);

    [Actions.CANCEL_REQUEST, Actions.BLOCK].forEach(action => {
      const identifier = ActionIdentifier[action];
      expect(queryByTestId(identifier)).not.toBeNull();
    });

    expect(queryByTestId('do-close')).toBeNull();
  });
});
