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

import {ReactNode, type FunctionComponent} from 'react';

import cx from 'classnames';
import {DropzoneInputProps, DropzoneRootProps} from 'react-dropzone';

import {FileDropzone} from './fileDropzone/fileDropzone';

import {incomingCssClass, removeAnimationsClass} from '../../../util/util';
import {DropFileArea} from '../../dropFileArea/dropFileArea';

interface ConversationFileDropzoneProps {
  isCellsEnabled: boolean;
  isConversationFileDropzoneEnabled: boolean;
  isConversationLoaded: boolean;
  activeConversationId?: string;
  onFileDropped: (files: File[]) => void;
  isDragAccept: boolean;
  isFileDropAllowed: boolean;
  rootProps: DropzoneRootProps;
  inputProps: DropzoneInputProps;
  children: ReactNode;
}

export const ConversationFileDropzone: FunctionComponent<ConversationFileDropzoneProps> = ({
  isCellsEnabled,
  isConversationFileDropzoneEnabled,
  isConversationLoaded,
  activeConversationId,
  onFileDropped,
  isDragAccept,
  isFileDropAllowed,
  rootProps,
  inputProps,
  children,
}: ConversationFileDropzoneProps) => {
  const conversationLayout = (
    <div
      id="conversation"
      className={cx('conversation', {[incomingCssClass]: isConversationLoaded, loading: !isConversationLoaded})}
      ref={removeAnimationsClass}
      key={activeConversationId}
    >
      {children}
    </div>
  );

  if (isCellsEnabled && isConversationFileDropzoneEnabled) {
    return (
      <FileDropzone
        isDragAccept={isDragAccept}
        isFileDropAllowed={isFileDropAllowed}
        rootProps={rootProps}
        inputProps={inputProps}
      >
        {conversationLayout}
      </FileDropzone>
    );
  }

  if (isCellsEnabled) {
    return conversationLayout;
  }

  return (
    <DropFileArea
      onFileDropped={onFileDropped}
      id="conversation"
      className={cx('conversation', {[incomingCssClass]: isConversationLoaded, loading: !isConversationLoaded})}
      ref={removeAnimationsClass}
      key={activeConversationId}
    >
      {children}
    </DropFileArea>
  );
};
