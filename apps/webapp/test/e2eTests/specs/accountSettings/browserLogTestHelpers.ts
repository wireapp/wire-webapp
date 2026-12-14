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

/// <reference types="wicg-file-system-access" />

import {Uint8ArrayReader, Uint8ArrayWriter, ZipReader} from '@zip.js/zip.js/index-native.js';
import type {Page} from '@playwright/test';

import {logDirectoryName} from '../../../../src/script/logger/logPersistenceConfiguration';

export async function installBrowserLogDownloadDestination(page: Page, archiveFilename: string): Promise<void> {
  await page.addInitScript(filename => {
    // The picker selects a real OPFS file so Chromium supplies the native writable stream.
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async function selectLogDestination(options: {
        readonly suggestedName?: string;
      }): Promise<FileSystemFileHandle> {
        document.documentElement.dataset.logPickerActivation = String(navigator.userActivation.isActive);
        document.documentElement.dataset.logPickerFilename = options.suggestedName;
        const root = await navigator.storage.getDirectory();

        return root.getFileHandle(filename, {create: true});
      },
    });
  }, archiveFilename);
}

export async function readBrowserLogArchive(page: Page, archiveFilename: string): Promise<ReadonlyMap<string, string>> {
  const archiveBytes = await page.evaluate(async filename => {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(filename);
    const file = await handle.getFile();

    return Array.from(new Uint8Array(await file.arrayBuffer()));
  }, archiveFilename);
  const reader = new ZipReader(new Uint8ArrayReader(Uint8Array.from(archiveBytes)), {
    checkCrc32: true,
    useWebWorkers: false,
  });

  try {
    const archivedLogs = new Map<string, string>();
    const entries = await reader.getEntries();
    for (const entry of entries) {
      if (!entry.directory && entry.filename.endsWith('.jsonl')) {
        const contents = await entry.getData(new Uint8ArrayWriter());
        archivedLogs.set(entry.filename, new TextDecoder().decode(contents));
      }
    }

    return archivedLogs;
  } finally {
    await reader.close();
  }
}

export async function readPersistedBrowserLogs(page: Page): Promise<readonly string[]> {
  return page.evaluate(async directoryName => {
    const root = await navigator.storage.getDirectory();
    let directory: FileSystemDirectoryHandle;
    try {
      directory = await root.getDirectoryHandle(directoryName);
    } catch (error: unknown) {
      if (error instanceof DOMException) {
        if (error.name === 'NotFoundError') {
          return [];
        }
      }

      throw error;
    }

    const logContents: string[] = [];
    for await (const entry of directory.values()) {
      if (entry.kind === 'file') {
        if (entry.name.endsWith('.jsonl')) {
          try {
            const file = await entry.getFile();
            logContents.push(await file.text());
          } catch (error: unknown) {
            if (error instanceof DOMException) {
              if (error.name === 'NotFoundError') {
                continue;
              }
              if (error.name === 'NotReadableError') {
                continue;
              }
            }

            throw error;
          }
        }
      }
    }

    return logContents;
  }, logDirectoryName);
}
