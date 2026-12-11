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

import {
  ClientAction as ClientActionType,
  IButtonAction as ButtonActionContent,
  IButtonActionConfirmation as ButtonActionConfirmationContent,
  ICleared as ClearedContent,
  IComposite as CompositeContent,
  IConfirmation as ConfirmationContent,
  IMessageDelete as DeletedContent,
  IMessageHide as HiddenContent,
  IKnock as KnockContent,
  IMultipart as MultiPartContent,
} from '@wireapp/protocol-messaging';

import type {
  AssetContent,
  FileAssetAbortContent,
  FileAssetContent,
  FileAssetMetaDataContent,
  ImageAssetContent,
} from './assetContent';
import type {CallingContent} from './callingContent';
import type {ClientActionContent} from './clientActionContent';
import type {ClientAddContent} from './clientAddContent';
import type {ClientRemoveContent} from './clientRemoveContent';
import type {EditedTextContent} from './editedTextContent';
import type {ImageContent} from './imageContent';
import type {InCallEmojiContent} from './inCallEmojiContent';
import type {InCallHandRaiseContent} from './inCallHandRaiseContent';
import type {LocationContent} from './locationContent';
import type {ReactionContent} from './reactionContent';
import type {TextContent} from './textContent';

import type {Connection as ConnectionContent} from '../../../apiClient/connection/connection';

export type ConversationContent =
  | AssetContent
  | ButtonActionContent
  | ButtonActionConfirmationContent
  | CallingContent
  | ClearedContent
  | ClientActionContent
  | ClientActionType
  | ClientAddContent
  | ClientRemoveContent
  | CompositeContent
  | ConfirmationContent
  | ConnectionContent
  | DeletedContent
  | EditedTextContent
  | FileAssetAbortContent
  | FileAssetContent
  | FileAssetMetaDataContent
  | HiddenContent
  | ImageAssetContent
  | ImageContent
  | KnockContent
  | LocationContent
  | ReactionContent
  | InCallEmojiContent
  | InCallHandRaiseContent
  | TextContent
  | MultiPartContent;
