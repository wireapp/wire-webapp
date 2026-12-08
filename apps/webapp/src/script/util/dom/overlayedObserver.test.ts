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

import {noop} from 'noop-esm';
import {vi} from 'vitest';

import {overlayedObserver} from './overlayedObserver';

type TestTimerApi = Pick<
  typeof jest,
  'useFakeTimers' | 'advanceTimersByTime' | 'getTimerCount' | 'clearAllTimers' | 'useRealTimers'
>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

describe('overlayedObserver', () => {
  let originalElementFromPointDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    testTimerApi.useFakeTimers();
    originalElementFromPointDescriptor = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  });

  afterEach(() => {
    document.querySelectorAll('div').forEach(element => {
      overlayedObserver.removeElement(element);
    });
    document.body.replaceChildren();
    if (originalElementFromPointDescriptor !== undefined) {
      Object.defineProperty(document, 'elementFromPoint', originalElementFromPointDescriptor);
    } else {
      Reflect.deleteProperty(document, 'elementFromPoint');
    }
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  describe('addElement', () => {
    it('calls the callback right away if the element is not overlayed', () => {
      const callbackSpy = {
        onVisible: noop,
      };
      vi.spyOn(callbackSpy, 'onVisible');

      const element = document.createElement('div');
      element.style.height = '10px';
      document.body.appendChild(element);
      document.elementFromPoint = () => {
        return element;
      };

      overlayedObserver.onElementVisible(element, callbackSpy.onVisible);

      expect(callbackSpy.onVisible).toHaveBeenCalled();
    });

    it('does not call the callback if the element is overlayed', () => {
      const callbackSpy = {
        onVisible: noop,
      };
      vi.spyOn(callbackSpy, 'onVisible');

      const overlay = document.createElement('div');
      overlay.style.position = 'absolute';
      overlay.style.top = '0';
      overlay.style.left = '0';
      overlay.style.height = '100px';
      overlay.style.width = '100px';
      const element = document.createElement('div');
      element.style.position = 'absolute';
      element.style.top = '10px';
      element.style.left = '10px';
      element.style.height = '10px';
      element.style.width = '10px';
      document.body.appendChild(element);
      document.body.appendChild(overlay);
      document.elementFromPoint = () => {
        return overlay;
      };

      overlayedObserver.onElementVisible(element, callbackSpy.onVisible);

      expect(callbackSpy.onVisible).not.toHaveBeenCalled();
      overlayedObserver.removeElement(element);
    });

    it('calls the callback when an overlayed element becomes visible', () => {
      const callbackSpy = {
        onVisible: noop,
      };
      vi.spyOn(callbackSpy, 'onVisible');

      const overlay = document.createElement('div');
      overlay.style.position = 'absolute';
      overlay.style.top = '0';
      overlay.style.left = '0';
      overlay.style.height = '100px';
      overlay.style.width = '100px';
      const element = document.createElement('div');
      element.style.position = 'absolute';
      element.style.top = '10px';
      element.style.left = '10px';
      element.style.height = '10px';
      element.style.width = '10px';
      document.body.appendChild(element);
      document.body.appendChild(overlay);
      document.elementFromPoint = () => {
        return overlay;
      };

      overlayedObserver.onElementVisible(element, callbackSpy.onVisible);

      expect(callbackSpy.onVisible).not.toHaveBeenCalled();

      document.body.removeChild(overlay);
      document.elementFromPoint = () => {
        return element;
      };
      testTimerApi.advanceTimersByTime(301);

      expect(callbackSpy.onVisible).toHaveBeenCalled();
    });
  });

  describe('trackElement', () => {
    it('registers the element before reporting its initial visibility', () => {
      const element = document.createElement('div');
      const originalElementFromPoint = document.elementFromPoint;
      const elementFromPoint = vi.fn(() => {
        return element;
      });
      const onChange = vi.fn(() => {
        return overlayedObserver.removeElement(element);
      });

      document.elementFromPoint = elementFromPoint;

      try {
        overlayedObserver.trackElement(element, onChange);

        expect(onChange).toHaveBeenCalledWith(true);
        expect(testTimerApi.getTimerCount()).toBe(0);

        testTimerApi.advanceTimersByTime(301);

        expect(elementFromPoint).toHaveBeenCalledTimes(1);
      } finally {
        overlayedObserver.removeElement(element);
        document.elementFromPoint = originalElementFromPoint;
      }
    });

    it('continues reporting visibility changes while tracking the element', () => {
      const callbackSpy = {
        onChange: noop,
      };
      vi.spyOn(callbackSpy, 'onChange');

      const element = document.createElement('div');
      element.style.height = '10px';
      const overlay = document.createElement('div');
      overlay.style.position = 'absolute';
      overlay.style.top = '0';
      overlay.style.left = '0';
      overlay.style.height = '100px';
      overlay.style.width = '100px';
      document.body.appendChild(element);

      const originalElementFromPoint = document.elementFromPoint;

      try {
        document.elementFromPoint = () => {
          return element;
        };

        overlayedObserver.trackElement(element, callbackSpy.onChange);

        expect(callbackSpy.onChange).toHaveBeenNthCalledWith(1, true);

        document.body.appendChild(overlay);
        document.elementFromPoint = () => {
          return overlay;
        };
        testTimerApi.advanceTimersByTime(301);

        expect(callbackSpy.onChange).toHaveBeenNthCalledWith(2, false);

        document.body.removeChild(overlay);
        document.elementFromPoint = () => {
          return element;
        };
        testTimerApi.advanceTimersByTime(301);

        expect(callbackSpy.onChange).toHaveBeenNthCalledWith(3, true);
      } finally {
        overlayedObserver.removeElement(element);
        element.remove();
        overlay.remove();
        document.elementFromPoint = originalElementFromPoint;
      }
    });
  });
});
