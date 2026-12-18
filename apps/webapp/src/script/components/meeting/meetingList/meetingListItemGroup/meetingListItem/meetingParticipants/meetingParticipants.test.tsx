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

import '../../../../../../util/test/mock/wireEnvMock';
import '../../../../../../../../test/vitest/intersectionObserverTestSetup';
import '../../../../../../../../test/vitest/testIdAttributeTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../../../../../../test/vitest/teamStateTestSetup';

import 'core-js/full/reflect';

import '../../../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../../../test/vitest/reactCleanupTestSetup';

import {act, fireEvent, render, screen} from '@testing-library/react';
import type {QualifiedId} from '../../../../../../apiClient/user/qualifiedId';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS} from '../../../../../../apiClient/team/feature/featureList.types';
import {ThemeProvider} from '../../../../../../uiKit/identity/theme/theme';
import {container} from 'tsyringe';

import {User} from '../../../../../../repositories/entity/user/user';
import {Conversation} from '../../../../../../repositories/entity/conversation';
import {ConversationState} from '../../../../../../repositories/conversation/conversationState';
import {UserState} from '../../../../../../repositories/user/userState';
import {TeamState} from '../../../../../../repositories/team/teamState';
import {setStrings, translate} from '../../../../../../util/localizerUtil/translate';
import en from '../../../../../../../i18n/en-US.json';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../../../../../page/testSupport/rootContextTestSupport';
import {MeetingParticipants} from './meetingParticipants';
import {describe, expect, it} from 'vitest';

const qualifiedConversation: QualifiedId = {id: 'conversation-id', domain: 'example.com'};
const qualifiedCreator: QualifiedId = {id: 'creator-id', domain: 'example.com'};
const qualifiedSelf: QualifiedId = {id: 'self-id', domain: 'example.com'};
const specialCharacterName = `Eldon Bauch ±§!@#{}[]:"|;'\\<>?,./$%^&*()`;

describe('MeetingParticipants', () => {
  it('opens the complete invitee list from the meeting row and closes it with Escape', () => {
    container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.ENABLED}});
    setStrings({en});
    const userState = container.resolve(UserState);
    const conversationState = container.resolve(ConversationState);
    const previousUsers = userState.users();
    const previousSelf = userState.self();
    const previousConversations = conversationState.conversations();
    const organizer = new User(qualifiedCreator.id, qualifiedCreator.domain, translate);
    organizer.name('Organizer');
    organizer.email('guest@example.com');
    const selfUser = new User(qualifiedSelf.id, qualifiedSelf.domain, translate);
    selfUser.name('Self');
    const others = ['Ada', 'Bo', 'Cy'].map((name, index) => {
      const user = new User(`other-${index}`, qualifiedSelf.domain, translate);
      user.name(name);
      return user;
    });
    const conversation = new Conversation(
      qualifiedConversation.id,
      qualifiedConversation.domain,
      CONVERSATION_PROTOCOL.PROTEUS,
      translate,
    );
    conversation.participating_user_ets([organizer, ...others]);
    userState.self(selfUser);
    userState.users([organizer, ...others]);
    conversationState.conversations([conversation]);

    try {
      const rendered = render(
        <ThemeProvider>
          <MeetingParticipants
            qualifiedConversation={qualifiedConversation}
            qualifiedCreator={qualifiedCreator}
            invitedEmails={[' guest@example.com ', 'GUEST@example.com']}
          />
        </ThemeProvider>,
        {wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate}))},
      );

      const trigger = screen.getByTestId('meeting-invitees');
      expect(trigger).toHaveTextContent('+1');
      fireEvent.click(trigger);

      const list = screen.getByRole('region', {name: 'Invited participants (5)'});
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(list).toHaveTextContent('Organizer');
      expect(list).toHaveTextContent('Self');
      expect(list).toHaveTextContent('Ada');
      expect(list).toHaveTextContent('Bo');
      expect(list).toHaveTextContent('Cy');
      expect(list.querySelectorAll('li')).toHaveLength(6);
      expect(
        screen.getAllByRole('heading').map(heading => {
          return heading.textContent;
        }),
      ).toEqual(['Invited participants (5)', 'Invited by email (1)']);
      expect(list.querySelectorAll('ul')[0].querySelectorAll('li')).toHaveLength(5);
      expect(list.querySelectorAll('ul')[1].querySelectorAll('li')).toHaveLength(1);
      expect(screen.getByRole('list', {name: 'Invited by email (1)'})).toHaveTextContent('guest@example.com');
      expect(screen.getAllByText('guest@example.com')).toHaveLength(1);
      expect(screen.getAllByText('Organizer')).toHaveLength(2);

      fireEvent.keyDown(list, {key: 'Escape'});
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      rendered.unmount();
    } finally {
      act(() => {
        userState.users(previousUsers);
        userState.self(previousSelf);
        conversationState.conversations(previousConversations);
      });
    }
  });

  it('preserves special characters in the organizer tooltip', () => {
    setStrings({en});
    const userState = container.resolve(UserState);
    const conversationState = container.resolve(ConversationState);
    const previousUsers = userState.users();
    const previousSelf = userState.self();
    const previousConversations = conversationState.conversations();
    const organizer = new User(qualifiedCreator.id, qualifiedCreator.domain, translate);
    organizer.name(specialCharacterName);
    const selfUser = new User('self-id', 'example.com', translate);
    const conversation = new Conversation(
      qualifiedConversation.id,
      qualifiedConversation.domain,
      CONVERSATION_PROTOCOL.PROTEUS,
      translate,
    );
    conversation.participating_user_ets([organizer]);
    userState.self(selfUser);
    userState.users([organizer]);
    conversationState.conversations([conversation]);
    const appRoot = document.createElement('div');
    appRoot.id = 'wire-app';
    document.body.appendChild(appRoot);

    try {
      const rendered = render(
        <ThemeProvider>
          <MeetingParticipants qualifiedConversation={qualifiedConversation} qualifiedCreator={qualifiedCreator} />
        </ThemeProvider>,
        {wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate}))},
      );

      const avatar = screen.getByLabelText(`${specialCharacterName} (Organizer)`);
      expect(avatar).toBeInTheDocument();
      const tooltipWrapper = avatar.closest('[data-testid="tooltip-wrapper"]');
      expect(tooltipWrapper).toBeInTheDocument();
      fireEvent.mouseEnter(requireValueForTest(tooltipWrapper));
      expect(document.querySelector('[data-testid="tooltip-content"]')).toHaveTextContent(
        `${specialCharacterName} (Organizer)`,
      );
      expect(screen.queryByText(/&quot;|&#x27;|&lt;|&gt;|&amp;/)).not.toBeInTheDocument();
      rendered.unmount();
    } finally {
      act(() => {
        userState.users(previousUsers);
        userState.self(previousSelf);
        conversationState.conversations(previousConversations);
      });
      appRoot.remove();
    }
  });

  it('shows the self-organizer avatar with the name only in the tooltip', () => {
    setStrings({en});
    const userState = container.resolve(UserState);
    const conversationState = container.resolve(ConversationState);
    const previousUsers = userState.users();
    const previousSelf = userState.self();
    const previousConversations = conversationState.conversations();
    const selfUser = new User(qualifiedSelf.id, qualifiedSelf.domain, translate);
    selfUser.name('Self Organizer');
    const conversation = new Conversation(
      qualifiedConversation.id,
      qualifiedConversation.domain,
      CONVERSATION_PROTOCOL.PROTEUS,
      translate,
    );
    conversation.participating_user_ets([]);
    userState.self(selfUser);
    userState.users([selfUser]);
    conversationState.conversations([conversation]);
    const appRoot = document.createElement('div');
    appRoot.id = 'wire-app';
    document.body.appendChild(appRoot);

    try {
      const rendered = render(
        <ThemeProvider>
          <MeetingParticipants qualifiedConversation={qualifiedConversation} qualifiedCreator={qualifiedSelf} />
        </ThemeProvider>,
        {wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate}))},
      );

      const avatar = screen.getByLabelText('Self Organizer (Organizer)');
      expect(avatar).toBeInTheDocument();
      expect(screen.queryByText('Self Organizer')).not.toBeInTheDocument();
      const tooltipWrapper = avatar.closest('[data-testid="tooltip-wrapper"]');
      expect(tooltipWrapper).toBeInTheDocument();
      fireEvent.mouseEnter(requireValueForTest(tooltipWrapper));
      expect(screen.getByText('Self Organizer (Organizer)')).toBeInTheDocument();
      rendered.unmount();
    } finally {
      act(() => {
        userState.users(previousUsers);
        userState.self(previousSelf);
        conversationState.conversations(previousConversations);
      });
      appRoot.remove();
    }
  });
});
