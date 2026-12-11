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

import React, {HTMLProps, useEffect, useId, useRef, useState} from 'react';

import createCache from '@emotion/cache';
import {CacheProvider, CSSObject} from '@emotion/react';
import weakMemoize from '@emotion/weak-memoize';
import {isNullOrUndefined} from '@sindresorhus/is';
import {noop} from 'noop-esm';
import {createPortal} from 'react-dom';

import {
  ModalContentStyles,
  ModalContentVisibleStyles,
  ModalOverlayStyles,
  ModalOverlayVisibleStyles,
} from './modalComponent.styles';

import {TabIndex} from '../../../uiKit/utils/enums';
import {preventFocusOutside} from '../../../util/util';
import {LoadingIcon} from '../../icon';

interface ModalComponentProps extends HTMLProps<HTMLDivElement> {
  children: React.ReactNode;
  isShown: boolean;
  id?: string;
  className?: string;
  onBgClick?: () => void;
  onOpened?: () => void;
  onClosed?: () => void;
  showLoading?: boolean;
  wrapperCSS?: CSSObject;
  container?: Element | DocumentFragment;
}

const CLOSE_DELAY = 350;

const memoizedCreateCacheForHead = weakMemoize((container: HTMLHeadElement) => {
  return createCache({container, key: 'modal'});
});

const ModalComponent = ({
  id,
  className = '',
  isShown,
  onBgClick = noop,
  onOpened = noop,
  onClosed = noop,
  showLoading = false,
  wrapperCSS,
  container,
  children,
  onKeyDown,
  ...rest
}: ModalComponentProps): React.ReactPortal | null => {
  const [displayNone, setDisplayNone] = useState<boolean>(!isShown);
  const hasVisibleClass = isShown && !displayNone;
  const isMounting = useRef<boolean>(true);
  const trapId = useId();

  useEffect(() => {
    // Get the correct document based on the container
    const targetDocument = !isNullOrUndefined(container)
      ? ((container as HTMLElement).ownerDocument ?? document)
      : document;

    const trapFocus = (event: KeyboardEvent): void => {
      return preventFocusOutside(event, trapId, targetDocument);
    };

    if (isShown) {
      targetDocument.addEventListener('keydown', trapFocus);
    } else {
      targetDocument.removeEventListener('keydown', trapFocus);
    }
    return () => {
      targetDocument.removeEventListener('keydown', trapFocus);
    };
  }, [isShown, onkeydown, trapId, container]);

  useEffect(() => {
    let timeoutId = 0;
    const mounting = isMounting.current;
    isMounting.current = false;
    if (isShown) {
      onOpened();
      return setDisplayNone(false);
    }

    if (mounting) {
      // Avoid triggering the onClose event when component is mounting
      return;
    }

    timeoutId = window.setTimeout(() => {
      setDisplayNone(true);
      onClosed();
    }, CLOSE_DELAY);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [isShown]);

  if (displayNone) {
    return null;
  }

  const portalTarget = !isNullOrUndefined(container) ? container : document.body;
  const targetDocument = (portalTarget as HTMLElement).ownerDocument ?? document;
  const isForeignDocument = targetDocument !== document;

  const content = (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events,jsx-a11y/no-noninteractive-element-interactions
    <div
      role="dialog"
      aria-modal="true"
      onClick={onBgClick}
      id={id}
      css={hasVisibleClass ? ModalOverlayVisibleStyles : ModalOverlayStyles}
      tabIndex={TabIndex.FOCUSABLE}
      className={className}
      {...rest}
    >
      {showLoading ? (
        <LoadingIcon width="48" height="48" css={{path: {fill: 'var(--modal-bg)'}}} />
      ) : (
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions --- tabIndex is already set to -1 through enum value
        <div
          id={trapId}
          onClick={event => {
            return event.stopPropagation();
          }}
          tabIndex={TabIndex.UNFOCUSABLE}
          onKeyDown={event => {
            return onKeyDown !== undefined ? onKeyDown(event) : event.stopPropagation();
          }}
          css={{...(hasVisibleClass ? ModalContentVisibleStyles : ModalContentStyles), ...wrapperCSS}}
        >
          {hasVisibleClass ? children : null}
        </div>
      )}
    </div>
  );

  const portalContent = isForeignDocument ? (
    <CacheProvider value={memoizedCreateCacheForHead(targetDocument.head)}>{content}</CacheProvider>
  ) : (
    content
  );

  return createPortal(portalContent, portalTarget);
};

export {ModalComponent};
