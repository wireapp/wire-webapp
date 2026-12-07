/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {useRef, type FunctionComponent} from 'react';

import {useApplicationContext} from '../../page/rootProvider';
import {Button, ButtonVariant} from '../../uiKit/inputs/button/button';
import {TabIndex} from '../../uiKit/utils/enums';
import {handleKeyDown, KEY} from '../../util/keyboardUtil';
import {CONFIG as HistoryExportConfig} from '../historyExport/historyExport';

interface BackupFileUploadProps {
  onFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  backupImportHeadLine: string;
  variant: ButtonVariant;
  cssClassName?: string;
}

const BackupFileUpload: FunctionComponent<BackupFileUploadProps> = ({
  onFileChange,
  backupImportHeadLine,
  variant,
  cssClassName = 'button button-secondary',
}: BackupFileUploadProps) => {
  const {translate} = useApplicationContext();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fileInputClick = (): void | undefined => {
    return fileInputRef.current?.click();
  };

  return (
    <>
      <label
        className="preferences-history-backup-import-field"
        data-uie-name="do-backup-import"
        id="do-backup-import"
        aria-label={backupImportHeadLine}
      >
        <span
          aria-hidden="false"
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            padding: 0,
            margin: -1,
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0,
          }}
        >
          {backupImportHeadLine}
        </span>
        <input
          id="file-import-input"
          ref={fileInputRef}
          tabIndex={TabIndex.UNFOCUSABLE}
          type="file"
          accept={`.${HistoryExportConfig.LEGACY_FILE_EXTENSION},.${HistoryExportConfig.UNIVERSAL_FILE_EXTENSION}`}
          onChange={onFileChange}
          onFocus={({target}) => {
            return target.blur();
          }}
          data-uie-name="input-import-file"
          aria-describedby="preferences-history-describe-2"
        />
      </label>
      <Button
        variant={variant}
        className={cssClassName}
        role="button"
        tabIndex={TabIndex.FOCUSABLE}
        onKeyDown={event => {
          return handleKeyDown({event, callback: fileInputClick, keys: [KEY.ENTER, KEY.SPACE]});
        }}
        onClick={() => {
          return fileInputRef.current?.click();
        }}
        aria-label={translate('backupImportRestoreHistory')}
      >
        <span>{backupImportHeadLine}</span>
      </Button>
    </>
  );
};

export {BackupFileUpload};
