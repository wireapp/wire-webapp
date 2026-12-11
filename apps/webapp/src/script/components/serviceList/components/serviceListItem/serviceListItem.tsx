/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {useApplicationContext} from '../../../../page/rootProvider';
import {ServiceEntity} from '../../../../repositories/integration/serviceEntity';
import {TabIndex} from '../../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../../util/keyboardUtil';
import {Avatar, AVATAR_SIZE} from '../../../avatar/avatar';
import {listItem, listWrapper} from '../../../participantItemContent/participantItem.styles';
import {ParticipantItemContent} from '../../../participantItemContent/participantItemContent';

interface ServiceListItemProps {
  service: ServiceEntity;
  onClick: (service: ServiceEntity) => void;
}

export const ServiceListItem: FunctionComponent<ServiceListItemProps> = ({service, onClick}: ServiceListItemProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {name: serviceName} = useKoSubscribableChildren(service, ['name']);

  const onServiceClick = (): void => {
    return onClick(service);
  };

  return (
    <div
      tabIndex={TabIndex.FOCUSABLE}
      role="button"
      onClick={onServiceClick}
      onKeyDown={event => {
        return handleKeyDown({
          event,
          callback: onServiceClick,
          keys: [KEY.ENTER, KEY.SPACE],
        });
      }}
      data-uie-name="item-service"
      data-uie-value={serviceName}
      aria-label={translate('accessibility.openConversation', {name: serviceName})}
      css={listWrapper({noUnderline: true})}
    >
      <div css={listItem()}>
        <Avatar
          avatarSize={AVATAR_SIZE.SMALL}
          participant={service}
          fireAndForgetInvoker={fireAndForgetInvoker}
          aria-hidden="true"
          css={{margin: '0 16px'}}
        />

        <ParticipantItemContent participant={service} showArrow />
      </div>
    </div>
  );
};
