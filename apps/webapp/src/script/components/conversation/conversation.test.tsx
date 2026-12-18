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
 */
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';
import '../../util/test/mock/resizeObserver.mock';

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import './../../../../test/vitest/reactActTestSetup';

import {memo, useEffect, type ComponentProps, type ReactElement} from 'react';

import {act, cleanup, fireEvent, render, within, type RenderResult} from '@testing-library/react';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi} from 'vitest';

import {ConversationContent} from './conversation';
import {ConversationCells} from './conversationCells/conversationCells';
import {
  CELLS_ACTION,
  CELLS_SELF_USER_DRIVE_ROLE,
  useCellsActionPermissions,
  useCellsSelfUserDriveRole,
} from './conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';

import {CONVERSATION_CELLS_STATE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {Config} from '../../config';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {AssetRepository} from '../../repositories/assets/assetRepository';
import {CellsRepository} from '../../repositories/cells/cellsRepository';
import {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../repositories/conversation/messageRepository';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {PropertiesRepository} from '../../repositories/properties/propertiesRepository';
import {PropertiesService} from '../../repositories/properties/propertiesService';
import {SelfService} from '../../repositories/self/selfService';
import {TeamState} from '../../repositories/team/teamState';
import {translateForTest} from '../../util/test/translateForTest';
import {MainViewModel, type ViewModelRepositories} from '../../viewModel/mainViewModel';
import {MessageListWrapper} from '../messagesList/messageListWrapper';
import {TitleBar} from '../titleBar/titleBar';

import {TestFactory} from '../../../../test/helper/testFactory';

Object.defineProperty(window, 'matchMedia', {
  value: vi.fn((query: string): MediaQueryList => {
    return {
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    } as MediaQueryList;
  }),
  writable: true,
});

const conversationId = 'conversation';
const conversationDomain = 'example.com';
const filesUrl = `#/conversation/${conversationId}/${conversationDomain}/files`;
const messagesUrl = `#/conversation/${conversationId}/${conversationDomain}`;
type RenderConversationOptions = {
  readonly selfUserTeamId?: string;
  readonly isCellsEnabledForTeam?: boolean;
};

const TestConversationCells: typeof ConversationCells = memo(
  (_: ComponentProps<typeof ConversationCells>): ReactElement => {
    const role = useCellsSelfUserDriveRole();
    const canPerform = useCellsActionPermissions();

    return <div data-uie-name="files-panel" data-drive-role={role} data-can-create={canPerform(CELLS_ACTION.CREATE)} />;
  },
);

const LoadedMessageList: typeof MessageListWrapper = ({onLoading}) => {
  useEffect(() => {
    onLoading(false);
  }, [onLoading]);

  return null;
};

const EmptyTitleBar: typeof TitleBar = () => {
  return null;
};

const testFactory = new TestFactory();

describe('Conversation', () => {
  let repositories: ViewModelRepositories;
  let mainViewModel: MainViewModel;
  let configSpy: MockInstance<typeof Config.getConfig>;
  let attachedWork: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;

  beforeAll(async () => {
    const eventRepository = await testFactory.exposeEventActors();
    const searchRepository = await testFactory.exposeSearchActors();
    const storageRepository = await testFactory.exposeStorageActors();
    const propertiesRepository = new PropertiesRepository(
      new PropertiesService(),
      new SelfService(),
      translateForTest,
      createExecutingFireAndForgetInvokerForTest(),
    );
    const conversationRepository = {
      sendTypingStart: vi.fn(),
      sendTypingStop: vi.fn(),
    } as unknown as ConversationRepository;
    const messageRepository = {sendReadReceipt: vi.fn()} as unknown as MessageRepository;

    repositories = {
      asset: new AssetRepository(),
      cells: new CellsRepository(),
      conversation: conversationRepository,
      event: eventRepository,
      integration: {},
      message: messageRepository,
      properties: propertiesRepository,
      search: searchRepository,
      serverTime: {
        toServerTimestamp: (timestamp: number) => {
          return timestamp;
        },
      },
      storage: storageRepository,
      user: {getUsersByIdsFromDb: vi.fn()},
    } as unknown as ViewModelRepositories;
    mainViewModel = {
      actions: {},
      calling: {callActions: {}, callingRepository: {}},
      content: {conversationRepository, repositories},
    } as unknown as MainViewModel;
    const config = Config.getConfig();
    configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...config,
      FEATURE: {...config.FEATURE, ENABLE_CELLS: true},
    });
  });

  afterAll(() => {
    configSpy.mockRestore();
    testFactory.dispose();
  });

  beforeEach(() => {
    attachedWork = createExecutingFireAndForgetInvokerForTest();
  });

  afterEach(async () => {
    await act(async () => {
      cleanup();
      await attachedWork.waitUntilAllSettled();
    });
    window.location.hash = '';
    sessionStorage.removeItem(
      `conversation-viewer-permission-banner-dismissed:${conversationId}@${conversationDomain}:offboarding`,
    );
    sessionStorage.removeItem(
      `conversation-viewer-permission-banner-dismissed:${conversationId}@${conversationDomain}`,
    );
  });

  const createConversation = (cellsState: CONVERSATION_CELLS_STATE): Conversation => {
    const conversation = new Conversation(
      conversationId,
      conversationDomain,
      CONVERSATION_PROTOCOL.PROTEUS,
      translateForTest,
    );
    conversation.cellsState(cellsState);
    conversation.teamId = 'team';
    return conversation;
  };

  async function renderConversation(
    cellsState: CONVERSATION_CELLS_STATE,
    options: RenderConversationOptions = {},
  ): Promise<RenderResult> {
    const {selfUserTeamId = 'team', isCellsEnabledForTeam = false} = options;
    const teamState = new TeamState();
    teamState.teamFeatures({cells: {status: isCellsEnabledForTeam ? FEATURE_STATUS.ENABLED : FEATURE_STATUS.DISABLED}});
    const selfUser = new User('self-user', conversationDomain, translateForTest);
    selfUser.teamId = selfUserTeamId;
    const activeConversation = createConversation(cellsState);
    activeConversation.selfUser(selfUser);

    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker: attachedWork,
        mainViewModel,
        translate: translateForTest,
      }),
    );

    const element = (
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ConversationContent
              activeConversation={activeConversation}
              components={{
                ConversationCells: TestConversationCells,
                MessageListWrapper: LoadedMessageList,
                TitleBar: EmptyTitleBar,
              }}
              openRightSidebar={vi.fn()}
              reloadApp={vi.fn()}
              selfUser={selfUser}
              teamState={teamState}
            />
          ),
        })}
      </ThemeProvider>
    );
    return completeConversationActionForTest(() => {
      return render(element);
    });
  }

  async function openMessagesTab(view: RenderResult): Promise<void> {
    await completeConversationActionForTest(() => {
      fireEvent.click(view.getByRole('tab', {name: 'cells.tableRow.conversationName'}));
    });
  }

  async function completeConversationActionForTest<ActionResult>(
    performAction: () => ActionResult,
  ): Promise<ActionResult> {
    vi.useFakeTimers();
    try {
      const result = performAction();
      await act(async () => {
        await attachedWork.waitUntilAllSettled();
      });
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
        await attachedWork.waitUntilAllSettled();
      });

      return result;
    } finally {
      vi.useRealTimers();
    }
  }

  it('restores the Files route after navigation and reload while team Cells is disabled', async () => {
    window.location.hash = filesUrl;

    const firstView = await renderConversation(CONVERSATION_CELLS_STATE.READY);

    expect(firstView.getByTestId('files-panel')).toHaveAttribute('data-drive-role', CELLS_SELF_USER_DRIVE_ROLE.EDITOR);
    expect(firstView.getByTestId('files-panel')).toHaveAttribute('data-can-create', 'false');
    expect(firstView.getByRole('tab', {name: 'conversationDetailsActionCellsTitle'})).toHaveAttribute(
      'aria-selected',
      'true',
    );

    firstView.unmount();
    const reloadedView = await renderConversation(CONVERSATION_CELLS_STATE.READY);

    expect(reloadedView.getByTestId('files-panel')).toBeVisible();
    expect(reloadedView.getByRole('tab', {name: 'conversationDetailsActionCellsTitle'})).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('gates Shared Drive by conversation state and keeps the Messages composer usable for viewers', async () => {
    window.location.hash = filesUrl;
    const readyView = await renderConversation(CONVERSATION_CELLS_STATE.READY);

    expect(readyView.getByTestId('files-panel')).toHaveAttribute('data-drive-role', CELLS_SELF_USER_DRIVE_ROLE.EDITOR);
    await openMessagesTab(readyView);

    const composer = readyView.getByTestId('input-message');
    await completeConversationActionForTest(() => {
      fireEvent.input(composer, {data: 'Message remains available'});
    });
    expect(composer).toHaveTextContent('Message remains available');
    expect(readyView.getByTestId('do-send-message')).toBeEnabled();
    expect(readyView.queryByTestId('do-share-file')).not.toBeInTheDocument();
    expect(readyView.queryByTestId('do-share-image')).not.toBeInTheDocument();
    expect(window.location.hash).toBe(messagesUrl);

    readyView.unmount();
    const disabledView = await renderConversation(CONVERSATION_CELLS_STATE.DISABLED);
    expect(disabledView.queryByRole('tab', {name: 'conversationDetailsActionCellsTitle'})).not.toBeInTheDocument();
  });
  it('shows the offboarding notice in both tabs and a dismissible grey message above the composer', async () => {
    sessionStorage.setItem(
      `conversation-viewer-permission-banner-dismissed:${conversationId}@${conversationDomain}`,
      'true',
    );
    window.location.hash = filesUrl;
    const view = await renderConversation(CONVERSATION_CELLS_STATE.READY);

    expect(view.getByTestId('drive-offboarding-banner')).toBeVisible();
    expect(view.getAllByTestId('drive-offboarding-banner')).toHaveLength(1);
    expect(view.container.querySelector('.conversation-viewer-permission-banner')).not.toBeInTheDocument();

    await openMessagesTab(view);
    expect(view.getByTestId('input-message')).toBeVisible();
    expect(view.getByTestId('drive-offboarding-banner')).toBeVisible();
    const composerBanner = view.container.querySelector('.conversation-viewer-permission-banner') as HTMLElement;
    expect(composerBanner).toBeVisible();
    expect(composerBanner).toHaveTextContent('conversationDriveOffboardingHint');
    expect(view.queryByTestId('drive-offboarding-hint')).not.toBeInTheDocument();
    expect(within(composerBanner).queryByRole('link')).not.toBeInTheDocument();
    const composer = view.getByTestId('input-message');
    expect(composerBanner.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(composerBanner).getByRole('button', {name: 'accessibility.rightPanel.close'}));
    expect(view.container.querySelector('.conversation-viewer-permission-banner')).not.toBeInTheDocument();
    expect(view.getByTestId('drive-offboarding-banner')).toBeVisible();
    sessionStorage.removeItem(
      `conversation-viewer-permission-banner-dismissed:${conversationId}@${conversationDomain}`,
    );
  });

  it.each([false, true])(
    'shows the viewer banner in another team’s Drive when the signed-in team Cells is %s',
    async isCellsEnabledForTeam => {
      const view = await renderConversation(CONVERSATION_CELLS_STATE.READY, {
        selfUserTeamId: 'other-team',
        isCellsEnabledForTeam,
      });

      expect(view.container.querySelector('.conversation-viewer-permission-banner')).toBeVisible();
      expect(view.queryByTestId('drive-offboarding-banner')).not.toBeInTheDocument();
      expect(view.queryByTestId('drive-offboarding-hint')).not.toBeInTheDocument();
      expect(view.getByTestId('input-message')).toBeVisible();
      expect(view.queryByTestId('do-share-file')).not.toBeInTheDocument();
      expect(view.queryByTestId('do-share-image')).not.toBeInTheDocument();
      await completeConversationActionForTest(() => {
        fireEvent.click(view.getByRole('tab', {name: 'conversationDetailsActionCellsTitle'}));
      });
      expect(view.getByTestId('files-panel')).toHaveAttribute('data-drive-role', 'viewer');
      expect(view.getByTestId('files-panel')).toHaveAttribute('data-can-create', 'false');
    },
  );

  it('keeps a teamless guest on the viewer banner', async () => {
    const view = await renderConversation(CONVERSATION_CELLS_STATE.READY, {selfUserTeamId: ''});
    expect(view.container.querySelector('.conversation-viewer-permission-banner')).toBeVisible();
    expect(view.queryByTestId('drive-offboarding-banner')).not.toBeInTheDocument();
  });

  it('preserves existing behavior when team Cells is enabled', async () => {
    const view = await renderConversation(CONVERSATION_CELLS_STATE.READY, {isCellsEnabledForTeam: true});
    expect(await view.findByTestId('input-message')).toBeVisible();
    expect(view.queryByTestId('drive-offboarding-banner')).not.toBeInTheDocument();
    expect(view.queryByTestId('drive-offboarding-hint')).not.toBeInTheDocument();
    expect(view.container.querySelector('.conversation-viewer-permission-banner')).not.toBeInTheDocument();
  });

  it('omits offboarding UI after the conversation Drive becomes disabled', async () => {
    const view = await renderConversation(CONVERSATION_CELLS_STATE.DISABLED);
    expect(await view.findByTestId('input-message')).toBeVisible();
    expect(view.queryByTestId('drive-offboarding-banner')).not.toBeInTheDocument();
    expect(view.queryByTestId('drive-offboarding-hint')).not.toBeInTheDocument();
  });
});
