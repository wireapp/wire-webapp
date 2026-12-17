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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/reactCleanupTestSetup';

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import ko from 'knockout';

import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {FileAsset as MessageFileAsset} from '../../../../repositories/entity/message/fileAsset';
import {AssetRemoteData} from '../../../../repositories/assets/assetRemoteData';
import {AssetTransferState} from '../../../../repositories/assets/assetTransferState';
import {LinkPreview} from '../../../../repositories/entity/message/linkPreview';
import {Text} from '../../../../repositories/entity/message/text';
import {User} from '../../../../repositories/entity/user/user';
import {QuoteEntity} from '../../../../message/quoteEntity';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';

import {ContentMessageComponent, ContentMessageProps} from './contentMessage';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('message', () => {
  afterEach(vi.restoreAllMocks);

  let defaultParams: ContentMessageProps;
  const textValue = 'hello';

  beforeEach(() => {
    const message = new ContentMessage(undefined, translateForTest);
    message.user(new User(createUuid(), '', translateForTest));
    const textAsset = new Text('', textValue);
    vi.spyOn(textAsset, 'render').mockReturnValue(`<span>${textValue}</span>`);
    message.assets.push(textAsset);

    defaultParams = {
      contextMenu: {entries: ko.observable([])},
      conversation: new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      findMessage: vi.fn(),
      isFocused: true,
      isLastDeliveredMessage: false,
      hideHeader: false,
      message,
      onClickAvatar: vi.fn(),
      onClickButton: vi.fn(),
      onClickCancelRequest: vi.fn(),
      onClickImage: vi.fn(),
      onClickInvitePeople: vi.fn(),
      onClickMessage: vi.fn(),
      onClickParticipants: vi.fn(),
      onClickReaction: vi.fn(),
      onClickReactionDetails: vi.fn(),
      onClickDetails: vi.fn(),
      onClickTimestamp: vi.fn(),
      onRetry: vi.fn(),
      selfId: {domain: '', id: createUuid()},
      isMsgElementsFocusable: true,
      isFileShareRestricted: false,
      loadUsersByIdsFromDb: vi.fn().mockResolvedValue([]),
    };
  });

  it('displays a message', () => {
    const {getByText} = render(<ContentMessageComponent {...defaultParams} />, {wrapper: rootProviderWrapper});
    expect(getByText(textValue)).toBeDefined();
  });

  it('displays a link preview', () => {
    const linkPreview = new LinkPreview({title: 'A link to the past'});
    (defaultParams.message.getFirstAsset() as Text).previews([linkPreview]);

    const {getByText} = render(<ContentMessageComponent {...defaultParams} />, {wrapper: rootProviderWrapper});
    expect(getByText(linkPreview.title)).not.toBe(null);
  });

  it('renders a quoted PDF as a compact file row when a preview is available', async () => {
    const quotedMessage = new ContentMessage(createUuid(), translateForTest);
    quotedMessage.user(new User(createUuid(), '', translateForTest));
    const pdf = new MessageFileAsset();
    pdf.file_name = 'report.pdf';
    pdf.file_size = 1024;
    pdf.file_type = 'application/pdf';
    pdf.status(AssetTransferState.UPLOADED);
    pdf.preview_resource(
      new AssetRemoteData({
        assetKey: 'preview',
        assetDomain: 'wire.test',
        otrKey: new Uint8Array(32),
        sha256: new Uint8Array(32),
      }),
    );
    quotedMessage.assets.push(pdf);
    const message = new ContentMessage(undefined, translateForTest);
    message.user(new User(createUuid(), '', translateForTest));
    message.quote(new QuoteEntity({messageId: quotedMessage.id, userId: ''}));
    const findMessage = (): Promise<ContentMessage> => {
      return Promise.resolve(quotedMessage);
    };
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        translate: translateForTest,
        isFeatureToggleEnabled: () => {
          return true;
        },
      }),
    );

    const {findByText, container} = render(
      <ContentMessageComponent {...defaultParams} message={message} findMessage={findMessage} />,
      {wrapper},
    );

    expect(await findByText('report')).toBeInTheDocument();
    const fileCard = container.querySelector('.message-quote .file-asset');
    expect(fileCard).toBeInTheDocument();
    expect(getComputedStyle(fileCard as HTMLElement).maxWidth).not.toBe('500px');
  });

  it('displays a quoted message', async () => {
    const quotedMessage = new ContentMessage(createUuid(), translateForTest);
    const quoteText = 'I am a quote';
    const quoteAsset = new Text('', textValue);
    vi.spyOn(quoteAsset, 'render').mockReturnValue(`<span>${quoteText}</span>`);
    quotedMessage.assets.push(quoteAsset);
    const findMessage = (): Promise<ContentMessage> => {
      return Promise.resolve(quotedMessage);
    };

    const message = new ContentMessage(undefined, translateForTest);
    message.user(new User(createUuid(), '', translateForTest));
    message.quote(new QuoteEntity({messageId: quotedMessage.id, userId: ''}));

    const {getByText} = render(
      <ContentMessageComponent {...defaultParams} message={message} findMessage={findMessage} />,
      {wrapper: rootProviderWrapper},
    );
    expect(
      await waitFor(() => {
        return getByText(quoteText);
      }),
    ).not.toBe(null);
  });
});
