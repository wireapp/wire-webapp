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

import type {FunctionComponent} from 'react';

import {isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import ko from 'knockout';
import {container} from 'tsyringe';

import {CallMessage} from './callMessage';
import {CallTimeoutMessage} from './callTimeoutMessage';
import {ContentMessageComponent} from './contentMessage/contentMessage';
import {DecryptErrorMessage} from './decryptErrorMessage';
import {DeleteMessage} from './deleteMessage';
import {E2EIVerificationMessage} from './e2eiVerificationMessage/e2eiVerificationMessage';
import {FailedToAddUsersMessage} from './failedToAddUsersMessage';
import {FederationStopMessage} from './federationStopMessage';
import {FileTypeRestrictedMessage} from './fileTypeRestrictedMessage';
import {LegalHoldMessage} from './legalHoldMessage';
import {MemberMessage} from './memberMessage';
import type {MessageParams} from './message';
import {MissedMessage} from './missedMessage';
import {PingMessage} from './pingMessage';
import {SystemMessage} from './systemMessage/systemMessage';
import {VerificationMessage} from './verificationMessage';

import {CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';
import type {ReactionType} from '../../../core/conversation/reactionType';
import {
  markAsUnreadFeatureToggleName,
  pendingOfflineMessagesFeatureToggleName,
} from '../../../featureToggles/startupFeatureToggleNames';
import {QuoteEntity} from '../../../message/quoteEntity';
import {useApplicationContext} from '../../../page/rootProvider';
import {AssetRepository} from '../../../repositories/assets/assetRepository';
import {OutgoingQuote} from '../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {CompositeMessage} from '../../../repositories/entity/message/compositeMessage';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {Text} from '../../../repositories/entity/message/text';
import {TeamState} from '../../../repositories/team/teamState';
import {ContextMenuEntry} from '../../../ui/contextMenu';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {useNoInternetState} from '../../../viewModel/warningsContainer/noInternetState';
import {WebAppEvents} from '../../../webAppEvents';

const isOutgoingQuote = (QuoteEntity: QuoteEntity): QuoteEntity is OutgoingQuote => {
  return QuoteEntity.hash !== undefined;
};

export const MessageWrapper: FunctionComponent<MessageParams> = ({
  message,
  conversation,
  cancelPendingReadReceiptsForConversation,
  selfId,
  isFocused,
  isSelfTemporaryGuest,
  isLastDeliveredMessage,
  shouldShowInvitePeople,
  hideHeader,
  hasReadReceiptsTurnedOn,
  onClickAvatar,
  onClickImage,
  onClickInvitePeople,
  onClickReactionDetails,
  onClickMessage,
  onClickTimestamp,
  onClickParticipants,
  onClickDetails,
  onClickResetSession,
  onClickCancelRequest,
  messageRepository,
  loadUsersByIdsFromDb,
  messageActions,
  teamState = container.resolve(TeamState),
  isMsgElementsFocusable,
}: MessageParams) => {
  const {fireAndForgetInvoker, isFeatureToggleEnabled, translate} = useApplicationContext();
  const hasNoInternet = useNoInternetState(state => {
    return state.hasNoInternet;
  });
  const isOffline = isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName) && hasNoInternet;
  type FindMessageResult = Promise<ContentMessage & {primary_key: string}>;
  const findMessage = async (conversation: Conversation, messageId: string): FindMessageResult => {
    const eventFromId = await messageRepository.getMessageInConversationById(conversation, messageId);
    const event =
      eventFromId ?? (await messageRepository.getMessageInConversationByReplacementId(conversation, messageId));
    return messageRepository.ensureMessageSender(event);
  };
  const clickButton = async (message: CompositeMessage, buttonId: string): Promise<void> => {
    if (message.selectedButtonId() !== buttonId && message.waitingButtonId() !== buttonId) {
      message.waitingButtonId(buttonId);
      await messageRepository.sendButtonAction(conversation, message, buttonId);
    }
  };

  const onRetry = async (message: ContentMessage): Promise<void> => {
    const firstAsset = message.getFirstAsset();
    const file = message.fileData();

    if (firstAsset instanceof Text) {
      const messageId = message.id;
      const messageText = firstAsset.text;
      const mentions = firstAsset.mentions();
      const incomingQuote = message.quote();
      const quote: OutgoingQuote | undefined =
        !isUndefined(incomingQuote) && isOutgoingQuote(incomingQuote) ? (incomingQuote as OutgoingQuote) : undefined;

      await messageRepository.retryTextMessage({
        conversation,
        textMessage: messageText,
        mentions,
        QuoteEntity: quote,
        messageId,
        attachments: [],
      });
    } else if (file !== undefined && firstAsset !== undefined) {
      await messageRepository.retryUploadFile(conversation, file, firstAsset.isImage(), message.id);
    }
  };
  const {
    display_name: displayName,
    hasGlobalMessageTimer,
    isGuest: isSelfGuest,
  } = useKoSubscribableChildren(conversation, ['display_name', 'hasGlobalMessageTimer', 'isGuest']);
  const isFileShareRestricted = !teamState.isFileSharingReceivingEnabled();

  const isCellsConversation =
    conversation.cellsState() === CONVERSATION_CELLS_STATE.READY ||
    conversation.cellsState() === CONVERSATION_CELLS_STATE.PENDING;

  // When Cells is enabled, self-deleting messages are always off
  const isSelfDeletingMessagesOff = !hasGlobalMessageTimer || isCellsConversation;

  const contextMenuEntries = ko.pureComputed(() => {
    const entries: ContextMenuEntry[] = [];

    const canDelete = message.user().isMe && !conversation.isSelfUserRemoved() && message.isDeletable();

    // Nobody can have the message yet, so one delete is all there is to offer
    const isPendingDelete = canDelete && messageRepository.isPendingAndNeverAttempted(message.id);

    const canEdit = message.isEditable() && !conversation.isSelfUserRemoved();

    const hasDetails = !conversation.is1to1() && !message.isEphemeral() && !conversation.isSelfUserRemoved();

    const isChangeRefused = message.isChangeRefused(isOffline);
    /** `feature` is the label without the ellipsis of an entry that asks before it acts */
    const refusedChangeEntry = (feature: string): Partial<ContextMenuEntry> => {
      return isChangeRefused ? {isDisabled: true, title: translate('featureNotAvailableOffline', {feature})} : {};
    };

    if (message.isDownloadable() && !isFileShareRestricted) {
      entries.push({
        click: () => {
          return message.download(container.resolve(AssetRepository), fireAndForgetInvoker);
        },
        label: translate('conversationContextMenuDownload'),
      });
    }

    if (canEdit) {
      entries.push({
        click: () => {
          return amplify.publish(WebAppEvents.CONVERSATION.MESSAGE.EDIT, message);
        },
        label: translate('conversationContextMenuEdit'),
        ...refusedChangeEntry(translate('conversationContextMenuEdit')),
      });
    }

    if (message.isCopyable() && !isFileShareRestricted) {
      entries.push({
        click: () => {
          return message.copy(fireAndForgetInvoker);
        },
        label: translate('conversationContextMenuCopy'),
      });
    }

    if (hasDetails) {
      entries.push({
        click: () => {
          return onClickDetails(message);
        },
        label: translate('conversationContextMenuDetails'),
      });
    }

    if (isFeatureToggleEnabled(markAsUnreadFeatureToggleName) && !conversation.isSelfUserRemoved()) {
      entries.push({
        click: () => {
          cancelPendingReadReceiptsForConversation(conversation);

          return conversation.markUnreadFrom(message);
        },
        label: translate('conversationContextMenuMarkUnread'),
      });
    }

    if (message.isDeletable()) {
      entries.push({
        click: () => {
          return messageActions.deleteMessage(conversation, message);
        },
        label: translate(isPendingDelete ? 'outboxDeletePending' : 'conversationContextMenuDelete'),
        ...refusedChangeEntry(
          translate(isPendingDelete ? 'outboxDeletePendingAction' : 'conversationContextMenuDeleteForMe'),
        ),
      });
    }

    if (canDelete && !isPendingDelete) {
      entries.push({
        click: () => {
          return messageActions.deleteMessageEveryone(conversation, message);
        },
        label: translate('conversationContextMenuDeleteEveryone'),
        ...refusedChangeEntry(translate('conversationContextMenuDeleteForEveryone')),
      });
    }

    return entries;
  });

  const handleReactionClick = (reaction: ReactionType): void => {
    if (!message.isContent() || message.isChangeRefused(isOffline)) {
      return;
    }
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await messageRepository.toggleReaction(conversation, message, reaction, selfId);
    });
  };
  if (message.isContent()) {
    return (
      <ContentMessageComponent
        message={message}
        findMessage={findMessage}
        conversation={conversation}
        hideHeader={hideHeader}
        selfId={selfId}
        isLastDeliveredMessage={isLastDeliveredMessage}
        onClickMessage={onClickMessage}
        onClickTimestamp={onClickTimestamp}
        onClickReactionDetails={onClickReactionDetails}
        onClickButton={clickButton}
        onClickAvatar={onClickAvatar}
        contextMenu={{entries: contextMenuEntries}}
        onClickCancelRequest={onClickCancelRequest}
        onClickImage={onClickImage}
        onClickInvitePeople={onClickInvitePeople}
        onClickParticipants={onClickParticipants}
        onClickDetails={onClickDetails}
        onRetry={onRetry}
        isFocused={isFocused}
        isMsgElementsFocusable={isMsgElementsFocusable}
        onClickReaction={handleReactionClick}
        is1to1={conversation.is1to1()}
        isFileShareRestricted={isFileShareRestricted}
        loadUsersByIdsFromDb={loadUsersByIdsFromDb}
      />
    );
  }
  if (message.isUnableToDecrypt()) {
    return <DecryptErrorMessage message={message} onClickResetSession={onClickResetSession} />;
  }
  if (message.isLegalHold()) {
    return <LegalHoldMessage message={message} />;
  }
  if (message.isFederationStop()) {
    return <FederationStopMessage isMessageFocused={isFocused} message={message} />;
  }
  if (message.isVerification()) {
    return <VerificationMessage message={message} />;
  }
  if (message.isE2EIVerification()) {
    return <E2EIVerificationMessage message={message} conversation={conversation} />;
  }
  if (message.isDelete()) {
    return <DeleteMessage message={message} onClickAvatar={onClickAvatar} />;
  }
  if (message.isCall()) {
    return <CallMessage message={message} />;
  }
  if (message.isCallTimeout()) {
    return <CallTimeoutMessage message={message} />;
  }
  if (message.isFailedToAddUsersMessage()) {
    return <FailedToAddUsersMessage isMessageFocused={isFocused} message={message} />;
  }
  if (message.isSystem()) {
    return <SystemMessage message={message} />;
  }
  if (message.isMember()) {
    return (
      <MemberMessage
        message={message}
        conversationName={displayName}
        onClickInvitePeople={onClickInvitePeople}
        onClickParticipants={onClickParticipants}
        onClickCancelRequest={onClickCancelRequest}
        hasReadReceiptsTurnedOn={hasReadReceiptsTurnedOn}
        isSelfDeletingMessagesOff={isSelfDeletingMessagesOff}
        shouldShowInvitePeople={shouldShowInvitePeople}
        isSelfTemporaryGuest={isSelfTemporaryGuest}
        classifiedDomains={teamState.classifiedDomains()}
        isCellsConversation={isCellsConversation}
        isSelfGuest={isSelfGuest}
      />
    );
  }
  if (message.isPing()) {
    return (
      <PingMessage
        message={message}
        is1to1Conversation={conversation.is1to1()}
        isLastDeliveredMessage={isLastDeliveredMessage}
        onClickDetails={onClickDetails}
      />
    );
  }
  if (message.isFileTypeRestricted()) {
    return <FileTypeRestrictedMessage message={message} />;
  }

  if (message.isMissed()) {
    return <MissedMessage />;
  }

  return null;
};
