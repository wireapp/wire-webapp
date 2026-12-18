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

import {isUndefined} from '@sindresorhus/is';

const observedElements = new Map<
  Element,
  {
    allowBiggerThanViewport?: boolean;
    requireFullyInView?: boolean;
    onVisible?: Function;
    onVisibilityChange?: (isVisible: boolean, isPartiallyVisible: boolean) => void;
  }
>();
const tolerance = 0.8;

const onIntersect: IntersectionObserverCallback = entries => {
  entries.forEach(({intersectionRatio, isIntersecting, target: element, rootBounds}) => {
    const observedElement = observedElements.get(element);

    if (observedElement === undefined) {
      return;
    }

    const {onVisible, onVisibilityChange, requireFullyInView, allowBiggerThanViewport} = observedElement;
    const isFullyInView = intersectionRatio >= tolerance;

    const isBiggerThanRoot = (): boolean => {
      return (
        allowBiggerThanViewport === true &&
        rootBounds !== null &&
        (element.clientHeight > rootBounds.height || element.clientWidth > rootBounds.width)
      );
    };

    const isVisible = isIntersecting && (requireFullyInView !== true || isFullyInView || isBiggerThanRoot());

    if (!isUndefined(onVisibilityChange)) {
      onVisibilityChange(!!isVisible, isIntersecting);
    } else if (isVisible) {
      removeElement(element);
      onVisible?.();
    }
  });
};

const stepCount = 100;
const thresholdSteps = Array.from({length: stepCount + 1}, (arrayElement, thresholdIndex) => {
  return thresholdIndex / stepCount;
});

const options: IntersectionObserverInit = {root: null, rootMargin: '0px', threshold: thresholdSteps};
let observer: IntersectionObserver | undefined;

function getObserver(): IntersectionObserver {
  if (observer === undefined) {
    observer = new IntersectionObserver(onIntersect, options);
  }

  return observer;
}

/**
 * Will track an element and trigger the callback only once when the element appears in viewport.
 *
 * @param element the element to observe
 * @param onVisible the callback to call when the element appears
 * @param requireFullyInView should the element be fully in view
 * @param allowBiggerThanViewport should fire when element is bigger than viewport
 */
const onElementInViewport = (
  element: HTMLElement,
  onVisible: Function,
  requireFullyInView?: boolean,
  allowBiggerThanViewport?: boolean,
): void => {
  observedElements.set(element, {allowBiggerThanViewport, onVisible, requireFullyInView});
  return getObserver().observe(element);
};

/**
 * Will track an element and trigger the callback whenever the intersecting state changes
 *
 * @param element the element to observe
 * @param onVisibilityChange the callback to call when the element intersects or not
 * @param requireFullyInView should the element be fully in view
 * @param allowBiggerThanViewport should fire when element is bigger than viewport
 */
const trackElement = (
  element: HTMLElement,
  onVisibilityChange: (isVisible: boolean, isPartiallyVisible: boolean) => void,
  requireFullyInView = false,
  allowBiggerThanViewport = false,
): void => {
  observedElements.set(element, {
    allowBiggerThanViewport,
    onVisibilityChange,
    requireFullyInView,
  });
  return getObserver().observe(element);
};

const removeElement = (element: Element): void => {
  observedElements.delete(element);
  observer?.unobserve(element);
};

export const viewportObserver = {
  onElementInViewport,
  removeElement,
  trackElement,
};
