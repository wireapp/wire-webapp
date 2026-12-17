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

import {useMemo, FC} from 'react';

import {FadingScrollbar} from '../../../components/fadingScrollbar/fadingScrollbar';
import {RadioGroup} from '../../../components/radio/radioGroup';
import {NOTIFICATION_STATE, getNotificationText} from '../../../repositories/conversation/notificationSetting';
import {Conversation} from '../../../repositories/entity/conversation';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {ViewModelRepositories} from '../../../viewModel/mainViewModel';
import {useApplicationContext} from '../../rootProvider';
import {PanelHeader} from '../panelHeader/panelHeader';

interface NotificationsProps {
  activeConversation: Conversation;
  onClose: () => void;
  onGoBack: () => void;
  repositories: ViewModelRepositories;
}

const Notifications: FC<NotificationsProps> = ({activeConversation, onGoBack, onClose, repositories}) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {notificationState} = useKoSubscribableChildren(activeConversation, ['notificationState']);
  const saveOptionNotificationPreference = (value: number): void => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await repositories.conversation.setNotificationState(activeConversation, value);
    });
  };

  const settings = useMemo(() => {
    return Object.values(NOTIFICATION_STATE).map(status => {
      return {
        label: getNotificationText(status, translate),
        value: status,
      };
    });
  }, [translate]);

  return (
    <div id="notification-settings" className="panel__page notification-settings">
      <PanelHeader
        onGoBack={onGoBack}
        onClose={onClose}
        goBackUie="go-back-notification-options"
        goBackTitle={translate('accessibility.conversation.goBack')}
        title={translate('notificationSettingsTitle')}
        closeBtnTitle={translate('accessibility.closeNotificationsLabel')}
      />

      <FadingScrollbar className="panel__content">
        <fieldset className="notification-section">
          <RadioGroup
            ariaLabelledBy={translate('notificationSettingsTitle')}
            name="preferences-options-notifications"
            selectedValue={notificationState}
            onChange={saveOptionNotificationPreference}
            options={settings}
          />
        </fieldset>

        <p className="panel__info-text notification-settings__disclaimer" tabIndex={TabIndex.FOCUSABLE}>
          {translate('notificationSettingsDisclaimer')}
        </p>
      </FadingScrollbar>
    </div>
  );
};

export {Notifications};
