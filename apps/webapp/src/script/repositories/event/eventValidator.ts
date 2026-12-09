/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {isNonEmptyString} from '@sindresorhus/is';

import {EventSource} from './eventSource';
import {EventValidation} from './eventValidation';

import {CONVERSATION_EVENT} from '../../apiClient/event/conversationEvent';
import {USER_EVENT} from '../../apiClient/event/userEvent';
import {isOutdatedNotificationStreamEvent} from '../../core/notification/outdatedNotificationStreamEventTypes';

export function validateEvent(
  event: {time: string; type: CONVERSATION_EVENT | USER_EVENT},
  source: EventSource,
  lastEventDateString?: string,
): EventValidation {
  const lastEventDate = isNonEmptyString(lastEventDateString) ? new Date(lastEventDateString) : undefined;

  if (isOutdatedNotificationStreamEvent(event, source, lastEventDate)) {
    return EventValidation.OUTDATED_TIMESTAMP;
  }

  return EventValidation.VALID;
}
