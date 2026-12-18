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

import '../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import type {Conversation} from '../../../repositories/entity/conversation';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {MeetingConversationsSearchableList} from './meetingConversationsSearchableList';
import {translateForTest} from '../../../util/test/translateForTest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    translate: translateForTest,
  }),
);

const createConversation = (id: string, name: string, channel = false): Conversation => {
  return {
    display_name: () => {
      return name;
    },
    id,
    isChannel: () => {
      return channel;
    },
    participating_user_ets: () => {
      return [];
    },
    qualifiedId: {domain: 'example.com', id},
  } as unknown as Conversation;
};

describe('MeetingConversationsSearchableList', () => {
  it('renders groups and channels with their selection state', () => {
    const conversations = [
      createConversation('group', 'Project group'),
      createConversation('channel', 'Project channel', true),
    ];
    const onSelectConversation = vi.fn();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <MeetingConversationsSearchableList
              id="participants"
              conversations={conversations}
              selectedConversationIds={new Set(['example.com-group'])}
              onSelectConversation={onSelectConversation}
              isOpen
              onOpenChange={vi.fn()}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(screen.getByText('Project group')).toBeInTheDocument();
    expect(screen.getByText('Project channel')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'meetings.scheduleModal.groupsAndChannelsWithCount'})).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Project group'})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Project channel'})).not.toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', {name: 'Project channel'}));
    expect(onSelectConversation).toHaveBeenCalledWith(conversations[1]);
  });

  it('collapses and expands the list without changing the selection handler', () => {
    const onOpenChange = vi.fn();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <MeetingConversationsSearchableList
              id="participants"
              conversations={[createConversation('group', 'Project group')]}
              selectedConversationIds={new Set()}
              onSelectConversation={vi.fn()}
              isOpen
              onOpenChange={onOpenChange}
            />
          ),
        })}
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('renders nothing when there are no matching conversations', () => {
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <MeetingConversationsSearchableList
              id="participants"
              conversations={[]}
              selectedConversationIds={new Set()}
              onSelectConversation={vi.fn()}
              isOpen
              onOpenChange={vi.fn()}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('Project group')).not.toBeInTheDocument();
  });
});
