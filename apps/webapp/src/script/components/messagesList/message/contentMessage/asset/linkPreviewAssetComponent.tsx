/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {UIEvent, useRef, type FunctionComponent} from 'react';

import {isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import cx from 'classnames';

import {AssetHeader} from './common/assetHeader/assetHeader';

import {useApplicationContext} from '../../../../../page/rootProvider';
import type {ContentMessage} from '../../../../../repositories/entity/message/contentMessage';
import type {Text} from '../../../../../repositories/entity/message/text';
import {useKoSubscribableChildren} from '../../../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../../../util/keyboardUtil';
import {safeWindowOpen} from '../../../../../util/sanitizationUtil';
import {cleanURL, prependProtocol} from '../../../../../util/urlUtil';
import {isTweetUrl} from '../../../../../util/validationUtil';
import {Image} from '../../../../image/image';
import {useMessageFocusedTabIndex} from '../../util';

interface LinkPreviewAssetProps {
  /** Does the asset have a visible header? */
  header?: boolean;
  message: ContentMessage;
  isFocusable?: boolean;
}

const maximumTweetAuthorLength = 20;

const LinkPreviewAsset: FunctionComponent<LinkPreviewAssetProps> = ({
  header = false,
  message,
  isFocusable = true,
}: LinkPreviewAssetProps) => {
  const {translate} = useApplicationContext();
  const {
    previews: [preview],
  } = useKoSubscribableChildren(message.getFirstAsset() as Text, ['previews']);

  const isTypeTweet = !isNullOrUndefined(preview?.tweet);
  const isTweet = isTypeTweet && isTweetUrl(preview?.url);
  const author = isTweet ? preview.tweet?.author?.substring(0, maximumTweetAuthorLength) : '';
  const previewImage = preview?.image;
  const {isObfuscated} = useKoSubscribableChildren(message, ['isObfuscated']);
  const messageFocusedTabIndex = useMessageFocusedTabIndex(isFocusable);

  const linkRef = useRef<HTMLAnchorElement>(null);

  const onClick = ({target}: UIEvent): void => {
    // Clicking on the link directly will already open the link, so we don't want to open it manually
    const wasLinkClicked = target === linkRef.current;

    if (!message.isExpired() && !wasLinkClicked) {
      safeWindowOpen(preview?.url);
    }
  };

  return isObfuscated ? (
    <div className="link-preview-asset ephemeral-asset-expired">
      <div className="link-preview-image-container">
        <div className="link-preview-image-placeholder icon-link bg-color-ephemeral text-white" />
      </div>
      <div className="link-preview-info">
        <p
          className={cx(
            'link-preview-info-title',
            'ephemeral-message-obfuscated',
            `link-preview-info-title-${header ? 'singleline' : 'multiline'}`,
          )}
        >
          {preview?.title}
        </p>
        <p className="link-preview-info-link ephemeral-message-obfuscated ellipsis">{preview?.url}</p>
      </div>
    </div>
  ) : (
    <div
      role="button"
      tabIndex={messageFocusedTabIndex}
      className="link-preview-asset"
      onClick={onClick}
      onKeyDown={event => {
        return handleKeyDown({
          event,
          callback: () => {
            return onClick(event);
          },
          keys: [KEY.ENTER, KEY.SPACE],
        });
      }}
    >
      <div className="link-preview-image-container">
        {!isUndefined(previewImage) ? (
          <Image
            className="link-preview-image"
            imageStyles={{height: '100%', objectFit: 'cover', objectPosition: 'center'}}
            image={previewImage}
            data-uie-name="link-preview-image"
          />
        ) : (
          <div className="link-preview-image-placeholder icon-link" />
        )}
      </div>
      <div className="link-preview-info">
        {header && <AssetHeader message={message} />}
        {!isUndefined(preview) && (
          <>
            <p
              className={cx(
                'link-preview-info-title',
                `link-preview-info-title-${header ? 'singleline' : 'multiline'}`,
              )}
              data-uie-name="link-preview-title"
            >
              {preview.title}
            </p>
            {isTweet ? (
              <div
                className="link-preview-info-link text-foreground"
                title={preview.url}
                data-uie-name="link-preview-tweet-author"
              >
                <p className="font-weight-bold link-preview-info-title-singleline">{author}</p>
                <p>{translate('conversationTweetAuthor')}</p>
              </div>
            ) : (
              <a
                className="link-preview-info-link text-foreground ellipsis"
                href={prependProtocol(preview.url)}
                target="_blank"
                rel="noopener noreferrer"
                title={preview.url}
                data-uie-name="link-preview-url"
                ref={linkRef}
              >
                {cleanURL(preview.url)}
              </a>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export {LinkPreviewAsset};
