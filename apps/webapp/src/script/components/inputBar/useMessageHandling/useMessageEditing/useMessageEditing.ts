/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';

import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {WebAppEvents} from '../../../../webAppEvents';

/** Structural, so that the hook doesn't pull the message repository into an import cycle */
type EditingHolds = {
  startEditing: (message: ContentMessage) => Promise<void>;
  stopEditing: () => Promise<void>;
};

type UseMessageEditingResult = {
  editedMessage: ContentMessage | undefined;
  editMessage: (messageEntity: ContentMessage) => void;
  isEditing: boolean;
  cancelMessageEditing: (callback?: () => void) => void;
};
type UseMessageEditingParams = {
  messageRepository: EditingHolds;
  fireAndForgetInvoker: FireAndForgetInvoker;
};

export const useMessageEditing = ({
  messageRepository,
  fireAndForgetInvoker,
}: UseMessageEditingParams): UseMessageEditingResult => {
  const [editedMessage, setEditedMessage] = useState<ContentMessage | undefined>();

  const cancelMessageEditing = useCallback(
    (callback?: () => void) => {
      setEditedMessage(undefined);
      fireAndForgetInvoker.fireAndForget(async () => {
        await messageRepository.stopEditing();
      });
      callback?.();
    },
    [fireAndForgetInvoker, messageRepository],
  );

  const editMessage = useCallback(
    (messageEntity: ContentMessage) => {
      setEditedMessage(messageEntity);
      fireAndForgetInvoker.fireAndForget(async () => {
        await messageRepository.startEditing(messageEntity);
      });
    },
    [fireAndForgetInvoker, messageRepository],
  );

  useEffect(() => {
    amplify.subscribe(WebAppEvents.CONVERSATION.MESSAGE.EDIT, editMessage);

    return () => {
      amplify.unsubscribeAll(WebAppEvents.CONVERSATION.MESSAGE.EDIT);
    };
  }, [editMessage]);

  return {
    editedMessage,
    editMessage,
    isEditing: !isUndefined(editedMessage),
    cancelMessageEditing,
  };
};
