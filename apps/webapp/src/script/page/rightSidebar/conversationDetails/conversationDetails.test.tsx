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

import {act, fireEvent, render} from '@testing-library/react';
import {type ReactElement} from 'react';
import {ConnectionStatus} from '../../../apiClient/connection/connectionStatus';
import {CONVERSATION_CELLS_STATE, CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {
  CONVERSATION_PROTOCOL,
  FEATURE_STATUS,
  type FeatureList,
} from '../../../apiClient/team/feature/featureList.types';
import {UserType} from '../../../apiClient/user/user';
import {Config} from '../../../config';
import {driveOffboardingFeatureToggleName} from '../../../featureToggles/startupFeatureToggleNames';

import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {ConnectionEntity} from '../../../repositories/connection/connectionEntity';
import {ConnectionRepository} from '../../../repositories/connection/connectionRepository';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {ConversationMapper} from '../../../repositories/conversation/conversationMapper';
import {ConversationRoleRepository} from '../../../repositories/conversation/conversationRoleRepository';
import {MessageRepository} from '../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {IntegrationRepository} from '../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../repositories/integration/serviceEntity';
import {SearchRepository} from '../../../repositories/search/searchRepository';
import {SelfRepository} from '../../../repositories/self/selfRepository';
import {TeamEntity} from '../../../repositories/team/teamEntity';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {TeamState} from '../../../repositories/team/teamState';
import {UserState} from '../../../repositories/user/userState';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../testSupport/rootContextTestSupport';
import '../../../util/test/mock/localStorageMock';
import {translate} from '../../../util/localizerUtil/translate';
import {translateForTest} from '../../../util/test/translateForTest';
import {createUuid} from '../../../util/uuid';

import {ConversationDetails} from './conversationDetails';

import {TestFactory} from '../../../../../test/helper/testFactory';
import {ActionsViewModel} from '../../../viewModel/actionsViewModel';
import {MainViewModel} from '../../../viewModel/mainViewModel';
import {withThemeAndRootContext} from '../../../auth/util/test/testUtil';
import {PanelState} from '../rightSidebar';

jest.mock('../../../components/panel/enrichedFields', () => {
  return {
    useEnrichedFields: (): never[] => {
      return [];
    },
    EnrichedFields: function EnrichedFields({
      showAvailability = false,
    }: {
      showAvailability?: boolean;
    }): ReactElement | null {
      if (!showAvailability) {
        return null;
      }

      return <div data-uie-name="item-enriched-value" />;
    },
    __esModule: true,
  };
});
jest.mock('../../../components/panel/userDetails', () => {
  return {
    UserDetails: () => {
      return <div />;
    },
    __esModule: true,
  };
});

const testFactory = new TestFactory();
let conversationRepository: ConversationRepository;
let searchRepository: SearchRepository;
const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);
const sharedDriveFeatureRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    isFeatureToggleEnabled: name => {
      return name === driveOffboardingFeatureToggleName;
    },
    translate: translateForTest,
  }),
);
const viewerPermissionRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    isFeatureToggleEnabled: () => {
      return true;
    },
    translate: translateForTest,
  }),
);

type GetDefaultParamsResult = {
  actionsViewModel: ActionsViewModel;
  conversationRepository: ConversationRepository;
  integrationRepository: IntegrationRepository;
  isFederated: boolean;
  isVisible: boolean;
  searchRepository: SearchRepository;
  teamRepository: TeamRepository;
  teamState: TeamState;
  selfUser: User;
};
const getDefaultParams = (): GetDefaultParamsResult => {
  const conversationRoleRepository: Partial<ConversationRoleRepository> = {
    canAddParticipants: () => {
      return true;
    },
    canDeleteGroup: () => {
      return true;
    },
    canLeaveGroup: () => {
      return true;
    },
    canRenameGroup: () => {
      return true;
    },
    canToggleTimeout: () => {
      return true;
    },
    canToggleGuests: () => {
      return true;
    },
    canToggleReadReceipts: () => {
      return true;
    },
    isUserGroupAdmin: () => {
      return true;
    },
  };

  const selfUserMock = new User(createUuid(), '', translateForTest);

  return {
    actionsViewModel: new ActionsViewModel(
      {} as SelfRepository,
      {} as CellsRepository,
      {} as ConnectionRepository,
      conversationRepository,
      {} as IntegrationRepository,
      {} as MessageRepository,
      {} as UserState,
      {} as TeamState,
      {} as MainViewModel,
      translate,
    ),
    conversationRepository: {
      expectReadReceipt: () => {
        return true;
      },
      getNextConversation: () => {
        return Promise.resolve(new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      },
      refreshUnavailableParticipants: () => {
        return Promise.resolve();
      },
      conversationRoleRepository: conversationRoleRepository as ConversationRoleRepository,
    } as unknown as ConversationRepository,
    integrationRepository: {
      getServiceFromUser: (): null => {
        return null;
      },
    } as unknown as IntegrationRepository,
    isFederated: false,
    isVisible: true,
    searchRepository,
    teamRepository: {
      getRoleBadge: () => {
        return '';
      },
      updateTeamMembersByIds: () => {
        return Promise.resolve();
      },
      isSelfConnectedTo: () => {
        return true;
      },
    } as unknown as TeamRepository,
    teamState: new TeamState(),
    selfUser: selfUserMock,
  };
};

describe('ConversationDetails', () => {
  const enableCellsEnvironmentForTest = (): void => {
    const config = Config.getConfig();
    jest.spyOn(Config, 'getConfig').mockReturnValue({...config, FEATURE: {...config.FEATURE, ENABLE_CELLS: true}});
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    conversationRepository = await testFactory.exposeConversationActors();
    searchRepository = await testFactory.exposeSearchActors();
  });

  it.each([
    {selfUserTeamId: 'conversation-team', expectedStatus: 'cells.sharedDriveAccess.editorAccess'},
    {selfUserTeamId: 'other-team', expectedStatus: 'cells.sharedDriveAccess.viewerAccess'},
  ])('opens Shared Drive settings with $expectedStatus', ({selfUserTeamId, expectedStatus}) => {
    enableCellsEnvironmentForTest();
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    conversation.teamId = 'conversation-team';

    const defaultProps = getDefaultParams();
    defaultProps.teamState.teamFeatures({cells: {status: FEATURE_STATUS.ENABLED}} as FeatureList);
    defaultProps.selfUser.teamId = selfUserTeamId;
    const togglePanel = jest.fn();
    const {getByTestId} = render(
      withThemeAndRootContext(
        <ConversationDetails
          {...defaultProps}
          activeConversation={conversation}
          selfUser={defaultProps.selfUser}
          togglePanel={togglePanel}
        />,
        viewerPermissionRootProviderWrapper,
      ),
    );

    expect(getByTestId('status-cells-info')).toHaveTextContent(expectedStatus);
    fireEvent.click(getByTestId('go-shared-drive'));

    expect(togglePanel).toHaveBeenCalledWith(PanelState.SHARED_DRIVE, conversation);
  });

  it('keeps Shared Drive in details with viewer access when team Cells is disabled', () => {
    enableCellsEnvironmentForTest();
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    conversation.teamId = 'conversation-team';
    const props = getDefaultParams();
    props.teamState.teamFeatures({cells: {status: FEATURE_STATUS.DISABLED}} as FeatureList);
    props.selfUser.teamId = 'conversation-team';
    const togglePanel = jest.fn();

    const view = render(
      withThemeAndRootContext(
        <ConversationDetails {...props} activeConversation={conversation} togglePanel={togglePanel} />,
        sharedDriveFeatureRootProviderWrapper,
      ),
    );

    expect(view.getByTestId('go-shared-drive')).toBeInTheDocument();
    expect(view.getByTestId('status-cells-info')).toHaveTextContent('cells.sharedDriveAccess.viewerAccess');
    fireEvent.click(view.getByTestId('go-shared-drive'));
    expect(togglePanel).toHaveBeenCalledWith(PanelState.SHARED_DRIVE, conversation);
  });

  it('omits Shared Drive from details when conversation Cells is disabled', () => {
    enableCellsEnvironmentForTest();
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.DISABLED);
    const props = getDefaultParams();

    const view = render(
      withThemeAndRootContext(
        <ConversationDetails {...props} activeConversation={conversation} />,
        sharedDriveFeatureRootProviderWrapper,
      ),
    );

    expect(view.queryByTestId('go-shared-drive')).not.toBeInTheDocument();
  });

  it('keeps Shared Drive visible with existing access when offboarding is off', () => {
    enableCellsEnvironmentForTest();
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    conversation.teamId = 'conversation-team';
    const props = getDefaultParams();
    props.selfUser.teamId = 'conversation-team';
    props.teamState.teamFeatures({cells: {status: FEATURE_STATUS.DISABLED}} as FeatureList);

    const view = render(
      withThemeAndRootContext(
        <ConversationDetails {...props} activeConversation={conversation} />,
        rootProviderWrapper,
      ),
    );

    expect(view.getByTestId('go-shared-drive')).toBeInTheDocument();
    expect(view.getByTestId('status-cells-info')).toHaveTextContent('cells.sharedDriveAccess.editorAccess');
  });

  it.each([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MIXED, CONVERSATION_PROTOCOL.MLS])(
    'shows legacy bots and apps in %s groups',
    protocol => {
      const conversation = new Conversation(createUuid(), '', protocol, translateForTest);
      const regularUser = new User('regular-user', '', translateForTest);
      const legacyBot = new User('legacy-bot', '', translateForTest);
      const app = new User('app', '', translateForTest);

      regularUser.name('Regular user');
      legacyBot.name('Legacy bot');
      legacyBot.isService = true;
      legacyBot.type = UserType.BOT;
      app.name('App');
      app.type = UserType.APP;
      conversation.participating_user_ets([regularUser, legacyBot, app]);

      const defaultProps = getDefaultParams();
      const integrationRepository = {
        ...defaultProps.integrationRepository,
        mapServiceFromUser: (user: User) => {
          return new ServiceEntity({
            id: user.id,
            name: user.name(),
            qualifiedId: user.qualifiedId,
            type: 'App',
          });
        },
      } as IntegrationRepository;

      const {getByTestId} = render(
        <ConversationDetails
          {...defaultProps}
          activeConversation={conversation}
          integrationRepository={integrationRepository}
        />,
        {wrapper: rootProviderWrapper},
      );

      expect(getByTestId(`service-list-service-${legacyBot.id}`)).not.toBeNull();
      expect(getByTestId(`service-list-service-${app.id}`)).not.toBeNull();
    },
  );

  it('keeps legacy bots visible while a Proteus group migrates through Mixed to MLS', () => {
    const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const legacyBot = new User('legacy-bot', '', translateForTest);

    legacyBot.name('Legacy bot');
    legacyBot.isService = true;
    legacyBot.type = UserType.BOT;
    conversation.participating_user_ets([legacyBot]);

    const defaultProps = getDefaultParams();
    const {getByTestId, rerender} = render(
      <ConversationDetails {...defaultProps} activeConversation={conversation} />,
      {wrapper: rootProviderWrapper},
    );
    const legacyBotTestId = `service-list-service-${legacyBot.id}`;

    expect(getByTestId(legacyBotTestId)).not.toBeNull();

    ConversationMapper.updateProperties(conversation, {protocol: CONVERSATION_PROTOCOL.MIXED});
    rerender(<ConversationDetails {...defaultProps} activeConversation={conversation} />);

    expect(getByTestId(legacyBotTestId)).not.toBeNull();

    ConversationMapper.updateProperties(conversation, {protocol: CONVERSATION_PROTOCOL.MLS});
    rerender(<ConversationDetails {...defaultProps} activeConversation={conversation} />);

    expect(getByTestId(legacyBotTestId)).not.toBeNull();
  });

  it("returns the right actions depending on the conversation's type for non group creators", () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const otherUser = new User('other-user', '', translateForTest);
    jest.spyOn(otherUser as any, 'isConnected').mockReturnValue(true);
    jest.spyOn(conversation as any, 'isClearable').mockReturnValue(true);
    conversation.participating_user_ets([otherUser]);

    const defaultProps = getDefaultParams();

    const {rerender, getByTestId} = render(
      <ConversationDetails {...defaultProps} activeConversation={conversation} />,
      {
        wrapper: rootProviderWrapper,
      },
    );

    const tests = [
      {
        conversationType: CONVERSATION_TYPE.ONE_TO_ONE,
        expected: ['go-create-group', 'do-archive', 'do-clear', 'do-block'],
        permission: {
          canCreateGroupConversation: () => {
            return true;
          },
        },
      },
      {
        conversationType: CONVERSATION_TYPE.ONE_TO_ONE,
        expected: ['do-archive', 'do-clear', 'do-block'],
        permission: {
          canCreateGroupConversation: () => {
            return false;
          },
        },
      },
      {
        conversationType: CONVERSATION_TYPE.REGULAR,
        expected: ['do-archive', 'do-clear', 'do-leave'],
        permission: {
          canCreateGroupConversation: () => {
            return true;
          },
        },
      },
      {
        conversationType: CONVERSATION_TYPE.CONNECT,
        expected: ['do-archive', 'do-cancel-request', 'do-block'],
        permission: {
          canCreateGroupConversation: () => {
            return true;
          },
        },
      },
    ];

    return tests.forEach(({expected, conversationType}) => {
      act(() => {
        conversation.type(conversationType);
      });

      rerender(<ConversationDetails {...defaultProps} activeConversation={conversation} />);

      expected.forEach(action => {
        const actionItem = getByTestId(action);
        expect(actionItem).not.toBeNull();
      });
    });
  });

  it('updates the block action when the participant blocking state changes', () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);

    const participant = new User('other-user', '', translateForTest);
    const connection = new ConnectionEntity();
    connection.status(ConnectionStatus.ACCEPTED);
    participant.connection(connection);
    conversation.participating_user_ets([participant]);

    const defaultProps = getDefaultParams();
    const {queryByTestId} = render(<ConversationDetails {...defaultProps} activeConversation={conversation} />, {
      wrapper: rootProviderWrapper,
    });

    expect(queryByTestId('do-block')).not.toBeNull();
    expect(queryByTestId('do-unblock')).toBeNull();

    act(() => {
      connection.status(ConnectionStatus.BLOCKED);
    });

    expect(queryByTestId('do-block')).toBeNull();
    expect(queryByTestId('do-unblock')).not.toBeNull();
  });

  it('updates participant availability when the participant becomes a temporary guest', () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);

    const participant = new User('other-user', '', translateForTest);
    participant.teamId = 'team-id';
    conversation.participating_user_ets([participant]);

    const defaultProps = getDefaultParams();
    const team = new TeamEntity();
    team.id = 'team-id';
    defaultProps.teamState.team(team);

    const {queryByTestId} = render(<ConversationDetails {...defaultProps} activeConversation={conversation} />, {
      wrapper: rootProviderWrapper,
    });

    expect(queryByTestId('item-enriched-value')).not.toBeNull();

    act(() => {
      participant.isTemporaryGuest(true);
    });

    expect(queryByTestId('item-enriched-value')).toBeNull();
  });
});
