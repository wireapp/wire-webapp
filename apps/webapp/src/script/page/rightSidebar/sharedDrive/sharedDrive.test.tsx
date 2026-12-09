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

import {render} from '@testing-library/react';

import {describe, expect, it, vi} from 'vitest';

import {SharedDrive} from './sharedDrive';

import {CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {UserType} from '../../../apiClient/user/user';
import {driveOffboardingFeatureToggleName} from '../../../featureToggles/startupFeatureToggleNames';

import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../testSupport/rootContextTestSupport';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);
const offboardingRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    isFeatureToggleEnabled: name => {
      return name === driveOffboardingFeatureToggleName;
    },
    translate: translateForTest,
  }),
);

const createUser = ({id, name, teamId}: {id: string; name: string; teamId: string}): User => {
  const user = new User(id, '', translateForTest);
  user.name(name);
  user.teamId = teamId;
  return user;
};

describe('SharedDrive', () => {
  it('explains access levels and shows each participant role', () => {
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.teamId = 'conversation-team';

    const selfUser = createUser({id: 'self-user', name: 'Self user', teamId: 'conversation-team'});
    const editor = createUser({id: 'editor', name: 'Editor user', teamId: 'conversation-team'});
    const viewer = createUser({id: 'viewer', name: 'Viewer user', teamId: 'other-team'});
    conversation.selfUser(selfUser);
    conversation.participating_user_ets([editor, viewer]);

    const {getAllByText, getByTestId, getByText} = render(
      <SharedDrive activeConversation={conversation} onBack={vi.fn()} onClose={vi.fn()} />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByText('cells.sharedDriveAccess.title')).toBeInTheDocument();
    expect(getByText('cells.sharedDriveAccess.description')).toBeInTheDocument();
    expect(getByText('cells.sharedDriveAccess.externalDescription')).toBeInTheDocument();
    expect(getAllByText('cells.sharedDriveAccess.role.editor')).toHaveLength(2);
    expect(getAllByText('cells.sharedDriveAccess.role.viewer')).toHaveLength(1);
    expect(getByTestId('shared-drive-viewer-icon')).toBeInTheDocument();
    expect(getByText('Editor user')).toBeInTheDocument();
    expect(getByText('Viewer user')).toBeInTheDocument();
  });

  it('keeps actual participant roles when the offboarding flag is enabled', () => {
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    conversation.teamId = 'conversation-team';
    conversation.selfUser(createUser({id: 'self-user', name: 'Self user', teamId: 'conversation-team'}));

    const view = render(<SharedDrive activeConversation={conversation} onBack={vi.fn()} onClose={vi.fn()} />, {
      wrapper: offboardingRootProviderWrapper,
    });

    expect(view.getByText('Self user')).toBeInTheDocument();
    expect(view.getByText('cells.sharedDriveAccess.role.editor')).toBeInTheDocument();
    expect(view.queryByText('cells.sharedDriveAccess.role.viewer')).not.toBeInTheDocument();
  });

  it('keeps the existing participant role when offboarding is off', () => {
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    conversation.teamId = 'conversation-team';
    conversation.selfUser(createUser({id: 'self-user', name: 'Self user', teamId: 'conversation-team'}));

    const view = render(<SharedDrive activeConversation={conversation} onBack={vi.fn()} onClose={vi.fn()} />, {
      wrapper: rootProviderWrapper,
    });

    expect(view.getByText('cells.sharedDriveAccess.role.editor')).toBeInTheDocument();
  });

  it('shows another team’s editors as editors when the signed-in user is a viewer', () => {
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    conversation.teamId = 'team-b';
    conversation.selfUser(createUser({id: 'self-user', name: 'Self user', teamId: 'team-a'}));
    conversation.participating_user_ets([createUser({id: 'editor', name: 'Team B editor', teamId: 'team-b'})]);

    const view = render(<SharedDrive activeConversation={conversation} onBack={vi.fn()} onClose={vi.fn()} />, {
      wrapper: offboardingRootProviderWrapper,
    });

    expect(view.getByText('cells.sharedDriveAccess.role.editor')).toBeInTheDocument();
    expect(view.getByText('cells.sharedDriveAccess.role.viewer')).toBeInTheDocument();
  });

  it('exposes the full participant handle when it is truncated', () => {
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const participant = createUser({id: 'participant', name: 'Participant', teamId: 'conversation-team'});
    participant.username('long-participant-handle');
    conversation.participating_user_ets([participant]);

    const {getByText} = render(<SharedDrive activeConversation={conversation} onBack={vi.fn()} onClose={vi.fn()} />, {
      wrapper: rootProviderWrapper,
    });

    expect(getByText('@long-participant-handle')).toHaveAttribute('title', '@long-participant-handle');
  });

  it('does not show access roles for apps and services', () => {
    const conversation = new Conversation('conversation-id', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.teamId = 'conversation-team';

    const app = createUser({id: 'app', name: 'App', teamId: 'conversation-team'});
    app.type = UserType.APP;
    const service = createUser({id: 'service', name: 'Service', teamId: 'conversation-team'});
    service.isService = true;
    service.type = UserType.BOT;
    conversation.participating_user_ets([app, service]);

    const {queryByText} = render(<SharedDrive activeConversation={conversation} onBack={vi.fn()} onClose={vi.fn()} />, {
      wrapper: rootProviderWrapper,
    });

    expect(queryByText('App')).not.toBeInTheDocument();
    expect(queryByText('Service')).not.toBeInTheDocument();
  });
});
