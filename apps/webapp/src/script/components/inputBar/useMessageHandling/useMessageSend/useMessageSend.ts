/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {useCallback, useMemo} from 'react';

import {isEmptyString, isNull, isUndefined} from '@sindresorhus/is';
import {LexicalEditor} from 'lexical';
import {noop} from 'noop-esm';

import {IAttachment} from '@wireapp/protocol-messaging';

import {useSendFiles} from './useSendFiles/useSendFiles';

import {Config} from '../../../../config';
import {ConversationError} from '../../../../error/conversationError';
import {MentionEntity} from '../../../../message/mentionEntity';
import {MessageHasher} from '../../../../message/messageHasher';
import {QuoteEntity} from '../../../../message/quoteEntity';
import type {RootContextValue} from '../../../../page/rootProvider';
import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {ConversationVerificationState} from '../../../../repositories/conversation/conversationVerificationState';
import {MessageRepository, OutgoingQuote} from '../../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {EventRepository} from '../../../../repositories/event/eventRepository';
import {isErrorWithType} from '../../../../util/typePredicateUtil';
import {useFileUploadState} from '../../../conversation/useFilesUploadState/useFilesUploadState';
import {PrimaryModal} from '../../../modals/primaryModal';
import {showWarningModal} from '../../../modals/utils/showWarningModal';
import {MessageContent} from '../../common/messageContent/messageContent';

interface UseMessageSendProps {
  replyMessageEntity: ContentMessage | null;
  eventRepository: EventRepository;
  messageRepository: MessageRepository;
  conversation: Conversation;
  conversationRepository: ConversationRepository;
  cellsRepository: CellsRepository;
  draftState: {
    reset: () => void;
  };
  cancelMessageEditing: (callback?: () => void) => void;
  cancelMessageReply: () => void;
  editedMessage: ContentMessage | undefined;
  replyMessageCallback: (messageEntity: ContentMessage | null) => void;
  editorRef: React.RefObject<LexicalEditor | null>;
  pastedFile: File | null;
  sendPastedFile: () => void;
  messageContent: MessageContent;
  translate: RootContextValue['translate'];
  fireAndForgetInvoker: RootContextValue['fireAndForgetInvoker'];
}

type UseMessageSendResult = {
  sendMessage: () => Promise<void>;
  generateQuote: () => Promise<OutgoingQuote | undefined>;
  isSending: boolean;
  isSendingDisabled: boolean;
};

export const useMessageSend = ({
  replyMessageEntity,
  eventRepository,
  messageRepository,
  conversation,
  conversationRepository,
  cellsRepository,
  draftState,
  cancelMessageEditing,
  cancelMessageReply,
  editedMessage,
  replyMessageCallback,
  editorRef,
  pastedFile,
  sendPastedFile,
  messageContent,
  translate,
  fireAndForgetInvoker,
}: UseMessageSendProps): UseMessageSendResult => {
  const {getFiles, clearAll} = useFileUploadState();
  const files = getFiles({conversationId: conversation.id});

  const {
    sendFiles,
    clearFiles,
    isLoading: filesSendingLoading,
  } = useSendFiles({
    files,
    clearAllFiles: clearAll,
    cellsRepository,
    conversationId: conversation.id,
    sendFilesErrorMessage: translate('conversationSendFilesError'),
  });

  const cellsEnabled = Config.getConfig().FEATURE.ENABLE_CELLS;

  const generateQuote = useCallback(async (): Promise<OutgoingQuote | undefined> => {
    return isNull(replyMessageEntity)
      ? Promise.resolve(undefined)
      : eventRepository.eventService
          .loadEvent(replyMessageEntity.conversation_id, replyMessageEntity.id)
          .then(MessageHasher.hashEvent)
          .then((messageHash: ArrayBuffer) => {
            return new QuoteEntity({
              hash: messageHash,
              messageId: replyMessageEntity.id,
              userId: replyMessageEntity.from,
            }) as OutgoingQuote;
          });
  }, [eventRepository.eventService, replyMessageEntity]);

  const sendMessageEdit = useCallback(
    (messageText: string, mentions: MentionEntity[]): void | Promise<any> => {
      const mentionEntities = mentions.slice(0);
      const isEdit = !isUndefined(editedMessage) && !isEmptyString(messageText);
      if (isEdit) {
        // Sent before editing stops, so that the edit takes over the hold of its message instead of releasing it
        messageRepository
          .sendMessageEdit(conversation, messageText, editedMessage, mentionEntities)
          .catch((error: unknown) => {
            if (!isErrorWithType(error) || error.type !== ConversationError.TYPE.NO_MESSAGE_CHANGES) {
              throw error;
            }
          });
      }
      cancelMessageEditing(() => {
        replyMessageCallback(null);
        draftState.reset();
      });

      if (isEmptyString(messageText) && !isUndefined(editedMessage)) {
        return messageRepository.deleteMessageForEveryone(conversation, editedMessage);
      }

      if (isEdit) {
        cancelMessageReply();
      }
    },
    [
      cancelMessageEditing,
      cancelMessageReply,
      conversation,
      draftState,
      editedMessage,
      messageRepository,
      replyMessageCallback,
    ],
  );

  const getCellAssets = useCallback((): IAttachment[] => {
    return files.map(file => {
      return {
        cellAsset: {
          uuid: file.id,
          contentType: file.type,
          initialName: file.name,
          initialSize: file.size,
          image: file.image,
          audio: file.audio,
          video: file.video,
        },
      };
    });
  }, [files]);

  const sendTextMessage = useCallback(
    (messageText: string, mentions: MentionEntity[]) => {
      const isEmpty = messageText.length === 0;

      if (isEmpty && !cellsEnabled) {
        return;
      }

      const mentionEntities = mentions.slice(0);

      fireAndForgetInvoker.fireAndForget(async () => {
        const QuoteEntity = await generateQuote();
        fireAndForgetInvoker.fireAndForget(async () => {
          await messageRepository.sendTextWithLinkPreview({
            conversation,
            textMessage: messageText,
            mentions: mentionEntities,
            QuoteEntity,
            attachments: getCellAssets(),
          });
        });
        cancelMessageReply();
      });
    },
    [
      cancelMessageReply,
      conversation,
      fireAndForgetInvoker,
      generateQuote,
      messageRepository,
      getCellAssets,
      cellsEnabled,
    ],
  );

  const isSendingDisabled = useMemo(() => {
    const hasText = messageContent.text.length > 0;
    const hasFiles = files.length > 0;
    const hasSuccessfullyUploadedFiles =
      hasFiles &&
      files.every(file => {
        return file.uploadStatus === 'success';
      });

    if (cellsEnabled) {
      return hasFiles ? !hasSuccessfullyUploadedFiles : !hasText;
    }

    return !hasText;
  }, [messageContent.text, files, cellsEnabled]);

  const sendMessage = useCallback(async (): Promise<void> => {
    if (isSendingDisabled) {
      return;
    }

    if (!isNull(pastedFile)) {
      sendPastedFile();
      return;
    }

    const text = messageContent.text;
    const mentions = messageContent.mentions ?? [];

    const messageText = text.trimStart().trimEnd();

    const config = Config.getConfig();

    const isMessageTextTooLong = text.length > config.MAXIMUM_MESSAGE_LENGTH;

    if (isMessageTextTooLong) {
      showWarningModal(
        translate('modalConversationMessageTooLongHeadline'),
        translate('modalConversationMessageTooLongMessage', {number: config.MAXIMUM_MESSAGE_LENGTH}),
        translate,
      );

      return;
    }

    if (!isUndefined(editedMessage)) {
      await sendMessageEdit(messageText, mentions);
    } else {
      await sendFiles();
      sendTextMessage(messageText, mentions);
      clearFiles();
    }

    editorRef.current?.focus();
    draftState.reset();
  }, [
    pastedFile,
    messageContent.text,
    messageContent.mentions,
    editedMessage,
    editorRef,
    draftState,
    sendPastedFile,
    sendMessageEdit,
    sendTextMessage,
    isSendingDisabled,
    sendFiles,
    clearFiles,
    translate,
  ]);

  const handleSendMessage = useCallback(async () => {
    await conversationRepository.refreshMLSConversationVerificationState(conversation);
    const isE2EIDegraded = conversation.mlsVerificationState() === ConversationVerificationState.DEGRADED;

    if (isE2EIDegraded) {
      PrimaryModal.show(
        PrimaryModal.type.CONFIRM,
        {
          secondaryAction: {
            action: () => {
              conversation.mlsVerificationState(ConversationVerificationState.UNVERIFIED);
              fireAndForgetInvoker.fireAndForget(async () => {
                await sendMessage();
              });
            },
            text: translate('conversation.E2EISendAnyway'),
          },
          primaryAction: {
            action: noop,
            text: translate('conversation.E2EICancel'),
          },
          text: {
            message: translate('conversation.E2EIDegradedNewMessage'),
            title: translate('conversation.E2EIConversationNoLongerVerified'),
          },
        },
        undefined,
        translate,
      );
    } else {
      // Return the promise so FireAndForgetInvoker can observe publication failures.
      await sendMessage();
    }
  }, [conversation, conversationRepository, fireAndForgetInvoker, sendMessage, translate]);

  return {
    sendMessage: handleSendMessage,
    generateQuote,
    // Sending messages via messageRepository is synchronous, so we don't need to use a state to track the sending status
    // Although, we need to track the sending status for the files, because it's an async operation
    isSending: filesSendingLoading,
    isSendingDisabled,
  };
};
