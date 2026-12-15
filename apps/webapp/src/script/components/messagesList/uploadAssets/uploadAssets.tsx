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

import {isEmptyArray, isNonEmptyArray, isUndefined} from '@sindresorhus/is';

import {UploadAssetItem} from './components/uploadAssetItem/uploadAssetItem';
import {uploadAssetsContainer} from './uploadAssets.styles';

import {AssetRepository} from '../../../repositories/assets/assetRepository';
import {useKoSubscribableChildren} from '../../../util/componentUtil';

interface Props {
  assetRepository: AssetRepository;
  conversationId: string;
  scrollToEnd?: () => void;
}

export const UploadAssets: FunctionComponent<Props> = ({assetRepository, conversationId, scrollToEnd}: Props) => {
  const {processQueue, uploadProgressQueue} = useKoSubscribableChildren(assetRepository, [
    'processQueue',
    'uploadProgressQueue',
  ]);

  if (!isNonEmptyArray(processQueue)) {
    return null;
  }

  const currentConversationProcessQueue = processQueue.filter(item => {
    return item.conversationId === conversationId;
  });

  if (isEmptyArray(currentConversationProcessQueue)) {
    return null;
  }

  const uploadProgressMap = new Map(
    uploadProgressQueue.map(item => {
      return [item.messageId, item];
    }),
  );

  return (
    <div css={uploadAssetsContainer} data-uie-name="upload-assets">
      {currentConversationProcessQueue.map(processingMessage => {
        const processingAsset = uploadProgressMap.get(processingMessage.message.messageId);

        if (isUndefined(processingAsset)) {
          return null;
        }

        return (
          <UploadAssetItem
            assetRepository={assetRepository}
            message={processingMessage.message}
            key={processingMessage.message.messageId}
            scrollToEnd={scrollToEnd}
          />
        );
      })}
    </div>
  );
};
