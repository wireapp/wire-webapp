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

import 'core-js/full/reflect';

import '../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../../test/vitest/reactCleanupTestSetup';

import {render} from '@testing-library/react';
import {noop} from 'noop-esm';

import * as Icon from '../../../../../components/icon';
import {createLabel, LabelType} from '../../../../../repositories/conversation/conversationLabelRepository';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {translateForTest} from '../../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import {TestFactory} from '../../../../../../../test/helper/testFactory';

import {ConversationFolderTab} from './conversationFolderTab';

import {SidebarTabs} from '../useSidebarStore';
import {CONVERSATION_PROTOCOL} from '../../../../../apiClient/team/feature/featureList.types';
import type {JSX} from '@emotion/react/jsx-runtime';
import type {ConversationRepository} from '../../../../../repositories/conversation/conversationRepository';
import {describe, expect, it} from 'vitest';

type GetPropsResult = Promise<{
  props: {
    title: string;
    label: string;
    type: SidebarTabs;
    conversationTabIndex: number;
    onChangeTab: (..._args: unknown[]) => void;
    Icon: JSX.Element;
    conversationRepository: ConversationRepository;
    unreadConversations: Conversation[];
    dataUieName: string;
  };
  conversationRepository: ConversationRepository;
}>;
async function getProps(testFactory: TestFactory, conversations: Conversation[] = []): GetPropsResult {
  testFactory.getApiClientForTest().transport.http.client.defaults.adapter = async config => {
    return {
      config,
      data: {},
      headers: {},
      status: 200,
      statusText: 'OK',
    };
  };

  const conversationRepository = await testFactory.exposeConversationActors();

  conversationRepository['conversationState'].conversations(conversations);

  return {
    props: {
      title: 'title',
      label: 'label',
      type: SidebarTabs.FOLDER,
      conversationTabIndex: 0,
      onChangeTab: noop,
      Icon: <Icon.FoldersOutline />,
      conversationRepository,
      unreadConversations: [] as Conversation[],
      dataUieName: 'dataUieName',
    },
    conversationRepository,
  };
}

describe('ConversationFolderTab', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );
  it('should render empty folders list', async () => {
    using testFactory = new TestFactory();

    const {props} = await getProps(testFactory);
    const {getByText} = render(<ConversationFolderTab {...props} />, {wrapper: rootProviderWrapper});

    expect(getByText('conversationFoldersEmptyText')).toBeDefined();
  });

  it('should list custom folders only', async () => {
    using testFactory = new TestFactory();

    const favoriteConversation = new Conversation('id', 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    favoriteConversation.name('favoriteConversation');

    const customFolderConversation = new Conversation(
      'id2',
      'domain2',
      CONVERSATION_PROTOCOL.PROTEUS,
      translateForTest,
    );
    customFolderConversation.name('customFolderConversation');

    const {props, conversationRepository} = await getProps(testFactory, [
      favoriteConversation,
      customFolderConversation,
    ]);
    conversationRepository['conversationLabelRepository'].addConversationToFavorites(favoriteConversation);

    const customFolderName = 'customFolder';
    const customFolder = createLabel(
      customFolderName,
      [customFolderConversation],
      'custom-folder-id-1',
      LabelType.Custom,
    );

    const customFolderName2 = 'customFolder2';
    const customFolder2 = createLabel(
      customFolderName2,
      [customFolderConversation],
      'custom-folder-id-2',
      LabelType.Custom,
    );

    const customFavoriteFolderName = 'customFavoriteFolder';
    const customFavoriteFolder = createLabel(
      customFavoriteFolderName,
      [favoriteConversation],
      'favorite-folder-id',
      LabelType.Favorite,
    );

    conversationRepository['conversationLabelRepository'].labels([customFolder, customFolder2, customFavoriteFolder]);

    conversationRepository['conversationLabelRepository'].addConversationToLabel(
      customFolder,
      customFolderConversation,
    );
    const {queryByText} = render(<ConversationFolderTab {...props} />, {wrapper: rootProviderWrapper});

    expect(queryByText(customFolderName)).not.toBeNull();
    expect(queryByText(customFolderName2)).not.toBeNull();
    expect(queryByText(customFavoriteFolderName)).toBeNull();
  });
});
