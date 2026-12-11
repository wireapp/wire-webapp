/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {
  isFunction,
  isNonEmptyArray,
  isNonEmptyString,
  isNull,
  isNullOrUndefined,
  isNumber,
  isObject,
  isTruthy,
  isUndefined,
} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {arrayIncludes} from 'ts-extras';
import {container} from 'tsyringe';
import {partition} from 'underscore';

import {Asset, Availability, Confirmation, GenericMessage} from '@wireapp/protocol-messaging';

import {findDeletedClients} from './clientMismatchUtil';
import {ConversationRepository} from './conversationRepository';
import {
  isMixedConversation,
  isMLSConversation,
  isProteusConversation,
  isSelfConversation,
  supportsReadReceipts,
} from './conversationSelectors';
import {ConversationState} from './conversationState';
import {ConversationVerificationState} from './conversationVerificationState';
import {EventBuilder} from './eventBuilder';
import {EventMapper} from './eventMapper';
import {getLinkPreviewFromString} from './linkPreviews';

import {AssetAuditData} from '../../apiClient/asset/assetApi';
import {MessageSendingStatus} from '../../apiClient/conversation/messageSendingStatus';
import {QualifiedUserClients} from '../../apiClient/conversation/qualifiedUserClients';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {RequestCancellationError} from '../../apiClient/user/userError';
import {PrimaryModal} from '../../components/modals/primaryModal';
import {Config} from '../../config';
import {
  GenericMessageType,
  InCallEmojiType,
  MessageSendingState,
  MessageTargetMode,
  ReactionType,
  SendResult,
  type ConversationService,
} from '../../core/conversation';
import {
  EditedTextContent,
  FileMetaDataContent,
  LinkPreviewContent,
  LinkPreviewUploadedContent,
  MultiPartContent,
  TextContent,
} from '../../core/conversation/content';
import * as MessageBuilder from '../../core/conversation/message/messageBuilder';
import {OtrMessage} from '../../core/conversation/message/otrMessage';
import {TextContentBuilder} from '../../core/conversation/message/textContentBuilder';
import {isQualifiedUserClients} from '../../core/util';
import {ConversationError} from '../../error/conversationError';
import {showLegalHoldWarningModal} from '../../legalHold/legalHoldWarning';
import {MentionEntity} from '../../message/mentionEntity';
import {QuoteEntity} from '../../message/quoteEntity';
import {StatusType} from '../../message/statusType';
import {Core} from '../../service/coreSingleton';
import {ServerTimeHandler} from '../../time/serverTimeHandler';
import {
  cancelSendingLinkPreview,
  clearLinkPreviewSendingState,
  shouldSendLinkPreviewForMessage,
} from '../../util/linkPreviewSender';
import {type Translate, Declension, joinNames} from '../../util/localizerUtil';
import {getLogger, Logger} from '../../util/logger';
import {isMarkdownText} from '../../util/markdownUtil';
import {areMentionsDifferent, isTextDifferent} from '../../util/messageComparator';
import {roundLogarithmic} from '../../util/numberUtil';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {capitalizeFirstChar} from '../../util/stringUtil';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {isBackendError, isErrorWithCode} from '../../util/typePredicateUtil';
import {loadUrlBlob, supportsMLS} from '../../util/util';
import {createUuid} from '../../util/uuid';
import {WebAppEvents} from '../../webAppEvents';
import {buildMetadata, ImageMetadata, isAudio, isImage, isVideo} from '../assets/assetMetaDataBuilder';
import {AssetRepository} from '../assets/assetRepository';
import {AssetTransferState} from '../assets/assetTransferState';
import {AudioRepository} from '../audio/audioRepository';
import {AudioType} from '../audio/audioType';
import {ClientState} from '../client/clientState';
import {CryptographyRepository} from '../cryptography/cryptographyRepository';
import {PROTO_MESSAGE_TYPE} from '../cryptography/protoMessageType';
import {Conversation} from '../entity/conversation';
import {CompositeMessage} from '../entity/message/compositeMessage';
import {ContentMessage} from '../entity/message/contentMessage';
import {FileAsset} from '../entity/message/fileAsset';
import {Message} from '../entity/message/message';
import {User} from '../entity/user';
import {EventRepository} from '../event/eventRepository';
import {EventService, type IdentifiedUpdatePayload} from '../event/eventService';
import {EventTypeHandling} from '../event/eventTypeHandling';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {PropertiesRepository} from '../properties/propertiesRepository';
import {PROPERTIES_TYPE} from '../properties/propertiesType';
import type {EventRecord, ReactionMap} from '../storage';
import {TeamState} from '../team/teamState';
import {UserType} from '../tracking/attribute';
import {EventName} from '../tracking/eventName';
import * as trackingHelpers from '../tracking/helpers';
import {Segmentation} from '../tracking/segmentation';
import {protoFromType} from '../user/availabilityMapper';
import {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';

type OptimisticMessageEvent = Parameters<EventRepository['injectEvent']>[0];

const conversationStatisticsRoundingFactor = 6;

export interface MessageSendingOptions {
  /** Send native push notification for message. Default is `true`. */
  nativePush?: boolean;
  recipients?: QualifiedId[] | QualifiedUserClients;
}

type AddedMessageWaiter = {
  readonly messagePromise: Promise<Message>;
  readonly dispose: () => void;
};

export enum CONSENT_TYPE {
  INCOMING_CALL = 'incoming_call',
  MESSAGE = 'message',
  OUTGOING_CALL = 'outgoing_call',
}

export type ContributedSegmentations = Record<string, number | string | boolean | UserType>;

type ClientMismatchHandlerFn = (
  mismatch: Partial<MessageSendingStatus>,
  conversation?: Conversation,
  silent?: boolean,
  consentType?: CONSENT_TYPE,
) => Promise<boolean>;

/** A Quote that is meant to be sent in a message (and thus needs to have a valid hash) */
export type OutgoingQuote = QuoteEntity & {hash: Uint8Array};

type TextMessagePayload = {
  conversation: Conversation;
  linkPreview?: LinkPreviewUploadedContent;
  mentions?: MentionEntity[];
  message: string;
  messageId?: string;
  quote?: OutgoingQuote;
};
type EditMessagePayload = TextMessagePayload & {originalMessageId: string};

type MultipartMessagePayload = TextMessagePayload & {
  attachments: MultiPartContent['attachments'];
};

type EditMultiPartMessagePayload = MultipartMessagePayload & {originalMessageId: string};

const enum SendAndInjectSendingState {
  FAILED = 'FAILED',
}

type SendAndInjectResult = Omit<SendResult, 'state'> & {state: MessageSendingState | SendAndInjectSendingState};

/** A message that has already been stored in DB and has a primary key */
type StoredMessage = Message & {primary_key: string};
type StoredContentMessage = ContentMessage & {primary_key: string};

type AssetMetadataMessage = {message: GenericMessage; metaData: FileMetaDataContent};

export class MessageRepository {
  private readonly logger: Logger;
  private readonly eventService: EventService;
  private readonly event_mapper: EventMapper;
  private isBlockingNotificationHandling: boolean;
  private onClientMismatch?: ClientMismatchHandlerFn;

  private get coreServices(): NonNullable<Core['service']> {
    const coreServices = this.core.service;
    if (isUndefined(coreServices)) {
      throw new Error('Core services are not initialized');
    }

    return coreServices;
  }

  constructor(
    private readonly conversationRepositoryProvider: () => ConversationRepository,
    private readonly cryptography_repository: CryptographyRepository,
    private readonly eventRepository: EventRepository,
    private readonly propertyRepository: PropertiesRepository,
    private readonly serverTimeHandler: ServerTimeHandler,
    private readonly userRepository: UserRepository,
    private readonly assetRepository: AssetRepository,
    private readonly audioRepository: AudioRepository,
    private readonly translate: Translate,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly userState = container.resolve(UserState),
    private readonly clientState = container.resolve(ClientState),
    private readonly conversationState = container.resolve(ConversationState),
    private readonly teamState = container.resolve(TeamState),
    private readonly core = container.resolve(Core),
  ) {
    this.logger = getLogger('MessageRepository');

    this.eventService = eventRepository.eventService;
    this.event_mapper = new EventMapper(undefined, this.translate);

    this.isBlockingNotificationHandling = true;

    this.initSubscriptions();
  }

  private get conversationService(): ConversationService {
    return this.coreServices.conversation;
  }

  private initSubscriptions(): void {
    amplify.subscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, this.setNotificationHandlingState);
    amplify.subscribe(WebAppEvents.USER.SET_AVAILABILITY, this.sendAvailabilityStatus);
  }

  /**
   * Will set a handler when sending message reports a client mismatch
   * @param onClientMismatch - The function to be called when there is a mismatch. If this function resolves to 'false' then the sending will be cancelled
   * @return void
   */
  public setClientMismatchHandler(onClientMismatch: ClientMismatchHandlerFn): void {
    this.onClientMismatch = onClientMismatch;
  }

  /**
   * Triggers the handler for mismatch. Can be used if a mismatch is triggered from outside the MessageRepository
   *
   * @param conversation
   * @param mismatch
   */
  public async updateMissingClients(
    conversation: Conversation,
    allClients: QualifiedUserClients,
    consentType?: CONSENT_TYPE,
  ): Promise<boolean | undefined> {
    const mismatch = {missing: allClients} as MessageSendingStatus;
    return this.onClientMismatch?.(mismatch, conversation, false, consentType);
  }

  /**
   * Set the notification handling state.
   *
   * @note Temporarily do not allow sending messages when handling the notification stream
   * @param handlingState State of the notifications stream handling
   */
  private readonly setNotificationHandlingState = (handlingState: NOTIFICATION_HANDLING_STATE): void => {
    const updatedHandlingState = handlingState !== NOTIFICATION_HANDLING_STATE.WEB_SOCKET;

    if (this.isBlockingNotificationHandling !== updatedHandlingState) {
      this.isBlockingNotificationHandling = updatedHandlingState;
    }
  };

  /**
   * Send ping in specified conversation.
   * @param conversationEntity Conversation to send knock in
   * @returns Resolves after sending the knock
   */
  public async sendPing(conversation: Conversation): Promise<SendAndInjectResult> {
    const ping = MessageBuilder.buildPingMessage({
      expectsReadConfirmation: this.expectReadReceipt(conversation),
      hotKnock: false,
      legalHoldStatus: conversation.legalHoldStatus(),
    });

    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.audioRepository.play(AudioType.OUTGOING_PING);
    });
    return this.sendAndInjectMessage(ping, conversation, {enableEphemeral: true});
  }

  /**
   * @see https://wearezeta.atlassian.net/wiki/spaces/CORE/pages/300351887/Using+federation+environments
   * @see https://github.com/wireapp/wire-docs/tree/master/src/understand/federation
   * @see https://docs.wire.com/understand/federation/index.html
   */
  private async sendText(
    {conversation, message, mentions = [], linkPreview, quote, messageId}: TextMessagePayload,
    options?: {syncTimestamp?: boolean},
    isNewTextMessage = false,
  ): Promise<SendAndInjectResult> {
    const textMessage = MessageBuilder.buildTextMessage(
      this.decorateTextMessage(
        {
          text: message,
        },
        conversation,
        {linkPreview, mentions, quote},
      ),
      messageId,
    );

    if (!isNewTextMessage || !isNonEmptyString(this.clientState.currentClient?.id)) {
      return this.sendAndInjectMessage(textMessage, conversation, {...options, enableEphemeral: true});
    }

    return this.sendTextWithReliableInMemoryStatus(textMessage, conversation, {
      ...options,
      enableEphemeral: true,
    });
  }

  private createAddedMessageWaiter(conversation: Conversation, messageId: string): AddedMessageWaiter {
    let resolveMessage: ((messageEntity: Message) => void) | undefined;
    let isDisposed = false;

    const messagePromise = new Promise<Message>((resolve): void => {
      resolveMessage = resolve;
    });

    function dispose(): void {
      if (!isDisposed) {
        isDisposed = true;
        amplify.unsubscribe(WebAppEvents.CONVERSATION.MESSAGE.ADDED, onMessageAdded);
      }
    }

    function onMessageAdded(messageEntity: Message): void {
      const isMatchingMessage = messageEntity.id === messageId && messageEntity.conversation_id === conversation.id;

      if (isMatchingMessage && !isUndefined(resolveMessage)) {
        dispose();
        resolveMessage(messageEntity);
      }
    }

    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.ADDED, onMessageAdded);

    return {dispose, messagePromise};
  }

  private async sendTextWithReliableInMemoryStatus(
    textMessage: GenericMessage,
    conversation: Conversation,
    options: MessageSendingOptions & {enableEphemeral: true; syncTimestamp?: boolean},
  ): Promise<SendAndInjectResult> {
    const addedMessageWaiter = this.createAddedMessageWaiter(conversation, textMessage.messageId);

    try {
      const sendResult = await this.sendAndInjectMessage(textMessage, conversation, options);

      if (sendResult.state === MessageSendingState.OUTGOING_SENT) {
        const messageEntity = await addedMessageWaiter.messagePromise;
        if (messageEntity.status() === StatusType.SENDING) {
          const updatedStatus = messageEntity.readReceipts().length > 0 ? StatusType.SEEN : StatusType.SENT;
          messageEntity.status(updatedStatus);

          const shouldSynchronizeTimestamp = isUndefined(options.syncTimestamp) || options.syncTimestamp;
          if (shouldSynchronizeTimestamp) {
            const timestamp = new Date(sendResult.sentAt).getTime();
            if (!isNaN(timestamp)) {
              messageEntity.timestamp(timestamp);
              conversation.updateTimestampServer(timestamp, true);
              conversation.updateTimestamps(messageEntity);
            }
          }

          this.conversationRepositoryProvider().checkMessageTimer(messageEntity as ContentMessage);
        }
      }

      return sendResult;
    } finally {
      addedMessageWaiter.dispose();
    }
  }

  /**
   * @see https://wearezeta.atlassian.net/wiki/spaces/CORE/pages/300351887/Using+federation+environments
   * @see https://github.com/wireapp/wire-docs/tree/master/src/understand/federation
   * @see https://docs.wire.com/understand/federation/index.html
   */
  private async sendMultipartText(
    {conversation, message, messageId, attachments, linkPreview, mentions = [], quote}: MultipartMessagePayload,
    options?: {syncTimestamp?: boolean},
  ): Promise<SendAndInjectResult> {
    const text = this.decorateTextMessage(
      {
        text: message,
      },
      conversation,
      {linkPreview, mentions, quote},
    );
    const textMessage = MessageBuilder.buildMultipartMessage(attachments, text, messageId);

    return this.sendAndInjectMessage(textMessage, conversation, {...options, enableEphemeral: true});
  }

  private async sendEdit({
    conversation,
    message,
    messageId,
    originalMessageId,
    mentions = [],
    quote,
  }: EditMessagePayload): Promise<SendAndInjectResult> {
    const editMessage = MessageBuilder.buildEditedTextMessage(
      this.decorateTextMessage(
        {
          originalMessageId: originalMessageId,
          text: message,
        },
        conversation,
        {mentions, quote},
      ),
      messageId,
    );

    return this.sendAndInjectMessage(editMessage, conversation, {syncTimestamp: false});
  }

  private async sendEditMultiPart({
    attachments,
    conversation,
    message,
    messageId,
    originalMessageId,
    mentions = [],
    quote,
  }: EditMultiPartMessagePayload): Promise<SendAndInjectResult> {
    const editedMessage = MessageBuilder.buildEditedMultipartMessage(
      attachments,
      this.decorateTextMessage(
        {
          originalMessageId: originalMessageId,
          text: message,
        },
        conversation,
        {mentions, quote},
      ),
      originalMessageId,
      messageId,
    );
    return this.sendAndInjectMessage(editedMessage, conversation, {syncTimestamp: false});
  }

  private decorateTextMessage<T extends TextContent | EditedTextContent>(
    baseMessage: T,
    conversation: Conversation,
    {
      mentions = [],
      quote,
      linkPreview,
    }: {
      linkPreview?: LinkPreviewUploadedContent;
      mentions: MentionEntity[];
      quote?: OutgoingQuote;
    },
  ): T {
    const quoteData = isUndefined(quote)
      ? undefined
      : {quotedMessageId: quote.messageId, quotedMessageSha256: new Uint8Array(quote.hash)};

    return new TextContentBuilder(baseMessage)
      .withMentions(
        mentions.map(mention => {
          return {
            length: mention.length,
            qualifiedUserId: mention.userQualifiedId,
            start: mention.startIndex,
            userId: mention.userId,
          };
        }),
      )
      .withQuote(quoteData)
      .withLinkPreviews(!isUndefined(linkPreview) ? [linkPreview] : [])
      .withReadConfirmation(this.expectReadReceipt(conversation))
      .withLegalHoldStatus(conversation.legalHoldStatus())
      .build();
  }

  /**
   * Send text message with link preview in specified conversation.
   *
   * @param conversation Conversation that should receive the message
   * @param textMessage Plain text message
   * @param mentions Mentions part of the message
   * @param QuoteEntity Quoted message
   * @returns Resolves after sending the message
   */
  public async sendTextWithLinkPreview({
    conversation,
    textMessage,
    mentions,
    QuoteEntity,
    messageId,
    attachments,
  }: {
    conversation: Conversation;
    textMessage: string;
    mentions: MentionEntity[];
    QuoteEntity?: OutgoingQuote;
    messageId?: string;
    attachments?: MultiPartContent['attachments'];
  }): Promise<void> {
    const textPayload = {
      conversation,
      mentions,
      message: textMessage,
      quote: QuoteEntity,
      // We set the id explicitely in order to be able to override the message if we generate a link preview
      // Similarly, we provide that same id when we retry to send a failed message in order to override the original
      messageId: messageId ?? createUuid(),
    };

    let state;
    if (isNonEmptyArray(attachments)) {
      state = (await this.sendMultipartText({...textPayload, attachments})).state;
    } else {
      state = (await this.sendText(textPayload, undefined, isUndefined(messageId))).state;
    }

    if (state !== MessageSendingState.CANCELED) {
      await this.handleLinkPreview(textPayload, conversation.qualifiedId);
    }
  }

  /**
   * Send edited message in specified conversation.
   *
   * @param conversation Conversation entity
   * @param textMessage Edited plain text message
   * @param originalMessage Original message entity
   * @param mentions Mentions as part of the message
   * @returns Resolves after sending the message
   */
  public async sendMessageEdit(
    conversation: Conversation,
    textMessage: string,
    originalMessage: ContentMessage,
    mentions: MentionEntity[],
  ): Promise<OtrMessage | void> {
    const hasDifferentText = isTextDifferent(originalMessage, textMessage);
    const hasDifferentMentions = areMentionsDifferent(originalMessage, mentions);
    const wasEdited = hasDifferentText || hasDifferentMentions;

    if (!wasEdited) {
      throw new ConversationError(
        ConversationError.TYPE.NO_MESSAGE_CHANGES,
        ConversationError.MESSAGE.NO_MESSAGE_CHANGES,
      );
    }

    const originalMessageId = originalMessage.id;
    const messagePayload = {
      attachments: originalMessage
        .getMultipartAssets()
        .map(multipart => {
          return multipart.attachments?.() ?? [];
        })
        .flat()
        .filter(Boolean),
      conversation,
      mentions,
      message: textMessage,
      messageId: createUuid(), // We set the id explicitely in order to be able to override the message if we generate a link preview
      originalMessageId,
    };

    // We cancel the sending of the link preview if the user has edited the message
    // It prevents from sending a link preview for a message that has been replaced by another one
    cancelSendingLinkPreview(originalMessageId);
    try {
      const {state} = originalMessage.hasMultipartAsset()
        ? await this.sendEditMultiPart(messagePayload)
        : await this.sendEdit(messagePayload);
      if (state !== MessageSendingState.CANCELED) {
        await this.handleLinkPreview(messagePayload, conversation.qualifiedId);
      }
    } finally {
      clearLinkPreviewSendingState(originalMessageId);
    }
  }

  private async handleLinkPreview(
    textPayload: TextMessagePayload & {messageId: string},
    conversationId: QualifiedId,
  ): Promise<void> {
    // check if the user actually wants to send link previews
    if (
      !isTruthy(this.propertyRepository.getPreference(PROPERTIES_TYPE.PREVIEWS.SEND)) ||
      !Config.getConfig().FEATURE.ALLOW_LINK_PREVIEWS
    ) {
      return;
    }

    const shouldSendLinkPreview = shouldSendLinkPreviewForMessage(textPayload.messageId);

    if (!shouldSendLinkPreview) {
      return;
    }

    const linkPreview = await getLinkPreviewFromString(textPayload.message);
    if (!isUndefined(linkPreview)) {
      const isAuditLogEnabled = this.teamState.isAuditLogEnabled();

      // If we detect a link preview, then we go on and send a new message (that will override the initial message) containing the link preview
      await this.sendText(
        {
          ...textPayload,
          linkPreview: !isUndefined(linkPreview.image)
            ? await this.coreServices.linkPreview.uploadLinkPreviewImage(
                linkPreview as LinkPreviewContent,
                conversationId,
                isAuditLogEnabled,
              )
            : linkPreview,
        },
        {syncTimestamp: false},
      );
    }
  }

  /**
   * Send a specific GIF to a conversation.
   *
   * @param conversationEntity Conversation to send message in
   * @param url URL of giphy image
   * @param tag tag tag used for gif search
   * @param QuoteEntity Quote as part of the message
   * @returns Resolves when the gif was posted
   */
  public async sendGif(
    conversationEntity: Conversation,
    url: string,
    tag: string | number | Record<string, string>,
    QuoteEntity?: OutgoingQuote,
  ): Promise<void> {
    if (!isTruthy(tag)) {
      tag = this.translate('extensionsGiphyRandom');
    }

    const blob = await loadUrlBlob(url);
    const textMessage = this.translate('extensionsGiphyMessage', {tag: tag as string | number}, {}, true);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.sendText({conversation: conversationEntity, message: textMessage, quote: QuoteEntity});
    });
    return this.uploadImages(conversationEntity, [blob]);
  }

  /**
   * Post images to a conversation.
   *
   * @param conversationEntity Conversation to post the images
   */
  public uploadImages(conversationEntity: Conversation, images: Blob[]): void {
    this.uploadFiles(conversationEntity, images, true);
  }

  /**
   * Post files to a conversation.
   *
   * @param conversationEntity Conversation to post the files
   * @param files files
   * @param asImage whether or not the file should be treated as an image
   */
  public uploadFiles(conversationEntity: Conversation, files: Blob[], asImage?: boolean): void {
    if (this.canUploadAssetsToConversation(conversationEntity)) {
      for (const file of Array.from(files)) {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.uploadFile(conversationEntity, file, asImage);
        });
      }
    }
  }

  /**
   * Can user upload assets to conversation.
   * @param conversationEntity Conversation to check
   * @returns Can assets be uploaded
   */
  private canUploadAssetsToConversation(conversationEntity: Conversation): boolean {
    return (
      !isNullOrUndefined(conversationEntity) &&
      !conversationEntity.isRequest() &&
      !conversationEntity.isSelfUserRemoved()
    );
  }

  /**
   * Post file to a conversation using v3
   *
   * @param conversation Conversation to post the file
   * @param file File object
   * @param asImage whether or not the file should be treated as an image
   * @param originalId Id of the messsage currently in db, necessary to replace the original message
   * @returns Resolves when file was uploaded
   */
  private async uploadFile(
    conversation: Conversation,
    file: Blob,
    asImage: boolean = false,
    originalId?: string,
  ): Promise<EventRecord | void> {
    const uploadStarted = Date.now();
    const beforeUnload = (event: Event): void => {
      event.preventDefault();
    };

    window.addEventListener('beforeunload', beforeUnload);
    const assetMetadata = await this.createAssetMetadata(conversation, file, asImage, originalId);

    if (isNull(assetMetadata)) {
      window.removeEventListener('beforeunload', beforeUnload);
      return;
    }

    const {message, metaData} = assetMetadata;
    const {messageId} = message;

    try {
      const {state} = await this.sendAssetRemotedata(conversation, file, messageId, asImage, metaData);

      if (state === SendAndInjectSendingState.FAILED) {
        await this.storeFileInDb(conversation, messageId, file);
        return;
      }

      if (state === MessageSendingState.CANCELED) {
        // The user has canceled the upload, no need to do anything else
        return;
      }

      const uploadDuration = (Date.now() - uploadStarted) / TIME_IN_MILLIS.SECOND;
      this.logger.info(`Finished to upload asset for conversation'${conversation.id} in ${uploadDuration}`);
    } catch (error: unknown) {
      if (error instanceof RequestCancellationError) {
        return;
      }
      this.logger.error(`Failed to upload asset for conversation '${conversation.id}': ${(error as Error).message}`, {
        error,
      });
      const messageEntity = await this.getMessageInConversationById(conversation, messageId);
      await this.sendAssetUploadFailed(conversation, messageEntity.id);
      return this.updateMessageAsUploadFailed(messageEntity);
    } finally {
      window.removeEventListener('beforeunload', beforeUnload);
    }
  }

  /**
   * Retry sending a file to a conversation when the original message failed to be sent
   *
   * @param conversation Conversation to post the file
   * @param file File object
   * @param asImage whether or not the file should be treated as an image
   * @param originalId Id of the messsage currently in db, necessary to replace the original message
   * @returns Resolves when file was uploaded
   */
  public async retryUploadFile(
    conversation: Conversation,
    file: Blob,
    asImage: boolean = false,
    originalId: string,
  ): Promise<EventRecord | void> {
    await this.uploadFile(conversation, file, asImage, originalId);
  }

  /**
   * Store a file in offline db to be able to send it later
   *
   * @param conversation Conversation to post the file
   * @param file File object to be stored in db
   * @param messageId Id of the messsage in db to update
   * @returns Resolves when database was updated
   */
  private async storeFileInDb(
    conversation: Conversation,
    messageId: string,
    file: Blob,
  ): Promise<IdentifiedUpdatePayload | undefined> {
    try {
      const messageEntity = await this.getMessageInConversationById(conversation, messageId);
      messageEntity.fileData(file);
      return this.eventService.updateEvent(messageEntity.primary_key, {
        fileData: file,
      });
    } catch (error: unknown) {
      if ((error as any).type !== ConversationError.TYPE.MESSAGE_NOT_FOUND) {
        throw error;
      }
    }
    return undefined;
  }

  /**
   * Update asset in UI and DB as failed
   *
   * @param message_et Message to update
   * @param reason Failure reason
   * @returns Resolves when the message was updated
   */
  private async updateMessageAsUploadFailed(
    message_et: StoredMessage,
    reason = AssetTransferState.UPLOAD_FAILED,
  ): Promise<EventRecord | undefined> {
    if (!message_et.isContent()) {
      throw new Error(`Tried to update wrong message type as upload failed '${(message_et as any).super_type}'`);
    }

    const asset_et = message_et.getFirstAsset() as FileAsset;
    if (!isNullOrUndefined(asset_et)) {
      if (!asset_et.isDownloadable()) {
        throw new Error(`Tried to update message with wrong asset type as upload failed '${asset_et.type}'`);
      }
      asset_et.status(reason);
      asset_et.upload_failed_reason(Asset.NotUploaded.FAILED);
    }

    return this.eventService.updateEventAsUploadFailed(message_et.primary_key, reason);
  }

  /**
   * Get Cells assets' attachments ids from a message.
   *
   * @param messageEntity Message to get attachments from
   * @returns Array of attachment ids
   */
  public getCellsAssetAttachmentIds(messageEntity: Message): string[] {
    if (!isFunction(messageEntity.hasMultipartAsset) || !messageEntity.isContent()) {
      return [];
    }

    const multipartAsset = messageEntity.getFirstAsset();
    if (isUndefined(multipartAsset) || !multipartAsset.isMultipart()) {
      return [];
    }

    const attachments = multipartAsset.attachments?.() ?? [];
    const cellsAttachmentsIds = attachments.flatMap(attachment => {
      return isNonEmptyString(attachment.cellAsset?.uuid) ? [attachment.cellAsset.uuid] : [];
    });

    return cellsAttachmentsIds;
  }

  /**
   * Create asset metadata message to specified conversation.
   */
  private async createAssetMetadata(
    conversation: Conversation,
    file: File | Blob,
    allowImageDetection?: boolean,
    originalId?: string,
  ): Promise<AssetMetadataMessage | null> {
    try {
      const metadata = await buildMetadata(file, this.fireAndForgetInvoker);
      const meta = {
        audio: isAudio(file) && !isUndefined(metadata) ? metadata : null,
        video: isVideo(file) && !isUndefined(metadata) ? metadata : null,
        image: allowImageDetection === true && isImage(file) && !isUndefined(metadata) ? metadata : null,
        length: file.size,
        name: (file as File).name,
        type: file.type,
      } as FileMetaDataContent;

      const message = MessageBuilder.buildFileMetaDataMessage({metaData: meta as FileMetaDataContent}, originalId);
      this.assetRepository.addToProcessQueue(message, conversation.id);
      return {message, metaData: meta as FileMetaDataContent};
    } catch (error: unknown) {
      this.logger.error('Error while building metadata for asset', {error});
      const logMessage = `Couldn't render asset preview from metadata. Asset might be corrupt: ${
        (error as Error).message
      }`;
      this.logger.warn(logMessage, {error});
      return null;
    }
  }

  private async sendAssetRemotedata(
    conversation: Conversation,
    file: Blob,
    messageId: string,
    asImage: boolean,
    meta: FileMetaDataContent,
  ): Promise<SendAndInjectResult> {
    const isAuditLogEnabled = this.teamState.isAuditLogEnabled();

    const auditData: AssetAuditData | undefined = isAuditLogEnabled
      ? {
          conversationId: conversation.qualifiedId,
          filename: meta.name,
          filetype: meta.type,
        }
      : undefined;

    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Self user is not available');
    }

    const retention = this.assetRepository.getAssetRetention(selfUser, conversation);
    const options = {
      legalHoldStatus: conversation.legalHoldStatus(),
      public: true,
      retention,
      ...(isAuditLogEnabled && {auditData}),
    };

    const asset = await this.assetRepository.uploadFile(file, messageId, options, isAuditLogEnabled);

    const metadata = asImage ? ((await buildMetadata(file, this.fireAndForgetInvoker)) as ImageMetadata) : undefined;
    const commonMessageData = {
      asset: asset,
      expectsReadConfirmation: this.expectReadReceipt(conversation),
    };

    const assetMessage = !isUndefined(metadata)
      ? MessageBuilder.buildImageMessage(
          {
            ...commonMessageData,
            image: metadata,
          },
          messageId,
        )
      : MessageBuilder.buildFileDataMessage(
          {
            metaData: meta,
            preview: asset.preview,
            ...commonMessageData,
            file: {data: Buffer.from(await file.arrayBuffer())},
          },
          messageId,
        );

    return this.sendAndInjectMessage(assetMessage, conversation, {enableEphemeral: true});
  }

  /**
   * Send asset upload failed message to specified conversation.
   *
   * @param conversation Conversation that should receive the file
   * @param messageId ID of the metadata message
   * @param reason Cause for the failed upload (optional)
   * @returns Resolves when the asset failure was sent
   */
  private sendAssetUploadFailed(
    conversation: Conversation,
    messageId: string,
    reason = Asset.NotUploaded.FAILED,
  ): Promise<SendAndInjectResult> {
    const payload = MessageBuilder.buildFileAbortMessage({reason}, messageId);

    return this.sendAndInjectMessage(payload, conversation);
  }

  /**
   * Will request user permission before sending a message in case the conversation is in a degraded state
   *
   * @param conversation The conversation to send the message in
   * @returns Resolves to true if the message can be sent, false if the user didn't give their permission
   */
  async requestUserSendingPermission(
    conversation: Conversation,
    showLegalHoldWarning: boolean,
    consentType: CONSENT_TYPE = CONSENT_TYPE.MESSAGE,
  ): Promise<boolean> {
    const conversationDegraded = conversation.verification_state() === ConversationVerificationState.DEGRADED;
    if (showLegalHoldWarning) {
      return showLegalHoldWarningModal(conversation, conversationDegraded, this.translate)
        .then(() => {
          return true;
        })
        .catch(() => {
          return false;
        });
    }
    if (!conversationDegraded) {
      return true;
    }

    const users = conversation.getUsersWithUnverifiedClients();
    const userNames = joinNames(users, this.translate, Declension.NOMINATIVE);
    const titleSubstitutions = capitalizeFirstChar(userNames);

    const [actionString, messageString] = {
      [CONSENT_TYPE.INCOMING_CALL]: [
        this.translate('modalConversationNewDeviceIncomingCallAction'),
        this.translate('modalConversationNewDeviceIncomingCallMessage'),
      ],
      [CONSENT_TYPE.OUTGOING_CALL]: [
        this.translate('modalConversationNewDeviceOutgoingCallAction'),
        this.translate('modalConversationNewDeviceOutgoingCallMessage'),
      ],
      [CONSENT_TYPE.MESSAGE]: [
        this.translate('modalConversationNewDeviceAction'),
        this.translate('modalConversationNewDeviceMessage'),
      ],
    }[consentType];

    const baseTitle =
      users.length > 1
        ? this.translate('modalConversationNewDeviceHeadlineMany', {users: titleSubstitutions})
        : this.translate('modalConversationNewDeviceHeadlineOne', {user: titleSubstitutions});
    const titleString = users[0].isMe
      ? this.translate('modalConversationNewDeviceHeadlineYou', {user: titleSubstitutions})
      : baseTitle;

    return new Promise(resolve => {
      const options = {
        close: () => {
          return resolve(false);
        },
        primaryAction: {
          action: () => {
            conversation.verification_state(ConversationVerificationState.UNVERIFIED);
            resolve(true);
          },
          text: actionString,
        },
        text: {
          message: messageString,
          title: titleString,
        },
      };

      PrimaryModal.show(PrimaryModal.type.CONFIRM, options, `degraded-${conversation.id}`, this.translate);
    });
  }

  /**
   * Will send a generic message using @wireapp/code
   *
   * @param payload - the OTR message payload to send
   * @param conversation - the conversation the message should be sent to
   * @param options
   * @param options.syncTimestamp should the message timestamp be synchronized with backend response timestamp
   * @param options.nativePush use nativePush for sending to mobile devices
   * @param options.recipients can be used to target specific users of the conversation. Will send to all the conversation participants if not defined
   * @param options.skipSelf do not forward this message to self user (will not encrypt and send to all self clients)
   * @param options.skipInjection do not inject message in the event repository (will skip all the event handling pipeline)
   */
  private async sendAndInjectMessage(
    message: GenericMessage,
    conversation: Conversation,
    {
      syncTimestamp = true,
      nativePush = true,
      enableEphemeral = false,
      targetMode,
      recipients,
      skipSelf,
      skipInjection,
      silentDegradationWarning,
      consentType = CONSENT_TYPE.MESSAGE,
    }: MessageSendingOptions & {
      enableEphemeral?: boolean;
      silentDegradationWarning?: boolean;
      skipInjection?: boolean;
      skipSelf?: boolean;
      syncTimestamp?: boolean;
      targetMode?: MessageTargetMode;
      consentType?: CONSENT_TYPE;
    } = {
      syncTimestamp: true,
    },
  ): Promise<SendAndInjectResult> {
    const messageTimer = conversation.messageTimer();
    const payload =
      enableEphemeral && isNumber(messageTimer) && messageTimer !== 0
        ? MessageBuilder.wrapInEphemeral(message, messageTimer)
        : message;

    const injectOptimisticEvent = async (): Promise<boolean> => {
      if (skipInjection !== true) {
        const clientId = this.clientState.currentClient?.id;

        if (!isNonEmptyString(clientId)) {
          this.logger.error('No current client id found, cannot send message optimistically');
          return true;
        }

        const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
        const selfUser = this.userState.self();
        if (isUndefined(selfUser)) {
          throw new Error('No self user found, cannot send message optimistically');
        }
        const optimisticEvent = EventBuilder.buildMessageAdd({
          conversationEntity: conversation,
          currentTimestamp,
          senderId: selfUser.id,
          clientId,
        });
        this.trackContributed(conversation, payload);
        const mappedEvent = (await this.cryptography_repository.cryptographyMapper.mapGenericMessage(
          payload,
          optimisticEvent,
        )) as OptimisticMessageEvent;
        await this.eventRepository.injectEvent(mappedEvent);
      }
      return silentDegradationWarning === true
        ? true
        : this.requestUserSendingPermission(conversation, false, consentType);
    };

    const handleSuccess = async ({sentAt, failedToSend}: SendResult): Promise<void> => {
      const injectDelta = 10; // we want to make sure the message is injected slightly before it was received by the backend
      const sentTimestamp = new Date(sentAt).getTime() - injectDelta;
      const preMessageTimestamp = new Date(sentTimestamp).toISOString();
      // Trigger an empty mismatch to check for users that have no devices and that could have been removed from the team
      await this.onClientMismatch?.({time: preMessageTimestamp}, conversation, silentDegradationWarning);
      if (skipInjection !== true) {
        await this.updateMessageAsSent(
          conversation,
          payload.messageId,
          syncTimestamp ? sentAt : undefined,
          failedToSend,
        );
      }
    };

    const conversationService = this.conversationService;
    // Configure ephemeral messages
    conversationService.messageTimer.setConversationLevelTimer(conversation.id, conversation.messageTimer());

    const sendOptions: Parameters<typeof conversationService.send>[0] = isMLSConversation(conversation)
      ? {
          groupId: conversation.groupId,
          payload,
          protocol: CONVERSATION_PROTOCOL.MLS,
          conversationId: conversation.qualifiedId,
        }
      : {
          conversationId: conversation.qualifiedId,
          nativePush,
          onClientMismatch: mismatch => {
            return this.onClientMismatch?.(mismatch, conversation, silentDegradationWarning);
          },
          payload,
          protocol: CONVERSATION_PROTOCOL.PROTEUS,
          targetMode,
          userIds: await this.generateRecipients(conversation, recipients, skipSelf),
        };

    const shouldProceedSending = await injectOptimisticEvent();
    if (!shouldProceedSending) {
      this.logger.info('User has canceled sending a message to a degraded conversation.');
      return {id: payload.messageId, sentAt: new Date().toISOString(), state: MessageSendingState.CANCELED};
    }

    try {
      if (isMLSConversation(conversation)) {
        this.logger.info('Sending message to a MLS conversation, ensuring conversation exists');
        await this.conversationRepositoryProvider().ensureConversationExists({
          conversationId: conversation.qualifiedId,
          groupId: conversation.groupId,
        });
      }
      const result = await this.conversationService.send(sendOptions);

      if (result.state === MessageSendingState.OUTGOING_SENT) {
        await handleSuccess(result);
      }
      return result;
    } catch (error: unknown) {
      await this.updateMessageAsFailed(conversation, payload.messageId, error);
      return {id: payload.messageId, sentAt: new Date().toISOString(), state: SendAndInjectSendingState.FAILED};
    }
  }

  public updateUserReactions(reactions: ReactionMap, userId: QualifiedId, reaction: ReactionType): string {
    const userReactions = reactions
      .filter(([, users]) => {
        return users.some(user => {
          return matchQualifiedIds(user, userId);
        });
      })
      .map(([reaction]) => {
        return reaction;
      });
    const updatedReactions = userReactions.includes(reaction)
      ? userReactions.filter(existingReaction => {
          return existingReaction !== reaction;
        })
      : [...userReactions, reaction];
    return updatedReactions.join(',');
  }

  public toggleReaction(
    conversationEntity: Conversation,
    message_et: ContentMessage,
    reaction: string,
    userId: QualifiedId,
  ): Promise<SendAndInjectResult> | null {
    if (conversationEntity.isSelfUserRemoved()) {
      return null;
    }
    const updatedReactions = this.updateUserReactions(message_et.reactions(), userId, reaction);
    return this.sendReactions(conversationEntity, message_et, updatedReactions);
  }

  /** Select a safe Proteus route before the scheduler records an attempt or replaces any session. */
  prepareSessionRepair(userId: QualifiedId, clientId: string): (() => Promise<void>) | undefined {
    const self = this.userState.self();
    const user = [self, ...this.userState.users()].find(candidate => {
      return matchQualifiedIds(candidate, userId);
    });
    const hasClient = user?.devices().some(device => {
      return device.id === clientId;
    });
    if (hasClient !== true || self.hasPendingLegalHold()) {
      return undefined;
    }

    const isSelf = matchQualifiedIds(self, userId);
    const conversation = this.conversationState
      .conversations()
      .filter(candidate => {
        if (
          (!isProteusConversation(candidate) && !isMixedConversation(candidate)) ||
          candidate.isSelfUserRemoved() ||
          candidate.isRequest() ||
          candidate.verification_state() === ConversationVerificationState.DEGRADED
        ) {
          return false;
        }
        return isSelf
          ? isSelfConversation(candidate)
          : (candidate.is1to1() || candidate.isGroup()) &&
              candidate.participating_user_ids().some(participant => {
                return matchQualifiedIds(participant, userId);
              });
      })
      .toSorted((left, right) => {
        if (left.is1to1() !== right.is1to1()) {
          return left.is1to1() ? -1 : 1;
        }
        return right.last_event_timestamp() - left.last_event_timestamp();
      })[0];
    if (conversation === undefined) {
      return undefined;
    }
    return () => {
      return this.resetSession(userId, clientId, conversation);
    };
  }

  async resetSession(userId: QualifiedId, clientId: string, conversation: Conversation): Promise<void> {
    this.logger.info(`Resetting session with client '${clientId}' of user '${userId.id}'.`);

    try {
      const fingerprint = await this.cryptography_repository.getRemoteFingerprint(userId, clientId);
      // We delete the stored session so that it can be recreated later on
      await this.cryptography_repository.deleteSession(userId, clientId);
      // Generating the fingerprint will regenerate the session
      const newFingerPrint = await this.cryptography_repository.getRemoteFingerprint(userId, clientId);
      if (fingerprint !== newFingerPrint) {
        // unverify the client entity in case the fingerprint has changed during the session reset
        this.logger.warn('identity of device has changed');
        const device = this.userRepository
          .findUserById(userId)
          ?.devices()
          .find(device => {
            return device.id === clientId;
          });

        device?.meta.isVerified(false);
        // Will trigger the conversation verification handler
        amplify.publish(WebAppEvents.USER.CLIENTS_UPDATED, userId);
      }
      return await this.sendSessionReset(userId, clientId, conversation);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : error;
      const logMessage = `Failed to reset session for client '${clientId}' of user '${userId.id}': ${message}`;
      this.logger.warn(logMessage, {error});
      throw error;
    }
  }

  /**
   * Sending a message to the remote end of a session reset.
   *
   * @note When we reset a session then we must inform the remote client about this action. It sends a ProtocolBuffer message
   *  to the remote client, which renders a session-reset system message. This message only needs to be sent to the affected
   *  remote client, therefore we force the message sending.
   *
   * @param userId User ID
   * @param clientId Client ID
   * @param conversation The conversation to send the message in
   * @returns Resolves after sending the session reset
   */
  private async sendSessionReset(userId: QualifiedId, clientId: string, conversation: Conversation): Promise<void> {
    const sessionReset = MessageBuilder.buildSessionResetMessage();

    const userClient = {[userId.domain]: {[userId.id]: [clientId]}};
    await this.conversationService.send({
      conversationId: conversation.qualifiedId,
      payload: sessionReset,
      protocol: CONVERSATION_PROTOCOL.PROTEUS,
      targetMode: MessageTargetMode.USERS_CLIENTS,
      userIds: userClient, // we target this message to the specific client of the user (no need for mismatch handling here)
    });
  }

  /**
   * Send a read receipt for the last message in a conversation.
   */
  sendReadReceipt(conversationEntity: Conversation, messageEntity: Message, moreMessageEntities: Message[] = []): void {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.sendConfirmationStatus(conversationEntity, messageEntity, Confirmation.Type.READ, moreMessageEntities);
    });
  }

  /**
   * Send confirmation for a content message in specified conversation.
   *
   * @param conversationEntity Conversation that content message was received in
   * @param messageEntity Message for which to acknowledge receipt
   * @param type The type of confirmation to send
   * @param moreMessageEntities More messages to send a read receipt for
   */
  async sendConfirmationStatus(
    conversationEntity: Conversation,
    messageEntity: Message,
    type: Confirmation.Type,
    moreMessageEntities: Message[] = [],
  ): Promise<void> {
    if (type === Confirmation.Type.READ && !supportsReadReceipts(conversationEntity)) {
      return;
    }

    const typeToConfirm = arrayIncludes(EventTypeHandling.CONFIRM, messageEntity.type);

    if (messageEntity.user().isMe || !typeToConfirm) {
      return;
    }

    if (type === Confirmation.Type.DELIVERED) {
      const otherUserIn1To1 = conversationEntity.is1to1();
      const CONFIRMATION_THRESHOLD = ConversationRepository.CONFIG.CONFIRMATION_THRESHOLD;
      const withinThreshold = messageEntity.timestamp() >= Date.now() - CONFIRMATION_THRESHOLD;

      if (!otherUserIn1To1 || !withinThreshold) {
        return;
      }
    }
    const moreMessageIds = isNonEmptyArray(moreMessageEntities)
      ? moreMessageEntities.map(entity => {
          return entity.id;
        })
      : undefined;
    const confirmationMessage = MessageBuilder.buildConfirmationMessage({
      firstMessageId: messageEntity.id,
      moreMessageIds,
      type,
    });

    const sendingOptions = {
      nativePush: false,
      recipients: [messageEntity.qualifiedFrom],
      silentDegradationWarning: true, // We do not show the degradation popup in case of a confirmation
      targetMode: MessageTargetMode.USERS,
    };
    const {state} = await this.sendAndInjectMessage(confirmationMessage, conversationEntity, sendingOptions);
    if (state === MessageSendingState.CANCELED) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.sendAndInjectMessage(confirmationMessage, conversationEntity, {
          ...sendingOptions,
          // If the message was auto cancelled because of a mismatch, we will force sending the message only to the clients we know of (ignoring unverified clients)
          targetMode: MessageTargetMode.USERS_CLIENTS,
        });
      });
    }
  }

  /**
   * Send reaction to a content message in specified conversation.
   * @param conversation Conversation to send reaction in
   * @param messageEntity Message to react to
   * @param reactionType Reaction
   * @returns Resolves after sending the reaction
   */

  private async sendReactions(
    conversation: Conversation,
    messageEntity: Message,
    reactions: ReactionType,
  ): Promise<SendAndInjectResult> {
    const reaction = MessageBuilder.buildReactionMessage({originalMessageId: messageEntity.id, type: reactions});

    return this.sendAndInjectMessage(reaction, conversation);
  }

  public async sendInCallEmoji(conversation: Conversation, emojis: InCallEmojiType): Promise<SendAndInjectResult> {
    const emojisMessage = MessageBuilder.buildInCallEmojiMessage({emojis});

    return this.sendAndInjectMessage(emojisMessage, conversation);
  }

  public async sendInCallHandRaised(conversation: Conversation, isHandUp: boolean): Promise<SendAndInjectResult> {
    const handRaiseMessage = MessageBuilder.buildInCallHandRaiseMessage({isHandUp: isHandUp});

    return this.sendAndInjectMessage(handRaiseMessage, conversation);
  }

  private expectReadReceipt(conversationEntity: Conversation): boolean {
    if (!supportsReadReceipts(conversationEntity)) {
      return false;
    }

    if (conversationEntity.is1to1()) {
      const receiptMode = this.propertyRepository.receiptMode();

      return isNumber(receiptMode) && receiptMode !== 0;
    }

    if (isNonEmptyString(conversationEntity.teamId) && conversationEntity.isGroupOrChannel()) {
      const receiptMode = conversationEntity.receiptMode();

      return isNumber(receiptMode) && receiptMode !== 0;
    }

    return false;
  }

  /**
   * Delete message for everyone.
   *
   * @param conversation Conversation to delete message from
   * @param message Message to delete
   * @param targetedUsers target only a few users in the conversation. Will target all the participants if undefined
   * @returns Resolves when message was deleted
   */
  public async deleteMessageForEveryone(
    conversation: Conversation,
    message: Message,
    options: {
      targetedUsers?: QualifiedId[];
      /** will not wait for backend confirmation before actually deleting the message locally */
      optimisticRemoval?: boolean;
    } = {},
  ): Promise<void> {
    const conversationId = conversation.id;
    const messageId = message.id;

    // directly delete message from local database when status is sending
    if (message.status() === StatusType.SENDING) {
      await this.deleteMessageById(conversation, message.id);
    }

    try {
      if (!message.user().isMe && !isTruthy(message.ephemeral_expires())) {
        throw new ConversationError(ConversationError.TYPE.WRONG_USER, ConversationError.MESSAGE.WRONG_USER);
      }
      const userIds =
        options.targetedUsers ??
        conversation.allUserEntities().map(user => {
          if (isUndefined(user)) {
            throw new Error('Conversation member list contains an empty user');
          }

          return user.qualifiedId;
        });
      const payload = MessageBuilder.buildDeleteMessage({
        messageId: message.id,
      });
      await this.sendAndInjectMessage(payload, conversation, {
        recipients: userIds,
        // if we want optimistic removal, we can rely on the injection system that will handle the event and remove the message even before the message is sent
        skipInjection: options.optimisticRemoval !== true,
        // If there are recipients to the message, we only want to target those users (case of ephemeral messages that should be deleted in the sender's client and the user's own clients)
        targetMode: !isNullOrUndefined(userIds) ? MessageTargetMode.USERS : undefined,
      });
      if (options.optimisticRemoval !== true) {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.deleteMessageById(conversation, message.id);
        });
      }
    } catch (error: unknown) {
      const isConversationNotFound = isErrorWithCode(error) && error.code === HTTP_STATUS.NOT_FOUND;
      if (isConversationNotFound) {
        this.logger.warn(`Conversation '${conversationId}' not found. Deleting message for self user only.`);
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.deleteMessage(conversation, message);
        });
        return;
      }
      const logMessage = `Failed to delete message '${messageId}' in conversation '${conversationId}' for everyone`;
      this.logger.warn(logMessage, {error});
      throw error;
    }
  }

  /**
   * Delete message on your own clients.
   *
   * @param conversation Conversation to delete message from
   * @param message Message to delete
   * @returns Resolves when message was deleted
   */
  public async deleteMessage(conversation: Conversation, message: Message): Promise<void> {
    try {
      const payload = MessageBuilder.buildHideMessage({
        conversationId: conversation.id,
        messageId: message.id,
        qualifiedConversationId: conversation.qualifiedId,
      });

      await this.sendToSelfConversations(payload);
      await this.deleteMessageById(conversation, message.id);
    } catch (error: unknown) {
      this.logger.warn(`Failed to send delete message with id '${message.id}' for conversation '${conversation.id}'`, {
        error,
      });
      throw error;
    }
  }

  private async sendToSelfConversations(payload: GenericMessage): Promise<void> {
    const selfConversations = this.conversationState.getSelfConversations(
      supportsMLS() && this.teamState.isMLSEnabled(),
    );
    await Promise.all(
      selfConversations.map(selfConversation => {
        return this.sendAndInjectMessage(payload, selfConversation, {
          skipInjection: true,
        });
      }),
    );
  }

  /**
   * Update cleared of conversation using timestamp.
   */
  public async updateClearedTimestamp(conversation: Conversation): Promise<void> {
    const timestamp = conversation.getLastKnownTimestamp(this.serverTimeHandler.toServerTimestamp());
    if (!isNumber(timestamp) || timestamp === 0) {
      return;
    }
    const clearedTimestampMilliseconds = conversation.setTimestamp(timestamp, Conversation.TIMESTAMP_TYPE.CLEARED);

    if (isNumber(clearedTimestampMilliseconds) && clearedTimestampMilliseconds !== 0) {
      const payload = MessageBuilder.buildClearedMessage(conversation.qualifiedId);
      await this.sendToSelfConversations(payload);
    }
  }

  /**
   * Sends a buttonAction confirmation, a button was clicked without targeted messages.
   * @param conversation conversation where this button was clicked
   * @param message the composite message
   * @param buttonId the button selected id
   * @returns
   */
  async sendButtonAction(conversation: Conversation, message: CompositeMessage, buttonId: string): Promise<void> {
    if (conversation.isSelfUserRemoved()) {
      return;
    }

    const changes = message.getSelectionChange(buttonId);
    if (!isObject(changes)) {
      return;
    }

    const senderId = message.qualifiedFrom;
    const senderInConversation = conversation.participating_user_ets().some(user => {
      return matchQualifiedIds(senderId, user.qualifiedId);
    });

    if (!senderInConversation) {
      message.setButtonError(buttonId, this.translate('buttonActionError'));
      message.waitingButtonId(undefined);
      return;
    }

    const buttonMessage = MessageBuilder.buildButtonActionMessage({
      buttonId,
      referenceMessageId: message.id,
    });
    try {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.sendAndInjectMessage(buttonMessage, conversation, {
          nativePush: false,
          skipInjection: true,
        });
      });
      const messageEntity = await this.getMessageInConversationById(conversation, message.id);
      await this.eventService.updateEventSequentially({primary_key: messageEntity.primary_key, ...changes});
    } catch {
      message.waitingButtonId(undefined);
      return message.setButtonError(buttonId, this.translate('buttonActionError'));
    }
  }

  /**
   * Delete message from UI and database. Primary key is used to delete message in database.
   *
   * @param conversationEntity Conversation that contains the message
   * @param messageId ID of message to delete
   * @returns Resolves when message was deleted
   */
  public async deleteMessageById(conversationEntity: Conversation, messageId: string): Promise<number> {
    const isLastDeleted =
      conversationEntity.hasLastReceivedMessageLoaded() && conversationEntity.getNewestMessage()?.id === messageId;

    const deleteCount = await this.eventService.deleteEvent(conversationEntity.id, messageId);
    const previousMessage = conversationEntity.getNewestMessage();

    amplify.publish(WebAppEvents.CONVERSATION.MESSAGE.REMOVED, messageId, conversationEntity.id);

    const previousMessageTimestampMilliseconds = isLastDeleted ? previousMessage?.timestamp() : undefined;
    if (isNumber(previousMessageTimestampMilliseconds) && previousMessageTimestampMilliseconds !== 0) {
      conversationEntity.updateTimestamps(previousMessage, true);
    }

    return deleteCount;
  }

  private readonly sendAvailabilityStatus = async (availability: Availability.Type): Promise<void> => {
    const protoAvailability = new Availability({type: protoFromType(availability)});
    const genericMessage = new GenericMessage({
      [GenericMessageType.AVAILABILITY]: protoAvailability,
      messageId: createUuid(),
    });

    const sortedUsers = this.conversationState
      .connectedUsers()
      // For the moment, we do not want to send status in federated env
      // we can remove the filter when we actually want this feature in federated env (and we will need to implement federation for the core broadcastService)
      .filter(user => {
        return !user.isFederated;
      })
      .toSorted(({id: idA}, {id: idB}) => {
        return idA.localeCompare(idB, undefined, {sensitivity: 'base'});
      });
    const [members, other] = partition(sortedUsers, user => {
      return this.teamState.isInTeam(user);
    });
    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Self user is not available');
    }

    const users = [selfUser, ...members, ...other].slice(0, UserRepository.CONFIG.MAXIMUM_TEAM_SIZE_BROADCAST);

    const coreService = this.core.service;
    if (coreService === undefined) {
      throw new Error('Core service is not available');
    }

    await coreService.broadcast.broadcastGenericMessage(
      genericMessage,
      this.createRecipients(users),
      this.onClientMismatch,
    );
  };

  /**
   * Update message as sent in db and view.
   *
   * @param conversationEntity Conversation entity
   * @param eventJson Event object
   * @param isoDate If defined it will update event timestamp
   * @returns Resolves when sent status was updated
   */
  private async updateMessageAsSent(
    conversationEntity: Conversation,
    eventId: string,
    isoDate?: string,
    failedToSend?: SendResult['failedToSend'],
  ): Promise<IdentifiedUpdatePayload | undefined> {
    try {
      const messageEntity = await this.getMessageInConversationById(conversationEntity, eventId);
      const updatedStatus = isNonEmptyArray(messageEntity.readReceipts()) ? StatusType.SEEN : StatusType.SENT;
      messageEntity.status(updatedStatus);
      const changes: Pick<Partial<EventRecord>, 'status' | 'time' | 'failedToSend' | 'fileData'> = {
        status: updatedStatus,
        failedToSend,
        fileData: undefined,
      };
      if (isNonEmptyString(isoDate)) {
        const timestamp = new Date(isoDate).getTime();
        if (!isNaN(timestamp)) {
          changes.time = isoDate;
          messageEntity.timestamp(timestamp);
          conversationEntity.updateTimestampServer(timestamp, true);
          conversationEntity.updateTimestamps(messageEntity);
        }
      }
      this.conversationRepositoryProvider().checkMessageTimer(messageEntity);
      if (arrayIncludes(EventTypeHandling.STORE, messageEntity.type) || messageEntity.hasAssetImage()) {
        return await this.eventService.updateEvent(messageEntity.primary_key, changes);
      }
    } catch (error: unknown) {
      if ((error as any).type !== ConversationError.TYPE.MESSAGE_NOT_FOUND) {
        throw error;
      }
    }
    return undefined;
  }

  private async updateMessageAsFailed(
    conversationEntity: Conversation,
    eventId: string,
    error: unknown,
  ): Promise<IdentifiedUpdatePayload | undefined> {
    try {
      const messageEntity = await this.getMessageInConversationById(conversationEntity, eventId);
      const errorStatus =
        isBackendError(error) && error.label === BackendErrorLabel.FEDERATION_REMOTE_ERROR
          ? StatusType.FEDERATION_ERROR
          : StatusType.FAILED;
      messageEntity.status(errorStatus);
      return this.eventService.updateEvent(messageEntity.primary_key, {status: errorStatus});
    } catch (error: unknown) {
      if ((error as any).type !== ConversationError.TYPE.MESSAGE_NOT_FOUND) {
        throw error;
      }
    }
    return undefined;
  }

  private createRecipients(users: User[]): QualifiedUserClients {
    return users.reduce((userClients, user) => {
      userClients[user.domain] ||= {};
      userClients[user.domain][user.id] = user.devices().map(client => {
        return client.id;
      });
      return userClients;
    }, {} as QualifiedUserClients);
  }

  private async generateRecipients(
    conversation: Conversation,
    recipients?: QualifiedId[] | QualifiedUserClients,
    skipSelf?: boolean,
  ): Promise<QualifiedUserClients> {
    if (isQualifiedUserClients(recipients)) {
      // If we get a userId>client pairs, we just return those, no need to create recipients
      return recipients;
    }
    const filteredUsers = conversation
      .allUserEntities()
      // filter possible undefined values
      .flatMap(user => {
        return !isNullOrUndefined(user) ? [user] : [];
      })
      // if users are given by the caller, we filter to only keep those users
      .filter(user => {
        return (
          isUndefined(recipients) ||
          recipients.some(userId => {
            return matchQualifiedIds(user, userId);
          })
        );
      })
      // we filter the self user if skipSelf is true
      .filter(user => {
        return skipSelf !== true || !user.isMe;
      });

    // Check if we have users without assigned clients and assign them from local database if possible
    if (
      filteredUsers.some(user => {
        return user?.devices().length === 0;
      })
    ) {
      await this.userRepository.assignAllClients();
    }

    return this.createRecipients(filteredUsers);
  }

  /**
   * Get Message with given ID from the database.
   *
   * @param conversation Conversation message belongs to
   * @param messageId ID of message
   * @returns Resolves with the message
   */
  async getMessageInConversationById(conversation: Conversation, messageId: string): Promise<StoredContentMessage> {
    const messageEntity = conversation.getMessage(messageId);
    const message =
      messageEntity ??
      (await this.eventService.loadEvent(conversation.id, messageId).then(event => {
        if (isUndefined(event)) {
          return undefined;
        }

        return this.event_mapper.mapJsonEvent(event, conversation);
      }));

    if (isUndefined(message)) {
      throw new ConversationError(
        ConversationError.TYPE.MESSAGE_NOT_FOUND,
        ConversationError.MESSAGE.MESSAGE_NOT_FOUND,
      );
    }

    return message as StoredContentMessage;
  }

  /**
   * Get Message with given ID or a replacementId from the database.
   *
   * @param conversation Conversation message belongs to
   * @param messageId ID of message
   * @returns Resolves with the message
   */
  async getMessageInConversationByReplacementId(
    conversation: Conversation,
    messageId: string,
  ): Promise<StoredContentMessage> {
    const message = conversation.getMessageByReplacementId(messageId);
    if (isUndefined(message)) {
      throw new ConversationError(
        ConversationError.TYPE.MESSAGE_NOT_FOUND,
        ConversationError.MESSAGE.MESSAGE_NOT_FOUND,
      );
    }

    return message as StoredContentMessage;
  }

  async ensureMessageSender(message: Message): Promise<StoredContentMessage> {
    if (isNonEmptyString(message.from) && !isNonEmptyString(message.user().id)) {
      const user = await this.userRepository.getUserById({domain: message.user().domain, id: message.from});
      message.user(user);
      return message as StoredContentMessage;
    }
    return message as StoredContentMessage;
  }

  public async updateAllClients(conversation: Conversation, blockSystemMessage: boolean): Promise<void> {
    if (blockSystemMessage) {
      conversation.blockLegalHoldMessage = true;
    }
    const missing = await this.conversationService.fetchAllParticipantsClients(conversation.qualifiedId);

    const deleted = findDeletedClients(missing, await this.generateRecipients(conversation));
    await this.onClientMismatch?.({deleted, missing} as MessageSendingStatus, conversation, true);
    if (blockSystemMessage) {
      conversation.blockLegalHoldMessage = false;
    }
  }

  /**
   * Sends a message to backend that the conversation has been fully read.
   * The message will allow all the self clients to synchronize conversation read state.
   *
   * @param conversation Conversation to be marked as read
   */
  public async markAsRead(conversation: Conversation): Promise<void> {
    const timestamp = conversation.last_read_timestamp();
    const payload = MessageBuilder.buildLastReadMessage(conversation.qualifiedId, timestamp);
    await this.sendToSelfConversations(payload);
    /*
     * FIXME notification removal can be improved.
     * We can add the conversation ID in the payload of the event and only check unread messages for this particular conversation
     */
    amplify.publish(WebAppEvents.NOTIFICATION.REMOVE_READ);
    this.logger.info(`Marked conversation '${conversation.id}' as read on '${new Date(timestamp).toISOString()}'`);
  }

  /**
   * Sends a message to backend to sync countly id across other clients
   *
   * @param countlyId Countly new ID
   */
  public async sendCountlySync(countlyId: string): Promise<void> {
    const payload = MessageBuilder.buildDataTransferMessage(countlyId);
    await this.sendToSelfConversations(payload);
    this.logger.info(`Sent countly sync message with ID ${countlyId}`);
  }

  /**
   * Sends a call message only to self MLS conversation (eg. REJECT message that warn the user's other clients that the call has been picked up)
   * @param payload
   * @returns
   */
  public sendCallingMessageToSelfMLSConversation(
    payload: string,
    targetConversation: QualifiedId,
  ): Promise<SendAndInjectResult> {
    return this.sendCallingMessage(this.conversationState.getSelfMLSConversation(), {
      content: payload,
      qualifiedConversationId: targetConversation,
    });
  }
  /**
   * Send call message in specified conversation.
   *
   * @param eventInfoEntity Event info to be send
   * @param conversationId id of the conversation to send call message to
   * @returns Resolves when the confirmation was sent
   */
  public sendCallingMessage(
    conversation: Conversation,
    payload: string | {content: string; qualifiedConversationId: QualifiedId},
    options: MessageSendingOptions = {},
  ): Promise<SendAndInjectResult> {
    const objectPayload = typeof payload === 'string' ? {content: payload} : payload;
    const message = MessageBuilder.buildCallMessage(objectPayload);

    return this.sendAndInjectMessage(message, conversation, {
      ...options,
      consentType: CONSENT_TYPE.OUTGOING_CALL,
      // We want to show the degradation warning only when message should be sent to all participants
      silentDegradationWarning: !isUndefined(options?.recipients),

      skipInjection: true,

      targetMode: !isUndefined(options?.recipients) ? MessageTargetMode.USERS_CLIENTS : MessageTargetMode.USERS,
    });
  }

  //##############################################################################
  // Tracking helpers
  //##############################################################################

  /**
   * Track generic messages for media actions.
   *
   * @param conversationEntity Conversation entity
   * @param genericMessage Protobuf message
   * @param callMessageEntity Optional call message
   */
  private trackContributed(conversationEntity: Conversation, genericMessage: GenericMessage): void {
    const isEphemeral = genericMessage.content === GenericMessageType.EPHEMERAL;

    if (isEphemeral) {
      genericMessage = genericMessage.ephemeral as any;
    }

    const messageContentType = genericMessage.content;

    let actionType;
    let isRichText: boolean | undefined = undefined;

    switch (messageContentType) {
      case 'asset': {
        const protoAsset = genericMessage.asset;
        if (!isNullOrUndefined(protoAsset?.original)) {
          if (!isNullOrUndefined(protoAsset.original.image)) {
            actionType = 'photo';
          } else if (!isNullOrUndefined(protoAsset.original.audio)) {
            actionType = 'audio';
          } else if (!isNullOrUndefined(protoAsset.original.video)) {
            actionType = 'video';
          } else {
            actionType = 'file';
          }
        }
        break;
      }

      case 'image': {
        actionType = 'image';
        break;
      }

      case 'knock': {
        actionType = 'ping';
        break;
      }

      case 'reaction': {
        actionType = 'like';
        break;
      }

      case 'text': {
        const protoText = genericMessage.text;
        const linkPreviews = protoText?.[PROTO_MESSAGE_TYPE.LINK_PREVIEWS];
        if (!isNonEmptyArray(linkPreviews)) {
          actionType = 'text';
        }
        if (!isNullOrUndefined(protoText)) {
          isRichText = isMarkdownText(protoText.content);
        }
        break;
      }

      default:
        break;
    }
    if (actionType !== undefined) {
      const selfUserTeamId = this.userState.self()?.teamId;
      const participants = conversationEntity.participating_user_ets();
      const guests = participants.filter(user => {
        return user.isGuest();
      }).length;
      const guestsWireless = participants.filter(user => {
        return user.isTemporaryGuest();
      }).length;
      // guests that are from a different team
      const guestsPro = participants.filter(user => {
        return user.teamId !== undefined && user.teamId !== '' && user.teamId !== selfUserTeamId;
      }).length;
      const services = participants.filter(user => {
        return user.isService;
      }).length;

      let segmentations: ContributedSegmentations = {
        [Segmentation.CONVERSATION.GUESTS]: roundLogarithmic(guests, conversationStatisticsRoundingFactor),
        [Segmentation.CONVERSATION.GUESTS_PRO]: roundLogarithmic(guestsPro, conversationStatisticsRoundingFactor),
        [Segmentation.CONVERSATION.GUESTS_WIRELESS]: roundLogarithmic(
          guestsWireless,
          conversationStatisticsRoundingFactor,
        ),
        [Segmentation.CONVERSATION.SIZE]: roundLogarithmic(participants.length, conversationStatisticsRoundingFactor),
        [Segmentation.CONVERSATION.TYPE]: trackingHelpers.getConversationType(conversationEntity),
        [Segmentation.CONVERSATION.SERVICES]: roundLogarithmic(services, conversationStatisticsRoundingFactor),
        [Segmentation.MESSAGE.ACTION]: actionType,
        ...(isRichText !== undefined && {
          [Segmentation.IS_RICH_TEXT]: isRichText,
        }),
      };

      const isTeamConversation = isNonEmptyString(conversationEntity.teamId);
      if (isTeamConversation) {
        segmentations = {
          ...segmentations,
          ...trackingHelpers.getGuestAttributes(conversationEntity),
        };
      }

      amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.CONTRIBUTED, segmentations);
    }
  }
}
