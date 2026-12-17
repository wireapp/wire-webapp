/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

/** @vitest-environment jsdom */

import {describe, expect, it, type Mock, vi} from 'vitest';
import nodeAssert from 'node:assert';

import {createFactory} from '@enormora/objectory';
import {result} from 'true-myth';

import {
  systemNotificationErrorKinds,
  type SystemNotificationApi,
  type SystemNotificationPermission,
  type SystemNotificationRequest,
} from '../../notification/systemNotificationTypes';

import {
  createSystemNotificationApiFromBrowserNotification,
  type PlatformNotification,
  type PlatformNotificationRequest,
} from './createSystemNotificationApiFromBrowserNotification';

type CreatedNotification = {
  request: PlatformNotificationRequest;
  closeCallCount: number;
  clickListener: (() => void) | null;
  showListener: (() => void) | null;
  closeListener: (() => void) | null;
  errorListener: ((event: unknown) => void) | null;
};

type PlatformFakeOptions = {
  throwOnConstruction?: boolean;
  throwOnClose?: boolean;
};

type PlatformFake = {
  createNotification: (request: PlatformNotificationRequest) => PlatformNotification;
  createdNotifications: CreatedNotification[];
};

const createPlatformFake = ({
  throwOnConstruction = false,
  throwOnClose = false,
}: PlatformFakeOptions = {}): PlatformFake => {
  const createdNotifications: CreatedNotification[] = [];

  return {
    createdNotifications,
    createNotification: request => {
      if (throwOnConstruction) {
        throw new Error('notification could not be constructed');
      }

      const createdNotification: CreatedNotification = {
        request,
        closeCallCount: 0,
        clickListener: null,
        showListener: null,
        closeListener: null,
        errorListener: null,
      };

      createdNotifications.push(createdNotification);

      return {
        onClick: listener => {
          createdNotification.clickListener = listener;
        },
        onShow: listener => {
          createdNotification.showListener = listener;
        },
        onClose: listener => {
          createdNotification.closeListener = listener;
        },
        onError: listener => {
          createdNotification.errorListener = listener;
        },
        close: () => {
          if (throwOnClose) {
            throw new Error('notification could not be closed');
          }

          createdNotification.closeCallCount += 1;
          // The real API emits the close event for a programmatic close too.
          createdNotification.closeListener?.();
        },
      };
    },
  };
};

type ApiUnderTest = {
  api: SystemNotificationApi;
  createdNotifications: CreatedNotification[];
  focusWindow: Mock<(...mockArguments: []) => void>;
  publishNotificationClick: Mock<(...mockArguments: []) => void>;
  logger: {warn: Mock<(...mockArguments: [string, unknown?]) => void>};
};

const createApi = ({
  permission = 'granted',
  ...fakeOptions
}: PlatformFakeOptions & {permission?: SystemNotificationPermission} = {}): ApiUnderTest => {
  const {createNotification, createdNotifications} = createPlatformFake(fakeOptions);
  const focusWindow = vi.fn();
  const publishNotificationClick = vi.fn();
  const requestPermission = vi.fn(async () => {
    return permission;
  });
  const logger = {warn: vi.fn()};

  const api = createSystemNotificationApiFromBrowserNotification({
    createNotification,
    getPermission: () => {
      return permission;
    },
    requestPermission,
    isSupported: () => {
      return true;
    },
    focusWindow,
    publishNotificationClick,
    logger,
  });

  return {api, createdNotifications, focusWindow, publishNotificationClick, logger};
};

const notificationRequestFactory = createFactory<SystemNotificationRequest>(() => {
  return {
    title: 'Weekly sync',
    body: 'Starts at 12:00 PM',
    tag: 'meeting-reminder:tag',
    requireInteraction: false,
    onClick: vi.fn(),
    onClose: vi.fn(),
  };
});

describe('createSystemNotificationApiFromBrowserNotification', () => {
  it('reports support from the injected predicate', () => {
    const api = createSystemNotificationApiFromBrowserNotification({
      createNotification: createPlatformFake().createNotification,
      getPermission: () => {
        return 'granted';
      },
      requestPermission: async () => {
        return 'granted';
      },
      isSupported: () => {
        return false;
      },
      focusWindow: vi.fn(),
      publishNotificationClick: vi.fn(),
      logger: {warn: vi.fn()},
    });

    expect(api.isSupported()).toBe(false);
  });

  it.each(['granted', 'denied', 'default'] as const)('reads the %s permission from the platform', permission => {
    const {api} = createApi({permission});

    expect(api.getPermission()).toBe(permission);
  });

  it('requests permission through the platform', async () => {
    const {api} = createApi();

    await expect(api.requestPermission()).resolves.toBe('granted');
  });

  it('returns the current permission when the platform cannot request permission', async () => {
    const {createNotification} = createPlatformFake();
    const api = createSystemNotificationApiFromBrowserNotification({
      createNotification,
      getPermission: () => {
        return 'denied';
      },
      isSupported: () => {
        return false;
      },
      focusWindow: vi.fn(),
      publishNotificationClick: vi.fn(),
      logger: {warn: vi.fn()},
    });

    await expect(api.requestPermission()).resolves.toBe('denied');
  });

  it.each([true, false])('forwards notification options with requireInteraction: %s', requireInteraction => {
    const {api, createdNotifications} = createApi();

    api.show(
      notificationRequestFactory.build({
        icon: '/image/logo/notification.png',
        silent: true,
        data: {messageType: 'content'},
        requireInteraction,
      }),
    );

    expect(createdNotifications).toHaveLength(1);
    expect(createdNotifications.at(0)?.request.title).toBe('Weekly sync');
    expect(createdNotifications.at(0)?.request).toEqual({
      title: 'Weekly sync',
      body: 'Starts at 12:00 PM',
      tag: 'meeting-reminder:tag',
      icon: '/image/logo/notification.png',
      silent: true,
      data: {messageType: 'content'},
      requireInteraction,
    });
  });

  it('focuses the window and calls back when the notification is clicked', () => {
    const {api, createdNotifications, focusWindow} = createApi();
    const onClick = vi.fn();

    api.show(notificationRequestFactory.build({onClick}));
    createdNotifications.at(0)?.clickListener?.();

    expect(focusWindow).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('calls back when the platform shows the notification', () => {
    const {api, createdNotifications} = createApi();
    const onShow = vi.fn();

    api.show(notificationRequestFactory.build({onShow}));
    createdNotifications.at(0)?.showListener?.();

    expect(onShow).toHaveBeenCalledTimes(1);
  });

  it('announces the click so the desktop app restores its window and switches account', () => {
    const {api, createdNotifications, publishNotificationClick} = createApi();

    api.show(notificationRequestFactory.build());
    createdNotifications.at(0)?.clickListener?.();

    expect(publishNotificationClick).toHaveBeenCalledTimes(1);
  });

  it('closes the underlying notification through the returned handle', () => {
    const {api, createdNotifications} = createApi();

    const handle = api.show(notificationRequestFactory.build());

    nodeAssert(result.isOk(handle));
    expect(result.isOk(handle.value.close())).toBe(true);
    expect(createdNotifications.at(0)?.closeCallCount).toBe(1);
  });

  it('calls back when the platform closes the notification without us', () => {
    const {api, createdNotifications} = createApi();
    const onClose = vi.fn();

    api.show(notificationRequestFactory.build({onClose}));
    createdNotifications.at(0)?.closeListener?.();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('logs, closes and calls back when the notification errors after being shown', () => {
    const {api, createdNotifications, logger} = createApi();
    const onClose = vi.fn();

    const errorEvent = new Event('error');

    api.show(notificationRequestFactory.build({onClose}));
    createdNotifications.at(0)?.errorListener?.(errorEvent);

    expect(logger.warn).toHaveBeenCalledWith('system notification failed after being shown', {
      tag: 'meeting-reminder:tag',
      event: errorEvent,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(createdNotifications.at(0)?.closeCallCount).toBe(1);
  });

  it('reports a close once even though the platform also fires its close event', () => {
    const {api, createdNotifications} = createApi();
    const onClose = vi.fn();

    const handle = api.show(notificationRequestFactory.build({onClose}));

    nodeAssert(result.isOk(handle));
    handle.value.close();

    expect(createdNotifications.at(0)?.closeCallCount).toBe(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not report a close that failed', () => {
    const {api} = createApi({throwOnClose: true});
    const onClose = vi.fn();

    const handle = api.show(notificationRequestFactory.build({onClose}));

    nodeAssert(result.isOk(handle));
    expect(result.isErr(handle.value.close())).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the notification open and logs when closing it after an error fails', () => {
    const {api, createdNotifications, logger} = createApi({throwOnClose: true});
    const onClose = vi.fn();

    api.show(notificationRequestFactory.build({onClose}));
    createdNotifications.at(0)?.errorListener?.(new Event('error'));

    expect(logger.warn).toHaveBeenCalledWith('failed to close a system notification that errored', {
      error: systemNotificationErrorKinds.closeFailed,
      cause: new Error('notification could not be closed'),
      tag: 'meeting-reminder:tag',
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('reports a construction failure instead of throwing', () => {
    const {api} = createApi({throwOnConstruction: true});

    const handle = api.show(notificationRequestFactory.build());

    expect(handle).toEqual(
      result.err({
        kind: systemNotificationErrorKinds.presentationFailed,
        cause: new Error('notification could not be constructed'),
      }),
    );
  });

  it('reports a close failure instead of throwing', () => {
    const {api} = createApi({throwOnClose: true});

    const handle = api.show(notificationRequestFactory.build());

    nodeAssert(result.isOk(handle));
    expect(handle.value.close()).toEqual(
      result.err({
        kind: systemNotificationErrorKinds.closeFailed,
        cause: new Error('notification could not be closed'),
      }),
    );
  });
});
