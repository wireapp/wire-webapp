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

import type {FunctionComponent} from 'react';

import {useApplicationContext} from '../../../page/rootProvider';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {renderMessage} from '../../../util/messageRenderer';
import {RestrictedVideo} from '../../asset/restrictedVideo';
import {ParticipantMicOnIcon} from '../../calling/participantMicOnIcon';
import * as Icon from '../../icon';
import {AssetImage} from '../../image/image';
import {MultipartAssetPreview} from '../../messagesList/message/contentMessage/asset/multipartAssetPreview';

interface ReplyBarProps {
  replyMessageEntity: ContentMessage;
  onCancel: () => void;
}

export const ReplyBar: FunctionComponent<ReplyBarProps> = ({replyMessageEntity, onCancel}: ReplyBarProps) => {
  const {translate} = useApplicationContext();
  const {
    assets,
    senderName,
    was_edited: wasEdited,
    timestamp,
  } = useKoSubscribableChildren(replyMessageEntity, ['assets', 'senderName', 'was_edited', 'timestamp']);
  const replyAsset = assets?.[0];

  const isMultipart = replyAsset?.isMultipart();

  const cellAssets = isMultipart ? replyAsset.getCellAssets() : [];
  const attachmentsCount = cellAssets.length;

  const attachmentsCountCopy =
    attachmentsCount === 1
      ? translate('replyBarSingleAttachment')
      : translate('replyBarMultipleAttachments', {count: attachmentsCount});

  const shouldRenderText = isMultipart ? replyAsset.should_render_text?.() : false;

  return (
    <div className="input-bar__reply" data-uie-name="input-bar-reply-box">
      <button
        aria-label={translate('replyBarCancelMessage')}
        type="button"
        className="button-reset-default"
        onClick={onCancel}
        data-uie-name="do-close-reply-box"
      >
        <Icon.CloseIcon className="close-icon" />
      </button>

      <div className="input-bar__reply__body">
        <div className="input-bar__reply__vert-bar"></div>

        <div className="input-bar__reply__text">
          <div className="input-bar__reply__sender-name">
            <span data-uie-name="label-name-reply-box" tabIndex={TabIndex.FOCUSABLE}>
              {senderName}
            </span>

            {wasEdited && (
              <Icon.EditIcon
                className="edit-icon"
                data-uie-name="message-edited-reply-box"
                aria-label={translate('replyBarEditMessage')}
                tabIndex={TabIndex.FOCUSABLE}
              />
            )}
          </div>

          {isMultipart && (
            <>
              {shouldRenderText && (
                <div
                  className="input-bar__reply__message input-bar__reply__message__text"
                  data-uie-name="media-text-reply-box"
                  dangerouslySetInnerHTML={{__html: renderMessage(replyAsset.text, undefined, replyAsset.mentions())}}
                  aria-label={replyAsset.text}
                  tabIndex={TabIndex.FOCUSABLE}
                />
              )}
              {attachmentsCount > 0 && (
                <MultipartAssetPreview
                  cellAssets={cellAssets}
                  conversationId={replyMessageEntity.conversation_id}
                  attachmentsCountCopy={attachmentsCountCopy}
                  senderName={senderName}
                  timestamp={timestamp}
                  translate={translate}
                />
              )}
            </>
          )}

          {replyAsset?.isText() && (
            <div
              className="input-bar__reply__message input-bar__reply__message__text"
              data-uie-name="media-text-reply-box"
              dangerouslySetInnerHTML={{__html: renderMessage(replyAsset.text, undefined, replyAsset.mentions())}}
              aria-label={replyAsset.text}
              tabIndex={TabIndex.FOCUSABLE}
            />
          )}

          {replyAsset?.isImage() && (
            <div
              data-uie-name="media-picture-reply-box"
              tabIndex={TabIndex.FOCUSABLE}
              aria-label={replyAsset.file_name}
            >
              <AssetImage className="bar__reply__message input-bar__reply__message__image" image={replyAsset} isQuote />
            </div>
          )}

          {replyAsset?.isVideo() && (
            <div data-uie-name="media-video-reply-box" tabIndex={TabIndex.FOCUSABLE} aria-label={replyAsset.file_name}>
              <RestrictedVideo className="input-bar__reply__message" showMessage={false} isSmall />
            </div>
          )}

          {replyAsset?.isAudio() && (
            <div className="input-bar__reply__message" data-uie-name="media-audio-reply-box">
              <ParticipantMicOnIcon className="input-bar__reply__icon" />

              <span tabIndex={TabIndex.FOCUSABLE}>{translate('replyAudioMessage')}</span>
            </div>
          )}

          {replyAsset?.isFile() && (
            <div className="input-bar__reply__message" data-uie-name="media-file-reply-box">
              <Icon.FileIcon className="input-bar__reply__icon" />

              <span tabIndex={TabIndex.FOCUSABLE}>{replyAsset.file_name}</span>
            </div>
          )}

          {replyAsset?.isLocation() && (
            <div className="input-bar__reply__message" data-uie-name="media-location-reply-box">
              <Icon.LocationIcon className="input-bar__reply__icon" aria-label={translate('replyBarLocation')} />

              <span tabIndex={TabIndex.FOCUSABLE}>{replyAsset.name}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
