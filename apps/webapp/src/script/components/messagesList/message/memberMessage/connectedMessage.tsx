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

import {isNullOrUndefined} from '@sindresorhus/is';

import {useApplicationContext} from '../../../../page/rootProvider';
import {User} from '../../../../repositories/entity/user/user';
import {Button, ButtonVariant} from '../../../../uiKit/inputs/button/button';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {Avatar, AVATAR_SIZE} from '../../../avatar/avatar';
import {UserClassifiedBar} from '../../../classifiedBar/classifiedBar';
import {UnverifiedUserWarning} from '../../../modals/userModal/userModal';
import {E2eEncryptionMessage} from '../e2eEncryptionMessage/e2eEncryptionMessage';

interface ConnectedMessageProps {
  classifiedDomains?: string[];
  onClickCancelRequest: () => void;
  showServicesWarning?: boolean;
  user: User;
}

export const ConnectedMessage: FunctionComponent<ConnectedMessageProps> = ({
  user,
  onClickCancelRequest,
  showServicesWarning = false,
  classifiedDomains,
}: ConnectedMessageProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {name, providerName, isOutgoingRequest} = useKoSubscribableChildren(user, [
    'name',
    'providerName',
    'isOutgoingRequest',
  ]);
  const {handle, isService} = user;

  return (
    <div className="message-connected" data-uie-name="element-connected-message">
      <h2 className="message-connected-header">{name}</h2>

      {isService ? (
        <p className="message-connected-provider-name">{providerName}</p>
      ) : (
        <p className="message-connected-username label-username">{handle}</p>
      )}

      {isOutgoingRequest && !isNullOrUndefined(classifiedDomains) && (
        <UserClassifiedBar users={[user]} classifiedDomains={classifiedDomains} />
      )}

      <Avatar
        avatarSize={AVATAR_SIZE.X_LARGE}
        participant={user}
        fireAndForgetInvoker={fireAndForgetInvoker}
        noBadge={isOutgoingRequest}
        className="message-connected-avatar cursor-default"
        hideAvailabilityStatus
      />

      {isOutgoingRequest && (
        <>
          <div css={{margin: '2em'}}>
            <UnverifiedUserWarning />
          </div>

          <Button variant={ButtonVariant.SECONDARY} onClick={onClickCancelRequest} data-uie-name="do-cancel-request">
            {translate('conversationConnectionCancelRequest')}
          </Button>
        </>
      )}

      {showServicesWarning && (
        <div className="message-services-warning" data-uie-name="label-services-warning">
          {translate('conversationAppsWarning')}
        </div>
      )}

      {!isOutgoingRequest && <E2eEncryptionMessage isCellsConversation={false} />}
    </div>
  );
};
