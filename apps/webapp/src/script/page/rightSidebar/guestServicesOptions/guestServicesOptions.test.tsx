/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {act, render, waitFor} from '@testing-library/react';
import {afterAll, beforeAll, describe, expect, it, type Mock, vi} from 'vitest';
import ko from 'knockout';

import {ACCESS_STATE} from '../../../repositories/conversation/accessState';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {TeamState} from '../../../repositories/team/teamState';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../testSupport/rootContextTestSupport';

import {GuestServicesOptions} from './guestServicesOptions';

import {TestFactory} from '../../../../../test/helper/testFactory';
import {translateForTest} from '../../../util/test/translateForTest';
import {CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

const testFactory = new TestFactory();
let conversationRepository: ConversationRepository;
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const rootContextValue = createRootContextValueForTest({
  fireAndForgetInvoker,
  translate: translateForTest,
});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

type GetDefaultParamsResult = {
  conversationRepository: ConversationRepository;
  isGuest: boolean;
  onBack: Mock;
  onClose: Mock;
  teamRepository: TeamRepository;
  teamState: TeamState;
};
const getDefaultParams = (isGuest: boolean = true): GetDefaultParamsResult => {
  return {
    conversationRepository,
    isGuest,
    onBack: vi.fn(),
    onClose: vi.fn(),
    teamRepository: {
      conversationHasGuestLinkEnabled: async (_: string) => {
        return true;
      },
    } as TeamRepository,
    teamState: {
      ...new TeamState(),
      isGuestLinkEnabled: ko.pureComputed(() => {
        return true;
      }),
      isInTeam: () => {
        return true;
      },
    } as unknown as TeamState,
  };
};

describe('GuestServicesOptions', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    conversationRepository = await testFactory.exposeConversationActors();
  });

  it('shows Shared Drive guest restrictions for a Cells conversation', async () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.accessState(ACCESS_STATE.TEAM.GUEST_ROOM);
    conversation.accessCode('accessCode');
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);

    const newConv = {
      ...conversation,
      inTeam: ko.pureComputed(() => {
        return true;
      }),
      isGuestRoom: ko.pureComputed(() => {
        return true;
      }),
    } as Conversation;

    const defaultProps = getDefaultParams();
    const {getByText} = render(<GuestServicesOptions {...defaultProps} activeConversation={newConv} />, {
      wrapper: rootProviderWrapper,
    });

    await waitFor(() => {
      getByText('guestOptionsCopyLink');
    });

    expect(getByText('guestRoomToggleInfoHead')).not.toBeNull();
    expect(getByText('guestRoomToggleCellsInfo')).toBeInTheDocument();
  });

  it('does not show Shared Drive guest restrictions for a non-Cells conversation', async () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const defaultProps = getDefaultParams();
    const {queryByText} = render(<GuestServicesOptions {...defaultProps} activeConversation={conversation} />, {
      wrapper: rootProviderWrapper,
    });

    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });

    expect(queryByText('guestRoomToggleCellsInfo')).not.toBeInTheDocument();
  });

  it('renders services options', () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const defaultProps = getDefaultParams(false);
    const {getByText} = render(<GuestServicesOptions {...defaultProps} activeConversation={conversation} />, {
      wrapper: rootProviderWrapper,
    });

    expect(getByText('appsRoomToggleInfo')).not.toBeNull();
  });
});
