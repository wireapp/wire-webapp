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

import {
  HTMLProps,
  MouseEvent,
  FocusEvent,
  ReactNode,
  ReactPortal,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';

import {CSSObject} from '@emotion/react';
import {isNullOrUndefined} from '@sindresorhus/is';
import {createPortal} from 'react-dom';
import {isDefined} from 'ts-extras';

import type {Theme} from '../../identity/theme/theme';

const centeredWidthDivisor = 2;
const paddingSideCount = 2;

const paddingDistance = 8;
const NAME_TOOLTIP_DELAY_MILLISECONDS = 500;

const tooltipStyle: (theme: Theme) => CSSObject = theme => {
  return {
    position: 'fixed',
    zIndex: 'var(--z-index-level-8)',
    maxWidth: '300px',
    filter: 'drop-shadow(1px 2px 6px rgba(0, 0, 0, 0.3))',
    borderRadius: '4px',

    "&[data-position='top']": {
      paddingBottom: `${paddingDistance}px`,

      '.tooltip-arrow': {
        borderTop: `10px solid ${theme.Tooltip.backgroundColor}`,
        bottom: 0,
      },
    },
    "&[data-position='bottom']": {
      paddingTop: `${paddingDistance}px`,

      '.tooltip-arrow': {
        borderBottom: `10px solid ${theme.Tooltip.backgroundColor}`,
        top: 0,
      },
    },

    '.tooltip-content': {
      color: theme.Tooltip.color,
      backgroundColor: theme.Tooltip.backgroundColor,
      borderRadius: '4px',
      fontSize: '12px',
      lineHeight: '14px',
      fontWeight: 400,
      padding: `${paddingDistance}px 8px`,
      textAlign: 'center',
      overflowWrap: 'break-word',
    },

    '.tooltip-arrow': {
      width: 0,
      height: 0,
      borderLeft: '8px solid transparent',
      borderRight: '8px solid transparent',
      position: 'absolute',
    },
  };
};

type PositionRect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};
type NameTextDimensions = {
  readonly availableWidth: number;
  readonly textWidth: number;
};

export function isTextTruncated(textWidth: number, availableWidth: number): boolean {
  return textWidth > availableWidth;
}

type PortalProps = {
  readonly children: ReactNode;
  readonly wrapperRect: PositionRect | undefined;
  readonly selector?: string;
  readonly isPassiveNameTooltip?: boolean;
};

function stopPassiveNameTooltipEventPropagation(event: MouseEvent<HTMLDivElement>): void {
  event.stopPropagation();
}

function PortalComponent(options: PortalProps): ReactPortal | null {
  const {children, wrapperRect, selector = '#wire-app', isPassiveNameTooltip = false} = options;

  const [isTouchingTop, setIsTouchingTop] = useState(false);
  const arrowRef = useRef<HTMLDivElement>(null);
  const targetElement = document.querySelector(selector);

  if (isNullOrUndefined(targetElement) || isNullOrUndefined(wrapperRect)) {
    return null;
  }

  const tooltipRef = (element: HTMLDivElement | null): void => {
    if (isNullOrUndefined(element)) {
      return;
    }

    element.style.left = '';
    element.style.right = '';
    arrowRef.current?.style.removeProperty('left');
    arrowRef.current?.style.removeProperty('right');
    arrowRef.current?.style.removeProperty('transform');

    const tooltipRect = element.getBoundingClientRect();
    const isTouchingTopEdge = wrapperRect.y <= tooltipRect.height + paddingDistance * paddingSideCount;
    setIsTouchingTop(isTouchingTopEdge);

    const isTouchingLeftEdge =
      wrapperRect.x <= tooltipRect.width / centeredWidthDivisor + paddingDistance * paddingSideCount;
    const isTouchingRightEdge =
      wrapperRect.x + tooltipRect.width / centeredWidthDivisor + paddingDistance * paddingSideCount >=
      window.innerWidth;

    const arrow = arrowRef.current;

    if (isTouchingLeftEdge) {
      element.style.left = `${paddingDistance}px`;
      if (!isNullOrUndefined(arrow)) {
        arrow.style.left = `${wrapperRect.x - paddingDistance}px`;
      }
    } else if (isTouchingRightEdge) {
      element.style.right = `${paddingDistance}px`;
      if (!isNullOrUndefined(arrow)) {
        const arrowRightOffset = window.innerWidth - wrapperRect.x - wrapperRect.width - paddingDistance;
        arrow.style.right = `${arrowRightOffset}px`;
      }
    } else {
      const elementWidth = (element.scrollWidth - wrapperRect.width) / centeredWidthDivisor;
      element.style.left = `${wrapperRect.x - elementWidth}px`;
      if (!isNullOrUndefined(arrow)) {
        arrow.style.left = '50%';
        arrow.style.transform = 'translateX(-50%)';
      }
    }

    if (isTouchingTopEdge) {
      element.style.top = `${wrapperRect.y + wrapperRect.height}px`;
    } else {
      element.style.top = `${wrapperRect.y - element.clientHeight}px`;
    }
  };

  return createPortal(
    <div
      ref={tooltipRef}
      className="tooltip"
      css={(theme: Theme) => {
        return tooltipStyle(theme);
      }}
      data-position={isTouchingTop ? 'bottom' : 'top'}
      role="tooltip"
      onClickCapture={isPassiveNameTooltip ? stopPassiveNameTooltipEventPropagation : undefined}
      onContextMenuCapture={isPassiveNameTooltip ? stopPassiveNameTooltipEventPropagation : undefined}
    >
      <div ref={arrowRef} className="tooltip-arrow" />

      <div className="tooltip-content" data-testid="tooltip-content">
        {children}
      </div>
    </div>,
    targetElement,
  );
}

type TruncatedNameTooltipConfig = {
  readonly isNameFocusVisible: boolean;
};

export interface TooltipProps<T = HTMLDivElement> extends HTMLProps<T> {
  body: ReactNode;
  selector?: string;
  readonly truncatedNameTooltip?: TruncatedNameTooltipConfig;
}

function pointToRect(pointerX: number, pointerY: number): PositionRect {
  return {
    x: pointerX,
    y: pointerY,
    width: 0,
    height: 0,
  };
}

export function Tooltip(options: TooltipProps): ReactElement {
  const {children, body, selector = '#wire-app', truncatedNameTooltip, ...wrapperProps} = options;
  const showTruncatedNameTooltip = isDefined(truncatedNameTooltip);
  const isNameFocusVisible = isDefined(truncatedNameTooltip) ? truncatedNameTooltip.isNameFocusVisible : false;

  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isNameTextTruncated, setIsNameTextTruncated] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [wrapperRect, setWrapperRect] = useState<PositionRect | undefined>(undefined);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const pointerPositionRef = useRef<{x: number; y: number} | undefined>(undefined);
  const isActive = isHovered || isFocused || isNameFocusVisible;
  const tooltipDelay = showTruncatedNameTooltip ? NAME_TOOLTIP_DELAY_MILLISECONDS : 0;

  const measureNameText = useCallback((): NameTextDimensions | undefined => {
    const nameElement = wrapperRef.current?.firstElementChild;

    if (!(nameElement instanceof HTMLElement)) {
      return undefined;
    }

    return {
      availableWidth: nameElement.clientWidth,
      textWidth: nameElement.scrollWidth,
    };
  }, []);

  const captureWrapperPosition = useCallback((): void => {
    const pointerPosition = pointerPositionRef.current;
    const wrapperElement = wrapperRef.current;
    const wrapperBounds = wrapperElement?.getBoundingClientRect();
    const elementPosition = isDefined(wrapperBounds)
      ? {x: wrapperBounds.x, y: wrapperBounds.y, width: wrapperBounds.width, height: wrapperBounds.height}
      : undefined;

    const nextWrapperRect =
      showTruncatedNameTooltip && isDefined(pointerPosition)
        ? pointToRect(pointerPosition.x, pointerPosition.y)
        : elementPosition;

    setWrapperRect(nextWrapperRect);
  }, [showTruncatedNameTooltip]);

  const onElementEnter = function onElementEnter(event: MouseEvent<HTMLDivElement>): void {
    const isPointerPositionNeeded = showTruncatedNameTooltip && !isNameFocusVisible;
    pointerPositionRef.current = isPointerPositionNeeded ? {x: event.clientX, y: event.clientY} : undefined;

    setIsHovered(true);
    setIsDismissed(false);
  };

  const onElementMove = function onElementMove(event: MouseEvent<HTMLDivElement>): void {
    const shouldTrackPointerPosition = isHovered && !isNameFocusVisible;
    if (shouldTrackPointerPosition) {
      pointerPositionRef.current = {x: event.clientX, y: event.clientY};
    }
  };

  const onElementLeave = function onElementLeave(): void {
    pointerPositionRef.current = undefined;
    const shouldCaptureFocusedPosition = isFocused || isNameFocusVisible;
    if (shouldCaptureFocusedPosition) {
      captureWrapperPosition();
    }
    setIsHovered(false);
  };

  const onElementFocus = function onElementFocus(): void {
    pointerPositionRef.current = undefined;
    setIsFocused(true);
    setIsDismissed(false);
  };

  const onElementBlur = function onElementBlur(event: FocusEvent<HTMLDivElement>): void {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }

    setIsFocused(false);
  };

  useEffect(() => {
    if (!isNameFocusVisible) {
      return undefined;
    }

    pointerPositionRef.current = undefined;
    setIsDismissed(false);

    captureWrapperPosition();

    return undefined;
  }, [captureWrapperPosition, isNameFocusVisible]);

  useEffect(() => {
    if (!isActive || !showTruncatedNameTooltip || isDismissed) {
      return undefined;
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        dismissTooltip();
      }
    }

    function dismissTooltip(): void {
      setIsDismissed(true);
      setIsVisible(false);
    }

    function onScroll(): void {
      const shouldDismissForScroll = !isNameFocusVisible || isVisible;
      if (shouldDismissForScroll) {
        dismissTooltip();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', dismissTooltip);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', dismissTooltip);
    };
  }, [isActive, isDismissed, isNameFocusVisible, isVisible, showTruncatedNameTooltip]);

  useEffect(() => {
    if (!showTruncatedNameTooltip) {
      return undefined;
    }

    if (!isActive || isDismissed) {
      return undefined;
    }

    const nameElement = wrapperRef.current?.firstElementChild;
    if (!(nameElement instanceof HTMLElement)) {
      return undefined;
    }

    let previousAvailableWidth: number | undefined = undefined;

    function updateTextTruncation(): void {
      const nameTextDimensions = measureNameText();
      if (!isDefined(nameTextDimensions)) {
        return;
      }

      setIsNameTextTruncated(isTextTruncated(nameTextDimensions.textWidth, nameTextDimensions.availableWidth));

      const hasAvailableWidthChanged =
        isDefined(previousAvailableWidth) && nameTextDimensions.availableWidth !== previousAvailableWidth;
      previousAvailableWidth = nameTextDimensions.availableWidth;

      if (hasAvailableWidthChanged) {
        if (isNameFocusVisible) {
          captureWrapperPosition();
        }
      }
    }

    updateTextTruncation();

    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const resizeObserver = new ResizeObserver(updateTextTruncation);
    resizeObserver.observe(nameElement);

    return () => {
      resizeObserver.disconnect();
    };
  }, [
    body,
    children,
    captureWrapperPosition,
    isActive,
    isDismissed,
    isNameFocusVisible,
    measureNameText,
    showTruncatedNameTooltip,
  ]);

  useEffect(() => {
    if (!isActive || isDismissed || (showTruncatedNameTooltip && !isNameTextTruncated)) {
      setIsVisible(false);
      return undefined;
    }

    if (tooltipDelay === 0) {
      captureWrapperPosition();
      setIsVisible(true);

      return undefined;
    }

    const showTooltipAfterDelay = window.setTimeout(() => {
      const nameTextDimensions = measureNameText();
      const isCurrentNameTruncated =
        isDefined(nameTextDimensions) &&
        isTextTruncated(nameTextDimensions.textWidth, nameTextDimensions.availableWidth);
      const canShowTooltip = !showTruncatedNameTooltip || isCurrentNameTruncated;

      if (canShowTooltip) {
        captureWrapperPosition();
        setIsVisible(true);
      }
    }, tooltipDelay);

    return () => {
      window.clearTimeout(showTooltipAfterDelay);
    };
  }, [
    captureWrapperPosition,
    isActive,
    isDismissed,
    isNameTextTruncated,
    measureNameText,
    showTruncatedNameTooltip,
    tooltipDelay,
  ]);

  return (
    <div
      ref={wrapperRef}
      role="presentation"
      data-testid="tooltip-wrapper"
      onMouseEnter={onElementEnter}
      onMouseLeave={onElementLeave}
      onMouseMove={showTruncatedNameTooltip ? onElementMove : undefined}
      onFocus={onElementFocus}
      onBlur={onElementBlur}
      style={{width: 'max-content'}}
      {...wrapperProps}
    >
      {children}

      {isVisible && (
        <PortalComponent wrapperRect={wrapperRect} selector={selector} isPassiveNameTooltip={showTruncatedNameTooltip}>
          {body}
        </PortalComponent>
      )}
    </div>
  );
}
