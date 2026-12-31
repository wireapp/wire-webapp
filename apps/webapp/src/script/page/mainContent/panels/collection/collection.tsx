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

import {useEffect, useState} from 'react';

import type {JSX} from '@emotion/react/jsx-runtime';
import {isNonEmptyArray, isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';

import {CollectionDetails} from './collectionDetails';
import {CollectionSection} from './collectionSection';
import {FullSearch} from './fullSearch';
import {Category, isOfCategory} from './utils';

import {CONVERSATION_CELLS_STATE} from '../../../../apiClient/conversation/conversation';
import * as Icon from '../../../../components/icon';
import {showDetailViewModal} from '../../../../components/modals/detailViewModal';
import {Config} from '../../../../config';
import {pendingOfflineMessagesFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {MessageCategory} from '../../../../message/messageCategory';
import {AssetRepository} from '../../../../repositories/assets/assetRepository';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {User} from '../../../../repositories/entity/user/user';
import {generateConversationUrl, generateMeetingConversationUrl} from '../../../../router/routeGenerator';
import {createNavigate} from '../../../../router/routerBindings';
import {ChevronIcon} from '../../../../uiKit/dataDisplay/icon/chevronIcon';
import {SecondaryButton} from '../../../../uiKit/inputs/secondaryButton/secondaryButton';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {WebAppEvents} from '../../../../webAppEvents';
import {useApplicationContext} from '../../../rootProvider';

type CollectionProps = {
  conversation: Conversation;
  conversationRepository: ConversationRepository;
  assetRepository: AssetRepository;
  messageRepository: MessageRepository;
  selfUser: User;
};

type Categories = Record<Category, ContentMessage[]>;

function splitIntoCategories(messages: ContentMessage[]): Categories {
  return messages.reduce<Categories>(
    (categories, message) => {
      if (message.isExpired()) {
        return categories;
      }

      if (isOfCategory('images', message) === true) {
        categories.images.push(message);
      } else if (isOfCategory('audio', message) === true) {
        categories.audio.push(message);
      } else if (isOfCategory('files', message) === true) {
        categories.files.push(message);
      } else if (isOfCategory('links', message) === MessageCategory.LINK_PREVIEW) {
        categories.links.push(message);
      }
      return categories;
    },
    {
      audio: [],
      files: [],
      images: [],
      links: [],
    },
  );
}

function Collection(props: CollectionProps): JSX.Element {
  const {conversation, conversationRepository, assetRepository, messageRepository, selfUser} = props;
  const {fireAndForgetInvoker, isFeatureToggleEnabled, translate} = useApplicationContext();
  const [searchTerm, setSearchTerm] = useState('');
  const {display_name, cellsState} = useKoSubscribableChildren(conversation, ['display_name', 'cellsState']);
  const [messages, setMessages] = useState<ContentMessage[]>([]);
  const [detailCategory, setDetailCategory] = useState<Category | undefined>(undefined);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      const allMessages = await conversationRepository.getEventsForCategory(conversation, MessageCategory.LINK_PREVIEW);
      setMessages(allMessages as ContentMessage[]);
    });
  }, [conversation, conversationRepository, fireAndForgetInvoker]);

  useEffect(() => {
    const addItem = (message: ContentMessage): void => {
      setMessages(oldMessages => {
        return [message].concat(oldMessages);
      });
    };

    const removeItem = (messageId: string, conversationId: string): void => {
      if (conversation.id !== conversationId) {
        // A message from a different converation, nothing to do
        return;
      }
      setMessages(oldMessages => {
        return oldMessages.filter(message => {
          return message.id !== messageId;
        });
      });
    };

    const removeMessage = (message: ContentMessage): void => {
      removeItem(message.id, message.conversation_id);
    };

    amplify.subscribe(WebAppEvents.CONVERSATION.EPHEMERAL_MESSAGE_TIMEOUT, removeMessage);
    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.ADDED, addItem);
    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.REMOVED, removeItem);
    return () => {
      amplify.unsubscribe(WebAppEvents.CONVERSATION.EPHEMERAL_MESSAGE_TIMEOUT, removeMessage);
      amplify.unsubscribe(WebAppEvents.CONVERSATION.MESSAGE.ADDED, addItem);
      amplify.unsubscribe(WebAppEvents.CONVERSATION.MESSAGE.REMOVED, removeItem);
    };
  }, [conversation.id]);

  const categories = splitIntoCategories(messages);
  const {images, audio, links, files} = categories;

  const onImageClick = (message: ContentMessage): void => {
    showDetailViewModal({
      assetRepository,
      conversationRepository,
      currentMessageEntity: message,
      fireAndForgetInvoker,
      messageRepository,
      selfUser,
      translate,
      isOutboxEnabled: isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName),
    });
  };

  if (!isUndefined(detailCategory) && isNonEmptyArray(categories[detailCategory])) {
    return (
      <CollectionDetails
        conversation={conversation}
        messages={categories[detailCategory]}
        onClose={() => {
          return setDetailCategory(undefined);
        }}
        onImageClick={onImageClick}
      />
    );
  }

  const content = isNonEmptyString(searchTerm) ? null : (
    <>
      <CollectionSection
        messages={images}
        limit={12}
        uieName={'collection-section-image'}
        onSelect={() => {
          return setDetailCategory('images');
        }}
        onImageClick={onImageClick}
        label={translate('collectionSectionImages')}
      >
        <span className={`collection-header-icon icon-library`}></span>
      </CollectionSection>
      <CollectionSection
        messages={links}
        limit={4}
        uieName={'collection-section-link'}
        onSelect={() => {
          return setDetailCategory('links');
        }}
        label={translate('collectionSectionLinks')}
      >
        <span className={`collection-header-icon icon-link`}></span>
      </CollectionSection>
      <CollectionSection
        messages={audio}
        limit={4}
        uieName={'collection-section-audio'}
        onSelect={() => {
          return setDetailCategory('audio');
        }}
        label={translate('collectionSectionAudio')}
      >
        <Icon.MicOnIcon className="collection-header-icon" />
      </CollectionSection>
      <CollectionSection
        messages={files}
        limit={4}
        uieName={'collection-section-file'}
        onSelect={() => {
          return setDetailCategory('files');
        }}
        label={translate('collectionSectionFiles')}
      >
        <span className={`collection-header-icon icon-file`}></span>
      </CollectionSection>
    </>
  );

  const filesUrl = generateConversationUrl({...conversation.qualifiedId, filePath: 'files'});
  const isCellsEnabled =
    Config.getConfig().FEATURE.ENABLE_CELLS &&
    cellsState !== undefined &&
    cellsState !== CONVERSATION_CELLS_STATE.DISABLED;

  return (
    <div id="collection" className="collection content">
      <div className="content-titlebar">
        <div className="content-titlebar-items-left">
          <button
            className="content-titlebar-icon"
            data-uie-name="do-close-collection"
            onClick={createNavigate(
              conversation.isMeeting()
                ? generateMeetingConversationUrl(conversation.qualifiedId)
                : generateConversationUrl(conversation),
            )}
            aria-label={translate('fullsearchCancelLabel')}
          >
            <Icon.CloseIcon />
          </button>
        </div>
        <h2 className="content-titlebar-items-center">{display_name}</h2>
      </div>

      <div className="content-list-wrapper">
        <div className="content-list collection-list">
          <FullSearch
            searchProvider={(query, abortSignal) => {
              return conversationRepository.searchInConversation(conversation, query, abortSignal);
            }}
            change={setSearchTerm}
            click={message => {
              amplify.publish(WebAppEvents.CONVERSATION.SHOW, conversation, {exposeMessage: message});
            }}
          />
          {isCellsEnabled && (
            <SecondaryButton onClick={createNavigate(filesUrl)} fullWidth={true} uieName="shared-drive-id">
              <span data-secondary-button-content="true">
                <span data-secondary-button-title="true">{translate('cells.sharedDrive.title')}</span>
                <span data-secondary-text="true">{translate('cells.sharedDrive.description')}</span>
              </span>
              <span data-secondary-button-chevron="true" aria-hidden="true">
                <ChevronIcon width={16} height={16} color="currentColor" />
              </span>
            </SecondaryButton>
          )}
          {content}
        </div>
      </div>
    </div>
  );
}

export {Collection};
