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

import type {Translate} from './localizerUtil/translationTypes';

import {PrimaryModal} from '../components/modals/primaryModal';
import {AssetRepository} from '../repositories/assets/assetRepository';

const CONCURRENT_UPLOAD_LIMIT = 10;

const isHittingUploadLimit = (files: File[], assetRepository: AssetRepository, translate: Translate): boolean => {
  const concurrentUploads = files.length + assetRepository.getNumberOfOngoingUploads();
  const isHittingUploadLimit = concurrentUploads > CONCURRENT_UPLOAD_LIMIT;

  if (isHittingUploadLimit) {
    const modalOptions = {
      text: {
        message: translate('modalAssetParallelUploadsMessage', {number: CONCURRENT_UPLOAD_LIMIT}),
        title: translate('modalAssetParallelUploadsHeadline'),
      },
    };

    PrimaryModal.show(PrimaryModal.type.ACKNOWLEDGE, modalOptions, undefined, translate);
  }

  return isHittingUploadLimit;
};

export {isHittingUploadLimit};
