/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {isNullOrUndefined, isString, isUndefined} from '@sindresorhus/is';

import {TranslatedMessageContent} from './translatedMessageContent';

import type {Translate} from '../../../../util/localizerUtil/translationTypes';
import type {PrimaryModalTranslatedMessage} from '../primaryModalTranslatedMessage';

interface MessageContentProps {
  message?: React.ReactNode;
  translatedMessage?: PrimaryModalTranslatedMessage;
  translate: Translate;
}

export const MessageContent: FunctionComponent<MessageContentProps> = ({
  message,
  translatedMessage,
  translate,
}: MessageContentProps) => {
  const hasMessage = !isNullOrUndefined(message);
  const hasTranslatedMessage = !isUndefined(translatedMessage);

  if (!hasMessage && !hasTranslatedMessage) {
    return null;
  }

  function renderRichMessageContent(): React.ReactNode {
    if (hasTranslatedMessage) {
      return <TranslatedMessageContent message={translatedMessage} translate={translate} />;
    }

    return null;
  }

  function renderMessageValue(): React.ReactNode {
    if (isString(message)) {
      return <p>{message}</p>;
    }

    return message;
  }

  function renderMessageContent(): React.ReactNode {
    if (!hasMessage) {
      return null;
    }

    return <div id="modal-description-text">{renderMessageValue()}</div>;
  }

  return (
    <div className="modal__text" data-uie-name="status-modal-text">
      {renderRichMessageContent()}
      {renderMessageContent()}
    </div>
  );
};
