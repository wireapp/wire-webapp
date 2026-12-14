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

import {FC} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNullOrUndefined} from '@sindresorhus/is';

import {isOfCategory} from './utils';

import {AssetImage} from '../../../../components/image/image';
import {AudioAsset} from '../../../../components/messagesList/message/contentMessage/asset/audioAsset/audioAsset';
import {FileAsset} from '../../../../components/messagesList/message/contentMessage/asset/fileAsset/fileAsset';
import {LinkPreviewAsset} from '../../../../components/messagesList/message/contentMessage/asset/linkPreviewAssetComponent';
import {MessageCategory} from '../../../../message/messageCategory';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {MediumImage} from '../../../../repositories/entity/message/mediumImage';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';

interface CollectionItemProps {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  allMessages: ContentMessage[];
  message: ContentMessage;
  onImageClick?: (message: ContentMessage) => void;
}

const CollectionItem: FC<CollectionItemProps> = ({fireAndForgetInvoker, message, onImageClick}) => {
  const {assets} = useKoSubscribableChildren(message, ['assets']);
  const firstAsset = assets[0];
  const {resource} = useKoSubscribableChildren(firstAsset as MediumImage, ['resource']);

  if (isOfCategory('images', message) === true && firstAsset.isImage() && !isNullOrUndefined(resource)) {
    return (
      <AssetImage
        css={{width: '110px', height: '110px'}}
        className="collection-image"
        image={firstAsset}
        data-uie-name="image-asset"
        onClick={() => {
          return onImageClick?.(message);
        }}
        imageStyles={{objectFit: 'cover', objectPosition: 'center'}}
      />
    );
  }
  if (isOfCategory('links', message) === MessageCategory.LINK_PREVIEW) {
    return <LinkPreviewAsset message={message} header={true} />;
  }

  if (isOfCategory('files', message) === true) {
    return <FileAsset message={message} hasHeader={true} />;
  }

  if (isOfCategory('audio', message) === true) {
    return (
      <AudioAsset
        fireAndForgetInvoker={fireAndForgetInvoker}
        className="collection-file"
        message={message}
        hasHeader={true}
      />
    );
  }

  return null;
};

export {CollectionItem};
