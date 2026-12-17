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

import {Fragment, type FunctionComponent} from 'react';

import {isThisYear, isToday} from 'date-fns';
import {noop} from 'noop-esm';

import {CollectionItem} from './collectionItem';

import {FadingScrollbar} from '../../../../components/fadingScrollbar/fadingScrollbar';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {formatLocale} from '../../../../util/timeUtil';
import {useApplicationContext} from '../../../rootProvider';

interface CollectionDetailsProps {
  conversation: Conversation;
  messages: ContentMessage[];
  onClose?: () => void;
  onImageClick?: (message: ContentMessage) => void;
}

type GroupedCollection = [string, ContentMessage[]][];

const getTitleForHeader = (
  timestamp: number,
  translate: ReturnType<typeof useApplicationContext>['translate'],
): string => {
  if (isToday(timestamp)) {
    return translate('conversationToday');
  }
  return isThisYear(timestamp) ? formatLocale(timestamp, 'MMMM') : formatLocale(timestamp, 'MMMM y');
};

const groupByDate = (
  messages: ContentMessage[],
  translate: ReturnType<typeof useApplicationContext>['translate'],
): GroupedCollection => {
  return Object.entries(
    messages.reduce<{[group: string]: ContentMessage[]}>((groups, message) => {
      const group = getTitleForHeader(message.timestamp(), translate);
      groups[group] = groups[group] ?? [];
      groups[group].unshift(message);
      return groups;
    }, {}),
  );
};

const CollectionDetails: FunctionComponent<CollectionDetailsProps> = ({
  conversation,
  messages,
  onClose = noop,
  onImageClick,
}: CollectionDetailsProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {display_name} = useKoSubscribableChildren(conversation, ['display_name']);

  return (
    <div id="collection-details" className="collection-details content">
      <div className="content-titlebar">
        <div className="content-titlebar-items-left">
          <button
            className="content-titlebar-icon icon-back"
            data-uie-name="do-collection-details-close"
            onClick={onClose}
          ></button>
        </div>
        <span className="content-titlebar-items-center" data-uie-name="collection-details-conversation-name">
          {display_name}
        </span>
      </div>

      <div className="content-list-wrapper">
        <FadingScrollbar className="content-list collection-list">
          <div className="collection-images">
            {groupByDate(messages, translate).map(([groupName, groupMessages]) => {
              return (
                <Fragment key={groupName}>
                  <header className="collection-date-separator">{groupName}</header>
                  {groupMessages.map(message => {
                    return (
                      <CollectionItem
                        fireAndForgetInvoker={fireAndForgetInvoker}
                        message={message}
                        key={message.id}
                        allMessages={messages}
                        onImageClick={onImageClick}
                      />
                    );
                  })}
                </Fragment>
              );
            })}
          </div>
        </FadingScrollbar>
      </div>
    </div>
  );
};

export {CollectionDetails};
