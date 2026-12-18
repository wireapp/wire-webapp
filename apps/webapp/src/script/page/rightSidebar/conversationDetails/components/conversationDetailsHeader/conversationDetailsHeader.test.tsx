/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import '../../../../../util/test/mock/wireEnvMock';
import '../../../../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../../test/vitest/reactCleanupTestSetup';

import {render, fireEvent} from '@testing-library/react';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../../apiClient/team/feature/featureList.types';

import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {ServiceEntity} from '../../../../../repositories/integration/serviceEntity';
import {createUuid} from '../../../../../util/uuid';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';

import {ConversationDetailsHeader} from './conversationDetailsHeader';
import {translateForTest} from '../../../../../util/test/translateForTest';

const participant = new User('id', '', translateForTest);
const service = new ServiceEntity({id: 'id'});
const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
conversation.name('Group Chat');
conversation.type(CONVERSATION_TYPE.REGULAR);

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

type GetDefaultPropsResult = {
  isActiveGroupParticipant: boolean;
  canRenameGroup: boolean;
  updateConversationName: Mock;
  userParticipants: User[];
  serviceParticipants: ServiceEntity[];
  allUsersCount: number;
  isTeam: boolean;
  conversation: Conversation;
};
const getDefaultProps = (): GetDefaultPropsResult => {
  return {
    isActiveGroupParticipant: true,
    canRenameGroup: true,
    updateConversationName: vi.fn(),
    userParticipants: new Array(participant),
    serviceParticipants: new Array(service),
    allUsersCount: 0,
    isTeam: false,
    conversation,
  };
};

describe('ConversationDetailsHeader', () => {
  it('renders the display name when not editing', () => {
    const props = getDefaultProps();
    const {getByText} = render(<ConversationDetailsHeader {...props} />, {wrapper: rootProviderWrapper});

    const nameElement = getByText(props.conversation.display_name());
    expect(nameElement).not.toBe(null);
  });

  it('allows editing the group name', () => {
    const props = getDefaultProps();
    const {getByText, getByTestId} = render(<ConversationDetailsHeader {...props} />, {wrapper: rootProviderWrapper});

    const nameElement = getByText(props.conversation.display_name());
    fireEvent.click(nameElement);

    const textareaElement = getByTestId('enter-name') as HTMLInputElement;
    expect(textareaElement).not.toBe(null);
  });

  it('calls updateConversationName when pressing Enter to save the renamed conversation', () => {
    const props = getDefaultProps();
    const {getByText, getByTestId} = render(<ConversationDetailsHeader {...props} />, {wrapper: rootProviderWrapper});

    const nameElement = getByText(props.conversation.display_name());
    fireEvent.click(nameElement);

    const newGroupName = 'Group Name Update';
    const textareaElement = getByTestId('enter-name') as HTMLInputElement;
    fireEvent.change(textareaElement, {target: {value: newGroupName}});
    fireEvent.keyDown(textareaElement, {key: 'Enter', code: 'Enter'});

    expect(props.updateConversationName).toHaveBeenCalledTimes(1);
    expect(props.updateConversationName).toHaveBeenCalledWith(newGroupName);
  });
});
