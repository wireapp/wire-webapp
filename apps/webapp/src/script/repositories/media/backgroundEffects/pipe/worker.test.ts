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

import {beforeAll, describe, expect, it, type Mock, vi} from 'vitest';

import {defaultWorkerOpts} from './options';

describe('Background effects worker diagnostics', () => {
  let consoleErrorObserver: Mock<typeof console.error> | undefined;
  let workerMessageHandler: typeof window.onmessage = null;

  beforeAll(async () => {
    const originalOnMessage = window.onmessage;
    const originalOnMessageDescriptor = Object.getOwnPropertyDescriptor(window, 'onmessage');
    const originalConsoleError = console.error;
    const originalConsoleErrorDescriptor = Object.getOwnPropertyDescriptor(console, 'error');
    function forwardConsoleError(...messages: Parameters<typeof console.error>): void {
      originalConsoleError.call(console, ...messages);

      const currentObserver = consoleErrorObserver;
      if (currentObserver !== undefined) {
        currentObserver(...messages);
      }
    }

    try {
      Object.defineProperty(console, 'error', {
        ...(originalConsoleErrorDescriptor ?? {configurable: true, writable: true}),
        value: forwardConsoleError,
      });
      await import('./worker');

      const registeredMessageHandler = window.onmessage;
      if (registeredMessageHandler === null) {
        throw new Error('Expected the background effects worker to register its message handler');
      }

      expect(registeredMessageHandler).not.toBe(originalOnMessage);
      workerMessageHandler = registeredMessageHandler;
    } finally {
      window.onmessage = originalOnMessage;

      if (originalOnMessageDescriptor === undefined) {
        Reflect.deleteProperty(window, 'onmessage');
      } else {
        Object.defineProperty(window, 'onmessage', originalOnMessageDescriptor);
      }

      if (originalConsoleErrorDescriptor === undefined) {
        Reflect.deleteProperty(console, 'error');
      } else {
        Object.defineProperty(console, 'error', originalConsoleErrorDescriptor);
      }
    }
  });

  it('keeps worker initialization failure details in console text and the error notification', async () => {
    const error = new Error('WebGL context creation failed');
    const consoleError = vi.fn<typeof console.error>();
    consoleErrorObserver = consoleError;
    let postMessageSpy: Mock<typeof globalThis.postMessage> | undefined;

    try {
      const {promise: failureNotification, resolve: resolveFailureNotification} = Promise.withResolvers<unknown>();
      postMessageSpy = vi.spyOn(globalThis, 'postMessage').mockImplementation((message: unknown) => {
        resolveFailureNotification(message);
      });

      const registeredMessageHandler = workerMessageHandler;
      if (registeredMessageHandler === null) {
        throw new Error('Expected the background effects worker message handler to be captured');
      }

      registeredMessageHandler.call(
        window,
        new MessageEvent('message', {
          data: {
            name: 'runSegmenter',
            canvas: {
              getContext: () => {
                throw error;
              },
            },
            readable: {},
            options: defaultWorkerOpts,
          },
        }),
      );

      const actualFailureNotification = await failureNotification;

      expect(consoleError).toHaveBeenCalledWith(
        '[virtual-background-worker]',
        '[virtual-background] video error: WebGL context creation failed',
        {error},
      );
      expect(actualFailureNotification).toEqual({
        name: 'error',
        reason: 'segmenter-init-failed',
        message: 'WebGL context creation failed',
      });
    } finally {
      try {
        postMessageSpy?.mockRestore();
      } finally {
        consoleErrorObserver = undefined;
      }
    }
  });
});
