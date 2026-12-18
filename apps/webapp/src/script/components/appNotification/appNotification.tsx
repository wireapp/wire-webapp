/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {useEffect, useRef, type FunctionComponent} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {createRoot, Root} from 'react-dom/client';
import {toast, Toaster} from 'sonner';

import {CloseIcon} from '../icon';

interface AppNotificationOptions {
  message?: string;
  /**
   * The window in which the notification should be displayed.
   * @default window
   */
  activeWindow?: Window;
  /**
   * Additional icon to be displayed in the notification.
   */
  icon?: React.ElementType<any>;
  /**
   * Whether the notification should have a close button.
   */
  withCloseButton?: boolean;
  /**
   * Whether the notification should be automatically closed after a certain time.
   * @default true
   */
  autoClose?: boolean;
}

const NOTIFICATION_TIMEOUT_MS = 3000;
const APP_NOTIFICATION_SELECTOR = '#app-notification';

// Small delay to ensure rendering is complete.
// In some cases (switching between windows) the notification is not displayed without this delay.
// It's caused by the rendering behavior of the toast library (injecting the <Toaster/> into the DOM node).
const ACTION_DELAY_MS = 100;

// Stores React roots for different windows (activeWindow).
// Each window (identified by its 'name' property or 'default' if not available) gets its own root.
// This prevents multiple calls to createRoot() for the same container, ensuring a single root per window.
// It's necessary to display notifications in different windows (e.g. main window and detached call window).
let roots: Record<string, Root> = {};

/**
 * Hook to display app notifications.
 *
 * Usage, based on the default options:
 * ```tsx
 * const notification = useAppNotification({message: 'Hello, World!'});
 * notification.show();
 * ```
 *
 * Usage, with the show method options (useful when the message is dynamic, based on some other action):
 *
 * ```tsx
 * const notification = useAppNotification();
 * notification.show({message: 'Hello, World!'});
 * ```
 *
 */
type UseAppNotificationResult = {show: (options?: Pick<AppNotificationOptions, 'message'>) => void; close: () => void};
export const useAppNotification = (props?: AppNotificationOptions): UseAppNotificationResult => {
  const notificationId = useRef<string | number | null>(null);

  const activeWindow = !isNullOrUndefined(props?.activeWindow) ? props.activeWindow : window;

  useEffect(() => {
    setTimeout(() => {
      clearRoots();
    }, ACTION_DELAY_MS);
  }, [activeWindow]);

  return {
    show: (options?: Pick<AppNotificationOptions, 'message'>) => {
      injectToaster(activeWindow);

      setTimeout(() => {
        // The roots may have been cleared during the delay; make sure a <Toaster /> renders (and auto-closes) this toast.
        injectToaster(activeWindow);
        const id = toast.custom(
          toastId => {
            return (
              <AppNotification
                message={isNonEmptyString(options?.message) ? options.message : (props?.message ?? '')}
                icon={props?.icon}
                withCloseButton={props?.withCloseButton}
                onClose={() => {
                  return toast.dismiss(toastId);
                }}
              />
            );
          },
          {
            duration: props?.autoClose === false ? Infinity : NOTIFICATION_TIMEOUT_MS,
            position: 'top-center',
            unstyled: true,
            dismissible: false,
            style: {
              top: 24,
            },
          },
        );
        notificationId.current = id;
      }, ACTION_DELAY_MS);
    },
    close: () => {
      if (notificationId.current === null) {
        return;
      }

      toast.dismiss(notificationId.current);
    },
  };
};

const injectToaster = (activeWindow: Window): void => {
  const windowKey = isNonEmptyString(activeWindow.name) ? activeWindow.name : 'default';

  if (roots[windowKey] !== undefined) {
    return;
  }

  const container = activeWindow.document.querySelector(APP_NOTIFICATION_SELECTOR);

  if (container === null) {
    throw new Error('Notification container not found!');
  }

  const root = createRoot(container);

  roots[windowKey] = root;

  root.render(<Toaster expand />);
};

// Clear all roots to prevent memory leaks.
// Necessary, when the activeWindow changes (e.g. switching from the main window to the detached call window).
// Without cleaning the roots (unmounting) the <Toaster /> from the DOM note, would be rendered in both windows.
// Toasts are dismissed first: sonner keeps them in a global store until their auto-close timer fires, and that timer
// lives in the unmounted <Toaster />. Without dismissing, the next <Toaster /> would replay stale toasts (e.g. a
// hand-raise notification from a previous call). The dismissal intentionally covers every window, as every root is
// unmounted.
const clearRoots = (): void => {
  toast.dismiss();
  Object.entries(roots).forEach(([, rootEntry]) => {
    rootEntry.unmount();
  });
  roots = {};
};

interface AppNotificationProps extends Pick<AppNotificationOptions, 'message' | 'icon' | 'withCloseButton'> {
  onClose?: () => void;
}

const AppNotification: FunctionComponent<AppNotificationProps> = ({
  message,
  icon: Icon,
  withCloseButton,
  onClose,
}: AppNotificationProps) => {
  return (
    <div className="app-notification">
      {Icon !== undefined && <Icon className="app-notification__icon" />}
      <div className="app-notification__content">{message}</div>
      {withCloseButton === true && (
        <button className="app-notification__button" onClick={onClose}>
          <CloseIcon className="app-notification__icon" />
        </button>
      )}
    </div>
  );
};
