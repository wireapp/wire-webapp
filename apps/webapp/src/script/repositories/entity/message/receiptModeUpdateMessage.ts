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

import {SystemMessage} from './systemMessage';

import {CONVERSATION_EVENT} from '../../../apiClient/event/conversationEvent';
import {SystemMessageType} from '../../../message/systemMessageType';
import type {Translate} from '../../../util/localizerUtil/translationTypes';

export class ReceiptModeUpdateMessage extends SystemMessage {
  constructor(isReceiptEnabled: boolean, translate: Translate) {
    super(translate);

    this.type = CONVERSATION_EVENT.RECEIPT_MODE_UPDATE;
    this.system_message_type = SystemMessageType.CONVERSATION_RECEIPT_MODE_UPDATE;

    this.caption = getCaption(isReceiptEnabled, this.user().isMe, this.translate);
  }
}

const getCaption = (isReceiptEnabled: boolean, isSelfUser: boolean, translate: Translate): string => {
  if (isReceiptEnabled) {
    return isSelfUser ? translate('conversationReceiptsOnYou') : translate('conversationReceiptsOn');
  }
  return isSelfUser ? translate('conversationReceiptsOffYou') : translate('conversationReceiptsOff');
};
