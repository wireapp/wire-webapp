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

import {isTruthy} from '@sindresorhus/is';

import {EditableEvent} from './editedEventHandler';

import type {
  CompositeMessageAddEvent,
  MessageAddEvent,
  MultipartMessageAddEvent,
} from '../../../../conversation/eventBuilder/eventBuilder';
import type {StoredEvent} from '../../../../storage/record/eventRecord';

function isCompositeEvent(event: EditableEvent): event is CompositeMessageAddEvent {
  return 'items' in event.data && Array.isArray(event.data.items);
}

function isMultipartEvent(event: EditableEvent): event is MultipartMessageAddEvent {
  return 'attachments' in event.data && Array.isArray(event.data.attachments);
}

function isMessageAddEvent(event: EditableEvent): event is MessageAddEvent {
  return !isMultipartEvent(event);
}

export function getCommonMessageUpdates(
  originalEvent: StoredEvent<EditableEvent>,
  newEvent: EditableEvent,
): EditableEvent {
  const commonProps = {
    edited_time: originalEvent.edited_time,
    read_receipts: !isTruthy(newEvent.read_receipts) ? originalEvent.read_receipts : newEvent.read_receipts,
    status:
      !isTruthy(newEvent.status) || newEvent.status < originalEvent.status ? originalEvent.status : newEvent.status,
    time: originalEvent.time,
    // Belongs to the message, like its time: an edit says when the edit was written, which is never shown
    written_time: originalEvent.written_time,
  };

  // Handle composite messages
  if (isCompositeEvent(newEvent) && isCompositeEvent(originalEvent)) {
    return {
      ...newEvent,
      ...commonProps,
      data: {
        ...newEvent.data,
        expects_read_confirmation: originalEvent.data.expects_read_confirmation,
      },
    };
  }

  // Handle multipart messages
  if (isMultipartEvent(newEvent) && isMultipartEvent(originalEvent)) {
    return {
      ...newEvent,
      ...commonProps,
      data: {
        ...newEvent.data,
        attachments: newEvent.data.attachments ?? originalEvent.data.attachments,
        expects_read_confirmation: originalEvent.data.expects_read_confirmation,
      },
    };
  }

  // Handle regular text messages
  if (isMessageAddEvent(newEvent) && isMessageAddEvent(originalEvent)) {
    return {
      ...newEvent,
      ...commonProps,
      data: {
        ...newEvent.data,
        expects_read_confirmation: originalEvent.data.expects_read_confirmation,
      },
    };
  }

  throw new Error('Incompatible event types for computing common message updates');
}
