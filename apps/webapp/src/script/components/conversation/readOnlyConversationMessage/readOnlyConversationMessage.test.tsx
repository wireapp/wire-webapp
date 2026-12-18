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
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {render} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {noop} from 'noop-esm';
import {ConnectionStatus} from '../../../apiClient/connection/connectionStatus';
import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {ConnectionEntity} from '../../../repositories/connection/connectionEntity';
import {CONVERSATION_READONLY_STATE} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {User} from '../../../repositories/entity/user/user';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {ReadOnlyConversationMessage} from './readOnlyConversationMessage';
import {translateForTest} from '../../../util/test/translateForTest';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const generateConversation = (
  readOnlyState: CONVERSATION_READONLY_STATE | null = null,
  is1To1WithBlockedUser = false,
  userName = 'John Doe',
): Conversation => {
  const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
  conversation.readOnlyState(readOnlyState);

  const connection = new ConnectionEntity();

  if (is1To1WithBlockedUser) {
    connection.status(ConnectionStatus.BLOCKED);
  }

  const user = new User('user-id', 'user-domain', translateForTest);
  user.name(userName);
  conversation.participating_user_ets([user]);
  conversation.participating_user_ids([user.qualifiedId]);

  user.connection(connection);
  connection.userId = user.qualifiedId;

  return conversation;
};

describe('ReadOnlyConversationMessage', () => {
  it('renders mls is not supported by the other user', () => {
    const conversation = generateConversation(
      CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS,
      false,
    );

    const {getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <ReadOnlyConversationMessage conversation={conversation} reloadApp={noop} />,
        })}
      </ThemeProvider>,
    );

    expect(getByText('otherUserNotSupportMLSMsg')).toBeDefined();
  });

  it('renders mls is not supported by the self user', () => {
    const conversation = generateConversation(
      CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_SELF_UNSUPPORTED_MLS,
      false,
    );

    const reloadAppMock = vi.fn();

    const {getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <ReadOnlyConversationMessage reloadApp={reloadAppMock} conversation={conversation} />,
        })}
      </ThemeProvider>,
    );

    const reloadButton = getByText('downloadLatestMLS');

    expect(getByText('selfNotSupportMLSMsgPart1')).toBeDefined();
    expect(reloadButton).toBeDefined();
    expect(getByText('selfNotSupportMLSMsgPart2')).toBeDefined();

    reloadButton.click();

    expect(reloadAppMock).toHaveBeenCalled();
  });

  it('renders a conversation with a blocked user', () => {
    const conversation = generateConversation(null, true);

    const {getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <ReadOnlyConversationMessage reloadApp={noop} conversation={conversation} />,
        })}
      </ThemeProvider>,
    );

    expect(getByText('conversationWithBlockedUser')).toBeDefined();
  });

  it("renders a conversation with a user that don't have any key pakages available", () => {
    const conversation = generateConversation(CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_NO_KEY_PACKAGES, false);

    const {getByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: <ReadOnlyConversationMessage reloadApp={noop} conversation={conversation} />,
        })}
      </ThemeProvider>,
    );

    expect(getByText('otherUserNoAvailableKeyPackages')).toBeDefined();
  });
});
