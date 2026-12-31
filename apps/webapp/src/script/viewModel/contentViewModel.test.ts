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

import '../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import ko from 'knockout';
import {container} from 'tsyringe';

import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../apiClient/team/feature/featureList.types';

import {PrimaryModal} from '../components/modals/primaryModal';
import {ConversationError} from '../error/conversationError';
import type {ConversationRepository} from '../repositories/conversation/conversationRepository';
import {ConversationState} from '../repositories/conversation/conversationState';
import type {MessageRepository} from '../repositories/conversation/messageRepository';
import {Conversation} from '../repositories/entity/conversation';
import {UserState} from '../repositories/user/userState';
import type {UserRepository} from '../repositories/user/userRepository';

import {SidebarTabs, useSidebarStore} from '../page/leftSidebar/panels/conversations/useSidebarStore';
import {createExecutingFireAndForgetInvokerForTest} from '../commons/util/testUtils';
import {ContentState, useAppState} from '../page/useAppState';

import {ContentViewModel} from './contentViewModel';
import type {MainViewModel, ViewModelRepositories} from './mainViewModel';

const buildConversation = (): Conversation => {
  return new Conversation('conversation-id', 'example.com', CONVERSATION_PROTOCOL.PROTEUS, (text: string) => {
    return text;
  });
};

const buildMeetingConversation = (): Conversation => {
  const conversation = buildConversation();
  conversation.type(CONVERSATION_TYPE.REGULAR);
  conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
  return conversation;
};

const buildContentViewModel = (
  getConversationById: () => Promise<Conversation> = vi.fn().mockResolvedValue(buildConversation()),
): ContentViewModel => {
  const conversationRepository = {
    getConversationById,
    init1to1Conversation: vi.fn(),
    refreshMLSConversationVerificationState: vi.fn().mockResolvedValue(undefined),
  } as unknown as ConversationRepository;

  const mainViewModel = {
    list: {openConversations: vi.fn(), openMeetingsList: vi.fn(), openMeetingsSidebar: vi.fn()},
  } as unknown as MainViewModel;

  const repositories = {
    conversation: conversationRepository,
    user: {} as unknown as UserRepository,
    message: {} as unknown as MessageRepository,
  } as unknown as ViewModelRepositories;

  return new ContentViewModel(
    mainViewModel,
    repositories,
    (text: string) => {
      return text;
    },
    createExecutingFireAndForgetInvokerForTest(),
  );
};

describe('ContentViewModel', () => {
  it.each([SidebarTabs.CONNECT, SidebarTabs.PREFERENCES, SidebarTabs.CELLS, SidebarTabs.MEETINGS])(
    'keeps the %s tab selected after a conversation is successfully shown underneath it',
    async tab => {
      const contentViewModel = buildContentViewModel();
      useSidebarStore.getState().setCurrentTab(tab);
      const conversation = buildConversation();

      await contentViewModel.showConversation(conversation);

      expect(useAppState.getState().contentState).toBe(ContentState.CONVERSATION);
      expect(useSidebarStore.getState().currentTab).toBe(tab);
    },
  );

  it('keeps a conversation-list tab selected after a conversation is successfully shown', async () => {
    const contentViewModel = buildContentViewModel();
    useSidebarStore.getState().setCurrentTab(SidebarTabs.ARCHIVES);
    const conversation = buildConversation();

    await contentViewModel.showConversation(conversation);

    expect(useAppState.getState().contentState).toBe(ContentState.CONVERSATION);
    expect(useSidebarStore.getState().currentTab).toBe(SidebarTabs.ARCHIVES);
  });

  describe('meeting conversations', () => {
    beforeEach(() => {
      useAppState.getState().setContentState(ContentState.MEETINGS);
      vi.spyOn(PrimaryModal, 'show').mockReturnValue(undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('opens the conversation of a meeting inside the meetings section', async () => {
      const conversation = buildMeetingConversation();
      const contentViewModel = buildContentViewModel(async () => {
        return conversation;
      });

      await contentViewModel.showMeetingConversation(conversation.qualifiedId);

      expect(useAppState.getState().contentState).toBe(ContentState.MEETING_CONVERSATION);
      expect(container.resolve(ConversationState).activeConversation()).toBe(conversation);
      expect(contentViewModel.mainViewModel.list.openMeetingsSidebar).toHaveBeenCalled();
      expect(contentViewModel.mainViewModel.list.openConversations).not.toHaveBeenCalled();
      expect(window.location.hash).toBe('#/meetings/conversation/conversation-id/example.com');
    });

    it('ignores a meeting that finishes loading after another navigation', async () => {
      const lateConversation = Promise.withResolvers<Conversation>();
      const contentViewModel = buildContentViewModel(() => {
        return lateConversation.promise;
      });
      const currentConversation = buildMeetingConversation();

      const lateNavigation = contentViewModel.showMeetingConversation({id: 'late', domain: 'example.com'});
      await contentViewModel.showMeetingConversation(currentConversation);
      lateConversation.resolve(buildMeetingConversation());
      await lateNavigation;

      expect(container.resolve(ConversationState).activeConversation()).toBe(currentConversation);
    });

    it('does not return to the meeting list when a meeting is not found after leaving', async () => {
      const lateConversation = Promise.withResolvers<Conversation>();
      const contentViewModel = buildContentViewModel(() => {
        return lateConversation.promise;
      });

      const lateNavigation = contentViewModel.showMeetingConversation({id: 'late', domain: 'example.com'});
      contentViewModel.switchContent(ContentState.PREFERENCES_ABOUT);
      lateConversation.reject(
        new ConversationError(
          ConversationError.TYPE.CONVERSATION_NOT_FOUND,
          ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
        ),
      );
      await lateNavigation;

      expect(contentViewModel.mainViewModel.list.openMeetingsList).not.toHaveBeenCalled();
      expect(PrimaryModal.show).not.toHaveBeenCalled();
    });

    it('keeps the meetings section when a meeting is opened as a regular conversation', async () => {
      const contentViewModel = buildContentViewModel();

      await contentViewModel.showConversation(buildMeetingConversation());

      expect(useAppState.getState().contentState).toBe(ContentState.MEETING_CONVERSATION);
      expect(contentViewModel.mainViewModel.list.openConversations).not.toHaveBeenCalled();
    });

    it.each([
      [
        'missing',
        async (): Promise<Conversation> => {
          throw new ConversationError(
            ConversationError.TYPE.CONVERSATION_NOT_FOUND,
            ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
          );
        },
      ],
      [
        'not a meeting',
        async (): Promise<Conversation> => {
          return buildConversation();
        },
      ],
    ])('returns to the meeting list when the conversation is %s', async (_reason, getConversationById) => {
      const contentViewModel = buildContentViewModel(getConversationById);

      await contentViewModel.showMeetingConversation({id: 'conversation-id', domain: 'example.com'});

      expect(contentViewModel.mainViewModel.list.openMeetingsList).toHaveBeenCalled();
      expect(PrimaryModal.show).toHaveBeenCalled();
      expect(useAppState.getState().contentState).not.toBe(ContentState.MEETING_CONVERSATION);
    });
  });

  describe('connectRequests subscription', () => {
    let fakeUserState: {connectRequests: ko.ObservableArray<unknown>};

    beforeEach(() => {
      fakeUserState = {connectRequests: ko.observableArray([])};
      container.registerInstance(UserState, fakeUserState as unknown as UserState);
    });

    afterEach(() => {
      container.clearInstances();
    });

    it.each([SidebarTabs.CONNECT, SidebarTabs.PREFERENCES, SidebarTabs.CELLS, SidebarTabs.MEETINGS])(
      'does not redirect away from the %s tab when connect requests empty out',
      tab => {
        const contentViewModel = buildContentViewModel();
        const showConversationSpy = vi.spyOn(contentViewModel, 'showConversation').mockResolvedValue(undefined);

        useAppState.getState().setContentState(ContentState.CONNECTION_REQUESTS);
        useSidebarStore.getState().setCurrentTab(tab);

        fakeUserState.connectRequests([{} as never]);
        fakeUserState.connectRequests([]);

        expect(showConversationSpy).not.toHaveBeenCalled();
      },
    );

    it('redirects to the most recent conversation when connect requests empty out on a conversation-list tab', () => {
      const contentViewModel = buildContentViewModel();
      const showConversationSpy = vi.spyOn(contentViewModel, 'showConversation').mockResolvedValue(undefined);

      useAppState.getState().setContentState(ContentState.CONNECTION_REQUESTS);
      useSidebarStore.getState().setCurrentTab(SidebarTabs.RECENT);

      fakeUserState.connectRequests([{} as never]);
      fakeUserState.connectRequests([]);

      expect(showConversationSpy).toHaveBeenCalled();
    });
  });
});
