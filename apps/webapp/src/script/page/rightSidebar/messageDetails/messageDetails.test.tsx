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

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {render, waitFor} from '@testing-library/react';
import {afterAll, beforeAll, describe, expect, it, type Mock, vi} from 'vitest';

import {QualifiedId} from '../../../apiClient/user/qualifiedId';

import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {User} from '../../../repositories/entity/user/user';
import {SearchRepository} from '../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {UserRepository} from '../../../repositories/user/userRepository';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';
import {createUuid} from '../../../util/uuid';

import {MessageDetails} from './messageDetails';

import {TestFactory} from '../../../../../test/helper/testFactory';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

const testFactory = new TestFactory();
let conversationRepository: ConversationRepository;
let searchRepository: SearchRepository;
const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

type GetDefaultParamsResult = {
  conversationRepository: ConversationRepository;
  onClose: Mock;
  searchRepository: SearchRepository;
  showReactions: boolean;
  teamRepository: TeamRepository;
  updateEntity: Mock;
};
const getDefaultParams = (showReactions: boolean = false): GetDefaultParamsResult => {
  return {
    conversationRepository,
    onClose: vi.fn(),
    searchRepository,
    showReactions,
    teamRepository: {
      conversationHasGuestLinkEnabled: async () => {
        return true;
      },
      isSelfConnectedTo: () => {
        return false;
      },
    } as unknown as TeamRepository,
    updateEntity: vi.fn(),
  };
};

describe('MessageDetails', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(async () => {
    conversationRepository = await testFactory.exposeConversationActors();
    searchRepository = await testFactory.exposeSearchActors();
  });

  it('renders no reactions view', async () => {
    const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.teamId = 'mock-team-id';

    const timestamp = new Date('2022-01-21T15:08:14.225Z').getTime();
    const userName = 'Jan Kowalski';

    const user = new User(createUuid(), '', translateForTest);
    user.name(userName);

    const message = new ContentMessage(createUuid(), translateForTest);
    message.timestamp(timestamp);
    message.user(user);

    const findUsersByIds = vi.fn((ids: QualifiedId[]) => {
      return ids.map(id => {
        return new User(id.id, 'test-domain.mock', translateForTest);
      });
    });

    const userRepository = {
      findUsersByIds,
    } as unknown as UserRepository;

    const defaultProps = getDefaultParams();
    const {getByText} = render(
      <MessageDetails
        {...defaultProps}
        selfUser={new User('', '', translateForTest)}
        togglePanel={() => {
          return undefined;
        }}
        activeConversation={conversation}
        messageEntity={message}
        userRepository={userRepository}
      />,
      {wrapper: rootProviderWrapper},
    );

    await waitFor(() => {
      getByText('messageDetailsNoReactions');
    });

    expect(getByText('messageDetailsNoReactions')).not.toBeNull();
  });
});
