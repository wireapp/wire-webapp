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

import {KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState, type FunctionComponent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import cx from 'classnames';

import {DetailViewModalFooter} from './detailViewModalFooter';
import {DetailViewModalHeader} from './detailViewModalHeader';

import {isContentMessage} from '../../../guards/message';
import {MessageCategory} from '../../../message/messageCategory';
import {isOfCategory} from '../../../page/mainContent/panels/collection/utils';
import {AssetRepository} from '../../../repositories/assets/assetRepository';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {MediumImage} from '../../../repositories/entity/message/mediumImage';
import {User} from '../../../repositories/entity/user/user';
import {handleKeyDown, KEY} from '../../../util/keyboardUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {renderElement} from '../../../util/renderElement';
import {preventFocusOutside} from '../../../util/util';
import {waitFor} from '../../../util/waitFor';
import {WebAppEvents} from '../../../webAppEvents';
import {ZoomableImage} from '../../zoomableImage/zoomableImage';

const detailModalScrollDelayInMilliseconds = 150;

interface DetailViewModalProps {
  readonly assetRepository: AssetRepository;
  readonly conversationRepository: ConversationRepository;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly messageRepository: MessageRepository;
  currentMessageEntity: ContentMessage;
  onClose?: () => void;
  selfUser: User;
  translate: Translate;
  /** Passed in: the modal is rendered outside the root context */
  isOutboxEnabled: boolean;
}

export const DetailViewModal: FunctionComponent<DetailViewModalProps> = ({
  assetRepository,
  conversationRepository,
  fireAndForgetInvoker,
  messageRepository,
  currentMessageEntity,
  onClose,
  selfUser,
  translate,
  isOutboxEnabled,
}: DetailViewModalProps) => {
  const currentMessageEntityId = useRef<string>(currentMessageEntity.id);

  const [conversationEntity, setConversationEntity] = useState<Conversation | null>(null);
  const [messageEntity, setMessageEntity] = useState<ContentMessage | null>(currentMessageEntity);
  const [items, setItems] = useState<ContentMessage[]>([]);

  const [isImageVisible, setIsImageVisible] = useState(false);
  const [imageSrc, setImageSrc] = useState<string>('');

  const onCloseClick = (): void => {
    document.removeEventListener('keydown', onKeyDownLightBox);

    setIsImageVisible(false);
    window.URL.revokeObjectURL(imageSrc);
    setItems([]);

    setTimeout(() => {
      setImageSrc('');
      onClose?.();
    }, detailModalScrollDelayInMilliseconds);
  };

  const handleOnClosePress = (event: KeyboardEvent | ReactKeyboardEvent<HTMLButtonElement>): void => {
    handleKeyDown({
      event,
      callback: onCloseClick,
      keys: [KEY.ENTER, KEY.SPACE],
    });
  };

  const onReplyClick = async (conversation: Conversation, message: ContentMessage): Promise<void> => {
    amplify.publish(WebAppEvents.CONVERSATION.SHOW, conversation, {});

    // The event above will make react to render the conversation view,
    // so we need to wait for the text input to be ready before inserting the reply.
    const isTextInputReady = await waitFor(() => {
      return conversation.isTextInputReady();
    });
    if (isTextInputReady === true) {
      amplify.publish(WebAppEvents.CONVERSATION.MESSAGE.REPLY, message);
    }

    onCloseClick();
  };

  const onDownloadClick = (message: ContentMessage): void => {
    return message.download(assetRepository, fireAndForgetInvoker);
  };

  const loadImage = (contentMessage: ContentMessage): void => {
    setIsImageVisible(false);

    fireAndForgetInvoker.fireAndForget(async () => {
      const blob = await assetRepository.load((contentMessage.getFirstAsset() as MediumImage).resource());

      if (!isNullOrUndefined(blob)) {
        setImageSrc(window.URL.createObjectURL(blob));
        setIsImageVisible(true);
      }
    });
  };

  const iterateImage = (reverse = false): void => {
    const currentIndex = items.findIndex(item => {
      return item.id === currentMessageEntityId.current;
    });

    if (currentIndex === -1) {
      return;
    }

    const lastIndex = items.length - 1;
    let nextIndex = currentIndex;

    if (reverse) {
      nextIndex = nextIndex === 0 ? lastIndex : currentIndex - 1;
    } else {
      nextIndex = nextIndex === lastIndex ? 0 : currentIndex + 1;
    }

    const newMessageEntity = items[nextIndex];

    currentMessageEntityId.current = newMessageEntity.id;
    loadImage(newMessageEntity);
    setMessageEntity(newMessageEntity);
  };

  const clickOnShowNext = (event: MouseEvent | KeyboardEvent): void => {
    event.stopPropagation();
    iterateImage(true);
  };

  const clickOnShowPrevious = (event: MouseEvent | KeyboardEvent): void => {
    event.stopPropagation();
    iterateImage();
  };

  const onKeyDownLightBox = async (keyboardEvent: KeyboardEvent): Promise<void> => {
    switch (keyboardEvent.key) {
      case KEY.ESC: {
        onCloseClick();
        break;
      }

      case KEY.ARROW_DOWN:
      case KEY.ARROW_RIGHT: {
        clickOnShowNext(keyboardEvent);
        break;
      }

      case KEY.ARROW_LEFT:
      case KEY.ARROW_UP: {
        clickOnShowPrevious(keyboardEvent);
        break;
      }
      default:
        break;
    }
  };

  const messageRemoved = (messageId: string, conversationId: string): void => {
    if (conversationEntity?.id === conversationId) {
      if (currentMessageEntity.id === messageId) {
        onCloseClick();

        return;
      }

      setItems(prevState => {
        return prevState.filter(message => {
          return message.id !== messageId;
        });
      });
    }
  };

  const messageAdded = (message: ContentMessage): void => {
    const isCurrentConversation = conversationEntity?.id === message.conversation_id;
    const isImage = isOfCategory('images', message) === true;

    if (isCurrentConversation && isImage) {
      setItems(prevState => {
        return [...prevState, message];
      });
    }
  };

  const messageExpired = (message: ContentMessage): void => {
    return messageRemoved(message.id, message.conversation_id);
  };

  const getAllImages = async (conversation: Conversation): Promise<void> => {
    const conversationItems = await conversationRepository.getEventsForCategory(conversation, MessageCategory.IMAGE);
    const filteredImages = conversationItems.filter(message => {
      return isContentMessage(message) && isOfCategory('images', message) === true;
    });

    const contentMessages = filteredImages.reduce<ContentMessage[]>((contentMessages, message) => {
      return isContentMessage(message) ? [...contentMessages, message] : contentMessages;
    }, []);

    setItems(contentMessages);
  };

  useEffect(() => {
    amplify.subscribe(WebAppEvents.CONVERSATION.EPHEMERAL_MESSAGE_TIMEOUT, messageExpired);
    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.ADDED, messageAdded);
    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.REMOVED, messageRemoved);

    loadImage(currentMessageEntity);

    return () => {
      amplify.unsubscribe(WebAppEvents.CONVERSATION.EPHEMERAL_MESSAGE_TIMEOUT, messageExpired);
      amplify.unsubscribe(WebAppEvents.CONVERSATION.MESSAGE.ADDED, messageAdded);
      amplify.unsubscribe(WebAppEvents.CONVERSATION.MESSAGE.REMOVED, messageRemoved);
    };
  }, [conversationEntity]);

  useEffect(() => {
    document.addEventListener('keydown', onKeyDownLightBox);

    return () => {
      return document.removeEventListener('keydown', onKeyDownLightBox);
    };
  }, [items]);

  useEffect(() => {
    const conversationId = currentMessageEntity.conversation_id;
    const isExpectedId = !isNullOrUndefined(conversationEntity) ? conversationId === conversationEntity.id : false;

    if (!isExpectedId) {
      fireAndForgetInvoker.fireAndForget(async () => {
        const conversation = await conversationRepository.getConversationById({domain: '', id: conversationId});
        setConversationEntity(conversation);
        await getAllImages(conversation);
      });
    }
  }, [fireAndForgetInvoker]);

  const modalId = 'detail-view';

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      preventFocusOutside(event, modalId);
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div id={modalId} className={cx('modal detail-view modal-show', {'modal-fadein': isImageVisible})}>
      {!isNullOrUndefined(messageEntity) && !isNullOrUndefined(conversationEntity) && (
        <div
          className={cx('detail-view-content modal-content-anim-close', {
            'modal-content-anim-open': isImageVisible,
          })}
        >
          <DetailViewModalHeader messageEntity={messageEntity} onCloseClick={onCloseClick} translate={translate} />

          <button
            className="detail-view-main button-reset-default"
            onKeyDown={handleOnClosePress}
            aria-label={translate('accessibility.conversationDetailsCloseLabel')}
          >
            <ZoomableImage key={currentMessageEntityId.current} src={imageSrc} data-uie-name="status-picture" />
          </button>

          <DetailViewModalFooter
            messageEntity={messageEntity}
            conversationEntity={conversationEntity}
            messageRepository={messageRepository}
            fireAndForgetInvoker={fireAndForgetInvoker}
            onReplyClick={onReplyClick}
            onDownloadClick={onDownloadClick}
            selfId={selfUser.qualifiedId}
            translate={translate}
            isOutboxEnabled={isOutboxEnabled}
          />
        </div>
      )}
    </div>
  );
};

export const showDetailViewModal = renderElement<DetailViewModalProps>(DetailViewModal);
