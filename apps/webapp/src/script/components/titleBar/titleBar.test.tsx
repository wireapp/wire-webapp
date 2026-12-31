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
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactActTestSetup';
import '../../util/test/mock/wireEnvMock';

import {act, cleanup, fireEvent, render} from '@testing-library/react';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  type MockInstance,
  vi,
} from 'vitest';

import '../../../../test/runnerFixtures/fullscreenVideoCall.mocks';
import '../../../../test/runnerFixtures/titleBar.mocks';
import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {amplify} from 'amplify';
import ko from 'knockout';
import {isNull} from '@sindresorhus/is';

import {Runtime} from '../../commons/util/runtime';
import {pendingOfflineMessagesFeatureToggleName} from '../../featureToggles/startupFeatureToggleNames';
import {useWarningsState} from '../../viewModel/warningsContainer/warningsState';
import {TYPE} from '../../viewModel/warningsContainer/warningsTypes';
import {useMatchMedia} from '../../uiKit/layout/matchMedia/matchMedia';
import {WebAppEvents} from '../../webAppEvents';

import en from '../../../i18n/en-US.json';
import ru from '../../../i18n/ru-RU.json';
import {TitleBar} from './titleBar';
import {CallingRepository} from '../../repositories/calling/callingRepository';
import {CallState} from '../../repositories/calling/callState';
import {ConversationVerificationState} from '../../repositories/conversation/conversationVerificationState';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {TeamState} from '../../repositories/team/teamState';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {ContentState} from '../../page/useAppState';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../util/localizerUtil/translate';

import {TestFactory} from '../../../../test/helper/testFactory';
import {PanelState} from '../../page/rightSidebar/rightSidebar';
import {ViewModelRepositories} from '../../viewModel/mainViewModel';
import {translateForTest} from '../../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translate}),
);

const mockedUseMatchMedia = useMatchMedia as unknown as Mock<typeof useMatchMedia>;

const translationRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

vi.spyOn(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);

const testFactory = new TestFactory();
let callingRepository: CallingRepository;

const callActions = {
  answer: vi.fn(),
  changePage: vi.fn(),
  leave: vi.fn(),
  reject: vi.fn(),
  startAudio: vi.fn(),
  startVideo: vi.fn(),
  switchCameraInput: vi.fn(),
  switchScreenInput: vi.fn(),
  toggleCamera: vi.fn(),
  toggleMute: vi.fn(),
  toggleScreenshare: vi.fn(),
};

type GetDefaultPropsResult = {
  callActions: {
    answer: Mock;
    changePage: Mock;
    leave: Mock;
    reject: Mock;
    startAudio: Mock;
    startVideo: Mock;
    switchCameraInput: Mock;
    switchScreenInput: Mock;
    toggleCamera: Mock;
    toggleMute: Mock;
    toggleScreenshare: Mock;
  };
  callState: CallState;
  conversation: Conversation;
  openRightSidebar: Mock;
  repositories: ViewModelRepositories;
  teamState: TeamState;
  selfUser: User;
  withBottomDivider: boolean;
};
const getDefaultProps = (callingRepository: CallingRepository, conversation: Conversation): GetDefaultPropsResult => {
  return {
    callActions,
    callState: new CallState(),
    conversation,
    openRightSidebar: vi.fn(),
    repositories: {
      calling: {
        supportsConferenceCalling: true,
      } as CallingRepository,
    } as ViewModelRepositories,
    teamState: new TeamState(),
    selfUser: new User('', '', translateForTest),
    withBottomDivider: true,
  };
};

type TranslationTestFunction = () => void | Promise<void>;
type IsolatedTranslationTestFunction = () => Promise<void>;

function withTranslationStrings(
  translationOverrides: Partial<typeof en>,
  testFunction: TranslationTestFunction,
): IsolatedTranslationTestFunction {
  return async function runTranslationTest(): Promise<void> {
    setStrings({en: {...en, ...translationOverrides}});

    try {
      await testFunction();
    } finally {
      setStrings({});
    }
  };
}

function getWarningBadge(container: HTMLElement): HTMLElement {
  const warningBadge = container.querySelector<HTMLElement>('[data-uie-name="status-indication-badge"]');

  if (isNull(warningBadge)) {
    throw new Error('Expected warning badge to be rendered');
  }

  return warningBadge;
}

describe('TitleBar', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    callingRepository = await testFactory.exposeCallingActors();
  });

  let subscribeSpy: MockInstance<typeof amplify.subscribe> | undefined;
  let publishSpy: MockInstance<typeof amplify.publish> | undefined;

  beforeEach(() => {
    mockedUseMatchMedia.mockReset();
    vi.useFakeTimers();
  });

  afterEach(async () => {
    try {
      cleanup();
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
      });
    } finally {
      vi.useRealTimers();

      if (subscribeSpy !== undefined) {
        subscribeSpy.mockRestore();
        subscribeSpy = undefined;
      }

      if (publishSpy !== undefined) {
        publishSpy.mockRestore();
        publishSpy = undefined;
      }
    }
  });

  it('subscribes to shortcut PEOPLE and add ADD_PEOPLE events on mount', () => {
    subscribeSpy = vi.spyOn(amplify, 'subscribe').mockReturnValue(undefined);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
        })}
      </ThemeProvider>,
    );
    expect(amplify.subscribe).toHaveBeenCalledWith(WebAppEvents.SHORTCUT.PEOPLE, expect.anything());
    expect(amplify.subscribe).toHaveBeenCalledWith(WebAppEvents.SHORTCUT.ADD_PEOPLE, expect.anything());
  });

  it('returns to the meeting list from the chat of a meeting', () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.MLS, translateForTest);
    conversation.type(CONVERSATION_TYPE.REGULAR);
    conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
        })}
      </ThemeProvider>,
    );

    fireEvent.click(getByTestId('do-close-meeting-chat'));

    expect(window.location.hash).toBe('#/meetings');
  });

  it("doesn't show conversation search button for user with activated account", async () => {
    const selfUser = createUser(false);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    const {queryByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} selfUser={selfUser} />,
        })}
      </ThemeProvider>,
    );

    expect(queryByText('tooltipConversationSearch')).toBeNull();
  });

  it('opens search area after search button click', async () => {
    const selfUser = createUser(true);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    const {getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} selfUser={selfUser} />,
        })}
      </ThemeProvider>,
    );

    const searchButton = getByText('tooltipConversationSearch');
    expect(searchButton).toBeDefined();

    publishSpy = vi.spyOn(amplify, 'publish').mockReturnValue(false);
    fireEvent.click(searchButton);
    expect(amplify.publish).toHaveBeenCalledWith(WebAppEvents.CONTENT.SWITCH, ContentState.COLLECTION);
  });

  it('opens conversation details on conversation name click', async () => {
    const selfUser = createUser(true);
    const displayName = 'test name';
    const conversation = createConversationEntity({
      display_name: ko.pureComputed(() => {
        return displayName;
      }),
    });
    const props = getDefaultProps(callingRepository, conversation);
    const {getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({children: <TitleBar {...props} selfUser={selfUser} />})}
      </ThemeProvider>,
    );

    const conversationName = getByText(displayName);
    expect(conversationName).toBeDefined();

    fireEvent.click(conversationName);
    expect(props.openRightSidebar).toHaveBeenCalledWith(PanelState.CONVERSATION_DETAILS, {entity: conversation});
  });

  it('opens conversation details on info button click', async () => {
    const selfUser = createUser(true);
    const conversation = createConversationEntity();
    const props = getDefaultProps(callingRepository, conversation);

    mockedUseMatchMedia.mockReturnValue(false);

    const {getByLabelText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({children: <TitleBar {...props} selfUser={selfUser} />})}
      </ThemeProvider>,
    );

    const infoButton = getByLabelText('tooltipConversationInfo');
    expect(infoButton).toBeDefined();

    fireEvent.click(infoButton);
    expect(props.openRightSidebar).toHaveBeenCalledWith(PanelState.CONVERSATION_DETAILS, {entity: conversation});
  });

  it('hide info button and search button on scaled down view', async () => {
    mockedUseMatchMedia.mockReturnValue(true);
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    const {queryByLabelText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
        })}
      </ThemeProvider>,
    );

    const infoButton = queryByLabelText('tooltipConversationInfo');
    const videoCallButton = queryByLabelText('tooltipConversationVideoCall');
    expect(infoButton).toBe(null);
    expect(videoCallButton).toBe(null);
  });

  it("doesn't show legal-hold icon for non legal-hold user", async () => {
    const selfUser = createUser(true);
    const conversation = createConversationEntity({
      hasLegalHold: ko.pureComputed(() => {
        return false;
      }),
    });

    const {container} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} selfUser={selfUser} />,
        })}
      </ThemeProvider>,
    );

    const legalHoldDotButton = container.querySelector('button[data-uie-name="status-legal-hold-conversation"]');
    expect(legalHoldDotButton).toBeNull();
  });

  it('shows legal-hold icon for legal-hold user', async () => {
    const selfUser = createUser(true);
    const conversation = createConversationEntity({
      hasLegalHold: ko.pureComputed(() => {
        return true;
      }),
    });

    const {container} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} selfUser={selfUser} />,
        })}
      </ThemeProvider>,
    );

    const legalHoldDotButton = container.querySelector('button[data-uie-name="status-legal-hold-conversation"]');
    expect(legalHoldDotButton).not.toBeNull();
  });

  it.each([ConversationVerificationState.UNVERIFIED, ConversationVerificationState.DEGRADED])(
    "doesn't show verified icon in not-verified conversation",
    async state => {
      const selfUser = createUser(true);
      const conversation = createConversationEntity({
        verification_state: ko.observable<ConversationVerificationState>(state),
      });

      const {queryByTestId} = render(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: <TitleBar {...getDefaultProps(callingRepository, conversation)} selfUser={selfUser} />,
          })}
        </ThemeProvider>,
      );

      const verifiedIcon = queryByTestId('proteus-conversations-verified');
      expect(verifiedIcon).toBeNull();
    },
  );

  it('shows verified icon in verified conversation', async () => {
    const selfUser = createUser(true);
    const conversation = createConversationEntity({
      verification_state: ko.observable<ConversationVerificationState>(ConversationVerificationState.VERIFIED),
    });

    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} selfUser={selfUser} />,
        })}
      </ThemeProvider>,
    );

    const verifiedIcon = getByTestId('proteus-conversation-verified');
    expect(verifiedIcon).not.toBeNull();
  });

  it('starts audio call on audio call button click', async () => {
    const firstUser = new User('', '', translateForTest);
    const conversation = createConversationEntity({
      firstUserEntity: ko.pureComputed(() => {
        return firstUser;
      }),
      is1to1: ko.pureComputed(() => {
        return true;
      }),
      participating_user_ids: ko.observableArray([
        {domain: '', id: ''},
        {domain: '', id: ''},
      ] as QualifiedId[]),
    });
    const {getByLabelText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
        })}
      </ThemeProvider>,
    );

    const audioCallButton = getByLabelText('tooltipConversationCall');
    expect(audioCallButton).toBeDefined();
    fireEvent.click(audioCallButton);
    expect(callActions.startAudio).toHaveBeenCalledWith(conversation);
  });

  describe('the call button offline', () => {
    const renderOffline = (isOutboxEnabled: boolean): ReturnType<typeof render> => {
      const firstUser = new User('', '', translateForTest);
      const conversation = createConversationEntity({
        firstUserEntity: ko.pureComputed(() => {
          return firstUser;
        }),
        is1to1: ko.pureComputed(() => {
          return true;
        }),
        participating_user_ids: ko.observableArray([
          {domain: '', id: ''},
          {domain: '', id: ''},
        ] as QualifiedId[]),
      });
      act(() => {
        useWarningsState.setState({warnings: [TYPE.NO_INTERNET]});
      });
      const wrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          isFeatureToggleEnabled: featureName => {
            return isOutboxEnabled && featureName === pendingOfflineMessagesFeatureToggleName;
          },
        }),
      );
      return render(
        <ThemeProvider>
          {wrapper({children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />})}
        </ThemeProvider>,
      );
    };

    beforeEach(() => {
      callActions.startAudio.mockClear();
    });

    afterEach(() => {
      act(() => {
        useWarningsState.setState({warnings: []});
      });
    });

    it('stays focusable, explains why and starts nothing with the outbox on', () => {
      const {getByRole} = renderOffline(true);

      const callButton = getByRole('button', {name: 'featureNotAvailableOffline'});
      callButton.focus();
      fireEvent.click(callButton);

      expect(callButton).toHaveAttribute('aria-disabled', 'true');
      expect(callButton).not.toBeDisabled();
      expect(callButton).toHaveFocus();
      expect(callActions.startAudio).not.toHaveBeenCalled();
    });

    it('is unchanged with the outbox off', () => {
      const {getByRole} = renderOffline(false);

      expect(getByRole('button', {name: 'tooltipConversationCall'})).not.toHaveAttribute('aria-disabled');
    });
  });

  it("doesn't show video call button when video calling is not enabled", async () => {
    const firstUser = new User('', '', translateForTest);
    const conversation = createConversationEntity({
      firstUserEntity: ko.pureComputed(() => {
        return firstUser;
      }),
      is1to1: ko.pureComputed(() => {
        return true;
      }),
      participating_user_ids: ko.observableArray([
        {domain: '', id: ''},
        {domain: '', id: ''},
      ] as QualifiedId[]),
    });

    const teamState = createTeamState({
      isVideoCallingEnabled: ko.pureComputed(() => {
        return false;
      }),
    });

    const {queryByLabelText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} teamState={teamState} />,
        })}
      </ThemeProvider>,
    );

    const videoCallButton = queryByLabelText('tooltipConversationVideoCall');
    expect(videoCallButton).toBeNull();
  });

  it('displays warning badge', async () => {
    const conversation = createConversationEntity({
      hasDirectGuest: ko.pureComputed(() => {
        return true;
      }),
      isGroup: ko.pureComputed(() => {
        return true;
      }),
    });

    const {container, getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
        })}
      </ThemeProvider>,
    );

    expect(getByText('guestRoomConversationBadge')).toBeDefined();
    expect(getWarningBadge(container)).toHaveAttribute('data-uie-name', 'status-indication-badge');
  });

  it(
    'renders one warning badge bold region with React translation rendering',
    withTranslationStrings(
      {
        guestRoomConversationBadge: '[bold]Guests[/bold] are present',
      },
      async () => {
        const conversation = createConversationEntity({
          hasDirectGuest: ko.pureComputed(() => {
            return true;
          }),
          isGroup: ko.pureComputed(() => {
            return true;
          }),
        });

        const {container} = render(
          <ThemeProvider>
            {translationRootProviderWrapper({
              children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
            })}
          </ThemeProvider>,
        );

        const warningBadge = getWarningBadge(container);
        expect(warningBadge).toHaveTextContent('Guests are present');
        expect(warningBadge.querySelectorAll('strong')).toHaveLength(1);
        expect(warningBadge.querySelector('strong')).toHaveTextContent('Guests');
      },
    ),
  );

  it(
    'renders multiple warning badge bold regions and keeps unsupported markup as text',
    withTranslationStrings(
      {
        guestRoomConversationBadgeExternalAndGuest:
          '<img src="example">[bold]Externals[/bold] and [bold]guests[/bold] are present',
      },
      async () => {
        const conversation = createConversationEntity({
          hasDirectGuest: ko.pureComputed(() => {
            return true;
          }),
          hasExternal: ko.pureComputed(() => {
            return true;
          }),
          isGroup: ko.pureComputed(() => {
            return true;
          }),
        });

        const {container} = render(
          <ThemeProvider>
            {translationRootProviderWrapper({
              children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
            })}
          </ThemeProvider>,
        );

        const warningBadge = getWarningBadge(container);
        expect(warningBadge).toHaveTextContent('<img src="example">Externals and guests are present');
        expect(warningBadge.querySelectorAll('strong')).toHaveLength(2);
        expect(warningBadge.querySelector('img')).toBeNull();
        expect(warningBadge.querySelectorAll('strong')[0]).toHaveTextContent('Externals');
        expect(warningBadge.querySelectorAll('strong')[1]).toHaveTextContent('guests');
      },
    ),
  );

  it(
    'renders the audited malformed Russian warning badge through local compatibility',
    withTranslationStrings(ru, async () => {
      const conversation = createConversationEntity({
        hasFederatedUsers: ko.pureComputed(() => {
          return true;
        }),
        isGroup: ko.pureComputed(() => {
          return true;
        }),
      });

      const {container} = render(
        <ThemeProvider>
          {translationRootProviderWrapper({
            children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
          })}
        </ThemeProvider>,
      );

      const warningBadge = getWarningBadge(container);
      expect(warningBadge).toHaveTextContent('Присутствуют федеративные пользователи');
      expect(warningBadge.querySelectorAll('strong')).toHaveLength(1);
      expect(warningBadge.querySelector('strong')).toHaveTextContent('федеративные пользователи');
      expect(warningBadge).not.toHaveTextContent('/bold]');
    }),
  );

  it('does not render a warning badge when no warning applies in React translation rendering', async () => {
    const conversation = createConversationEntity({
      hasDirectGuest: ko.pureComputed(() => {
        return false;
      }),
      hasExternal: ko.pureComputed(() => {
        return false;
      }),
      hasFederatedUsers: ko.pureComputed(() => {
        return false;
      }),
      hasService: ko.pureComputed(() => {
        return false;
      }),
      hasApps: ko.pureComputed(() => {
        return false;
      }),
      isGroup: ko.pureComputed(() => {
        return true;
      }),
    });

    const {container} = render(
      <ThemeProvider>
        {translationRootProviderWrapper({children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />})}
      </ThemeProvider>,
    );

    expect(container.querySelector('[data-uie-name="status-indication-badge"]')).toBeNull();
  });

  it.each([
    {hasServices: false, hasApps: true},
    {hasServices: true, hasApps: false},
    {hasServices: true, hasApps: true},
  ])(
    "displays 'apps are active' badge when the conversation hasServices: $hasServices and hasApps: $hasApps",
    ({hasServices, hasApps}) => {
      const conversation = createConversationEntity({
        hasService: ko.pureComputed(() => {
          return hasServices;
        }),
        hasApps: ko.pureComputed(() => {
          return hasApps;
        }),
      });

      const {queryByText} = render(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: <TitleBar {...getDefaultProps(callingRepository, conversation)} />,
          })}
        </ThemeProvider>,
      );

      expect(queryByText('guestRoomConversationBadgeApps')).toBeInTheDocument();
    },
  );
});

function createUser(activated: boolean = true): User {
  const user = new User('', '', translateForTest);
  user.isTemporaryGuest(!activated);
  return user;
}

function createTeamState(team?: Partial<TeamState>): TeamState {
  const teamState = new TeamState();
  return Object.assign(teamState, team) as TeamState;
}

function createConversationEntity(conversation?: Partial<Conversation>): Conversation {
  const conversationEntity = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  return Object.assign(conversationEntity, conversation) as Conversation;
}
