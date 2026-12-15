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

import {useCallback, useRef, useState, type ReactElement} from 'react';

import {isNonEmptyArray, isNonEmptyString, isNull, isNullOrUndefined, isNumber, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import cx from 'classnames';
import {LexicalEditor, $createTextNode, $insertNodes} from 'lexical';
import {container} from 'tsyringe';

import {MessageContent} from './common/messageContent/messageContent';
import {FilePreviews} from './filePreviews/filePreviews';
import {InputBarContainer} from './inputBarContainer/inputBarContainer';
import {InputBarControls} from './inputBarControls/inputBarControls';
import {InputBarEditor} from './inputBarEditor/inputBarEditor';
import {PastedFileControls} from './pastedFileControls/pastedFileControls';
import {ReplyBar} from './replyBar/replyBar';
import {TypingIndicator} from './typingIndicator/typingIndicator';
import {useEmojiPicker} from './useEmojiPicker/useEmojiPicker';
import {useFileHandling} from './useFileHandling/useFileHandling';
import {useFormatToolbar} from './useFormatToolbar/useFormatToolbar';
import {useGiphy} from './useGiphy/useGiphy';
import {useMessageHandling} from './useMessageHandling/useMessageHandling';
import {usePing} from './usePing/usePing';
import {useTypingIndicator} from './useTypingIndicator/useTypingIndicator';

import {Config} from '../../config';
import {
  disableMessagePreprocessingFeatureToggleName,
  pendingOfflineMessagesFeatureToggleName,
} from '../../featureToggles/startupFeatureToggleNames';
import {useUserPropertyValue} from '../../hooks/useUserProperty';
import {useApplicationContext} from '../../page/rootProvider';
import {CellsRepository} from '../../repositories/cells/cellsRepository';
import {ConnectionEntity} from '../../repositories/connection/connectionEntity';
import {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../repositories/conversation/messageRepository';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {EventRepository} from '../../repositories/event/eventRepository';
import {PropertiesRepository} from '../../repositories/properties/propertiesRepository';
import {PROPERTIES_TYPE} from '../../repositories/properties/propertiesType';
import {SearchRepository} from '../../repositories/search/searchRepository';
import {StorageRepository} from '../../repositories/storage/storageRepository';
import {TeamState} from '../../repositories/team/teamState';
import {EventName} from '../../repositories/tracking/eventName';
import {CONVERSATION_TYPING_INDICATOR_MODE} from '../../repositories/user/typingIndicatorMode';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {useNoInternetState} from '../../viewModel/warningsContainer/noInternetState';
import {WebAppEvents} from '../../webAppEvents';
import {Avatar, AVATAR_SIZE} from '../avatar/avatar';
import {ConversationClassifiedBar} from '../classifiedBar/classifiedBar';
import {isConversationFileUploadAllowed} from '../conversation/conversationFileDropzone/isConversationFileUploadAllowed/isConversationFileUploadAllowed';
import {useFileUploadState} from '../conversation/useFilesUploadState/useFilesUploadState';
import {EmojiPicker} from '../emojiPicker/emojiPicker';

const pingTimeoutInSeconds = 2;

const CONFIG = {
  ...Config.getConfig(),
  PING_TIMEOUT: TIME_IN_MILLIS.SECOND * pingTimeoutInSeconds,
  GIPHY_TEXT_LENGTH: 256,
};

interface InputBarProps {
  readonly conversation: Conversation;
  readonly conversationRepository: ConversationRepository;
  readonly cellsRepository: CellsRepository;
  readonly eventRepository: EventRepository;
  readonly messageRepository: MessageRepository;
  readonly openGiphy: (inputValue: string) => void;
  readonly propertiesRepository: PropertiesRepository;
  readonly searchRepository: SearchRepository;
  readonly storageRepository: StorageRepository;
  readonly teamState: TeamState;
  readonly selfUser: User;
  readonly isCellsEnabled: boolean;
  onShiftTab: () => void;
  uploadDroppedFiles: (droppedFiles: File[]) => void;
  uploadImages: (images: File[]) => void;
  uploadFiles: (files: File[]) => void;
  uploadPastedFiles: (file: File) => void;
  onCellImageUpload: () => void;
  onCellAssetUpload: () => void;
}

interface InputBarContentProps extends InputBarProps {
  readonly isIncomingRequest: boolean;
  readonly isOutgoingRequest: boolean;
}

interface InputBarWithConnectionProps extends InputBarProps {
  readonly connection: ConnectionEntity;
}

export function InputBar(props: InputBarProps): ReactElement {
  const {connection} = useKoSubscribableChildren(props.conversation, ['connection']);

  if (isNullOrUndefined(connection)) {
    return <InputBarContent {...props} isIncomingRequest={false} isOutgoingRequest={false} />;
  }

  return <InputBarWithConnection {...props} connection={connection} />;
}

function InputBarWithConnection({connection, ...props}: InputBarWithConnectionProps): ReactElement {
  const {isOutgoingRequest, isIncomingRequest} = useKoSubscribableChildren(connection, [
    'isOutgoingRequest',
    'isIncomingRequest',
  ]);

  return <InputBarContent {...props} isIncomingRequest={isIncomingRequest} isOutgoingRequest={isOutgoingRequest} />;
}

function InputBarContent({
  conversation,
  conversationRepository,
  cellsRepository,
  eventRepository,
  messageRepository,
  openGiphy,
  propertiesRepository,
  searchRepository,
  storageRepository,
  selfUser,
  teamState = container.resolve(TeamState),
  isCellsEnabled,
  onShiftTab,
  uploadDroppedFiles,
  uploadImages,
  uploadFiles,
  uploadPastedFiles,
  onCellImageUpload,
  onCellAssetUpload,
  isOutgoingRequest,
  isIncomingRequest,
}: InputBarContentProps): ReactElement {
  const {fireAndForgetInvoker, isFeatureToggleEnabled, translate} = useApplicationContext();
  const hasNoInternet = useNoInternetState(state => {
    return state.hasNoInternet;
  });
  const isOffline = isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName) && hasNoInternet;
  const {
    classifiedDomains,
    isSelfDeletingMessagesEnabled,
    isFileSharingSendingEnabled,
    isCellsEnabled: isCellsEnabledForTeam,
  } = useKoSubscribableChildren(teamState, [
    'classifiedDomains',
    'isSelfDeletingMessagesEnabled',
    'isFileSharingSendingEnabled',
    'isCellsEnabled',
  ]);
  const {localMessageTimer, messageTimer, hasGlobalMessageTimer, isSelfUserRemoved, is1to1} = useKoSubscribableChildren(
    conversation,
    ['localMessageTimer', 'messageTimer', 'hasGlobalMessageTimer', 'isSelfUserRemoved', 'is1to1', 'cellsState'],
  );

  const {getFiles} = useFileUploadState();
  const files = getFiles({conversationId: conversation.id});

  const wrapperRef = useRef<HTMLDivElement>(null);

  const editorRef = useRef<LexicalEditor | null>(null);

  const {typingIndicatorMode} = useKoSubscribableChildren(propertiesRepository, ['typingIndicatorMode']);
  const isTypingIndicatorEnabled = typingIndicatorMode === CONVERSATION_TYPING_INDICATOR_MODE.ON;

  /** The messageContent represents the message being edited.
   * It's directly derived from the editor state
   */
  const [messageContent, setMessageContent] = useState<MessageContent>({text: ''});
  const disableMessagePreprocessing = isFeatureToggleEnabled(disableMessagePreprocessingFeatureToggleName);

  const formatToolbar = useFormatToolbar();

  const emojiPicker = useEmojiPicker({
    wrapperRef,
    onEmojiPicked: emoji => {
      editorRef.current?.update(() => {
        $insertNodes([$createTextNode(emoji)]);
      });
      amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.INPUT.EMOJI_MODAL.EMOJI_PICKED);
    },
  });

  const inputPlaceholder =
    isNumber(messageTimer) && messageTimer !== 0
      ? translate('tooltipConversationEphemeral')
      : translate('tooltipConversationInputPlaceholder');

  const isConnectionRequest = isOutgoingRequest || isIncomingRequest;
  const isFileUploadAllowed = isConversationFileUploadAllowed({
    conversationTeamId: conversation.teamId,
    selfUserTeamId: selfUser.teamId,
    isCellsEnabled,
    isCellsEnabledForTeam,
  });
  const hasLocalEphemeralTimer =
    isSelfDeletingMessagesEnabled && isNumber(localMessageTimer) && localMessageTimer !== 0 && !hasGlobalMessageTimer;
  const isTypingRef = useRef(false);
  const isOfflineRef = useRef(isOffline);
  isOfflineRef.current = isOffline;

  const shouldReplaceEmoji = useUserPropertyValue<boolean>(() => {
    return propertiesRepository.getPreference(PROPERTIES_TYPE.EMOJI.REPLACE_INLINE);
  }, WebAppEvents.PROPERTIES.UPDATE.EMOJI.REPLACE_INLINE);

  const getMentionCandidates = useCallback(
    (search?: string | null) => {
      const candidates = conversation.participating_user_ets().filter(userEntity => {
        return !userEntity.isService;
      });
      return typeof search === 'string' ? searchRepository.searchUserInSet(search, candidates) : candidates;
    },
    [conversation, searchRepository],
  );

  useTypingIndicator({
    isEnabled: isTypingIndicatorEnabled,
    text: messageContent.text,
    onTypingChange: useCallback(
      isTyping => {
        isTypingRef.current = isTyping;
        // A typing request must not be sent (and retried later) for text written while offline
        if (isOfflineRef.current) {
          return;
        }
        if (isTyping) {
          fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
            await conversationRepository.sendTypingStart(conversation);
          });
        } else {
          fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
            await conversationRepository.sendTypingStop(conversation);
          });
        }
      },
      [conversationRepository, conversation, fireAndForgetInvoker],
    ),
  });

  const fileHandling = useFileHandling({
    uploadDroppedFiles,
    uploadImages,
    isFileUploadAllowed,
    isFileNameKept: isCellsEnabled,
    translate,
  });

  const showMarkdownPreview = useUserPropertyValue<boolean>(() => {
    return propertiesRepository.getPreference(PROPERTIES_TYPE.INTERFACE.MARKDOWN_PREVIEW);
  }, WebAppEvents.PROPERTIES.UPDATE.INTERFACE.MARKDOWN_PREVIEW);
  const effectiveShowMarkdownPreview = showMarkdownPreview && !disableMessagePreprocessing;

  const {
    editedMessage,
    replyMessageEntity,
    isEditing,
    isReplying,
    sendMessage,
    cancelSending,
    cancelMesssageEditing,
    cancelMessageReply,
    editMessage,
    draftState,
    generateQuote,
    isSending,
    isSendingDisabled,
  } = useMessageHandling({
    messageContent,
    conversation,
    conversationRepository,
    cellsRepository,
    storageRepository,
    eventRepository,
    messageRepository,
    editorRef,
    pastedFile: fileHandling.pastedFile,
    sendPastedFile: fileHandling.sendPastedFile,
    translate,
    fireAndForgetInvoker,
  });

  if (!isNull(fileHandling.pastedFile) && isCellsEnabled && isFileUploadAllowed) {
    uploadPastedFiles(fileHandling.pastedFile);
    fileHandling.clearPastedFile();
  }

  const ping = usePing({
    conversation,
    messageRepository,
    is1to1,
  });

  const giphy = useGiphy({
    text: messageContent.text,
    maxLength: CONFIG.GIPHY_TEXT_LENGTH,
    openGiphy,
    generateQuote,
    messageRepository,
    conversation,
    cancelMesssageEditing,
    fireAndForgetInvoker,
  });

  const handleSendMessage = useCallback(() => {
    if (isSendingDisabled) {
      return;
    }

    fireAndForgetInvoker.fireAndForget(sendMessage);
  }, [fireAndForgetInvoker, isSendingDisabled, sendMessage]);

  const showAvatar = isNonEmptyString(messageContent.text);

  return (
    <div ref={wrapperRef}>
      <InputBarContainer>
        {isTypingIndicatorEnabled && <TypingIndicator conversationId={conversation.id} />}

        {!isUndefined(classifiedDomains) && !isConnectionRequest && (
          <ConversationClassifiedBar conversation={conversation} classifiedDomains={classifiedDomains} />
        )}

        {isReplying && !isEditing && !isNull(replyMessageEntity) && (
          <ReplyBar
            replyMessageEntity={replyMessageEntity}
            onCancel={() => {
              return cancelMessageReply(false);
            }}
          />
        )}

        <div
          className={cx(`conversation-input-bar__input input-bar-container`, {
            [`conversation-input-bar__input--editing`]: isEditing,
            'input-bar-container--with-toolbar': formatToolbar.open && effectiveShowMarkdownPreview,
            'input-bar-container--with-files': isNonEmptyArray(files),
          })}
        >
          {!isOutgoingRequest && (
            <>
              <div className="input-bar-avatar">
                {showAvatar && (
                  <Avatar
                    className="cursor-default"
                    participant={selfUser}
                    fireAndForgetInvoker={fireAndForgetInvoker}
                    avatarSize={AVATAR_SIZE.X_SMALL}
                    hideAvailabilityStatus
                  />
                )}
              </div>
              {!isSelfUserRemoved && isNull(fileHandling.pastedFile) && (
                <InputBarEditor
                  editorRef={editorRef}
                  editedMessage={editedMessage}
                  inputPlaceholder={inputPlaceholder}
                  hasLocalEphemeralTimer={hasLocalEphemeralTimer}
                  showMarkdownPreview={effectiveShowMarkdownPreview}
                  formatToolbar={formatToolbar}
                  onSetup={editor => {
                    editorRef.current = editor;
                  }}
                  onEscape={cancelSending}
                  onArrowUp={() => {
                    if (messageContent.text.length === 0) {
                      const lastEditableMessage = conversation.getLastEditableMessage();
                      if (lastEditableMessage !== undefined && !lastEditableMessage.isChangeRefused(isOffline)) {
                        editMessage(lastEditableMessage);
                      }
                    }
                  }}
                  onShiftTab={onShiftTab}
                  onBlur={() => {
                    if (isTypingRef.current && !isOfflineRef.current) {
                      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
                        await conversationRepository.sendTypingStop(conversation);
                      });
                    }
                  }}
                  onUpdate={setMessageContent}
                  onSend={handleSendMessage}
                  getMentionCandidates={getMentionCandidates}
                  saveDraftState={draftState.save}
                  loadDraftState={draftState.load}
                  fireAndForgetInvoker={fireAndForgetInvoker}
                  disableMessagePreprocessing={disableMessagePreprocessing}
                  replaceEmojis={shouldReplaceEmoji}
                >
                  {isNonEmptyArray(files) && (
                    <FilePreviews
                      files={files}
                      conversationId={conversation.id}
                      conversationQualifiedId={conversation.qualifiedId}
                    />
                  )}
                  <InputBarControls
                    conversation={conversation}
                    isCellsFeatureEnabled={isCellsEnabled}
                    isCellsUploadAllowed={isFileUploadAllowed}
                    isFileSharingSendingEnabled={isFileSharingSendingEnabled}
                    pingDisabled={ping.isPingDisabled}
                    messageContent={messageContent}
                    isEditing={isEditing}
                    isSendingDisabled={isSendingDisabled}
                    showMarkdownPreview={effectiveShowMarkdownPreview}
                    showGiphyButton={giphy.showGiphyButton}
                    formatToolbar={formatToolbar}
                    emojiPicker={emojiPicker}
                    onEscape={cancelSending}
                    onClickPing={ping.handlePing}
                    onGifClick={giphy.handleGifClick}
                    onSelectFiles={uploadFiles}
                    onSelectImages={uploadImages}
                    onSend={handleSendMessage}
                    isSending={isSending}
                    onCellImageUpload={onCellImageUpload}
                    onCellAssetUpload={onCellAssetUpload}
                  />
                </InputBarEditor>
              )}
            </>
          )}

          {!isNull(fileHandling.pastedFile) && !isCellsEnabled && (
            <PastedFileControls
              pastedFile={fileHandling.pastedFile}
              onClear={fileHandling.clearPastedFile}
              onSend={fileHandling.sendPastedFile}
            />
          )}
        </div>
      </InputBarContainer>
      {emojiPicker.open ? (
        <EmojiPicker
          translate={translate}
          posX={emojiPicker.position.x}
          posY={emojiPicker.position.y}
          onKeyPress={emojiPicker.handleClose}
          resetActionMenuStates={emojiPicker.handleClose}
          wrapperRef={emojiPicker.ref}
          handleReactionClick={emojiPicker.handlePick}
        />
      ) : null}
    </div>
  );
}
