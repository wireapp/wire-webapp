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
import '../../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../../../../test/vitest/testIdAttributeTestSetup';
import '../../../../util/test/mock/resizeObserver.mock';

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import '../../../../../../test/vitest/reactActTestSetup';

import {translate as translateForRootContext} from '../../../../util/localizerUtil/translate';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import React from 'react';

import userEvent from '@testing-library/user-event';
import {act, cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {observable} from 'knockout';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';

import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {amplify} from 'amplify';
import {WebAppEvents} from '../../../../webAppEvents';

import {CallState} from '../../../../repositories/calling/callState';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import {SearchRepository} from '../../../../repositories/search/searchRepository';
import {UserRepository} from '../../../../repositories/user/userRepository';
import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../../testSupport/rootContextTestSupport';
import {ContentState, ListState, useAppState} from '../../../useAppState';
import * as Router from '../../../../router/router';
import {TestFactory} from '../../../../../../test/helper/testFactory';

import {Conversations, shouldClearDeepLinkForTab} from './conversations';
import {SidebarTabs, useSidebarStore} from './useSidebarStore';
import {translateForTest} from '../../../../util/test/translateForTest';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

type ConversationsProps = React.ComponentProps<typeof Conversations>;

const create1to1Conversation = (userName: string): Conversation => {
  const conversation = new Conversation(userName, 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  const user = new User(`${userName}-id`, 'domain', translateForTest);
  user.name(userName);
  conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
  conversation.participating_user_ets([user]);
  conversation.participating_user_ids([user.qualifiedId]);
  return conversation;
};

const defaultParams: Omit<ConversationsProps, 'conversationRepository' | 'searchRepository'> = {
  listViewModel: {
    switchList: vi.fn(),
    openPreferences: vi.fn(),
    mainViewModel: {actions: {}},
    contentViewModel: {
      loadPreviousContent: vi.fn(),
      switchContent: vi.fn(),
    },
  } as unknown as ConversationsProps['listViewModel'],
  preferenceNotificationRepository: {
    notifications: observable([]),
  } as unknown as ConversationsProps['preferenceNotificationRepository'],
  propertiesRepository: {
    getPreference: vi.fn(),
    savePreference: vi.fn(),
  } as unknown as ConversationsProps['propertiesRepository'],
  selfUser: new User('', '', translateForTest),
  integrationRepository: {integrations: observable([])} as unknown as ConversationsProps['integrationRepository'],
  teamRepository: {getTeam: vi.fn()} as unknown as ConversationsProps['teamRepository'],
  userRepository: {
    users: observable([]),
    getUsersById: vi.fn().mockResolvedValue([]),
  } as unknown as ConversationsProps['userRepository'],
  isConversationListCollapseEnabled: false,
};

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

describe('Conversations', () => {
  let testFactory: TestFactory;
  const initialAppState = useAppState.getState();
  const initialSidebarState = useSidebarStore.getState();
  const htmlElementProperties = ['scrollTo', 'clientHeight', 'clientWidth', 'offsetHeight', 'offsetWidth'].map(key => {
    return {
      key,
      descriptor: Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, key),
    };
  });
  const initialGetBoundingClientRect = window.Element.prototype.getBoundingClientRect;

  afterEach(() => {
    cleanup();
    testFactory.dispose();
    vi.restoreAllMocks();
    useAppState.setState(initialAppState, true);
    useSidebarStore.setState(initialSidebarState, true);
    window.Element.prototype.getBoundingClientRect = initialGetBoundingClientRect;
    for (const {key, descriptor} of htmlElementProperties) {
      if (descriptor === undefined) {
        Reflect.deleteProperty(window.HTMLElement.prototype, key);
        continue;
      }

      Object.defineProperty(window.HTMLElement.prototype, key, descriptor);
    }
  });

  let conversationRepository: ConversationRepository;
  let searchRepository: SearchRepository;

  beforeEach(async () => {
    testFactory = new TestFactory();
    conversationRepository = await testFactory.exposeConversationActors();
    searchRepository = new SearchRepository({} as UserRepository, {
      getTeamSupportedProtocols: () => {
        return [];
      },
    });
    window.Element.prototype.getBoundingClientRect = vi.fn().mockReturnValue({height: 1000, width: 1000});
    Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', {configurable: true, value: 1000});
    Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {configurable: true, value: 1000});
    Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', {configurable: true, value: 1000});
    Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', {configurable: true, value: 1000});
    useSidebarStore.setState({currentTab: SidebarTabs.RECENT});
  });

  it('moves focus through the real Conversations parent wiring and navigates on Enter', async () => {
    const firstConversation = create1to1Conversation('Alice');
    const secondConversation = create1to1Conversation('Alina');
    const conversationState = new ConversationState();
    conversationState.conversations([firstConversation, secondConversation]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    window.HTMLElement.prototype.scrollTo = vi.fn();
    const navigate = vi.spyOn(Router, 'navigate').mockImplementation(() => {
      return undefined;
    });
    const {container, getByRole} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');
    await user.type(searchInput, 'Ali');

    let firstResult: HTMLElement | null = null;
    let secondResult: HTMLElement | null = null;
    await waitFor(() => {
      firstResult = container.querySelector<HTMLElement>(
        `[data-uie-uid="${firstConversation.id}"] [data-uie-name="go-open-conversation"]`,
      );
      secondResult = container.querySelector<HTMLElement>(
        `[data-uie-uid="${secondConversation.id}"] [data-uie-name="go-open-conversation"]`,
      );
      expect(firstResult).toBeInTheDocument();
      expect(secondResult).toBeInTheDocument();
    });

    searchInput.focus();
    const searchTabEvent = new KeyboardEvent('keydown', {bubbles: true, cancelable: true, key: 'Tab'});
    await act(async () => {
      searchInput.dispatchEvent(searchTabEvent);
    });
    expect(searchTabEvent.defaultPrevented).toBe(true);
    expect(firstResult).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(secondResult).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(firstResult).toHaveFocus();

    const tabEvent = new KeyboardEvent('keydown', {bubbles: true, cancelable: true, key: 'Tab'});
    act(() => {
      return firstResult?.dispatchEvent(tabEvent);
    });
    expect(tabEvent.defaultPrevented).toBe(false);

    await user.tab({shift: true});
    expect(searchInput).toHaveFocus();
    await user.tab();
    expect(firstResult).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(secondResult).toHaveFocus();
    vi.useFakeTimers();
    try {
      fireEvent.keyDown(requireValueForTest<HTMLElement>(secondResult ?? undefined), {key: 'Enter'});
      expect(navigate).toHaveBeenCalledWith(expect.any(String));
      act(() => {
        vi.runOnlyPendingTimers();
      });
    } finally {
      vi.useRealTimers();
      navigate.mockRestore();
    }
  });

  it.each([
    ['keeps the open chat of a meeting', GROUP_CONVERSATION_TYPE.MEETING, 0],
    ['leaves an archived group', GROUP_CONVERSATION_TYPE.GROUP_CONVERSATION, 1],
  ])('%s when it is not part of the conversation list', (_description, groupConversationType, expectedCalls) => {
    const conversation = new Conversation('hidden', 'domain', CONVERSATION_PROTOCOL.MLS, translateForTest);
    conversation.type(CONVERSATION_TYPE.REGULAR);
    conversation.groupConversationType(groupConversationType);
    conversation.archivedState(true);
    const conversationState = new ConversationState();
    conversationState.conversations([conversation]);
    conversationState.activeConversation(conversation);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    const loadPreviousContent = vi.fn();
    const listViewModel = {
      ...defaultParams.listViewModel,
      contentViewModel: {loadPreviousContent, switchContent: vi.fn()},
    } as unknown as ConversationsProps['listViewModel'];

    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              listViewModel={listViewModel}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(loadPreviousContent).toHaveBeenCalledTimes(expectedCalls);
  });

  it.each(['go-people', 'go-recent-view'])('closes the chat of a meeting when leaving through %s', async tab => {
    const conversation = new Conversation('meeting', 'domain', CONVERSATION_PROTOCOL.MLS, translateForTest);
    conversation.type(CONVERSATION_TYPE.REGULAR);
    conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
    const conversationState = new ConversationState();
    conversationState.conversations([conversation]);
    conversationState.activeConversation(conversation);
    useAppState.setState({listState: ListState.MEETINGS, contentState: ContentState.MEETING_CONVERSATION});
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;

    const {container} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    await userEvent.click(requireValueForTest(container.querySelector(`[data-uie-name="${tab}"]`) ?? undefined));

    expect(conversationState.activeConversation()).toBeUndefined();
  });

  it('keeps search focus when the query changes to another value with the same result', async () => {
    const conversationState = new ConversationState();
    const conversation = create1to1Conversation('Alice');
    conversationState.conversations([conversation]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    window.HTMLElement.prototype.scrollTo = vi.fn();
    const {container, getByRole} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');
    await user.type(searchInput, 'Alice');

    const result = await waitFor(() => {
      const result = container.querySelector<HTMLElement>(
        `[data-uie-uid="${conversation.id}"] [data-uie-name="go-open-conversation"]`,
      );
      expect(result).toBeInTheDocument();
      return result;
    });

    await user.tab();
    expect(result).toHaveFocus();
    await user.tab({shift: true});
    expect(searchInput).toHaveFocus();

    await user.clear(searchInput);
    await user.type(searchInput, 'Alic');
    expect(searchInput).toHaveFocus();
  });

  it('debounces sidebar filtering without delaying typing or replaying a cleared query', async () => {
    const conversationState = new ConversationState();
    const alice = create1to1Conversation('Alice');
    const bob = create1to1Conversation('Bob');
    conversationState.conversations([alice, bob]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    const wallClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const rootContext = createRootContextValueForTest({translate: translateForTest, clock: wallClock});
    const rootWrapper = createRootProviderWrapperForTest(rootContext);
    const lookupGroups = vi.spyOn(conversationRepository, 'getGroupsByName').mockReturnValue([]);
    window.HTMLElement.prototype.scrollTo = vi.fn();

    const {getByRole, queryByText, unmount} = render(
      <ThemeProvider>
        {rootWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');

    await user.type(searchInput, 'Ali');
    expect(searchInput).toHaveValue('Ali');
    expect(queryByText('Bob')).toBeInTheDocument();
    expect(lookupGroups).not.toHaveBeenCalled();

    act(() => {
      return wallClock.advanceByMilliseconds(199);
    });
    await user.type(searchInput, 'ce');
    act(() => {
      return wallClock.advanceByMilliseconds(1);
    });
    expect(searchInput).toHaveValue('Alice');
    expect(queryByText('Bob')).toBeInTheDocument();
    expect(lookupGroups).not.toHaveBeenCalled();

    await user.clear(searchInput);
    act(() => {
      return wallClock.advanceByMilliseconds(200);
    });
    expect(searchInput).toHaveValue('');
    expect(lookupGroups).not.toHaveBeenCalled();

    await user.type(searchInput, 'Alice');
    act(() => {
      return wallClock.advanceByMilliseconds(200);
    });
    expect(lookupGroups).toHaveBeenCalledWith('alice', false);
    expect(queryByText('Bob')).not.toBeInTheDocument();

    await user.type(searchInput, 's');
    unmount();
    lookupGroups.mockClear();
    act(() => {
      return wallClock.advanceByMilliseconds(200);
    });
    expect(lookupGroups).not.toHaveBeenCalled();
  });

  it('uses the pending query when Enter selects a conversation', async () => {
    const alice = create1to1Conversation('Alice');
    const bob = create1to1Conversation('Bob');
    const conversationState = new ConversationState();
    conversationState.conversations([alice, bob]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    const wallClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const rootContext = createRootContextValueForTest({translate: translateForTest, clock: wallClock});
    const navigate = vi.spyOn(Router, 'navigate').mockImplementation(() => {
      return undefined;
    });
    window.HTMLElement.prototype.scrollTo = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();

    const {getByRole} = render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(rootContext)({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');

    await user.type(searchInput, 'Bob');
    await user.keyboard('{Enter}');

    expect(navigate).toHaveBeenCalledWith(expect.stringContaining(bob.id));
    expect(getByRole('textbox')).toHaveValue('');
    navigate.mockClear();
    act(() => {
      return wallClock.advanceByMilliseconds(200);
    });
    expect(navigate).not.toHaveBeenCalled();
    navigate.mockRestore();
  });

  it('focuses the pending query result on Tab instead of the stale result', async () => {
    const alice = create1to1Conversation('Alice');
    const bob = create1to1Conversation('Bob');
    const conversationState = new ConversationState();
    conversationState.conversations([alice, bob]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    const wallClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const rootContext = createRootContextValueForTest({translate: translateForTest, clock: wallClock});
    window.HTMLElement.prototype.scrollTo = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();

    const {container, getByRole} = render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(rootContext)({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');

    await user.type(searchInput, 'Bob');
    await user.tab();

    const bobResult = container.querySelector<HTMLElement>(
      `[data-uie-uid="${bob.id}"] [data-uie-name="go-open-conversation"]`,
    );
    expect(bobResult).toHaveFocus();
  });

  it('discards an uncommitted query when the active tab changes outside the search', async () => {
    const conversationState = new ConversationState();
    conversationState.conversations([create1to1Conversation('Alice')]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const rootContext = createRootContextValueForTest({translate: translateForTest, clock});
    const lookupGroups = vi.spyOn(conversationRepository, 'getGroupsByName').mockReturnValue([]);
    window.HTMLElement.prototype.scrollTo = vi.fn();

    const {getByRole} = render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(rootContext)({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();

    await user.type(getByRole('textbox'), 'Alice');
    act(() => {
      return useSidebarStore.setState({currentTab: SidebarTabs.FAVORITES});
    });
    act(() => {
      return useSidebarStore.setState({currentTab: SidebarTabs.RECENT});
    });
    act(() => {
      return clock.advanceByMilliseconds(200);
    });

    expect(getByRole('textbox')).toHaveValue('');
    expect(lookupGroups).not.toHaveBeenCalled();
  });

  it('cancels a pending search when switching tabs', async () => {
    const conversationState = new ConversationState();
    conversationState.conversations([create1to1Conversation('Alice')]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    const wallClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const rootContext = createRootContextValueForTest({translate: translateForTest, clock: wallClock});
    const lookupGroups = vi.spyOn(conversationRepository, 'getGroupsByName').mockReturnValue([]);
    window.HTMLElement.prototype.scrollTo = vi.fn();

    const {getByRole, getByTitle} = render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(rootContext)({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();

    await user.type(getByRole('textbox'), 'Alice');
    fireEvent.click(getByTitle('conversationLabelFavorites'));
    act(() => {
      return wallClock.advanceByMilliseconds(200);
    });

    expect(useSidebarStore.getState().currentTab).toBe(SidebarTabs.FAVORITES);
    expect(lookupGroups).not.toHaveBeenCalled();
  });

  it('cancels delayed focus when the conversation list unmounts', async () => {
    const conversationState = new ConversationState();
    const firstConversation = create1to1Conversation('Alice');
    const secondConversation = create1to1Conversation('Alina');
    conversationState.conversations([firstConversation, secondConversation]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    window.HTMLElement.prototype.scrollTo = vi.fn();
    const {container, getByRole, unmount} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');
    await user.type(searchInput, 'Ali');

    const firstResult = await waitFor(() => {
      const result = container.querySelector<HTMLElement>(
        `[data-uie-uid="${firstConversation.id}"] [data-uie-name="go-open-conversation"]`,
      );
      expect(result).toBeInTheDocument();
      return result;
    });
    const secondResult = container.querySelector<HTMLElement>(
      `[data-uie-uid="${secondConversation.id}"] [data-uie-name="go-open-conversation"]`,
    );
    expect(secondResult).toBeInTheDocument();

    await user.tab();
    expect(firstResult).toHaveFocus();
    secondResult?.remove();
    await user.keyboard('{ArrowDown}');

    const outsideTarget = document.createElement('button');
    document.body.append(outsideTarget);
    act(() => {
      return outsideTarget.focus();
    });
    unmount();

    const replacementTarget = document.createElement('button');
    document.body.append(replacementTarget);
    expect(outsideTarget).toHaveFocus();
    expect(replacementTarget).not.toHaveFocus();
    replacementTarget.remove();
    outsideTarget.remove();
  });

  it('cancels delayed focus when switching conversation tabs', async () => {
    const conversationState = new ConversationState();
    const firstConversation = create1to1Conversation('Alice');
    const secondConversation = create1to1Conversation('Alina');
    conversationState.conversations([firstConversation, secondConversation]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    window.HTMLElement.prototype.scrollTo = vi.fn();
    const {container, getByRole, getByTitle} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');
    await user.type(searchInput, 'Ali');

    const firstResult = await waitFor(() => {
      const result = container.querySelector<HTMLElement>(
        `[data-uie-uid="${firstConversation.id}"] [data-uie-name="go-open-conversation"]`,
      );
      expect(result).toBeInTheDocument();
      return result;
    });
    const secondResult = container.querySelector<HTMLElement>(
      `[data-uie-uid="${secondConversation.id}"] [data-uie-name="go-open-conversation"]`,
    );
    expect(secondResult).toBeInTheDocument();

    await user.tab();
    expect(firstResult).toHaveFocus();
    secondResult?.remove();
    await user.keyboard('{ArrowDown}');

    act(() => {
      return getByTitle('conversationLabelFavorites').click();
    });

    expect(searchInput).not.toHaveFocus();
  });

  it('preserves native search Tab when no result is mounted', async () => {
    const conversationState = new ConversationState();
    conversationState.conversations([create1to1Conversation('Alice')]);
    const callState = {activeCalls: observable([]), joinableCalls: observable([])} as unknown as CallState;
    window.HTMLElement.prototype.scrollTo = vi.fn();
    const {getByRole} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              callState={callState}
              conversationState={conversationState}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const searchInput = getByRole('textbox');
    await user.type(searchInput, 'No match');

    const tabEvent = new KeyboardEvent('keydown', {bubbles: true, cancelable: true, key: 'Tab'});
    act(() => {
      return searchInput.dispatchEvent(tabEvent);
    });

    expect(tabEvent.defaultPrevented).toBe(false);
  });

  it('Opens preferences when clicked', () => {
    const {getByTitle} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );
    const openPrefButton = getByTitle('preferencesHeadline');
    vi.useFakeTimers();
    try {
      fireEvent.click(openPrefButton);
      expect(defaultParams.listViewModel.openPreferences).toHaveBeenCalledWith(ContentState.PREFERENCES_ACCOUNT);
      act(() => {
        vi.runOnlyPendingTimers();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns a temporary guest to Meetings when closing settings opened from Meetings', () => {
    const selfUser = new User('guest-id', 'example.com', translateForTest);
    selfUser.isTemporaryGuest(true);
    const openMeetingsList = vi.fn();
    const listViewModel = {
      ...defaultParams.listViewModel,
      openMeetingsList,
      switchList: vi.fn(),
    } as unknown as ConversationsProps['listViewModel'];
    useAppState.setState({
      listState: ListState.PREFERENCES,
      contentState: ContentState.PREFERENCES_ACCOUNT,
      previousContentState: ContentState.PREFERENCES_AV,
      preferencesReturnContentState: ContentState.MEETINGS,
    });
    useSidebarStore.setState({currentTab: SidebarTabs.PREFERENCES});

    const {getByTestId} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              selfUser={selfUser}
              listViewModel={listViewModel}
              preferenceNotificationRepository={
                {
                  notifications: observable([]),
                  getNotifications: () => {
                    return [];
                  },
                } as unknown as ConversationsProps['preferenceNotificationRepository']
              }
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );

    act(() => {
      getByTestId('do-close-preferences').click();
    });

    expect(openMeetingsList).toHaveBeenCalledTimes(1);
    expect(listViewModel.switchList).not.toHaveBeenCalledWith(ListState.CONVERSATIONS, true);
  });

  it.each([SidebarTabs.RECENT, SidebarTabs.CELLS, SidebarTabs.CONNECT])(
    'clears the deep link for unrouted tab %s',
    tab => {
      expect(shouldClearDeepLinkForTab(tab)).toBe(true);
    },
  );

  it.each([SidebarTabs.PREFERENCES, SidebarTabs.MEETINGS])('keeps the deep link for routed tab %s', tab => {
    expect(shouldClearDeepLinkForTab(tab)).toBe(false);
  });

  it('clears the deep link when switching from preferences to a conversation tab', () => {
    useAppState.setState({listState: ListState.PREFERENCES});
    const setHistoryParam = vi.spyOn(Router, 'setHistoryParam');
    const {getByTitle} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );

    act(() => {
      getByTitle('conversationViewTooltip').click();
    });

    expect(setHistoryParam).toHaveBeenCalledWith('/');
  });

  it('preserves the conversation deep link when switching between conversation list tabs', () => {
    useAppState.setState({listState: ListState.CONVERSATIONS});
    useSidebarStore.setState({currentTab: SidebarTabs.RECENT});
    const setHistoryParam = vi.spyOn(Router, 'setHistoryParam');
    setHistoryParam.mockClear();
    const {getByTitle} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );

    act(() => {
      getByTitle('conversationLabelFavorites').click();
    });

    expect(setHistoryParam).not.toHaveBeenCalled();
  });

  it('keeps Connect selected on the first click when a conversation is shown', () => {
    const switchList = defaultParams.listViewModel.switchList as Mock;
    const {getByTitle} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <Conversations
              {...defaultParams}
              searchRepository={searchRepository}
              conversationRepository={conversationRepository}
            />
          ),
        })}
      </ThemeProvider>,
    );

    act(() => {
      getByTitle('searchConnect').click();
    });

    act(() => {
      amplify.publish(WebAppEvents.CONVERSATION.SHOW, {} as Conversation);
    });

    expect(switchList).toHaveBeenCalledWith(ListState.CONVERSATIONS, false);
    expect(useSidebarStore.getState().currentTab).toBe(SidebarTabs.CONNECT);
  });

  it.each([SidebarTabs.MEETINGS, SidebarTabs.PREFERENCES])(
    'keeps Connect selected on the first click after visiting tab %s',
    fromTab => {
      useSidebarStore.getState().setCurrentTab(fromTab);

      const switchList = defaultParams.listViewModel.switchList as Mock;
      const {getByTitle} = render(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <Conversations
                {...defaultParams}
                searchRepository={searchRepository}
                conversationRepository={conversationRepository}
              />
            ),
          })}
        </ThemeProvider>,
      );

      act(() => {
        getByTitle('searchConnect').click();
      });

      act(() => {
        amplify.publish(WebAppEvents.CONVERSATION.SHOW, {} as Conversation);
      });

      expect(switchList).toHaveBeenCalledWith(ListState.CONVERSATIONS, false);
      expect(useSidebarStore.getState().currentTab).toBe(SidebarTabs.CONNECT);
    },
  );
});
