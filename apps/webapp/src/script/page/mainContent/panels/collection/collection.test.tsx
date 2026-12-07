/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {fireEvent, render, waitFor, act} from '@testing-library/react';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';

import {AssetRepository} from '../../../../repositories/assets/assetRepository';
import {MessageRepository} from '../../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {FileAsset} from '../../../../repositories/entity/message/fileAsset';
import {LinkPreview} from '../../../../repositories/entity/message/linkPreview';
import {MediumImage} from '../../../../repositories/entity/message/mediumImage';
import {Text} from '../../../../repositories/entity/message/text';
import {User} from '../../../../repositories/entity/user/user';
import {withThemeAndRootContext} from '../../../../auth/util/test/testUtil';
import {MessageCategory} from '../../../../message/messageCategory';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../../commons/util/testUtils';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';

import {Collection} from './collection';
import {FullSearch} from './fullSearch';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {CONVERSATION_CELLS_STATE} from '../../../../apiClient/conversation/conversation';
import {Config} from '../../../../config';
import {driveOffboardingFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';

jest.mock('./collectionDetails', () => {
  return {
    CollectionDetails: () => {
      return <div>CollectionDetails</div>;
    },
    __esModule: true,
  };
});
jest.mock('./collectionItem', () => {
  return {
    CollectionItem: () => {
      return <div>CollectionItem</div>;
    },
    __esModule: true,
  };
});

const createImageMessage = (timestamp: number = Date.now()): ContentMessage => {
  const message = new ContentMessage(createUuid(), translateForTest);
  message.timestamp(timestamp);
  const image = new MediumImage(createUuid());
  message.assets.push(image);
  message.category = MessageCategory.IMAGE;
  return message;
};

const createFileMessage = (): ContentMessage => {
  const message = new ContentMessage(createUuid(), translateForTest);
  const file = new FileAsset(createUuid());
  message.assets.push(file);
  message.category = MessageCategory.FILE;
  return message;
};

const createLinkMessage = (): ContentMessage => {
  const message = new ContentMessage(createUuid(), translateForTest);
  const link = new Text(createUuid(), 'term');
  link.previews.push(new LinkPreview({}));
  message.assets.push(link);
  message.category = MessageCategory.LINK_PREVIEW;
  return message;
};

function createTextMessage(text: string): ContentMessage {
  const message = new ContentMessage(createUuid(), translateForTest);
  message.assets.push(new Text(createUuid(), text));
  message.category = MessageCategory.TEXT;
  return message;
}

const createAudioMessage = (): ContentMessage => {
  const message = new ContentMessage(createUuid(), translateForTest);
  const audio = new FileAsset(createUuid());
  audio.isAudio = () => {
    return true;
  };
  message.assets.push(audio);
  message.category = MessageCategory.FILE;
  return message;
};

describe('Collection', () => {
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      fireAndForgetInvoker,
      translate: translateForTest,
    }),
  );
  const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  const messages = [createImageMessage(), createLinkMessage(), createAudioMessage(), createFileMessage()];
  const mockConversationRepository = {
    getEventsForCategory: jest.fn().mockResolvedValue(messages),
    searchInConversation: jest.fn().mockResolvedValue({messageEntities: [createLinkMessage()], query: 'term'}),
  };
  const mockAssetRepository = container.resolve(AssetRepository);
  const mockMessageRepository = {} as MessageRepository;
  const mockSelfUser = new User(createUuid(), '', translateForTest);

  beforeEach(() => {
    jest.clearAllMocks();
    conversation.cellsState(CONVERSATION_CELLS_STATE.DISABLED);
    mockConversationRepository.getEventsForCategory.mockResolvedValue(messages);
    mockConversationRepository.searchInConversation.mockResolvedValue({
      messageEntities: [createLinkMessage()],
      query: 'term',
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([false, true])('shows an existing Shared Drive with offboarding flag %s', async isEnabled => {
    const config = Config.getConfig();
    jest.spyOn(Config, 'getConfig').mockReturnValue({...config, FEATURE: {...config.FEATURE, ENABLE_CELLS: true}});
    conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker,
        translate: translateForTest,
        isFeatureToggleEnabled: name => {
          return name === driveOffboardingFeatureToggleName && isEnabled;
        },
      }),
    );

    const view = render(
      withThemeAndRootContext(
        <Collection
          assetRepository={mockAssetRepository}
          conversation={conversation}
          conversationRepository={mockConversationRepository as any}
          messageRepository={mockMessageRepository}
          selfUser={mockSelfUser}
        />,
        wrapper,
      ),
    );

    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
    await waitFor(() => {
      expect(view.getAllByText('CollectionItem')).toHaveLength(messages.length);
    });
    expect(view.getByTestId('shared-drive-id')).toBeInTheDocument();
  });

  it('omits Shared Drive when conversation Cells is disabled', async () => {
    const config = Config.getConfig();
    jest.spyOn(Config, 'getConfig').mockReturnValue({...config, FEATURE: {...config.FEATURE, ENABLE_CELLS: true}});
    const view = render(
      withThemeAndRootContext(
        <Collection
          assetRepository={mockAssetRepository}
          conversation={conversation}
          conversationRepository={mockConversationRepository as any}
          messageRepository={mockMessageRepository}
          selfUser={mockSelfUser}
        />,
        rootProviderWrapper,
      ),
    );

    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
    await waitFor(() => {
      expect(view.getAllByText('CollectionItem')).toHaveLength(messages.length);
    });
    expect(view.queryByTestId('shared-drive-id')).not.toBeInTheDocument();
  });

  it('displays all image assets', async () => {
    const {getAllByText, getByText, queryByText} = render(
      withThemeAndRootContext(
        <Collection
          assetRepository={mockAssetRepository}
          conversation={conversation}
          conversationRepository={mockConversationRepository as any}
          messageRepository={mockMessageRepository}
          selfUser={mockSelfUser}
        />,
        rootProviderWrapper,
      ),
    );

    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
    await waitFor(() => {
      return getAllByText('CollectionItem');
    });
    expect(getAllByText('CollectionItem')).toHaveLength(messages.length);
    expect(getByText('collectionSectionAudio')).toBeDefined();
    expect(getByText('collectionSectionImages')).toBeDefined();
    expect(getByText('collectionSectionLinks')).toBeDefined();
    expect(getByText('collectionSectionFiles')).toBeDefined();
    expect(queryByText('collectionDetails')).toBeNull();
  });

  it('displays collection details when a section is selected', async () => {
    const IMAGE_COLLECTION_LENGTH = 13;
    const imageMessages = new Array(IMAGE_COLLECTION_LENGTH).fill(null).map(createImageMessage);
    mockConversationRepository.getEventsForCategory.mockResolvedValueOnce(imageMessages);

    const {getAllByText, getByText} = render(
      withThemeAndRootContext(
        <Collection
          assetRepository={mockAssetRepository}
          messageRepository={mockMessageRepository}
          conversation={conversation}
          conversationRepository={mockConversationRepository as any}
          selfUser={mockSelfUser}
        />,
        rootProviderWrapper,
      ),
    );

    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
    await waitFor(() => {
      return getAllByText('CollectionItem');
    });
    act(() => {
      getAllByText('collectionShowAll')[0].click();
    });
    expect(getByText('CollectionDetails')).toBeDefined();
  });

  it('should display search results when term is typed', async () => {
    jest.useFakeTimers();
    const {getAllByText, queryByText, getByTestId} = render(
      withThemeAndRootContext(
        <Collection
          assetRepository={mockAssetRepository}
          messageRepository={mockMessageRepository}
          conversation={conversation}
          conversationRepository={mockConversationRepository as any}
          selfUser={mockSelfUser}
        />,
        rootProviderWrapper,
      ),
    );

    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
    await waitFor(() => {
      return getAllByText('CollectionItem');
    });
    await act(async () => {
      const input = getByTestId('full-search-header-input');
      fireEvent.change(input, {target: {value: 'term'}});
      jest.advanceTimersByTime(499);
    });
    expect(mockConversationRepository.searchInConversation).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
    expect(mockConversationRepository.searchInConversation).toHaveBeenCalledWith(
      conversation,
      'term',
      expect.any(AbortSignal),
    );

    expect(queryByText('CollectionTime')).toBeNull();
  });

  it('hides collection content immediately when the parent search term changes', async () => {
    jest.useFakeTimers();

    const {getAllByText, getByTestId, queryByText} = render(
      withThemeAndRootContext(
        <Collection
          assetRepository={mockAssetRepository}
          messageRepository={mockMessageRepository}
          conversation={conversation}
          conversationRepository={mockConversationRepository as any}
          selfUser={mockSelfUser}
        />,
        rootProviderWrapper,
      ),
    );

    await waitFor(() => {
      return getAllByText('CollectionItem');
    });
    const input = getByTestId('full-search-header-input');

    await act(async () => {
      fireEvent.change(input, {target: {value: 'term'}});
    });

    expect(queryByText('collectionSectionImages')).toBeNull();
    expect(mockConversationRepository.searchInConversation).not.toHaveBeenCalled();
  });
});

describe('FullSearch', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      translate: translateForTest,
    }),
  );

  afterEach(() => {
    jest.useRealTimers();
  });

  it('calls change immediately with the normalized query and debounces the search provider', async () => {
    jest.useFakeTimers();
    const change = jest.fn();
    const searchProvider = jest.fn().mockResolvedValue({
      messageEntities: [createTextMessage('term result')],
      query: 'term',
    });

    const {getByTestId} = render(
      withThemeAndRootContext(<FullSearch change={change} searchProvider={searchProvider} />, rootProviderWrapper),
    );

    await act(async () => {
      fireEvent.change(getByTestId('full-search-header-input'), {target: {value: ' term '}});
      jest.advanceTimersByTime(499);
    });

    expect(change).toHaveBeenCalledWith('term');
    expect(searchProvider).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    await waitFor(() => {
      return expect(searchProvider).toHaveBeenCalledWith('term', expect.any(AbortSignal));
    });
  });

  it('clears no-results state immediately when the input is cleared', async () => {
    jest.useFakeTimers();
    const searchProvider = jest.fn().mockResolvedValue({messageEntities: [], query: 'term'});

    const {getByTestId, getByText, queryByText} = render(
      withThemeAndRootContext(<FullSearch searchProvider={searchProvider} />, rootProviderWrapper),
    );

    await act(async () => {
      fireEvent.change(getByTestId('full-search-header-input'), {target: {value: 'term'}});
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      return getByText('fullsearchNoResults');
    });

    await act(async () => {
      fireEvent.change(getByTestId('full-search-header-input'), {target: {value: ''}});
    });

    expect(queryByText('fullsearchNoResults')).toBeNull();
  });

  it('ignores slow stale search results so the latest query wins', async () => {
    jest.useFakeTimers();
    let resolveFirstSearch: (value: {messageEntities: ContentMessage[]; query: string}) => void = noop;
    let resolveSecondSearch: (value: {messageEntities: ContentMessage[]; query: string}) => void = noop;
    const searchProvider = jest.fn((query: string) => {
      if (query === 'term') {
        return new Promise<{messageEntities: ContentMessage[]; query: string}>(resolve => {
          resolveFirstSearch = resolve;
        });
      }

      return new Promise<{messageEntities: ContentMessage[]; query: string}>(resolve => {
        resolveSecondSearch = resolve;
      });
    });

    const {container: renderedContainer, getByTestId} = render(
      withThemeAndRootContext(<FullSearch searchProvider={searchProvider} />, rootProviderWrapper),
    );
    const input = getByTestId('full-search-header-input');

    try {
      await act(async () => {
        fireEvent.change(input, {target: {value: 'term'}});
        jest.advanceTimersByTime(500);
      });
      await waitFor(() => {
        return expect(searchProvider).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        fireEvent.change(input, {target: {value: 'terms'}});
        jest.advanceTimersByTime(500);
      });
      await waitFor(() => {
        return expect(searchProvider).toHaveBeenCalledTimes(2);
      });
      expect(searchProvider).toHaveBeenLastCalledWith('terms', expect.any(AbortSignal));

      await act(async () => {
        resolveSecondSearch({messageEntities: [createTextMessage('latest terms result')], query: 'terms'});
      });
      await waitFor(() => {
        expect(renderedContainer.querySelector('[data-uie-name="full-search-item-text"]')?.textContent).toBe(
          'latest terms result',
        );
      });

      await act(async () => {
        resolveFirstSearch({messageEntities: [createTextMessage('stale term result')], query: 'term'});
      });

      expect(renderedContainer.querySelector('[data-uie-name="full-search-item-text"]')?.textContent).toBe(
        'latest terms result',
      );
    } finally {
      await act(async () => {
        resolveFirstSearch({messageEntities: [], query: 'term'});
        resolveSecondSearch({messageEntities: [], query: 'terms'});
      });
    }
  });
});
