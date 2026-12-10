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

import {isNullOrUndefined} from '@sindresorhus/is';
import ko from 'knockout';

import type {Asset as ProtobufAsset} from '@wireapp/protocol-messaging';

import {Asset} from './asset';

import type {Logger} from '../../../logger/logger';
import {getLogger} from '../../../util/logger';
import type {AssetRemoteData} from '../../assets/assetRemoteData';
import {AssetTransferState} from '../../assets/assetTransferState';
import {AssetType} from '../../assets/assetType';

type AssetMetaData = (ProtobufAsset.IAudioMetaData | ProtobufAsset.IImageMetaData | ProtobufAsset.IVideoMetaData) & {
  duration?: number;
  loudness?: number[];
};

export class FileAsset extends Asset {
  public readonly original_resource: ko.Observable<AssetRemoteData>;
  public readonly preview_resource: ko.Observable<AssetRemoteData>;
  protected logger: Logger;
  public readonly downloadProgress: ko.PureComputed<number | undefined>;
  public readonly cancelDownload: () => void;
  public file_size: number;
  public meta: Partial<AssetMetaData>;
  public readonly status: ko.Observable<AssetTransferState>;
  public readonly upload_failed_reason: ko.Observable<ProtobufAsset.NotUploaded>;
  public conversationId: string;
  public correlation_id: string;

  constructor(id?: string) {
    super(id);
    this.type = AssetType.FILE;
    this.logger = getLogger('FileAsset');

    // AssetTransferState
    this.status = ko.observable<AssetTransferState>() as ko.Observable<AssetTransferState>;

    this.file_name = '';
    this.file_size = 0;
    this.file_type = '';

    // contains asset meta data as object
    this.meta = {};

    // asset URL, instance of an OTR asset this has to be decrypted
    this.original_resource = ko.observable<AssetRemoteData>() as ko.Observable<AssetRemoteData>;
    this.preview_resource = ko.observable<AssetRemoteData>() as ko.Observable<AssetRemoteData>;

    this.downloadProgress = ko.pureComputed(() => {
      if (!isNullOrUndefined(this.original_resource())) {
        return this.original_resource().downloadProgress;
      }

      return undefined;
    });

    this.cancelDownload = () => {
      if (!isNullOrUndefined(this.original_resource())) {
        this.original_resource().cancelDownload();
      }
    };

    this.upload_failed_reason = ko.observable<ProtobufAsset.NotUploaded>() as ko.Observable<ProtobufAsset.NotUploaded>;
  }

  reload(): void {
    this.logger.info('Restart upload');
  }
}
