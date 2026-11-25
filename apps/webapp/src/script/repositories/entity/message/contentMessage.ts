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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString} from '@sindresorhus/is';
import ko from 'knockout';

import type {Asset} from './asset';
import type {FileAsset} from './fileAsset';
import type {MediumImage} from './mediumImage';
import {Message} from './message';
import {Text as TextAsset} from './text';

import type {QualifiedUserClients} from '../../../apiClient/conversation/qualifiedUserClients';
import {QualifiedId} from '../../../apiClient/user/qualifiedId';
import type {MentionCheckOptions} from '../../../message/mentionEntity';
import type {QuoteEntity} from '../../../message/quoteEntity';
import {SuperType} from '../../../message/superType';
import {copyText} from '../../../util/clipboardUtil';
import {type Translate} from '../../../util/localizerUtil';
import {formatLocale, formatTimeShort} from '../../../util/timeUtil';
import {AssetRepository} from '../../assets/assetRepository';
import {ReactionMap, ReadReceipt} from '../../storage';

export class ContentMessage extends Message {
  public readonly assets: ko.ObservableArray<Asset | FileAsset | TextAsset | MediumImage> = ko.observableArray();
  public readonly failedToSend: ko.Observable<
    {queued?: QualifiedUserClients | QualifiedId[]; failed?: QualifiedId[]} | undefined
  > = ko.observable();
  // raw content of a file that was supposed to be sent but failed. Is undefined if the message has been successfully sent
  public readonly fileData: ko.Observable<Blob | undefined> = ko.observable();
  public readonly quote = ko.observable<QuoteEntity | undefined>();
  public readonly was_edited: ko.PureComputed<boolean>;
  public replacing_message_id?: string;
  readonly edited_timestamp: ko.Observable<number | null> = ko.observable(null);
  readonly reactions = ko.observable<ReactionMap>([]);
  public super_type = SuperType.CONTENT;
  public readonly readReceipts = ko.observableArray<ReadReceipt>();

  constructor(id: string | undefined, translate: Translate) {
    super(id, undefined, translate);
    this.was_edited = ko.pureComputed(() => {
      return this.edited_timestamp() !== null;
    });
  }

  readonly displayEditedTimestamp = (): string => {
    return this.translate('conversationEditTimestamp', {date: formatTimeShort(this.edited_timestamp() ?? 0)});
  };

  /**
   * Add another content asset to the message.
   * @param asset_et New content asset
   */
  addAsset(asset_et: Asset): void {
    this.assets.push(asset_et);
  }

  copy(fireAndForgetInvoker: FireAndForgetInvoker): void {
    fireAndForgetInvoker.fireAndForget(async () => {
      await copyText((this.getFirstAsset() as TextAsset).text);
    });
  }

  /**
   * Get the first asset attached to the message.
   * @returns The first asset attached to the message
   */
  getFirstAsset(): Asset | FileAsset | TextAsset | MediumImage | undefined {
    return this.assets()[0];
  }

  /**
   * @param userId The user id to check
   * @param options.includeEveryone Whether a mention of everyone (`@all`) counts as mentioning the user
   * @returns `true` if the message mentions the user, `false` otherwise.
   */
  isUserMentioned(userId: QualifiedId, options: MentionCheckOptions = {}): boolean {
    return this.assets().some(assetEntity => {
      return (assetEntity.isText() || assetEntity.isMultipart()) && assetEntity.isUserMentioned(userId, options);
    });
  }

  /**
   * @returns `true` if the message contains a mention of everyone (`@all`), `false` otherwise.
   */
  hasEveryoneMention(): boolean {
    return this.assets().some(assetEntity => {
      return (assetEntity.isText() || assetEntity.isMultipart()) && assetEntity.hasEveryoneMention();
    });
  }

  /**
   * @param userId The user id to check
   * @returns `true` if the message quotes the user, `false` otherwise.
   */
  isUserQuoted(userId: string): boolean {
    const QuoteEntity = this.quote();
    return QuoteEntity !== undefined ? QuoteEntity.isQuoteFromUser(userId) : false;
  }

  /**
   * @param userId The user id to check
   * @returns `true` if the user was mentioned or quoted, `false` otherwise.
   */
  isUserTargeted(userId: QualifiedId, options: MentionCheckOptions = {}): boolean {
    return this.isUserMentioned(userId, options) || this.isUserQuoted(userId.id);
  }

  /**
   * Download message content.
   */
  download(assetRepository: AssetRepository, fireAndForgetInvoker: FireAndForgetInvoker): void {
    const asset_et = this.getFirstAsset() as FileAsset | MediumImage;

    if (typeof (asset_et as MediumImage).resource === 'function') {
      fireAndForgetInvoker.fireAndForget(async () => {
        await assetRepository.download((asset_et as MediumImage).resource(), this.getContentName());
      });
    } else if (typeof (asset_et as FileAsset).original_resource === 'function') {
      const fileAsset: FileAsset = asset_et;
      fireAndForgetInvoker.fireAndForget(async () => {
        await assetRepository.downloadFile(fileAsset);
      });
    }
  }

  /**
   * Get content name.
   * @returns The content/file name.
   */
  getContentName(): string {
    const asset_et = this.getFirstAsset() as FileAsset;
    let {file_name} = asset_et;

    if (!isNonEmptyString(file_name)) {
      const date = this.timestamp();
      file_name = `Wire ${formatLocale(date, 'yyyy-MM-dd')} at ${formatTimeShort(date)}`;
    }

    if (isNonEmptyString(asset_et.file_type)) {
      const file_extension = asset_et.file_type.split('/').pop();
      file_name = `${file_name}.${file_extension}`;
    }

    return file_name;
  }
}
