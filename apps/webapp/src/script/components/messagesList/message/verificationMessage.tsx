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

import {useMemo, type FunctionComponent} from 'react';

import {amplify} from 'amplify';

import {VerificationMessageType} from '../../../message/verificationMessageType';
import {SidebarTabs, useSidebarStore} from '../../../page/leftSidebar/panels/conversations/useSidebarStore';
import {useApplicationContext} from '../../../page/rootProvider';
import {VerificationMessage as VerificationMessageEntity} from '../../../repositories/entity/message/verificationMessage';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {Declension} from '../../../util/localizerUtil/localizerUtil.types';
import {joinNames} from '../../../util/localizerUtil/userName';
import {capitalizeFirstChar} from '../../../util/stringUtil';
import {WebAppEvents} from '../../../webAppEvents';
import {VerificationIcon} from '../../verificationIcon/verificationIcon';

interface VerificationMessageProps {
  message: VerificationMessageEntity;
}

const VerificationMessage: FunctionComponent<VerificationMessageProps> = ({message}: VerificationMessageProps) => {
  const {translate} = useApplicationContext();
  const {
    userIds,
    userEntities,
    unsafeSenderName,
    VerificationMessageType: verificationMessageType,
    isSelfClient,
  } = useKoSubscribableChildren(message, [
    'userIds',
    'userEntities',
    'unsafeSenderName',
    'VerificationMessageType',
    'isSelfClient',
  ]);

  const nameList = useMemo(() => {
    const namesString = joinNames(userEntities, translate, Declension.NOMINATIVE);
    return capitalizeFirstChar(namesString);
  }, [translate, userEntities]);

  const {setCurrentTab} = useSidebarStore();

  const showDevice = (): void => {
    const topic = isSelfClient ? WebAppEvents.PREFERENCES.MANAGE_DEVICES : WebAppEvents.SHORTCUT.PEOPLE;
    setCurrentTab(SidebarTabs.PREFERENCES);
    amplify.publish(topic);
  };

  const hasMultipleUsers = userIds?.length > 1;
  const isTypeVerified = verificationMessageType === VerificationMessageType.VERIFIED;
  const isTypeUnverified = verificationMessageType === VerificationMessageType.UNVERIFIED;
  const isTypeNewDevice = verificationMessageType === VerificationMessageType.NEW_DEVICE;
  const isTypeNewMember = verificationMessageType === VerificationMessageType.NEW_MEMBER;

  const newDeviceStartedUsingText = (() => {
    if (hasMultipleUsers) {
      return translate('conversationDeviceStartedUsingMany');
    }
    if (isSelfClient) {
      return translate('conversationDeviceStartedUsingYou');
    }
    return translate('conversationDeviceStartedUsingOne');
  })();

  return (
    <div className="message-header">
      <div className="message-header-icon">
        <VerificationIcon isVerified={isTypeVerified} />
      </div>
      <div
        className="message-header-label message-header-label--verification"
        data-uie-name="element-message-verification"
        data-uie-value={verificationMessageType}
      >
        {isTypeVerified && <span>{translate('conversation.AllVerified')}</span>}
        {isTypeUnverified && (
          <>
            <span className="message-header-sender-name">{unsafeSenderName}</span>
            <span>{translate('conversationDeviceUnverified')}</span>
            <button
              type="button"
              className="button-reset-default message-verification-action accent-text"
              onClick={showDevice}
              data-uie-name="go-devices"
            >
              {isSelfClient
                ? translate('conversationDeviceYourDevices')
                : translate('conversationDeviceUserDevices', {user: userEntities[0]?.name()})}
            </button>
          </>
        )}
        {isTypeNewDevice && (
          <>
            <span className="message-header-plain-sender-name">{nameList}</span>
            <span>{newDeviceStartedUsingText}</span>
            <button
              type="button"
              className="button-reset-default message-verification-action accent-text"
              onClick={showDevice}
              data-uie-name="go-devices"
            >
              {hasMultipleUsers
                ? translate('conversationDeviceNewDeviceMany')
                : translate('conversationDeviceNewDeviceOne')}
            </button>
          </>
        )}
        {isTypeNewMember && (
          <>
            <span>{translate('conversationDeviceNewPeopleJoined')}</span>
            &nbsp;
            <button
              type="button"
              className="button-reset-default message-verification-action accent-text"
              onClick={showDevice}
              data-uie-name="go-devices"
            >
              {translate('conversationDeviceNewPeopleJoinedVerify')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export {VerificationMessage};
