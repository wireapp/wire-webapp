/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import React, {useEffect, type FunctionComponent} from 'react';

import {amplify} from 'amplify';

import {ListWrapper} from './listWrapper';

import {Runtime} from '../../../commons/util/runtime';
import * as Icon from '../../../components/icon';
import {PrimaryModal} from '../../../components/modals/primaryModal';
import {
  ClientNotificationData,
  Notification,
  PreferenceNotificationRepository,
} from '../../../repositories/notification/preferenceNotificationRepository';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {TabIndex} from '../../../uiKit/utils/enums';
import {canUseTroubleshooter} from '../../../util/canUseTroubleshooter';
import {WebAppEvents} from '../../../webAppEvents';
import {useApplicationContext} from '../../rootProvider';
import {ContentState, useAppState} from '../../useAppState';

type PreferencesProps = {
  onPreferenceItemClick: (itemId: ContentState) => void;
  teamRepository: Pick<TeamRepository, 'getTeam'>;
  preferenceNotificationRepository: Pick<PreferenceNotificationRepository, 'getNotifications'>;
  onClose?: () => void;
};

interface PreferencesItemProps {
  IconComponent: React.FC;
  isSelected: boolean;
  label: string;
  onSelect: () => void;
  uieName: string;
}

const showNotification = (
  type: string,
  aggregatedNotifications: Notification[],
  translate: ReturnType<typeof useApplicationContext>['translate'],
): void => {
  switch (type) {
    case PreferenceNotificationRepository.CONFIG.NOTIFICATION_TYPES.NEW_CLIENT: {
      PrimaryModal.show(
        PrimaryModal.type.ACCOUNT_NEW_DEVICES,
        {
          data: aggregatedNotifications.map(notification => {
            return notification.data;
          }) as ClientNotificationData[],
          preventClose: true,
          secondaryAction: {
            action: () => {
              amplify.publish(WebAppEvents.CONTENT.SWITCH, ContentState.PREFERENCES_DEVICES);
            },
          },
        },
        undefined,
        translate,
      );
      break;
    }

    case PreferenceNotificationRepository.CONFIG.NOTIFICATION_TYPES.READ_RECEIPTS_CHANGED: {
      PrimaryModal.show(
        PrimaryModal.type.ACCOUNT_READ_RECEIPTS_CHANGED,
        {
          data: aggregatedNotifications.pop()?.data as boolean,
          preventClose: true,
        },
        undefined,
        translate,
      );
      break;
    }
  }
};

const NEW_DEVICE_NOTIFICATION_STATES = [ContentState.PREFERENCES_ACCOUNT, ContentState.PREFERENCES_DEVICES];

const PreferenceItem: FunctionComponent<PreferencesItemProps> = ({
  onSelect,
  isSelected,
  label,
  uieName,
  IconComponent,
}: PreferencesItemProps) => {
  return (
    <li
      role="tab"
      aria-selected={isSelected}
      aria-controls={label}
      tabIndex={TabIndex.UNFOCUSABLE}
      className="left-list-item"
    >
      <button
        type="button"
        className={`left-list-item-button ${isSelected ? 'left-list-item-button--active' : ''}`}
        onClick={onSelect}
        data-uie-name={uieName}
      >
        <span className="left-column-icon">
          <IconComponent />
        </span>
        <span className="column-center">{label}</span>
      </button>
    </li>
  );
};

const Preferences: FunctionComponent<PreferencesProps> = ({
  teamRepository,
  preferenceNotificationRepository,
  onPreferenceItemClick,
  onClose,
}: PreferencesProps) => {
  const {fireAndForgetInvoker, translate, isFeatureToggleEnabled} = useApplicationContext();
  const contentState = useAppState(state => {
    return state.contentState;
  });

  useEffect(() => {
    // Update local team
    fireAndForgetInvoker.fireAndForget(async () => {
      await teamRepository.getTeam();
    });
  }, [teamRepository, fireAndForgetInvoker]);

  useEffect(() => {
    if (NEW_DEVICE_NOTIFICATION_STATES.includes(contentState)) {
      preferenceNotificationRepository.getNotifications().forEach(({type, notification}) => {
        showNotification(type, notification, translate);
      });
    }
  }, [contentState, preferenceNotificationRepository, translate]);

  const supportsCalling = Runtime.isSupportingLegacyCalling();

  const preferencesItems = [
    {
      IconComponent: Icon.ProfileIcon,
      id: ContentState.PREFERENCES_ACCOUNT,
      label: translate('preferencesAccount'),
      uieName: 'go-account',
    },
    {
      IconComponent: Icon.DevicesIcon,
      id: ContentState.PREFERENCES_DEVICES,
      label: translate('preferencesDevices'),
      uieName: 'go-devices',
    },
    {
      IconComponent: Icon.OptionsIcon,
      id: ContentState.PREFERENCES_OPTIONS,
      label: translate('preferencesOptions'),
      uieName: 'go-options',
    },
    {
      IconComponent: Icon.AvIcon,
      hidden: !supportsCalling,
      id: ContentState.PREFERENCES_AV,
      label: translate('preferencesAV'),
      uieName: 'go-audio-video',
    },
    {
      IconComponent: Icon.NetworkIcon,
      hidden: !canUseTroubleshooter(isFeatureToggleEnabled),
      id: ContentState.PREFERENCES_TROUBLESHOOTING,
      label: translate('preferencesTroubleshooting'),
      uieName: 'go-troubleshooting',
    },
    {
      IconComponent: Icon.AboutIcon,
      id: ContentState.PREFERENCES_ABOUT,
      label: translate('preferencesAbout'),
      uieName: 'go-about',
    },
  ];

  return (
    <ListWrapper
      id="preferences"
      header={translate('preferencesHeadline')}
      headerUieName="preferences-header-title"
      onClose={onClose}
    >
      <ul
        role="tablist"
        aria-label={translate('tooltipPreferencesTabs')}
        className="left-list-items no-scroll preferences-list-items"
      >
        {preferencesItems
          .filter(item => {
            return item.hidden !== true;
          })
          .map(item => {
            return (
              <PreferenceItem
                key={item.id}
                label={item.label}
                onSelect={() => {
                  return onPreferenceItemClick(item.id);
                }}
                isSelected={contentState === item.id}
                uieName={item.uieName}
                IconComponent={item.IconComponent}
              />
            );
          })}
      </ul>
    </ListWrapper>
  );
};

export {Preferences};
