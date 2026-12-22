/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {isNonEmptyString, isNullOrUndefined, isTruthy, isUndefined} from '@sindresorhus/is';
import {objectHasOwn} from 'ts-extras';
import {container} from 'tsyringe';

import {
  Asset,
  Availability,
  ButtonActionConfirmation,
  Calling,
  Cleared,
  ClientAction,
  Composite,
  Confirmation,
  DataTransfer,
  External,
  GenericMessage,
  LastRead,
  LegalHoldStatus,
  LinkPreview,
  Location,
  Mention,
  MessageDelete,
  MessageEdit,
  MessageHide,
  Quote,
  Reaction,
  Text,
  InCallEmoji,
  InCallHandRaise,
  ButtonAction,
  IMultipart as MultiPartContent,
} from '@wireapp/protocol-messaging';

import {PROTO_MESSAGE_TYPE} from './protoMessageType';

import {
  ConversationOtrMessageAddEvent,
  ConversationMLSMessageAddEvent,
  CONVERSATION_EVENT,
} from '../../apiClient/event/conversationEvent';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {GenericMessageType} from '../../core/conversation/genericMessageType';
import {CryptographyError} from '../../error/cryptographyError';
import type {Logger} from '../../logger/logger';
import {StatusType} from '../../message/statusType';
import {Core} from '../../service/coreSingleton';
import {getLogger} from '../../util/logger';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {toError} from '../../util/toError';
import {base64ToArray, arrayToBase64} from '../../util/util';
import {AssetTransferState} from '../assets/assetTransferState';
import {CALL_MESSAGE_TYPE} from '../calling/enum/callMessageType';
import {sanitizeInCallEmojis} from '../calling/inCallEmojis';
import {ConversationEphemeralHandler} from '../conversation/conversationEphemeralHandler';
import type {MessageAddEvent} from '../conversation/eventBuilder/eventBuilder';
import type {CallingEvent} from '../event/callingEvent';
import {ClientEvent} from '../event/client';

export type MappedText = {
  data: {content: string; mentions: string[]; previews: string[]; quote?: string; replacing_message_id?: string};
  type: typeof ClientEvent.CONVERSATION.MESSAGE_ADD;
};

export type MappedMultipart = {
  data: {
    text: {content: string; mentions: string[]; previews: string[]; quote?: string};
    attachments: MultiPartContent['attachments'];
    replacing_message_id?: string;
  };
  type: typeof ClientEvent.CONVERSATION.MULTIPART_MESSAGE_ADD;
};

export type MappedComposite = {
  data: {
    items: (Composite.IItem | {text: {content: string; mentions: string[]}})[];
    replacing_message_id?: string;
  };
  type: typeof ClientEvent.CONVERSATION.COMPOSITE_MESSAGE_ADD;
};

export type MappedAssetMetaData = {
  duration: number;
  loudness: Uint8Array;
};

export interface AssetData {
  content_length: number;
  content_type: string;
  domain?: string;
  id?: string;
  info: {
    height?: number;
    name?: string;
    tag?: string;
    width?: number;
  };
  key?: string;
  meta?: MappedAssetMetaData;
  otr_key?: Uint8Array;
  preview_domain?: string;
  preview_id?: string;
  preview_key?: string;
  preview_otr_key?: Uint8Array;
  preview_sha256?: Uint8Array;
  preview_token?: string;
  reason?: Asset.NotUploaded | AssetTransferState;
  sha256?: Uint8Array;
  status?: AssetTransferState;
  token?: string;
}

type EncryptedEvent = ConversationOtrMessageAddEvent | ConversationMLSMessageAddEvent | MessageAddEvent;
type MappedAsset = {data: AssetData; type: typeof ClientEvent.CONVERSATION.ASSET_ADD};
type MappedButtonAction = {
  data: {buttonId: string; messageId: string};
  type: typeof ClientEvent.CONVERSATION.BUTTON_ACTION;
};
type MappedButtonActionConfirmation = {
  data: {buttonId: string; messageId: string};
  type: typeof ClientEvent.CONVERSATION.BUTTON_ACTION_CONFIRMATION;
};
type MappedAvailability = {
  data: {availability: Availability.Type};
  type: typeof ClientEvent.USER.AVAILABILITY;
};
type MappedCallingContent = {
  content: CallingEvent['content'];
  sender: string | undefined;
  senderClientId: string | undefined;
  subconv: CallingEvent['subconv'];
  targetConversation: Calling['qualifiedConversationId'];
  type: typeof ClientEvent.CALL.E_CALL;
};
type MappedCleared = {
  data: {cleared_timestamp: string; qualifiedConversationId: QualifiedId};
  type: CONVERSATION_EVENT.MEMBER_UPDATE;
};
type MappedConfirmation = {
  data: {message_id: string; more_message_ids: string[]; status: StatusType};
  type: typeof ClientEvent.CONVERSATION.CONFIRMATION;
};
type MappedDeleted = {data: {message_id: string}; type: typeof ClientEvent.CONVERSATION.MESSAGE_DELETE};
type MappedHidden = {
  data: {qualifiedConversationId: QualifiedId; message_id: string};
  type: typeof ClientEvent.CONVERSATION.MESSAGE_HIDDEN;
};
type MappedKnock = {data: {}; type: typeof ClientEvent.CONVERSATION.KNOCK};
type MappedLastRead = {
  data: {qualifiedConversationId: QualifiedId; last_read_timestamp: string};
  type: CONVERSATION_EVENT.MEMBER_UPDATE;
};
type MappedDataTransfer = {
  data: {trackingIdentifier: string};
  type: typeof ClientEvent.USER.DATA_TRANSFER;
};
type MappedLocationData = {latitude: number; longitude: number; name: string; zoom: number};
type MappedLocation = {data: {location: MappedLocationData}; type: typeof ClientEvent.CONVERSATION.LOCATION};
type MappedReaction = {data: {message_id: string; reaction: string}; type: typeof ClientEvent.CONVERSATION.REACTION};
type MappedInCallEmoji = {
  content: {emojis: InCallEmoji['emojis']; type: CALL_MESSAGE_TYPE.EMOJIS};
  subconv: CallingEvent['subconv'];
  type: typeof ClientEvent.CALL.IN_CALL_EMOJI;
};
type MappedInCallHandRaise = {
  content: {isHandUp: boolean; type: CALL_MESSAGE_TYPE.HAND_RAISED};
  subconv: CallingEvent['subconv'];
  type: typeof ClientEvent.CALL.IN_CALL_HAND_RAISE;
};

/**
 * Subconversations only carry calls. A call guest is a member of the conference subconversation of a 1:1
 * conversation, not of the conversation: anything but calling messages sent there must never show up in it.
 */
const SUBCONVERSATION_EVENT_TYPES: ReadonlySet<string> = new Set([
  ClientEvent.CALL.E_CALL,
  ClientEvent.CALL.IN_CALL_EMOJI,
  ClientEvent.CALL.IN_CALL_HAND_RAISE,
]);

const getSubconversation = (event: EncryptedEvent): CallingEvent['subconv'] => {
  return event.type === CONVERSATION_EVENT.MLS_MESSAGE_ADD ? event.subconv : undefined;
};
type MappedGenericMessageMetadata = {
  conversation: string;
  from: string;
  from_client_id: string | undefined;
  id: string;
  qualified_conversation: MessageAddEvent['qualified_conversation'];
  qualified_from: MessageAddEvent['qualified_from'];
  status: StatusType | undefined;
  time: string;
  /** When the sender says the message was written; claimed by the sender, so only ever shown */
  written_time?: string;
};
type MappedGenericMessageNonEphemeralContent =
  | MappedAsset
  | MappedButtonAction
  | MappedButtonActionConfirmation
  | MappedAvailability
  | MappedCallingContent
  | MappedCleared
  | MappedConfirmation
  | MappedDeleted
  | MappedMultipart
  | MappedComposite
  | MappedText
  | MappedHidden
  | MappedKnock
  | MappedLastRead
  | MappedDataTransfer
  | MappedLocation
  | MappedReaction
  | MappedInCallEmoji
  | MappedInCallHandRaise;
type MappedEphemeralMessageEvent = MappedGenericMessageMetadata &
  MappedGenericMessageNonEphemeralContent & {ephemeral_expires: number | null};
type MappedGenericMessageSpecificContent =
  MappedGenericMessageNonEphemeralContent | MappedEphemeralMessageEvent | MappedSessionReset;
type MappedGenericMessageEvent = MappedGenericMessageMetadata & MappedGenericMessageSpecificContent;
type MappedEdited = MappedMultipart | MappedComposite | MappedText;
type CryptographyMapperConfig = {MAX_MENTIONS_PER_MESSAGE: number};
type MappedSessionReset = {type: typeof ClientEvent.CONVERSATION.SESSION_RESET};

/** Structural: the proto package decodes it with its own copy of `long` */
type Int64 = number | {toNumber: () => number};

/** The field reads as zero when it is not set */
function toWrittenTime(clientCreatedAtMillis: Int64 | null | undefined): string | undefined {
  const millis =
    typeof clientCreatedAtMillis === 'object' && clientCreatedAtMillis !== null
      ? clientCreatedAtMillis.toNumber()
      : clientCreatedAtMillis;
  if (typeof millis !== 'number' || !Number.isSafeInteger(millis) || millis <= 0) {
    return undefined;
  }
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export class CryptographyMapper {
  private readonly logger: Logger;

  static get CONFIG(): CryptographyMapperConfig {
    return {
      MAX_MENTIONS_PER_MESSAGE: 500,
    };
  }

  constructor(private readonly core = container.resolve(Core)) {
    this.logger = getLogger('CryptographyMapper');
  }

  /**
   * Maps a generic message into an event in JSON.
   *
   * @param genericMessage Received ProtoBuffer message
   * @param event Event of `CONVERSATION_EVENT.OTR-ASSET-ADD` or `CONVERSATION_EVENT.OTR-MESSAGE-ADD`
   * @returns Resolves with the mapped event
   */
  async mapGenericMessage(
    genericMessage: GenericMessage,
    event: EncryptedEvent,
  ): Promise<MappedGenericMessageEvent | undefined> {
    if (!isTruthy(genericMessage)) {
      throw new CryptographyError(
        CryptographyError.TYPE.NO_GENERIC_MESSAGE,
        CryptographyError.MESSAGE.NO_GENERIC_MESSAGE,
      );
    }

    if (!isNullOrUndefined(genericMessage.external)) {
      genericMessage = await this._unwrapExternal(genericMessage.external as External, event);
    }

    const mappedEvent = this._mapGenericMessage(genericMessage, event);
    if (
      !isUndefined(mappedEvent) &&
      !isUndefined(getSubconversation(event)) &&
      !SUBCONVERSATION_EVENT_TYPES.has(mappedEvent.type)
    ) {
      this.logger.warn('Ignoring a message sent in a subconversation that is not about the call', {
        type: mappedEvent.type,
      });
      return undefined;
    }
    // Read from the outermost message: an ephemeral one carries it on its wrapper, not on the message inside
    const writtenTime = toWrittenTime(genericMessage.clientCreatedAtMillis);
    return isUndefined(mappedEvent) || isUndefined(writtenTime)
      ? mappedEvent
      : {...mappedEvent, written_time: writtenTime};
  }

  private _mapGenericMessage(
    genericMessage: GenericMessage,
    event: EncryptedEvent,
  ): MappedGenericMessageEvent | undefined {
    let specificContent: MappedGenericMessageSpecificContent;

    switch (genericMessage.content) {
      case GenericMessageType.ASSET: {
        const mappedAsset = this._mapAsset(genericMessage.asset as Asset);
        specificContent = addMetadata(mappedAsset, genericMessage.asset);
        break;
      }

      case GenericMessageType.AVAILABILITY: {
        specificContent = this._mapAvailability(genericMessage.availability as Availability);
        break;
      }

      case GenericMessageType.CALLING: {
        specificContent = this._mapCalling(genericMessage.calling as Calling, event);
        break;
      }

      case GenericMessageType.CLIENT_ACTION: {
        if (genericMessage.clientAction !== ClientAction.RESET_SESSION) {
          return;
        }
        specificContent = {type: ClientEvent.CONVERSATION.SESSION_RESET};
        break;
      }

      case GenericMessageType.CLEARED: {
        specificContent = this._mapCleared(genericMessage.cleared as Cleared);
        break;
      }

      case GenericMessageType.CONFIRMATION: {
        specificContent = this._mapConfirmation(genericMessage.confirmation as Confirmation);
        break;
      }

      case GenericMessageType.DELETED: {
        specificContent = this._mapDeleted(genericMessage.deleted as MessageDelete);
        break;
      }

      case GenericMessageType.EDITED: {
        specificContent = this._mapEdited(genericMessage.edited as MessageEdit);
        break;
      }

      case GenericMessageType.EPHEMERAL: {
        specificContent = this._mapEphemeral(genericMessage, event);
        break;
      }

      case GenericMessageType.HIDDEN: {
        specificContent = this._mapHidden(genericMessage.hidden as MessageHide);
        break;
      }

      case GenericMessageType.KNOCK: {
        const mappedKnock = this._mapKnock();
        specificContent = addMetadata(mappedKnock, genericMessage.knock);
        break;
      }

      case GenericMessageType.LAST_READ: {
        specificContent = this._mapLastRead(genericMessage.lastRead as LastRead);
        break;
      }

      case GenericMessageType.LOCATION: {
        const mappedLocation = this._mapLocation(genericMessage.location as Location);
        specificContent = addMetadata(mappedLocation, genericMessage.location);
        break;
      }

      case GenericMessageType.REACTION: {
        specificContent = this._mapReaction(genericMessage.reaction as Reaction);
        break;
      }

      case GenericMessageType.IN_CALL_EMOJI: {
        specificContent = this._mapInCallEmoji(genericMessage.inCallEmoji as InCallEmoji, event);
        break;
      }

      case GenericMessageType.IN_CALL_HAND_RAISE: {
        specificContent = this._mapInCallHandRaise(genericMessage.inCallHandRaise as InCallHandRaise, event);
        break;
      }

      case GenericMessageType.TEXT: {
        const mappedText = this._mapText(genericMessage.text as Text);
        specificContent = addMetadata(mappedText, genericMessage.text);
        break;
      }

      case GenericMessageType.COMPOSITE: {
        const mappedComposite = this._mapComposite(genericMessage.composite as Composite);
        specificContent = addMetadata(mappedComposite, genericMessage.composite);
        break;
      }

      case GenericMessageType.BUTTON_ACTION_CONFIRMATION: {
        specificContent = this._mapButtonActionConfirmation(
          genericMessage.buttonActionConfirmation as ButtonActionConfirmation,
        );
        break;
      }

      case GenericMessageType.DATA_TRANSFER: {
        specificContent = this._mapDataTransfer(genericMessage.dataTransfer as DataTransfer);
        break;
      }

      case GenericMessageType.MULTIPART: {
        if (isNullOrUndefined(genericMessage.multipart)) {
          const logMessage = `Skipped event '${genericMessage.messageId}' of type '${genericMessage.content}', no data found`;
          this.logger.debug(logMessage, {event, generic_message: genericMessage});
          return undefined;
        }
        specificContent = this._mapMultipart(
          genericMessage.multipart?.text as Text,
          genericMessage.multipart?.attachments,
        );

        break;
      }

      case GenericMessageType.BUTTON_ACTION: {
        specificContent = this._mapButtonAction(genericMessage.buttonAction as ButtonAction);
        break;
      }

      default: {
        const logMessage = `Skipped event '${genericMessage.messageId}' of unhandled type '${genericMessage.content}'`;
        this.logger.debug(logMessage, {event, generic_message: genericMessage});
        return undefined;
      }
    }

    const {conversation, qualified_conversation, from, qualified_from} = event;
    const genericContent = {
      conversation,
      from,
      from_client_id: event.type === CONVERSATION_EVENT.OTR_MESSAGE_ADD ? event.data.sender : undefined,
      id: genericMessage.messageId,
      qualified_conversation,
      qualified_from,
      status: 'status' in event ? event.status : undefined,
      time: event.time,
    };

    return {...genericContent, ...specificContent};
  }

  private _mapComposite(composite: Composite): MappedComposite {
    const items = composite.items.map(item => {
      if ((item as Composite.Item).content !== GenericMessageType.TEXT) {
        return item;
      }

      if (isNullOrUndefined(item.text)) {
        return item;
      }
      const {content} = item.text;
      const protoMentions = item.text.mentions ?? [];

      if (protoMentions.length > CryptographyMapper.CONFIG.MAX_MENTIONS_PER_MESSAGE) {
        this.logger.warn(`Message contains '${protoMentions.length}' mentions exceeding limit`);
        protoMentions.length = CryptographyMapper.CONFIG.MAX_MENTIONS_PER_MESSAGE;
      }

      const mentions = protoMentions.map((protoMention: Mention) => {
        return arrayToBase64(Mention.encode(protoMention).finish());
      });

      return {
        text: {
          content,
          mentions,
        },
      };
    });

    return {
      data: {items},
      type: ClientEvent.CONVERSATION.COMPOSITE_MESSAGE_ADD,
    };
  }

  private _mapButtonAction(buttonAction: ButtonAction): MappedButtonAction {
    return {
      type: ClientEvent.CONVERSATION.BUTTON_ACTION,
      data: {
        buttonId: buttonAction.buttonId,
        messageId: buttonAction.referenceMessageId,
      },
    };
  }

  private _mapButtonActionConfirmation(
    buttonActionConfirmation: ButtonActionConfirmation,
  ): MappedButtonActionConfirmation {
    return {
      data: {
        buttonId: buttonActionConfirmation.buttonId,
        messageId: buttonActionConfirmation.referenceMessageId,
      },
      type: ClientEvent.CONVERSATION.BUTTON_ACTION_CONFIRMATION,
    };
  }

  private _mapAsset(asset: Asset): MappedAsset {
    const {original, preview, uploaded, notUploaded} = asset;

    // Initializing this with empty values breaks rendering of images of services
    let data = {} as AssetData;

    if (!isNullOrUndefined(original)) {
      data = {
        content_length: Number(original.size),
        content_type: original.mimeType ?? '',
        info: {
          name: original.name ?? undefined,
        },
      };

      if (!isNullOrUndefined(original.image)) {
        data.info.height = original.image.height;
        data.info.width = original.image.width;
      } else {
        data.meta = this._mapAssetMetaData(original);
      }
    }

    if (!isNullOrUndefined(preview)) {
      const remote = preview.remote;
      if (!isNullOrUndefined(remote)) {
        data = {
          ...data,
          preview_domain: remote.assetDomain ?? undefined,
          preview_key: remote.assetId ?? undefined,
          preview_otr_key: new Uint8Array(remote.otrKey),
          preview_sha256: new Uint8Array(remote.sha256),
          preview_token: remote.assetToken ?? undefined,
        };
      }
    }

    const isImage = !isNullOrUndefined(original) && !isNullOrUndefined(original.image);
    if (isImage) {
      data.info.tag = 'medium';
    }

    if (objectHasOwn(asset, 'uploaded') && !isNullOrUndefined(uploaded)) {
      data = {
        ...data,
        domain: uploaded.assetDomain ?? undefined,
        key: uploaded.assetId ?? undefined,
        otr_key: new Uint8Array(uploaded.otrKey),
        sha256: new Uint8Array(uploaded.sha256),
        status: AssetTransferState.UPLOADED,
        token: uploaded.assetToken ?? undefined,
      };
    } else if (objectHasOwn(asset, 'notUploaded') && !isNullOrUndefined(notUploaded)) {
      data = {...data, reason: notUploaded, status: AssetTransferState.UPLOAD_FAILED};
    }

    return {data, type: ClientEvent.CONVERSATION.ASSET_ADD};
  }

  private _mapAssetMetaData(original: Asset.IOriginal): MappedAssetMetaData | undefined {
    const audioData = original.audio;
    if (!isNullOrUndefined(audioData)) {
      const loudnessArray = audioData.normalizedLoudness ?? new ArrayBuffer(0);
      const durationInSeconds = isTruthy(audioData.durationInMillis)
        ? Number(audioData.durationInMillis) / TIME_IN_MILLIS.SECOND
        : 0;

      return {
        duration: durationInSeconds,
        loudness: new Uint8Array(loudnessArray),
      };
    }
    return undefined;
  }

  private _mapAvailability(availability: Availability): MappedAvailability {
    const knownAvailabilityTypes = [
      Availability.Type.NONE,
      Availability.Type.AVAILABLE,
      Availability.Type.AWAY,
      Availability.Type.BUSY,
    ];

    if (!knownAvailabilityTypes.includes(availability.type)) {
      const message = `Availability type "${availability.type}" is unknown.`;
      throw new CryptographyError(CryptographyError.TYPE.UNHANDLED_TYPE, message);
    }

    return {
      data: {
        availability: availability.type,
      },
      type: ClientEvent.USER.AVAILABILITY,
    };
  }

  private _mapCalling(calling: Calling, event: EncryptedEvent): MappedCallingContent {
    return {
      content: JSON.parse(calling.content),
      targetConversation: calling.qualifiedConversationId,
      sender: event.type === CONVERSATION_EVENT.OTR_MESSAGE_ADD ? event.data.sender : undefined,
      senderClientId: event.type === CONVERSATION_EVENT.MLS_MESSAGE_ADD ? event.senderClientId : undefined,
      subconv: getSubconversation(event),
      type: ClientEvent.CALL.E_CALL,
    };
  }

  private _mapCleared(cleared: Cleared): MappedCleared {
    return {
      data: {
        cleared_timestamp: cleared.clearedTimestamp.toString(),
        qualifiedConversationId: (cleared.qualifiedConversationId ?? {
          id: cleared.conversationId,
          domain: '',
        }) as QualifiedId,
      },
      type: CONVERSATION_EVENT.MEMBER_UPDATE,
    };
  }

  private _mapConfirmation(confirmation: Confirmation): MappedConfirmation {
    return {
      data: {
        message_id: confirmation.firstMessageId,
        more_message_ids: isTruthy(confirmation.moreMessageIds) ? confirmation.moreMessageIds : [],
        status: (() => {
          switch (confirmation.type) {
            case Confirmation.Type.DELIVERED:
              return StatusType.DELIVERED;
            case Confirmation.Type.READ:
              return StatusType.SEEN;
            default:
              const message = `Confirmation type "${confirmation.type}" is unknown.`;
              throw new CryptographyError(CryptographyError.TYPE.UNHANDLED_TYPE, message);
          }
        })(),
      },
      type: ClientEvent.CONVERSATION.CONFIRMATION,
    };
  }

  private _mapDeleted(deleted: MessageDelete): MappedDeleted {
    return {
      data: {
        message_id: deleted.messageId,
      },
      type: ClientEvent.CONVERSATION.MESSAGE_DELETE,
    };
  }

  private _mapEdited(edited: MessageEdit): MappedEdited {
    if (!isNullOrUndefined(edited.multipart)) {
      if (isNullOrUndefined(edited.multipart.text)) {
        const message = 'Edited multipart message is missing required text content.';
        throw new CryptographyError(CryptographyError.TYPE.UNHANDLED_TYPE, message);
      }
      const mappedMultipart = this._mapMultipart(edited.multipart.text as Text, edited.multipart.attachments);
      mappedMultipart.data.replacing_message_id = edited.replacingMessageId;
      return mappedMultipart;
    } else if (!isNullOrUndefined(edited.composite)) {
      const mappedComposite = this._mapComposite(edited.composite as Composite);
      mappedComposite.data.replacing_message_id = edited.replacingMessageId;
      return mappedComposite;
    }

    const mappedMessage = this._mapText(edited.text as Text);
    mappedMessage.data.replacing_message_id = edited.replacingMessageId;
    return mappedMessage;
  }

  private _mapEphemeral(genericMessage: GenericMessage, event: EncryptedEvent): MappedEphemeralMessageEvent {
    if (isNullOrUndefined(genericMessage.ephemeral)) {
      throw new CryptographyError(
        CryptographyError.TYPE.NO_GENERIC_MESSAGE,
        CryptographyError.MESSAGE.NO_GENERIC_MESSAGE,
      );
    }
    const messageTimer = genericMessage.ephemeral[PROTO_MESSAGE_TYPE.EPHEMERAL_EXPIRATION];
    (genericMessage.ephemeral as unknown as GenericMessage).messageId = genericMessage.messageId;

    const embeddedMessage = this._mapGenericMessage(
      genericMessage.ephemeral as unknown as GenericMessage,
      event,
    ) as MappedEphemeralMessageEvent;
    embeddedMessage.ephemeral_expires = ConversationEphemeralHandler.validateTimer(messageTimer as number);

    return embeddedMessage;
  }

  /**
   * Unpacks a specific generic message which is wrapped inside an external generic message.
   *
   * @note Wrapped messages get the 'message_id' of their wrappers (external message)
   * @param external Generic message of type 'external'
   * @param event Backend event of type 'conversation.otr-message-add'
   * @returns Resolves with generic message
   */
  async _unwrapExternal(external: External, event: EncryptedEvent): Promise<GenericMessage> {
    const {otrKey, sha256} = external;
    try {
      // Only OTR proteus messages can be sent as external, MLS message should throw an error at this point
      const eventData = event.type === CONVERSATION_EVENT.OTR_MESSAGE_ADD ? event.data : undefined;
      if (!isNonEmptyString(eventData?.data) || !isTruthy(otrKey) || !isTruthy(sha256)) {
        throw new Error('Not all expected properties defined');
      }
      const cipherTextArray = base64ToArray(eventData.data);
      const cipherText = cipherTextArray;
      const coreServices = this.core.service;
      if (isUndefined(coreServices)) {
        throw new Error('Core services are not initialized');
      }
      const externalMessageBuffer = await coreServices.asset.decryptAsset({
        cipherText,
        keyBytes: otrKey,
        sha256,
      });
      return GenericMessage.decode(new Uint8Array(externalMessageBuffer));
    } catch (error: unknown) {
      this.logger.error(`Failed to unwrap external message: ${toError(error).message}`, {error});
      throw new CryptographyError(CryptographyError.TYPE.BROKEN_EXTERNAL, CryptographyError.MESSAGE.BROKEN_EXTERNAL);
    }
  }

  private _mapHidden(hidden: MessageHide): MappedHidden {
    return {
      data: {
        qualifiedConversationId: (hidden.qualifiedConversationId ?? {
          id: hidden.conversationId,
          domain: '',
        }) as QualifiedId,
        message_id: hidden.messageId,
      },
      type: ClientEvent.CONVERSATION.MESSAGE_HIDDEN,
    };
  }

  private _mapKnock(): MappedKnock {
    return {
      data: {},
      type: ClientEvent.CONVERSATION.KNOCK,
    };
  }

  private _mapLastRead(lastRead: LastRead): MappedLastRead {
    return {
      data: {
        qualifiedConversationId: (lastRead.qualifiedConversationId ?? {
          id: lastRead.conversationId,
          domain: '',
        }) as QualifiedId,
        last_read_timestamp: lastRead.lastReadTimestamp.toString(),
      },
      type: CONVERSATION_EVENT.MEMBER_UPDATE,
    };
  }

  private _mapDataTransfer(dataTransfer: DataTransfer): MappedDataTransfer {
    if (isNullOrUndefined(dataTransfer.trackingIdentifier)) {
      throw new CryptographyError(
        CryptographyError.TYPE.NO_GENERIC_MESSAGE,
        CryptographyError.MESSAGE.NO_GENERIC_MESSAGE,
      );
    }
    return {
      data: {
        trackingIdentifier: dataTransfer.trackingIdentifier.identifier,
      },
      type: ClientEvent.USER.DATA_TRANSFER,
    };
  }

  private _mapLocation(location: Location): MappedLocation {
    return {
      data: {
        location: {
          latitude: location.latitude,
          longitude: location.longitude,
          name: location.name,
          zoom: location.zoom,
        },
      },
      type: ClientEvent.CONVERSATION.LOCATION,
    };
  }

  private _mapReaction(reaction: Reaction): MappedReaction {
    return {
      data: {
        message_id: reaction.messageId,
        reaction: reaction.emoji,
      },
      type: ClientEvent.CONVERSATION.REACTION,
    };
  }

  private _mapInCallEmoji(emojis: InCallEmoji, event: EncryptedEvent): MappedInCallEmoji {
    return {
      content: {
        // Reactions come from other users and are shown as many times as they say: only a few are kept
        emojis: sanitizeInCallEmojis(emojis.emojis),
        type: CALL_MESSAGE_TYPE.EMOJIS,
      },
      subconv: getSubconversation(event),
      type: ClientEvent.CALL.IN_CALL_EMOJI,
    };
  }

  private _mapInCallHandRaise(handRaise: InCallHandRaise, event: EncryptedEvent): MappedInCallHandRaise {
    return {
      content: {
        isHandUp: handRaise.isHandUp,
        type: CALL_MESSAGE_TYPE.HAND_RAISED,
      },
      subconv: getSubconversation(event),
      type: ClientEvent.CALL.IN_CALL_HAND_RAISE,
    };
  }

  private _mapMultipart(text: Text, attachments: MultiPartContent['attachments']): MappedMultipart {
    const mappedText = this._mapText(text);
    return {
      data: {
        text: mappedText.data,
        attachments,
      },
      type: ClientEvent.CONVERSATION.MULTIPART_MESSAGE_ADD,
    };
  }

  private _mapText(text: Text): MappedText {
    const {mentions: protoMentions, quote: protoQuote} = text;

    const protoLinkPreviews = text[PROTO_MESSAGE_TYPE.LINK_PREVIEWS];

    if (isTruthy(protoMentions) && protoMentions.length > CryptographyMapper.CONFIG.MAX_MENTIONS_PER_MESSAGE) {
      this.logger.warn(`Message contains '${protoMentions.length}' mentions exceeding limit`);
      protoMentions.length = CryptographyMapper.CONFIG.MAX_MENTIONS_PER_MESSAGE;
    }

    const mentions = protoMentions.map(protoMention => {
      return arrayToBase64(Mention.encode(protoMention).finish());
    });
    const previews = protoLinkPreviews.map(protoLinkPreview => {
      return arrayToBase64(LinkPreview.encode(protoLinkPreview).finish());
    });

    const mappedText: MappedText = {
      data: {
        content: `${text.content}`,
        mentions,
        previews,
      },
      type: ClientEvent.CONVERSATION.MESSAGE_ADD,
    };

    if (!isNullOrUndefined(protoQuote)) {
      const quote = arrayToBase64(Quote.encode(protoQuote).finish());
      mappedText.data.quote = quote;
    }

    return mappedText;
  }
}

function addMetadata<MappedEventWithData extends {data: object}>(
  mappedEvent: MappedEventWithData,
  asset: unknown,
): MappedEventWithData {
  if (isNullOrUndefined(asset) || typeof asset !== 'object') {
    return mappedEvent;
  }
  const metadata = asset as Partial<{expectsReadConfirmation: boolean; legalHoldStatus: LegalHoldStatus}>;
  mappedEvent.data = {
    ...mappedEvent.data,
    expects_read_confirmation: metadata.expectsReadConfirmation,
    legal_hold_status: metadata.legalHoldStatus,
  } as MappedEventWithData['data'];

  return mappedEvent;
}
