/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import {FC, useEffect, useRef} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import cx from 'classnames';
import {noop} from 'noop-esm';

import {DraggableClickWrapper} from '../../../components/draggableClickWrapper/draggableClickWrapper';
import * as Icon from '../../../components/icon';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useApplicationContext} from '../../rootProvider';

interface PanelHeaderProps {
  onClose: () => void;
  onGoBack?: () => void;
  className?: string;
  showBackArrow?: boolean;
  showActionMute?: boolean;
  showNotificationsNothing?: boolean;
  isReverse?: boolean;
  closeUie?: string;
  closeBtnTitle?: string;
  goBackTitle?: string;
  goBackUie?: string;
  titleDataUieName?: string;
  title?: string;
  handleBlur?: () => void;
  onToggleMute?: () => void;
  shouldFocusFirstButton?: boolean;
}

const PanelHeader: FC<PanelHeaderProps> = ({
  onClose,
  isReverse,
  className = '',
  showBackArrow = true,
  showActionMute = false,
  showNotificationsNothing = false,
  goBackUie = 'back-button',
  goBackTitle,
  title = '',
  titleDataUieName = '',
  closeUie = 'do-close',
  closeBtnTitle,
  handleBlur = noop,
  onGoBack = noop,
  onToggleMute = noop,
  shouldFocusFirstButton = true,
}: PanelHeaderProps) => {
  const {translate} = useApplicationContext();
  const panelHeaderRef = useRef<HTMLHeadingElement>(null);
  const effectiveGoBackTitle = isNonEmptyString(goBackTitle)
    ? goBackTitle
    : translate('accessibility.rightPanel.GoBack');
  const effectiveCloseButtonTitle = isNonEmptyString(closeBtnTitle)
    ? closeBtnTitle
    : translate('accessibility.rightPanel.close');

  useEffect(() => {
    if (panelHeaderRef.current !== null && shouldFocusFirstButton) {
      const nextElementToFocus = panelHeaderRef.current.querySelector('button');
      // TO-DO Remove setTimeout after replacing transition group animation libray
      // triggering focus method without setTimeout is not working due to right side bar animation
      setTimeout(() => {
        nextElementToFocus?.focus();
      }, 0);
    }
  }, [shouldFocusFirstButton]);

  return (
    <header className={cx('panel__header', {'panel__header--reverse': isReverse}, className)} ref={panelHeaderRef}>
      {showBackArrow && (
        <DraggableClickWrapper
          onClick={() => {
            return onGoBack();
          }}
        >
          <button className="icon-button" data-uie-name={goBackUie} title={effectiveGoBackTitle} onBlur={handleBlur}>
            <Icon.ArrowLeftIcon />
          </button>
        </DraggableClickWrapper>
      )}

      {isNonEmptyString(title) && (
        <h2 className="panel__header__title" tabIndex={TabIndex.FOCUSABLE} data-uie-name={titleDataUieName}>
          {title}
        </h2>
      )}

      <DraggableClickWrapper onClick={onClose}>
        <button className="icon-button" data-uie-name={closeUie} title={effectiveCloseButtonTitle} onBlur={handleBlur}>
          <Icon.CloseIcon className="right-panel-close" />
        </button>
      </DraggableClickWrapper>

      {showActionMute && (
        <DraggableClickWrapper onClick={onToggleMute}>
          <button
            className={cx('right-panel-close icon-button', {
              'right-panel-mute--active': showNotificationsNothing,
            })}
            type="button"
            onClick={onToggleMute}
            data-uie-name="do-mute"
          >
            <Icon.MuteIcon />
          </button>
        </DraggableClickWrapper>
      )}
    </header>
  );
};

export {PanelHeader};
