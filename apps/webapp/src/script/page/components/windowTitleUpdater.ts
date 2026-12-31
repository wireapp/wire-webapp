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

import {useCallback, useEffect, useState} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {match} from 'ts-pattern';
import {container} from 'tsyringe';

import {Config} from '../../config';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {NOTIFICATION_HANDLING_STATE} from '../../repositories/event/notificationHandlingState';
import {UserState} from '../../repositories/user/userState';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {getLogger} from '../../util/logger';
import {WebAppEvents} from '../../webAppEvents';
import {ContentState, useAppState} from '../useAppState';

const windowTitleLogger = getLogger('WindowTitlesViewModel');

const MIN_UNREAD_COUNT = 0;
const MIN_CONNECTION_REQUEST_COUNT = 1;

const useWindowTitle = (translate: Translate): void => {
  const userState = container.resolve(UserState);
  const conversationState = container.resolve(ConversationState);

  const contentState = useAppState(state => {
    return state.contentState;
  });
  const setUnreadMessagesCount = useAppState(state => {
    return state.setUnreadMessagesCount;
  });

  const [shouldUpdateWindowTitle, setShouldUpdateWindowTitle] = useState(true);

  const {connectRequests: connectionRequests} = useKoSubscribableChildren(userState, ['connectRequests']);
  const {activeConversation, unreadConversations} = useKoSubscribableChildren(conversationState, [
    'activeConversation',
    'unreadConversations',
  ]);

  const updateFavicon = useCallback(
    (unreadCount: number) => {
      setUnreadMessagesCount(unreadCount);

      const iconBadge = unreadCount !== 0 && !Number.isNaN(unreadCount) ? '-badge' : '';
      const existingIconLink = document.querySelector<HTMLLinkElement>("link[rel*='shortcut icon']");
      const link: HTMLLinkElement = isNullOrUndefined(existingIconLink)
        ? document.createElement('link')
        : existingIconLink;
      link.type = 'image/x-icon';
      link.rel = 'shortcut icon';
      link.href = `/image/favicon${iconBadge}.ico`;
      document.getElementsByTagName('head')[0].appendChild(link);
    },
    [setUnreadMessagesCount],
  );

  const handleNotificationStateChange = useCallback(
    (notificationState: NOTIFICATION_HANDLING_STATE) => {
      const nextShouldUpdateWindowTitle = notificationState === NOTIFICATION_HANDLING_STATE.WEB_SOCKET;

      if (shouldUpdateWindowTitle === nextShouldUpdateWindowTitle) {
        return;
      }

      setShouldUpdateWindowTitle(nextShouldUpdateWindowTitle);
      windowTitleLogger.debug(`Set window title update state to '${nextShouldUpdateWindowTitle}'`);
    },
    [shouldUpdateWindowTitle],
  );

  useEffect(() => {
    amplify.subscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, handleNotificationStateChange);

    return () => {
      amplify.unsubscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, handleNotificationStateChange);
    };
  }, [handleNotificationStateChange]);

  useEffect(() => {
    if (!shouldUpdateWindowTitle) {
      return;
    }

    const unreadConversationsCount = unreadConversations.length;
    const connectionRequestsCount = connectionRequests.length;
    const unreadCount = connectionRequestsCount + unreadConversationsCount;
    let specificTitle = unreadCount > MIN_UNREAD_COUNT ? `(${unreadCount}) ` : '';

    amplify.publish(WebAppEvents.LIFECYCLE.UNREAD_COUNT, unreadCount);
    updateFavicon(unreadCount);

    const contentSpecificTitle = match(contentState)
      .with(ContentState.CONNECTION_REQUESTS, () => {
        const multipleRequests = connectionRequestsCount > MIN_CONNECTION_REQUEST_COUNT;
        const requestsString = multipleRequests
          ? translate('conversationsConnectionRequestMany', {number: connectionRequestsCount})
          : translate('conversationsConnectionRequestOne');
        return requestsString;
      })

      .with(ContentState.CONVERSATION, ContentState.MEETING_CONVERSATION, () => {
        if (!isNullOrUndefined(activeConversation)) {
          return activeConversation.display_name();
        }
        return '';
      })

      .with(ContentState.PREFERENCES_ABOUT, () => {
        return translate('preferencesAbout');
      })

      .with(ContentState.PREFERENCES_ACCOUNT, () => {
        return translate('preferencesAccount');
      })

      .with(ContentState.PREFERENCES_AV, () => {
        return translate('preferencesAV');
      })

      .with(ContentState.PREFERENCES_TROUBLESHOOTING, () => {
        return translate('preferencesTroubleshooting');
      })

      .with(ContentState.PREFERENCES_DEVICE_DETAILS, () => {
        return translate('preferencesDeviceDetails');
      })

      .with(ContentState.PREFERENCES_DEVICES, () => {
        return translate('preferencesDevices');
      })

      .with(ContentState.PREFERENCES_OPTIONS, () => {
        return translate('preferencesOptions');
      })

      .otherwise(() => {
        return '';
      });

    specificTitle += contentSpecificTitle;

    const isTitleSet = isNonEmptyString(specificTitle) && !specificTitle.endsWith(' ');
    window.document.title = `${specificTitle}${isTitleSet ? ' · ' : ''}${Config.getConfig().BRAND_NAME}`;
  }, [
    activeConversation,
    connectionRequests.length,
    contentState,
    translate,
    unreadConversations.length,
    updateFavicon,
    shouldUpdateWindowTitle,
  ]);
};

type WindowTitleUpdaterProps = {
  readonly translate: Translate;
};

export function WindowTitleUpdater(properties: WindowTitleUpdaterProps): null {
  const {translate} = properties;

  useWindowTitle(translate);

  return null;
}
