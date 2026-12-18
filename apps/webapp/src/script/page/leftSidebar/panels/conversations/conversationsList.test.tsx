/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import '../../../../util/test/mock/wireEnvMock';
import '../../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import '../../../../../../test/runnerFixtures/conversationsList.mocks';

import {createRef} from 'react';

import {act, fireEvent, render, type RenderResult} from '@testing-library/react';
import {CONVERSATION_TYPE} from '../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import ko from 'knockout';

import {CallState} from '../../../../repositories/calling/callState';
import {
  ConversationLabel,
  ConversationLabelRepository,
} from '../../../../repositories/conversation/conversationLabelRepository';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {translateForTest} from '../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import {ListViewModel} from '../../../../viewModel/listViewModel';
import {SidebarTabs, useSidebarStore} from './useSidebarStore';

import {ConversationsList} from './conversationsList';
import type {JSX} from '@emotion/react/jsx-runtime';

const create1to1Conversation = (userName: string): Conversation => {
  const conversation = new Conversation(userName, 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  const user = new User('id', 'domain', translateForTest);
  user.name(userName);
  conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
  conversation.participating_user_ets([user]);
  conversation.participating_user_ids([user.qualifiedId]);
  return conversation;
};

describe('ConversationsList', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );
  let listViewModel: ListViewModel;
  let connectRequests: User[];
  let conversationState: ConversationState;
  let callState: CallState;
  let currentFocus: string;
  let currentFolder: ConversationLabel;
  let resetConversationFocus: Mock;
  let handleArrowKeyDown: Mock;
  let clearSearchFilter: Mock;
  let conversationLabelRepository: ConversationLabelRepository = {} as ConversationLabelRepository;

  beforeEach(async () => {
    listViewModel = {} as ListViewModel;
    connectRequests = [];
    conversationState = {isActiveConversation: ko.observable(false) as any} as ConversationState;
    callState = {
      joinableCalls: ko.pureComputed(() => {
        return [] as any[];
      }) as any,
    } as CallState;
    currentFocus = '';
    currentFolder = {} as ConversationLabel;
    resetConversationFocus = vi.fn();
    handleArrowKeyDown = vi.fn(() => {
      return vi.fn();
    });
    clearSearchFilter = vi.fn();
    useSidebarStore.setState({currentTab: SidebarTabs.RECENT});
  });

  const renderComponent = (conversations: Conversation[], searchFilter: string = '', isEmpty = false): RenderResult => {
    return render(
      <ConversationsList
        conversationLabelRepository={conversationLabelRepository}
        conversations={conversations}
        conversationFocusCandidates={conversations}
        conversationsFilter={searchFilter}
        listViewModel={listViewModel}
        connectRequests={connectRequests}
        conversationState={conversationState}
        callState={callState}
        currentFocus={currentFocus}
        currentFolder={currentFolder}
        resetConversationFocus={resetConversationFocus}
        handleArrowKeyDown={handleArrowKeyDown}
        clearSearchFilter={clearSearchFilter}
        groupParticipantsConversations={[]}
        isGroupParticipantsVisible={false}
        isEmpty={isEmpty}
      />,
      {wrapper: rootProviderWrapper},
    );
  };

  it('keeps the latest keyboard handler on other rows when focus changes', () => {
    const conversations = ['Alice', 'Bob', 'Charlie'].map(create1to1Conversation);
    currentFocus = conversations[0].id;

    const renderList = (): JSX.Element => {
      return (
        <ConversationsList
          conversationLabelRepository={conversationLabelRepository}
          conversations={conversations}
          conversationFocusCandidates={conversations}
          conversationsFilter=""
          listViewModel={listViewModel}
          connectRequests={connectRequests}
          conversationState={conversationState}
          callState={callState}
          currentFocus={currentFocus}
          currentFolder={currentFolder}
          resetConversationFocus={resetConversationFocus}
          handleArrowKeyDown={handleArrowKeyDown}
          clearSearchFilter={clearSearchFilter}
          groupParticipantsConversations={[]}
          isGroupParticipantsVisible={false}
          isEmpty={false}
        />
      );
    };
    const {container, rerender} = render(renderList(), {wrapper: rootProviderWrapper});
    const buttonFor = (conversation: Conversation): HTMLElement | null => {
      return container.querySelector<HTMLElement>(
        `[data-uie-uid="${conversation.id}"] [data-uie-name="go-open-conversation"]`,
      );
    };

    expect(buttonFor(conversations[0])).toHaveAttribute('tabindex', '0');

    const previousArrowHandler = handleArrowKeyDown;
    handleArrowKeyDown = vi.fn(() => {
      return vi.fn();
    });
    currentFocus = conversations[1].id;
    rerender(renderList());

    expect(buttonFor(conversations[0])).toHaveAttribute('tabindex', '-1');
    expect(buttonFor(conversations[1])).toHaveAttribute('tabindex', '0');

    const unaffectedButton = buttonFor(conversations[2]);
    expect(unaffectedButton).not.toBeNull();
    if (unaffectedButton) {
      fireEvent.keyDown(unaffectedButton, {key: 'ArrowDown'});
    }
    expect(handleArrowKeyDown).toHaveBeenCalledWith(conversations[2].id);
    expect(previousArrowHandler).not.toHaveBeenCalledWith(conversations[2].id);
  });

  it("should render all 1:1 conversations if there's no search filter", async () => {
    const userNames = ['Alice', 'Bob', 'Charlie'];
    const conversations = userNames.map(create1to1Conversation);

    const getBoundingClientRect = vi
      .spyOn(window.Element.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 1000, 1000));
    try {
      const {findByText} = renderComponent(conversations);

      await Promise.all(
        userNames.map(async userName => {
          return expect(await findByText(userName)).toBeDefined();
        }),
      );
    } finally {
      getBoundingClientRect.mockRestore();
    }
  });

  it.each(['', 'Alice'])(
    'keeps pending requests before conversation results in the DOM order (filter: %s)',
    searchFilter => {
      const conversation = create1to1Conversation('Alice');
      const pendingRequest = new User('pending', 'domain', translateForTest);
      connectRequests = [pendingRequest];
      currentFocus = conversation.id;

      const {container} = renderComponent([conversation], searchFilter);
      const requestButton = container.querySelector('[data-uie-name="connection-request"] [role="button"]');
      const conversationButton = container.querySelector('[data-uie-name="go-open-conversation"]');

      if (!requestButton || !conversationButton) {
        throw new Error('Expected pending request and conversation controls to be rendered');
      }

      expect(requestButton).toHaveAttribute('tabindex', '0');
      expect(conversationButton).toHaveAttribute('tabindex', '0');
      expect(requestButton.compareDocumentPosition(conversationButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );

  it('keeps pending requests focusable when filtering has no conversation results', () => {
    const pendingRequest = new User('pending', 'domain', translateForTest);
    connectRequests = [pendingRequest];

    const {container} = renderComponent([], 'no match', true);
    const requestButton = container.querySelector('[data-uie-name="connection-request"] [role="button"]');

    expect(requestButton).toHaveAttribute('tabindex', '0');
    expect(container.querySelectorAll('[data-uie-name="go-open-conversation"]')).toHaveLength(0);
  });

  it('clears pending focus when the filtered conversation disappears', () => {
    const conversation = create1to1Conversation('Alice');
    const focusConversationRef = createRef<(conversationId: string) => boolean | 'pending'>();
    const {container, rerender} = render(
      <ConversationsList
        conversationLabelRepository={conversationLabelRepository}
        conversations={[conversation]}
        conversationFocusCandidates={[conversation]}
        conversationsFilter="Alice"
        listViewModel={listViewModel}
        connectRequests={connectRequests}
        conversationState={conversationState}
        callState={callState}
        currentFocus={conversation.id}
        currentFolder={currentFolder}
        resetConversationFocus={resetConversationFocus}
        handleArrowKeyDown={handleArrowKeyDown}
        clearSearchFilter={clearSearchFilter}
        groupParticipantsConversations={[]}
        isGroupParticipantsVisible={false}
        isEmpty={false}
        focusConversationRef={focusConversationRef}
      />,
      {wrapper: rootProviderWrapper},
    );

    container.querySelector<HTMLElement>(`[data-uie-uid="${conversation.id}"]`)?.remove();
    act(() => {
      expect(focusConversationRef.current?.(conversation.id)).toBe('pending');
    });

    const replacementContainer = document.createElement('div');
    replacementContainer.dataset.uieUid = conversation.id;
    const replacementButton = document.createElement('button');
    replacementButton.dataset.uieName = 'go-open-conversation';
    replacementContainer.append(replacementButton);
    document.body.append(replacementContainer);

    rerender(
      <ConversationsList
        conversationLabelRepository={conversationLabelRepository}
        conversations={[create1to1Conversation('Bob')]}
        conversationFocusCandidates={[]}
        conversationsFilter="Bob"
        listViewModel={listViewModel}
        connectRequests={connectRequests}
        conversationState={conversationState}
        callState={callState}
        currentFocus={conversation.id}
        currentFolder={currentFolder}
        resetConversationFocus={resetConversationFocus}
        handleArrowKeyDown={handleArrowKeyDown}
        clearSearchFilter={clearSearchFilter}
        groupParticipantsConversations={[]}
        isGroupParticipantsVisible={false}
        isEmpty={false}
        focusConversationRef={focusConversationRef}
      />,
    );

    expect(replacementButton).not.toHaveFocus();
    replacementContainer.remove();
  });

  it('does not steal focus after focus leaves the list while focus is pending', () => {
    const conversation = create1to1Conversation('Alice');
    const focusConversationRef = createRef<(conversationId: string) => boolean | 'pending'>();
    const {container, rerender} = render(
      <ConversationsList
        conversationLabelRepository={conversationLabelRepository}
        conversations={[conversation]}
        conversationFocusCandidates={[conversation]}
        conversationsFilter="Alice"
        listViewModel={listViewModel}
        connectRequests={connectRequests}
        conversationState={conversationState}
        callState={callState}
        currentFocus={conversation.id}
        currentFolder={currentFolder}
        resetConversationFocus={resetConversationFocus}
        handleArrowKeyDown={handleArrowKeyDown}
        clearSearchFilter={clearSearchFilter}
        groupParticipantsConversations={[]}
        isGroupParticipantsVisible={false}
        isEmpty={false}
        focusConversationRef={focusConversationRef}
      />,
      {wrapper: rootProviderWrapper},
    );

    container.querySelector<HTMLElement>(`[data-uie-uid="${conversation.id}"]`)?.remove();
    const conversationList = container.querySelector<HTMLElement>('[data-uie-name="conversation-view"]');
    const focusOrigin = document.createElement('button');
    conversationList?.append(focusOrigin);
    focusOrigin.focus();

    act(() => {
      expect(focusConversationRef.current?.(conversation.id)).toBe('pending');
    });

    const replacementContainer = document.createElement('div');
    replacementContainer.dataset.uieUid = conversation.id;
    const replacementButton = document.createElement('button');
    replacementButton.dataset.uieName = 'go-open-conversation';
    replacementContainer.append(replacementButton);
    document.body.append(replacementContainer);

    const outsideFocusTarget = document.createElement('button');
    document.body.append(outsideFocusTarget);
    fireEvent.blur(focusOrigin, {relatedTarget: outsideFocusTarget});
    expect(resetConversationFocus).toHaveBeenCalled();

    rerender(
      <ConversationsList
        conversationLabelRepository={conversationLabelRepository}
        conversations={[create1to1Conversation('Bob')]}
        conversationFocusCandidates={[]}
        conversationsFilter="Bob"
        listViewModel={listViewModel}
        connectRequests={connectRequests}
        conversationState={conversationState}
        callState={callState}
        currentFocus={conversation.id}
        currentFolder={currentFolder}
        resetConversationFocus={resetConversationFocus}
        handleArrowKeyDown={handleArrowKeyDown}
        clearSearchFilter={clearSearchFilter}
        groupParticipantsConversations={[]}
        isGroupParticipantsVisible={false}
        isEmpty={false}
        focusConversationRef={focusConversationRef}
      />,
    );

    expect(replacementButton).not.toHaveFocus();
    replacementContainer.remove();
    outsideFocusTarget.remove();
  });

  it('keeps the search input focused while filtered results are updated', () => {
    const searchInputRef = createRef<HTMLInputElement>();
    const conversation = create1to1Conversation('Alice');

    const {rerender} = render(
      <>
        <input ref={searchInputRef} aria-label="Search conversations" />
        <ConversationsList
          conversationLabelRepository={conversationLabelRepository}
          conversations={[conversation]}
          conversationFocusCandidates={[conversation]}
          conversationsFilter="Alice"
          listViewModel={listViewModel}
          connectRequests={connectRequests}
          conversationState={conversationState}
          callState={callState}
          currentFocus={conversation.id}
          currentFolder={currentFolder}
          resetConversationFocus={resetConversationFocus}
          handleArrowKeyDown={handleArrowKeyDown}
          clearSearchFilter={clearSearchFilter}
          groupParticipantsConversations={[]}
          isGroupParticipantsVisible={false}
          isEmpty={false}
        />
      </>,
      {wrapper: rootProviderWrapper},
    );

    searchInputRef.current?.focus();
    const updatedConversation = create1to1Conversation('Bob');
    rerender(
      <>
        <input ref={searchInputRef} aria-label="Search conversations" />
        <ConversationsList
          conversationLabelRepository={conversationLabelRepository}
          conversations={[updatedConversation]}
          conversationFocusCandidates={[updatedConversation]}
          conversationsFilter="Bob"
          listViewModel={listViewModel}
          connectRequests={connectRequests}
          conversationState={conversationState}
          callState={callState}
          currentFocus={updatedConversation.id}
          currentFolder={currentFolder}
          resetConversationFocus={resetConversationFocus}
          handleArrowKeyDown={handleArrowKeyDown}
          clearSearchFilter={clearSearchFilter}
          groupParticipantsConversations={[]}
          isGroupParticipantsVisible={false}
          isEmpty={false}
        />
      </>,
    );

    expect(searchInputRef.current).toHaveFocus();
  });

  it('keeps group participant results inside the conversation results scroll container', async () => {
    const conversationNameResult = create1to1Conversation('Conversation name match');
    const participantNameResult = create1to1Conversation('Participant name match');

    const {container, findByText} = render(
      <ConversationsList
        conversationLabelRepository={conversationLabelRepository}
        conversations={[conversationNameResult]}
        conversationFocusCandidates={[conversationNameResult, participantNameResult]}
        conversationsFilter="a"
        listViewModel={listViewModel}
        connectRequests={connectRequests}
        conversationState={conversationState}
        callState={callState}
        currentFocus={currentFocus}
        currentFolder={currentFolder}
        resetConversationFocus={resetConversationFocus}
        handleArrowKeyDown={handleArrowKeyDown}
        clearSearchFilter={clearSearchFilter}
        groupParticipantsConversations={[participantNameResult]}
        isGroupParticipantsVisible={true}
        isEmpty={false}
      />,
      {wrapper: rootProviderWrapper},
    );

    const conversationList = container.querySelector<HTMLUListElement>('[data-uie-name="conversation-view"]');
    const groupParticipantsList = container.querySelector<HTMLUListElement>(
      '[data-uie-name="group-participants-conversations-view"]',
    );

    expect(conversationList).not.toBeNull();
    expect(groupParticipantsList).not.toBeNull();

    if (!conversationList || !groupParticipantsList) {
      throw new Error('Expected both conversation result lists to be rendered');
    }

    const actualGroupParticipantsContainer = groupParticipantsList.parentElement?.parentElement;
    const expectedGroupParticipantsContainer = conversationList;

    expect(actualGroupParticipantsContainer).toBe(expectedGroupParticipantsContainer);
    expect(groupParticipantsList.parentElement?.tagName).toBe('LI');
    await expect(findByText('Conversation name match')).resolves.toBeDefined();
    await expect(findByText('Participant name match')).resolves.toBeDefined();
    await expect(findByText('searchConversationNames')).resolves.toBeDefined();
    await expect(findByText('searchGroupParticipants')).resolves.toBeDefined();
  });
});
