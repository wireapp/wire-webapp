/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import type {Locator, Page} from '@playwright/test';

import {readFile} from 'fs';
import path from 'path';

const e2eRootDir = path.join(import.meta.dirname, '../');
const fileTransferAssetsDir = path.join(e2eRootDir, 'assets/filetransfer');
export const VideoFileName = 'example.mp4';
export const AudioFileName = 'example.mp3';
export const TextFileName = 'example.txt';

export const readLocalFile = (filePath: string): Promise<Buffer> => {
  return new Promise<Buffer>((resolve, reject) => {
    readFile(filePath, (err, data) => {
      if (err) {
        reject(err);
      } else {
        resolve(data);
      }
    });
  });
};

export const getVideoFilePath = (): string => {
  return path.join(fileTransferAssetsDir, VideoFileName);
};

export const getAudioFilePath = (): string => {
  return path.join(fileTransferAssetsDir, AudioFileName);
};

export const getTextFilePath = (): string => {
  return path.join(fileTransferAssetsDir, TextFileName);
};

export const downloadAssetAndGetFilePath = async (
  page: Page,
  downloadButtonLocator: Locator,
  outputDir: string,
): Promise<string> => {
  const downloadPromise = page.waitForEvent('download');
  await downloadButtonLocator.click();
  const download = await downloadPromise;
  const filePath = path.join(outputDir, download.suggestedFilename());
  await download.saveAs(filePath);
  return filePath;
};

export const isAssetDownloaded = async (filePath: string): Promise<boolean> => {
  try {
    const file = await readLocalFile(filePath);
    return !!file;
  } catch {
    return false;
  }
};

export const shareAssetHelper = async (
  filePath: string | readonly string[],
  page: Page,
  buttonLocator: Locator,
): Promise<void> => {
  const fileChooserPromise = page.waitForEvent('filechooser');
  await buttonLocator.click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(filePath);
};
