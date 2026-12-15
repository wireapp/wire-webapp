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

import {useEffect, useMemo, useRef, type FunctionComponent} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {
  headerStyles,
  leftColumnStyles,
  closeButtonStyles,
  metadataStyles,
  metadataTextStyles,
  nameStyles,
  sourceConversationIconStyles,
  sourceConversationMetadataStyles,
  textStyles,
  timeStyles,
  downloadButtonStyles,
  actionButtonsStyles,
  editModeButtonStyles,
} from './fileHeader.styles';

import {createRelativeTimestampFormatter, useRelativeTimestamp} from '../../../hooks/useRelativeTimestamp';
import {useApplicationContext} from '../../../page/rootProvider';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import type {Conversation} from '../../../repositories/entity/conversation';
import {BadgesWithTooltip} from '../../../uiKit/dataDisplay/badgesWithTooltip/badgesWithTooltip';
import {CloseIcon} from '../../../uiKit/dataDisplay/icon/closeIcon';
import {DownloadIcon} from '../../../uiKit/dataDisplay/icon/downloadIcon';
import {MoreIcon} from '../../../uiKit/dataDisplay/icon/moreIcon';
import {ShowIcon} from '../../../uiKit/dataDisplay/icon/showIcon';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {DropdownMenu} from '../../../uiKit/surface/dropdownMenu/dropdownMenu';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {useChannelsFeatureFlag} from '../../../util/useChannelsFeatureFlag';
import {forcedDownloadFile, getFileNameWithExtension} from '../../../util/util';
import {ChannelAvatar} from '../../avatar/channelAvatar';
import {GroupAvatar} from '../../avatar/groupAvatar';
import {FileTypeIcon} from '../../conversation/common/fileTypeIcon/fileTypeIcon';
import {
  CELLS_ACTION,
  useCellsActionPermissions,
} from '../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {CellsViewerAccessLabel} from '../../conversation/conversationCells/common/cellsViewerAccessLabel/cellsViewerAccessLabel';
import {isInRecycleBin} from '../../conversation/conversationCells/common/recycleBin/recycleBin';
import {EditIcon} from '../../icon';
import {iconStyles} from '../../messagesList/message/contentMessage/asset/multipartAssets/fileAssetCard/common/fileAssetOptions/fileAssetOptions.styles';
import {MessageTime} from '../../messagesList/message/messageTime';
import {useFileHistoryModal} from '../../modals/fileHistoryModal/hooks/useFileHistoryModal';

interface FileHeaderProps {
  id: string;
  onClose: () => void;
  fileName: string;
  fileExtension: string;
  senderName: string;
  timestamp: number;
  fallbackConversationName?: string;
  sourceConversation?: Conversation;
  badges?: string[];
  fileUrl?: string;
  isEditable?: boolean;
  isInEditMode?: boolean;
  showViewOnlyLabel?: boolean;
  onEditModeChange: (isEditable: boolean) => void;
  onFileContentRefresh: () => void;
  context?: 'cells' | 'chat';
  onDownload?: () => Promise<void> | void;
  autoFocusCloseButton?: boolean;
}

type ConversationIconType = 'channel' | 'group';

export const getConversationIconType = ({
  isChannel,
  isChannelsEnabled,
}: {
  isChannel: boolean;
  isChannelsEnabled: boolean;
}): ConversationIconType => {
  return isChannel && isChannelsEnabled ? 'channel' : 'group';
};

export const FileHeader: FunctionComponent<FileHeaderProps> = ({
  id,
  onClose,
  fileUrl,
  fileName,
  fileExtension,
  senderName,
  timestamp,
  fallbackConversationName,
  sourceConversation,
  badges,
  isEditable,
  isInEditMode,
  showViewOnlyLabel = false,
  onEditModeChange,
  onFileContentRefresh,
  context = 'cells',
  onDownload,
  autoFocusCloseButton = false,
}: FileHeaderProps) => {
  const {translate} = useApplicationContext();
  const canPerformCellsAction = useCellsActionPermissions();
  const relativeTimestampFormatter = useMemo(() => {
    return createRelativeTimestampFormatter({
      justNow: translate('conversationJustNow'),
      today: translate('conversationToday'),
      yesterday: translate('conversationYesterday'),
    });
  }, [translate]);
  const timeAgo = useRelativeTimestamp(timestamp, false, relativeTimestampFormatter);
  const fileNameWithExtension = getFileNameWithExtension(fileName, fileExtension);
  const isCellsContext = context === 'cells';
  const isRecycleBin = isCellsContext && isInRecycleBin();
  const shouldShowViewOnlyLabel = isCellsContext && showViewOnlyLabel;
  const canShowDownload = isCellsContext ? canPerformCellsAction(CELLS_ACTION.DOWNLOAD) : onDownload !== undefined;
  const {showModal} = useFileHistoryModal();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (autoFocusCloseButton) {
      closeButtonRef.current?.focus();
    }
  }, [autoFocusCloseButton]);

  const handleFileDownload = async (): Promise<void> => {
    if (onDownload !== undefined) {
      await onDownload();
      return;
    }

    if (fileUrl === undefined || fileUrl.length === 0) {
      return;
    }

    const cellsRepository = container.resolve(CellsRepository);
    const node = await cellsRepository.getNode({uuid: id});
    const resolvedDownloadUrl = node.PreSignedGET?.Url ?? fileUrl;
    await forcedDownloadFile({url: resolvedDownloadUrl, name: fileNameWithExtension});
  };

  return (
    <header css={headerStyles}>
      <div css={leftColumnStyles}>
        <button
          type="button"
          ref={closeButtonRef}
          css={closeButtonStyles}
          aria-label={translate('cells.imageFullScreenModal.closeButton')}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
        <div css={metadataStyles}>
          <FileTypeIcon extension={fileExtension} />
          <div css={metadataTextStyles}>
            <h3 css={nameStyles}>{fileName}</h3>
            {(sourceConversation !== undefined ||
              (fallbackConversationName !== undefined && fallbackConversationName.length > 0)) && (
              <ConversationLabel conversation={sourceConversation} fallbackName={fallbackConversationName ?? ''} />
            )}
            <span css={textStyles}>{senderName}</span>
            <MessageTime timestamp={timestamp} data-timestamp-type="normal" css={timeStyles}>
              {timeAgo}
            </MessageTime>
          </div>
          {!isNullOrUndefined(badges) && badges.length > 0 && <BadgesWithTooltip items={badges} />}
        </div>
      </div>
      {isCellsContext && isEditable === true && !shouldShowViewOnlyLabel && (
        <div css={editModeButtonStyles}>
          <button
            title="Viewing"
            aria-label="Viewing"
            className={isInEditMode !== true ? 'active' : ''}
            onClick={() => {
              return onEditModeChange(false);
            }}
          >
            <ShowIcon width={16} height={16} />
            Viewing
          </button>
          {!isRecycleBin && canPerformCellsAction(CELLS_ACTION.EDIT) && (
            <button
              title="Editing"
              aria-label="Editing"
              className={isInEditMode === true ? 'active' : ''}
              onClick={() => {
                return onEditModeChange(true);
              }}
            >
              <EditIcon width={14} height={14} />
              Editing
            </button>
          )}
        </div>
      )}
      <div css={actionButtonsStyles}>
        {shouldShowViewOnlyLabel && (
          <CellsViewerAccessLabel
            label={translate('cells.imageFullScreenModal.viewerAccessLabel')}
            iconUieName="file-header-view-only-icon"
          />
        )}
        {!shouldShowViewOnlyLabel && !isRecycleBin && canShowDownload && (
          <Button
            variant={ButtonVariant.TERTIARY}
            css={downloadButtonStyles}
            onClick={handleFileDownload}
            disabled={onDownload === undefined && (fileUrl === undefined || fileUrl.length === 0)}
            aria-label={translate('cells.imageFullScreenModal.downloadButton')}
          >
            <DownloadIcon />
          </Button>
        )}
        {!shouldShowViewOnlyLabel &&
          isCellsContext &&
          !isRecycleBin &&
          isEditable === true &&
          canPerformCellsAction(CELLS_ACTION.VIEW_VERSION_HISTORY) && (
            <DropdownMenu>
              <DropdownMenu.Trigger asChild>
                <Button
                  variant={ButtonVariant.TERTIARY}
                  css={downloadButtonStyles}
                  aria-label={translate('cells.options.label')}
                >
                  <MoreIcon css={iconStyles} />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content>
                <DropdownMenu.Item
                  onClick={() => {
                    return showModal(id, () => {
                      return onFileContentRefresh();
                    });
                  }}
                >
                  {translate('cells.options.versionHistory')}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu>
          )}
      </div>
    </header>
  );
};

const ConversationLabel: FunctionComponent<{conversation?: Conversation; fallbackName: string}> = ({
  conversation,
  fallbackName,
}: {
  conversation?: Conversation;
  fallbackName: string;
}) => {
  if (conversation === undefined) {
    return <FallbackConversationLabel fallbackName={fallbackName} />;
  }

  return <ConversationEntityLabel conversation={conversation} fallbackName={fallbackName} />;
};

const FallbackConversationLabel: FunctionComponent<{fallbackName: string}> = ({
  fallbackName,
}: {
  fallbackName: string;
}) => {
  return (
    <span css={sourceConversationMetadataStyles}>
      <span css={sourceConversationIconStyles} aria-hidden="true">
        <GroupAvatar size="small" />
      </span>
      <span css={textStyles}>{fallbackName}</span>
    </span>
  );
};

const ConversationEntityLabel: FunctionComponent<{conversation: Conversation; fallbackName: string}> = ({
  conversation,
  fallbackName,
}: {
  conversation: Conversation;
  fallbackName: string;
}) => {
  const {isChannelsEnabled} = useChannelsFeatureFlag();
  const {isChannel, display_name: displayName} = useKoSubscribableChildren(conversation, ['isChannel', 'display_name']);
  const name = isNonEmptyString(displayName) ? displayName : fallbackName;
  const iconType = getConversationIconType({isChannel, isChannelsEnabled});

  return (
    <span css={sourceConversationMetadataStyles}>
      <span css={sourceConversationIconStyles} aria-hidden="true">
        {iconType === 'channel' ? (
          <ChannelAvatar conversationID={conversation.id} isLocked={false} size="small" />
        ) : (
          <GroupAvatar conversationID={conversation.id} size="small" />
        )}
      </span>
      <span css={textStyles}>{name}</span>
    </span>
  );
};
