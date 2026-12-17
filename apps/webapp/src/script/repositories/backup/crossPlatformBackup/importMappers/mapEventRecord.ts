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

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';

import {MessageCategory} from '../../../../message/messageCategory';
import {ClientEvent} from '../../../event/client';
import type {EventRecord} from '../../../storage/record/eventRecord';
import {CPBLogger} from '../cpb.helper';
import {BackupMessageContent, BackupMessage} from '../cpb.library';

// Type definition for common message fields
type CommonMessageFields = Required<
  Pick<EventRecord, 'conversation' | 'id' | 'qualified_conversation' | 'time' | 'primary_key'>
> & {
  from_client_id: string;
  from: string;
  qualified_from: {
    domain: string;
    id: string;
  };
};

// Helper function to map common message fields
const mapCommonMessageFields = ({
  id,
  conversationId,
  creationDate,
  senderClientId,
  senderUserId,
  webPrimaryKey,
  lastEditTime,
}: BackupMessage): CommonMessageFields => {
  const common = {
    conversation: conversationId.id.toString(),
    id: id.toString() as string,
    from_client_id: senderClientId.toString(),
    qualified_conversation: {
      domain: conversationId.domain.toString(),
      id: conversationId.id.toString(),
    },
    from: senderUserId.id.toString(),
    qualified_from: {
      domain: senderUserId.domain.toString(),
      id: senderUserId.id.toString(),
    },
    time: creationDate.date.toISOString(),
    primary_key: webPrimaryKey?.toString() ?? '',
    edited_time: isNullOrUndefined(lastEditTime) ? undefined : lastEditTime.date.toISOString(),
  };
  return common;
};

// Helper function to transform an Int8Array to an object
const transformArrayToObject = (array: Int8Array): {[key: number]: number} => {
  const object: {[key: number]: number} = {};
  for (let byteIndex = 0; byteIndex < array.length; byteIndex++) {
    object[byteIndex] = array[byteIndex];
  }
  return object;
};

// Type guards for BackupMessageContent
const isTextContent = (content: BackupMessageContent): content is BackupMessageContent.Text => {
  return content instanceof BackupMessageContent.Text;
};
const isAssetContent = (content: BackupMessageContent): content is BackupMessageContent.Asset => {
  return content instanceof BackupMessageContent.Asset;
};
const isLocationContent = (content: BackupMessageContent): content is BackupMessageContent.Location => {
  return content instanceof BackupMessageContent.Location;
};
const isImageContent = (
  metadata: BackupMessageContent.Asset.AssetMetadata,
): metadata is BackupMessageContent.Asset.AssetMetadata.Image => {
  return metadata instanceof BackupMessageContent.Asset.AssetMetadata.Image;
};
const isVideoContent = (
  metadata: BackupMessageContent.Asset.AssetMetadata,
): metadata is BackupMessageContent.Asset.AssetMetadata.Video => {
  return metadata instanceof BackupMessageContent.Asset.AssetMetadata.Video;
};
const isAudioContent = (
  metadata: BackupMessageContent.Asset.AssetMetadata,
): metadata is BackupMessageContent.Asset.AssetMetadata.Audio => {
  return metadata instanceof BackupMessageContent.Asset.AssetMetadata.Audio;
};
const isFileContent = (
  metadata: BackupMessageContent.Asset.AssetMetadata,
): metadata is BackupMessageContent.Asset.AssetMetadata.Generic => {
  return metadata instanceof BackupMessageContent.Asset.AssetMetadata.Generic;
};

const mapMessageContentToCategory = (message: BackupMessage): MessageCategory => {
  if (isTextContent(message.content)) {
    return MessageCategory.TEXT;
  }
  if (isLocationContent(message.content)) {
    return MessageCategory.LOCATION;
  }
  if (isAssetContent(message.content)) {
    const name = message.content.name;
    const metadata = message.content.metaData;
    if (isNullOrUndefined(metadata)) {
      if (isNonEmptyString(name)) {
        return MessageCategory.FILE;
      }
      return MessageCategory.UNDEFINED;
    }
    if (isImageContent(metadata)) {
      const mimeType = message.content.mimeType;
      if (mimeType === 'image/gif') {
        return MessageCategory.GIF;
      }
      return MessageCategory.IMAGE;
    }
    if (isVideoContent(metadata)) {
      return MessageCategory.VIDEO;
    }
    if (isAudioContent(metadata)) {
      return MessageCategory.AUDIO;
    }
    if (isFileContent(metadata)) {
      return MessageCategory.FILE;
    }
  }
  return MessageCategory.UNDEFINED;
};

type TextBackupMessage = BackupMessage & {content: BackupMessageContent.Text};
const mapTextMessageToEventRecord = (message: TextBackupMessage): EventRecord => {
  return {
    ...mapCommonMessageFields(message),
    data: {
      content: isTextContent(message.content) ? message.content.text : '',
    },
    // there is a type mismatch here, but it is not relevant for the import
    type: ClientEvent.CONVERSATION.MESSAGE_ADD as any,
    category: mapMessageContentToCategory(message),
  };
};

type AssetBackupMessage = BackupMessage & {content: BackupMessageContent.Asset};
// Maps an AssetBackupMessage to an EventRecord
const mapAssetMessageToEventRecord = (message: AssetBackupMessage): EventRecord => {
  return {
    ...mapCommonMessageFields(message),
    data: {
      content_length: message.content.size.toString(),
      content_type: message.content.mimeType.toString(),
      info: {...message.content.metaData, name: message.content.name?.toString() ?? null},
      domain: message.content.assetDomain?.toString(),
      key: message.content.assetId?.toString(),
      otr_key: transformArrayToObject(message.content.otrKey),
      sha256: transformArrayToObject(message.content.sha256),
      status: 'uploaded',
      token: message.content.assetToken?.toString(),
    },
    // there is a type mismatch here, but it is not relevant for the import
    type: ClientEvent.CONVERSATION.ASSET_ADD as any,
    category: mapMessageContentToCategory(message),
  };
};

type LocationBackupMessage = BackupMessage & {content: BackupMessageContent.Location};
// Maps a LocationBackupMessage to an EventRecord
const mapLocationMessageToEventRecord = (message: LocationBackupMessage): EventRecord => {
  return {
    ...mapCommonMessageFields(message),
    data: {
      location: {
        latitude: message.content.latitude,
        longitude: message.content.longitude,
        name: message.content.name,
        zoom: message.content.zoom,
      },
    },
    type: ClientEvent.CONVERSATION.LOCATION as any,
    category: mapMessageContentToCategory(message),
  };
};

/**
 * Maps a BackupMessage to an EventRecord
 * @param message
 * @returns EventRecord or undefined
 */
export const mapEventRecord = (message: BackupMessage): EventRecord | undefined => {
  if (isAssetContent(message.content)) {
    return mapAssetMessageToEventRecord(message as AssetBackupMessage);
  }

  if (isLocationContent(message.content)) {
    return mapLocationMessageToEventRecord(message as LocationBackupMessage);
  }

  if (isTextContent(message.content)) {
    return mapTextMessageToEventRecord(message as TextBackupMessage);
  }

  CPBLogger.error('Unknown message type', {message});
  return undefined;
};
