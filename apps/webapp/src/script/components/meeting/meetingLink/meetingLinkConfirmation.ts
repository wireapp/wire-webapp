/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import {isUndefined} from '@sindresorhus/is';

import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {isMeetingsPremiumFeatureEnabled} from '../../../util/useMeetingsPremiumFeatureFlag';

export const MEETING_LINK_CONFIRMATION_MODAL_ID = 'meeting-link-confirmation';

export type ShowMeetingLinkConfirmationParams = {
  link: string;
  hasPassword: boolean;
  translate: Translate;
  onClosed?: () => void;
};

let showMeetingLinkConfirmationHandler: ((params: ShowMeetingLinkConfirmationParams) => void) | undefined;

export const registerMeetingLinkConfirmationHandler = (
  handler: (params: ShowMeetingLinkConfirmationParams) => void,
): void => {
  showMeetingLinkConfirmationHandler = handler;
};

export const showMeetingLinkConfirmation = (params: ShowMeetingLinkConfirmationParams): void => {
  if (!isMeetingsPremiumFeatureEnabled()) {
    return;
  }
  if (isUndefined(showMeetingLinkConfirmationHandler)) {
    throw new Error('Meeting link confirmation has not been initialized');
  }
  showMeetingLinkConfirmationHandler(params);
};
