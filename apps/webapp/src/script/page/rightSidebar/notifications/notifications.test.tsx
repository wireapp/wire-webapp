/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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
import '../../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {render, screen, fireEvent} from '@testing-library/react';
import {afterAll, beforeAll, describe, expect, it, type Mock, vi} from 'vitest';
import ko from 'knockout';

import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {NOTIFICATION_STATE} from '../../../repositories/conversation/notificationSetting';
import {Conversation} from '../../../repositories/entity/conversation';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../testSupport/rootContextTestSupport';
import {TestFactory} from '../../../../../test/helper/testFactory';

import {Notifications} from './notifications';

import {ViewModelRepositories} from '../../../viewModel/mainViewModel';
import {translateForTest} from '../../../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

const testFactory = new TestFactory();
const rootContextValue = createRootContextValueForTest({
  fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
  translate: translateForTest,
});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

type GetDefaultParamsResult = {
  onClose: Mock;
  onGoBack: Mock;
  repositories: ViewModelRepositories;
};
const getDefaultParams = (): GetDefaultParamsResult => {
  return {
    onClose: vi.fn(),
    onGoBack: vi.fn(),
    repositories: {} as ViewModelRepositories,
  };
};

describe('Notifications', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    await testFactory.exposeConversationActors();
  });

  it('has the correct input checked', () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    Object.defineProperty(conversation, 'notificationState', {
      value: ko.observable(NOTIFICATION_STATE.MENTIONS_AND_REPLIES),
    });
    const defaultProps = getDefaultParams();
    render(<Notifications {...defaultProps} activeConversation={conversation} />, {wrapper: rootProviderWrapper});
    expect(screen.getByLabelText('notificationSettingsMentionsAndReplies')).toBeDefined();
  });

  it('sets the correct new value on the ative conversation', () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const conversationRepository = {
      setNotificationState: vi.fn(),
    } as Partial<ConversationRepository>;
    const defaultProps = getDefaultParams();
    render(
      <Notifications
        {...defaultProps}
        activeConversation={conversation}
        repositories={{conversation: conversationRepository} as unknown as ViewModelRepositories}
      />,
      {wrapper: rootProviderWrapper},
    );
    const input = screen.getByTestId(`preferences-options-notifications-${NOTIFICATION_STATE.MENTIONS_AND_REPLIES}`);
    fireEvent.click(input);
    expect(conversationRepository.setNotificationState).toHaveBeenCalledWith(
      conversation,
      NOTIFICATION_STATE.MENTIONS_AND_REPLIES,
    );
  });
});
