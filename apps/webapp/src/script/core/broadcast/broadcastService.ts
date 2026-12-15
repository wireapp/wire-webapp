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

import {GenericMessage} from '@wireapp/protocol-messaging';

import {APIClient} from '../../apiClient/apiClient';
import {MessageSendingStatus} from '../../apiClient/conversation/messageSendingStatus';
import {QualifiedUserClients} from '../../apiClient/conversation/qualifiedUserClients';
import {sendMessage} from '../conversation/message/messageSender';
import {MessageService} from '../conversation/message/messageService';
import {flattenUserMap} from '../conversation/message/userClientsUtil';
import {ProteusService} from '../messagingProtocols/proteus/proteusService/proteusService';

export class BroadcastService {
  private readonly messageService: MessageService;

  constructor(
    private readonly apiClient: APIClient,
    private readonly proteusService: ProteusService,
  ) {
    this.messageService = new MessageService(this.apiClient, this.proteusService);
  }

  public async broadcastGenericMessage(
    genericMessage: GenericMessage,
    recipients: QualifiedUserClients,
    onClientMismatch?: (mismatch: MessageSendingStatus) => void | boolean | Promise<boolean>,
  ): Promise<MessageSendingStatus> {
    const plainTextArray = GenericMessage.encode(genericMessage).finish();
    const send = (): Promise<MessageSendingStatus> => {
      return this.messageService.sendMessage(this.apiClient.validatedClientId, recipients, plainTextArray, {
        reportMissing: flattenUserMap(recipients).map(({userId}) => {
          return userId;
        }),
        onClientMismatch,
      });
    };

    return sendMessage(send);
  }
}
