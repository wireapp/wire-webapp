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

import {ReadableStream as NodeReadableStream} from 'node:stream/web';

import {act, renderHook, waitFor} from '@testing-library/react';
import {noop} from 'noop-esm';

import {useBulkDownloadSelection} from './useBulkDownloadSelection';

import type {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import {translateForTest} from '../../../../util/test/translateForTest';

describe('useBulkDownloadSelection', () => {
  it.each(['resolve', 'reject'] as const)(
    'ignores a late HTTP %s after cancelling and starting again',
    async outcome => {
      const originalStream = Object.getOwnPropertyDescriptor(globalThis, 'ReadableStream');
      Object.defineProperty(globalThis, 'ReadableStream', {
        configurable: true,
        writable: true,
        value: NodeReadableStream,
      });
      let settleOldRequest: () => void = noop;
      let finishNewStream: () => void = noop;
      const cancelOldStream = jest.fn();
      const oldStream = new NodeReadableStream<Uint8Array>({cancel: cancelOldStream});
      const newStream = new NodeReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([3, 4]));
          finishNewStream = () => {
            controller.close();
          };
        },
      });
      const downloadSelectionArchive = jest
        .fn()
        .mockImplementationOnce(() => {
          return new Promise((resolve, reject) => {
            settleOldRequest = () => {
              if (outcome === 'resolve') {
                resolve(oldStream);
              } else {
                reject(new Error('late HTTP failure'));
              }
            };
          });
        })
        .mockResolvedValueOnce(newStream);
      const downloadBlob = jest.fn().mockReturnValue(0);
      const onDownloaded = jest.fn();
      const cellsRepository = {downloadSelectionArchive} as unknown as CellsRepository;
      const {result, unmount} = renderHook(() => {
        return useBulkDownloadSelection({
          conversationKey: 'conversation-A',
          conversationName: 'Product team',
          onDownloaded,
          cellsRepository,
          selectedNodes: [{path: 'file-A', isDownloadable: true}],
          selectedCount: 1,
          canDownload: true,
          isSupportedLocation: true,
          isSelectionEnabled: true,
          isSelectionDisabled: false,
          translate: translateForTest,
          formatBytes: String,
          downloadBlob,
        });
      });
      try {
        let first = Promise.resolve();
        act(() => {
          first = result.current.start();
        });
        act(() => {
          result.current.cancel();
        });
        expect(downloadSelectionArchive.mock.calls[0][0].abortController.signal.aborted).toBe(true);
        expect(result.current.isActive).toBe(false);
        expect(result.current.isDisabled).toBe(false);
        expect(result.current.statusMessage).toBeNull();
        let second = Promise.resolve();
        act(() => {
          second = result.current.start();
        });
        await act(async () => {
          settleOldRequest();
          await first;
        });
        expect(cancelOldStream).toHaveBeenCalledTimes(outcome === 'resolve' ? 1 : 0);
        expect(result.current.isActive).toBe(true);
        expect(result.current.isFailure).toBe(false);
        expect(result.current.statusMessage).toBe(translateForTest('cells.bulkDownload.progress'));
        expect(downloadBlob).not.toHaveBeenCalled();
        expect(onDownloaded).not.toHaveBeenCalled();
        await act(async () => {
          await result.current.start();
        });
        expect(downloadSelectionArchive).toHaveBeenCalledTimes(2);
        await act(async () => {
          finishNewStream();
          await second;
        });
        expect(result.current.isActive).toBe(false);
        expect(downloadBlob).toHaveBeenCalledTimes(1);
        expect(onDownloaded).toHaveBeenCalledTimes(1);
        expect(downloadSelectionArchive.mock.calls[1][0].paths).toEqual(['file-A']);
      } finally {
        unmount();
        if (originalStream) {
          Object.defineProperty(globalThis, 'ReadableStream', originalStream);
        } else {
          Reflect.deleteProperty(globalThis, 'ReadableStream');
        }
      }
    },
  );

  it('keeps the lock across selection changes in one conversation and releases it on conversation switch', async () => {
    const originalStream = Object.getOwnPropertyDescriptor(globalThis, 'ReadableStream');
    Object.defineProperty(globalThis, 'ReadableStream', {
      configurable: true,
      writable: true,
      value: NodeReadableStream,
    });
    let rejectOldRequest: (error: Error) => void = noop;
    let resolveNewRequest: (stream: NodeReadableStream<Uint8Array>) => void = noop;
    const downloadSelectionArchive = jest
      .fn()
      .mockImplementationOnce(() => {
        return new Promise((_resolve, reject) => {
          rejectOldRequest = reject;
        });
      })
      .mockImplementationOnce(() => {
        return new Promise(resolve => {
          resolveNewRequest = resolve;
        });
      });
    const downloadBlob = jest.fn().mockReturnValue(0);
    const onDownloaded = jest.fn();
    const cellsRepository = {downloadSelectionArchive} as unknown as CellsRepository;
    const {result, rerender, unmount} = renderHook(
      ({conversationKey, path}) => {
        return useBulkDownloadSelection({
          conversationKey,
          conversationName: conversationKey === 'conversation-A' ? 'Design team' : 'Product team',
          onDownloaded,
          cellsRepository,
          selectedNodes: [{path, isDownloadable: true}],
          selectedCount: 1,
          canDownload: true,
          isSupportedLocation: true,
          isSelectionEnabled: true,
          isSelectionDisabled: false,
          translate: translateForTest,
          formatBytes: String,
          downloadBlob,
        });
      },
      {initialProps: {conversationKey: 'conversation-A', path: 'file-A'}},
    );
    try {
      let first = Promise.resolve();
      act(() => {
        first = result.current.start();
      });
      expect(result.current.isActive).toBe(true);
      rerender({conversationKey: 'conversation-A', path: 'file-B'});
      expect(result.current.isDisabled).toBe(true);
      const {abortController} = downloadSelectionArchive.mock.calls[0][0];
      rerender({conversationKey: 'conversation-B', path: 'file-C'});
      expect(abortController.signal.aborted).toBe(true);
      expect(result.current.isActive).toBe(false);
      expect(result.current.isDisabled).toBe(false);
      let second = Promise.resolve();
      act(() => {
        second = result.current.start();
      });
      await act(async () => {
        rejectOldRequest(new Error('old request failed'));
        await first;
      });
      expect(result.current.isActive).toBe(true);
      await act(async () => {
        await result.current.start();
      });
      expect(downloadSelectionArchive).toHaveBeenCalledTimes(2);
      expect(result.current.isFailure).toBe(false);
      expect(onDownloaded).not.toHaveBeenCalled();
      await act(async () => {
        resolveNewRequest(
          new NodeReadableStream<Uint8Array>({
            start(controller) {
              controller.close();
            },
          }),
        );
        await second;
      });
      expect(result.current.isActive).toBe(false);
      await waitFor(() => {
        return expect(downloadBlob).toHaveBeenCalledTimes(1);
      });
      expect(downloadSelectionArchive.mock.calls[1][0].paths).toEqual(['file-C']);
      expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Product team.zip', 'application/zip');
      expect(onDownloaded).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
      if (originalStream) {
        Object.defineProperty(globalThis, 'ReadableStream', originalStream);
      } else {
        Reflect.deleteProperty(globalThis, 'ReadableStream');
      }
    }
  });

  it.each(['finish', 'fail'] as const)(
    'cancels the ZIP reader on unmount without saving, even when cancellation settles with: %s',
    async outcome => {
      const originalStream = Object.getOwnPropertyDescriptor(globalThis, 'ReadableStream');
      Object.defineProperty(globalThis, 'ReadableStream', {
        configurable: true,
        writable: true,
        value: NodeReadableStream,
      });
      const cancelStream = jest.fn(() => {
        return outcome === 'fail' ? Promise.reject(new Error('cancel failed')) : Promise.resolve();
      });
      const source = new NodeReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]));
        },
        cancel: cancelStream,
      });
      const downloadSelectionArchive = jest.fn().mockResolvedValue(source);
      const downloadBlob = jest.fn().mockReturnValue(0);
      const onDownloaded = jest.fn();
      const cellsRepository = {downloadSelectionArchive} as unknown as CellsRepository;
      const {result, unmount} = renderHook(() => {
        return useBulkDownloadSelection({
          conversationKey: 'conversation-A',
          conversationName: 'Product team',
          onDownloaded,
          cellsRepository,
          selectedNodes: [{path: 'file-A', isDownloadable: true}],
          selectedCount: 1,
          canDownload: true,
          isSupportedLocation: true,
          isSelectionEnabled: true,
          isSelectionDisabled: false,
          translate: translateForTest,
          formatBytes: String,
          downloadBlob,
        });
      });
      try {
        let download = Promise.resolve();
        act(() => {
          download = result.current.start();
        });
        await waitFor(() => {
          expect(result.current.statusMessage).toBe(translateForTest('cells.bulkDownload.progress'));
        });
        unmount();
        expect(downloadSelectionArchive.mock.calls[0][0].abortController.signal.aborted).toBe(true);
        await act(async () => {
          await download;
        });
        expect(cancelStream).toHaveBeenCalledTimes(1);
        expect(downloadBlob).not.toHaveBeenCalled();
        expect(onDownloaded).not.toHaveBeenCalled();
      } finally {
        unmount();
        if (originalStream) {
          Object.defineProperty(globalThis, 'ReadableStream', originalStream);
        } else {
          Reflect.deleteProperty(globalThis, 'ReadableStream');
        }
      }
    },
  );
});
