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

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {RestNode} from 'cells-sdk-ts';
import {Maybe, maybe} from 'true-myth';

import {parseQualifiedId} from '../../../../core/util/qualifiedIdUtil';
import {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {CellNode, CellNodeType} from '../../../../types/cellNode';
import {matchQualifiedIds} from '../../../../util/qualifiedId';
import {TIME_IN_MILLIS} from '../../../../util/timeUtil';
import {formatBytes, getFileExtension, getName} from '../../../../util/util';
import {getSelfUserDriveRole} from '../../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {getUserQualifiedIdFromNode} from '../getUserQualifiedIdFromNode/getUserQualifiedIdFromNode';

export const transformCellsNodes = ({
  nodes,
  users,
  conversations = [],
  selfUserTeamId,
}: {
  nodes: RestNode[];
  users: User[];
  conversations?: Conversation[];
  selfUserTeamId?: string;
}): CellNode[] => {
  return nodes.map(node => {
    const id = node.Uuid;
    const name = getName(node.Path);
    const sizeBytes = getSizeBytes(node);
    const sizeMb = getFileSize(node, sizeBytes);
    const uploadedAtTimestamp = getUploadedAtTimestamp(node);
    const firstShare = node.Shares?.[0];
    const firstShareUuid = firstShare?.Uuid;
    const publicLink: CellNode['publicLink'] = {
      alreadyShared: isNonEmptyString(firstShareUuid),
      uuid: firstShareUuid ?? '',
      url: undefined,
    };
    const conversationName = node.ContextWorkspace?.Label ?? '';
    const path = node.Path;
    const url = node.PreSignedGET?.Url;
    const tags = getTags(node);
    const presignedGetExpiresAt = node.PreSignedGET?.ExpiresAt;
    const presignedUrlExpiresAt =
      presignedGetExpiresAt !== undefined ? new Date(Number(presignedGetExpiresAt) * TIME_IN_MILLIS.SECOND) : null;

    const conversation = getConversation(node, conversations);
    const selfUserDriveRole = getSelfUserDriveRole({
      conversationTeamId: conversation?.teamId,
      selfUserTeamId,
    });

    const userQualifiedId = Maybe.of(getUserQualifiedIdFromNode(node));
    const matchingUser = userQualifiedId.andThen(userQualifiedId => {
      return maybe.find(user => {
        return matchQualifiedIds(user.qualifiedId, userQualifiedId);
      }, users);
    });
    const user = matchingUser.unwrapOr(null);
    const userName = user?.name();
    const owner = isNonEmptyString(userName) ? userName : getOwner(node);

    if (node.Type === 'COLLECTION') {
      return {
        id,
        type: CellNodeType.FOLDER,
        url,
        path,
        owner,
        conversationName,
        name,
        extension: '',
        sizeMb,
        sizeBytes,
        uploadedAtTimestamp,
        publicLink,
        tags,
        presignedUrlExpiresAt,
        user,
        conversation,
        selfUserDriveRole,
      };
    }

    return {
      id,
      type: CellNodeType.FILE,
      url,
      path,
      owner,
      conversationName,
      mimeType: node.ContentType,
      name,
      extension: getFileExtension(node.Path),
      sizeMb,
      sizeBytes,
      previewImageUrl: getPreviewImageUrl(node),
      previewPdfUrl: getPreviewPdfUrl(node),
      uploadedAtTimestamp,
      publicLink,
      tags,
      presignedUrlExpiresAt,
      user,
      conversation,
      selfUserDriveRole,
    };
  });
};

const getConversation = (node: RestNode, conversations: Conversation[]): Conversation | undefined => {
  const conversationUuid = node.ContextWorkspace?.Uuid;

  if (!isNonEmptyString(conversationUuid) || conversations.length === 0) {
    return undefined;
  }

  const conversationQualifiedId = parseQualifiedId(conversationUuid);
  return conversations.find(conversation => {
    return conversation.qualifiedId.id === conversationQualifiedId.id;
  });
};

const getPreviewImageUrl = (node: RestNode): string | undefined => {
  return node.Previews?.find(preview => {
    return preview.ContentType?.startsWith('image/') === true;
  })?.PreSignedGET?.Url;
};

const getPreviewPdfUrl = (node: RestNode): string | undefined => {
  return node.Previews?.find(preview => {
    return preview.ContentType?.startsWith('application/pdf') === true;
  })?.PreSignedGET?.Url;
};

const getUploadedAtTimestamp = (node: RestNode): number => {
  return (node.Modified as unknown as number) * TIME_IN_MILLIS.SECOND;
};

const getSizeBytes = (node: RestNode): Maybe<number> => {
  if (!isNonEmptyString(node.Size)) {
    return Maybe.nothing();
  }

  const rawSize = node.Size.trim();
  if (!/^\d+$/.test(rawSize)) {
    return Maybe.nothing();
  }

  const sizeBytes = Number(rawSize);
  if (!Number.isSafeInteger(sizeBytes)) {
    return Maybe.nothing();
  }

  return Maybe.just(sizeBytes);
};

const getFileSize = (node: RestNode, sizeBytes: Maybe<number>): string => {
  if (maybe.isJust(sizeBytes)) {
    return formatBytes(sizeBytes.value);
  }

  if (node.Type === 'COLLECTION' && isNullOrUndefined(node.Size)) {
    return formatBytes(0);
  }

  return '-';
};

const getOwner = (node: RestNode): string => {
  const name = node.UserMetadata?.find(meta => {
    return meta.Namespace === 'usermeta-owner';
  })?.JsonValue;
  return isNonEmptyString(name) ? JSON.parse(name) : '';
};

const getTags = (node: RestNode): string[] => {
  const tags = node.UserMetadata?.find(meta => {
    return meta.Namespace === 'usermeta-tags';
  })?.JsonValue;

  if (!isNonEmptyString(tags)) {
    return [];
  }

  const parsedTags = JSON.parse(tags);
  return parsedTags.split(',').map((tag: string) => {
    return tag.trim();
  });
};
