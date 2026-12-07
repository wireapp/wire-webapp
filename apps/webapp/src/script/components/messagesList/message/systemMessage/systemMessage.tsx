/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import {SystemMessageBase} from './systemMessageBase';
import {renderMemberRoleUpdateSystemMessageCaption, renderMlsSystemMessageCaption} from './systemMessageCaption';

import {SystemMessageType} from '../../../../message/systemMessageType';
import {AdminlessDeleteReminderMessage} from '../../../../repositories/entity/message/adminlessDeleteReminderMessage';
import {E2EIVerificationMessage} from '../../../../repositories/entity/message/e2eiVerificationMessage';
import {JoinedAfterMLSMigrationFinalisationMessage} from '../../../../repositories/entity/message/joinedAfterMlsMigrationFinalisationMessage';
import {MemberRoleUpdateMessage} from '../../../../repositories/entity/message/memberRoleUpdateMessage';
import {MessageTimerUpdateMessage} from '../../../../repositories/entity/message/messageTimerUpdateMessage';
import {MLSConversationRecoveredMessage} from '../../../../repositories/entity/message/mlsConversationRecoveredMessage';
import {MLSMigrationFinalisationOngoingCallMessage} from '../../../../repositories/entity/message/mlsMigrationFinalisationOngoingCallMessage';
import {OneToOneMigratedToMlsMessage} from '../../../../repositories/entity/message/oneToOneMigratedToMlsMessage';
import {ProtocolUpdateMessage} from '../../../../repositories/entity/message/protocolUpdateMessage';
import {ReceiptModeUpdateMessage} from '../../../../repositories/entity/message/receiptModeUpdateMessage';
import {RenameMessage} from '../../../../repositories/entity/message/renameMessage';
import {SystemMessage as SystemMessageEntity} from '../../../../repositories/entity/message/systemMessage';
import {ConversationSettingsIcon} from '../../../../uiKit/dataDisplay/icon/conversationSettingsIcon';
import {MLSVerified} from '../../../../uiKit/dataDisplay/icon/mlsVerified';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import * as Icon from '../../../icon';
import {AdminlessDeleteReminderMessage as AdminlessDeleteReminderMessageComponent} from '../adminlessDeleteReminderMessage/adminlessDeleteReminderMessage';
import {messageBodyWrapper} from '../contentMessage/contentMessage.styles';
import {ProtocolUpdateMessage as ProtocolUpdateMessageComponent} from '../protocolUpdateMessage/protocolUpdateMessage';

interface SystemMessageProps {
  message: SystemMessageEntity;
}

export const SystemMessage: FunctionComponent<SystemMessageProps> = ({message}: SystemMessageProps) => {
  const {user} = useKoSubscribableChildren(message, ['user']);
  if (message.system_message_type === SystemMessageType.SESSION_RESET) {
    return <SystemMessageBase message={message} isSenderNameVisible={!user.isMe} icon={<Icon.InfoIcon />} />;
  }

  if (message instanceof RenameMessage) {
    return (
      <>
        <SystemMessageBase message={message} isSenderNameVisible icon={<Icon.EditIcon />} />
        <div css={messageBodyWrapper()}>
          <div className="message-body font-weight-bold">{message.name}</div>
        </div>
      </>
    );
  }

  if (message instanceof MemberRoleUpdateMessage) {
    return (
      <SystemMessageBase
        message={message}
        icon={<ConversationSettingsIcon />}
        captionContent={renderMemberRoleUpdateSystemMessageCaption(message.caption ?? '')}
      />
    );
  }

  if (message instanceof MessageTimerUpdateMessage) {
    return <SystemMessageBase message={message} isSenderNameVisible icon={<Icon.TimerIcon />} />;
  }

  if (message instanceof ReceiptModeUpdateMessage) {
    return <SystemMessageBase message={message} isSenderNameVisible icon={<Icon.ReadIcon />} />;
  }

  if (message instanceof MLSConversationRecoveredMessage) {
    return <SystemMessageBase message={message} icon={<Icon.InfoIcon />} />;
  }

  if (message instanceof E2EIVerificationMessage) {
    return <SystemMessageBase message={message} icon={<MLSVerified className="filled" />} />;
  }

  if (message instanceof ProtocolUpdateMessage) {
    return <ProtocolUpdateMessageComponent message={message} />;
  }

  if (message instanceof JoinedAfterMLSMigrationFinalisationMessage) {
    return (
      <SystemMessageBase
        message={message}
        icon={<Icon.InfoIcon />}
        captionContent={renderMlsSystemMessageCaption(message.caption ?? '')}
      />
    );
  }

  if (message instanceof OneToOneMigratedToMlsMessage) {
    return (
      <SystemMessageBase
        message={message}
        icon={<Icon.InfoIcon />}
        captionContent={renderMlsSystemMessageCaption(message.caption ?? '')}
      />
    );
  }

  if (message instanceof MLSMigrationFinalisationOngoingCallMessage) {
    return <SystemMessageBase message={message} icon={<Icon.InfoIcon />} />;
  }

  if (message instanceof AdminlessDeleteReminderMessage) {
    return <AdminlessDeleteReminderMessageComponent message={message} />;
  }

  return <SystemMessageBase message={message} />;
};
