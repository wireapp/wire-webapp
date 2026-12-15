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

import {isDefined} from 'ts-extras';

import {PageManager} from '../../pageManager';
import {expect} from '@playwright/test';
import {test, withLogin} from '../../test.fixtures';
import {logDirectoryName} from '../../../../src/script/logger/logPersistenceConfiguration';
import {installBrowserLogDownloadDestination, readBrowserLogArchive} from './browserLogTestHelpers';

test('downloads browser logs through a real Chromium writable file stream', async ({createPage, createUser}) => {
  const user = await createUser();
  const page = await createPage(async page => {
    await installBrowserLogDownloadDestination(page, 'browser-log-download-test.zip');
  }, withLogin(user));
  const accountIdentifier = 'a'.repeat(64);
  const sessionIdentifier = '00000000-0000-4000-8000-000000000001';
  const midnightMilliseconds = Date.UTC(2025, 10, 18);
  const olderAccountTimestamp = midnightMilliseconds + 1000;
  const logFiles = [
    {
      sourceFilename: `log-${midnightMilliseconds - 1}-${sessionIdentifier}-1.jsonl`,
      archivePath: '2025-11-17/application.jsonl',
      contents: '{"msg":"unattributed browser log"}\n',
    },
    {
      sourceFilename: `log-${olderAccountTimestamp}-${sessionIdentifier}-2-${accountIdentifier}.jsonl`,
      archivePath: `2025-11-18/accounts/${accountIdentifier}/application.old.${olderAccountTimestamp}-0.jsonl`,
      contents: '{"msg":"older account browser log"}\n',
    },
    {
      sourceFilename: `log-${olderAccountTimestamp + 1}-${sessionIdentifier}-3-${accountIdentifier}.jsonl`,
      archivePath: `2025-11-18/accounts/${accountIdentifier}/application.jsonl`,
      contents: '{"msg":"newest account browser log"}\n',
    },
  ];
  await page.evaluate(
    async options => {
      const {directoryName, logFiles} = options;
      const root = await navigator.storage.getDirectory();
      const directory = await root.getDirectoryHandle(directoryName, {create: true});
      for (const {sourceFilename, contents} of logFiles) {
        const file = await directory.getFileHandle(sourceFilename, {create: true});
        const writable = await file.createWritable();
        await writable.write(contents);
        await writable.close();
      }
    },
    {directoryName: logDirectoryName, logFiles},
  );

  const {components} = PageManager.from(page).webapp;
  await components.conversationSidebar().clickPreferencesButton();
  await page.getByRole('button', {name: 'About', exact: true}).click();
  const downloadButton = page
    .getByRole('group', {name: 'Diagnostic logs', exact: true})
    .getByRole('button', {name: 'Download application logs', exact: true});
  await downloadButton.click();
  await expect(page.locator('html')).toHaveAttribute('data-log-picker-activation', 'true');
  await expect(page.locator('html')).toHaveAttribute(
    'data-log-picker-filename',
    /^wire-logs-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}Z\.zip$/,
  );
  await expect(downloadButton).toBeEnabled();
  await expect(page.getByRole('alert')).not.toBeVisible();

  const expectedLogs = new Map(
    logFiles.map(logFile => {
      return [logFile.archivePath, logFile.contents];
    }),
  );
  const archivedLogs = await readBrowserLogArchive(page, 'browser-log-download-test.zip');
  const archivedExpectedLogs = new Map<string, string>();
  for (const [archivePath] of expectedLogs) {
    const contents = archivedLogs.get(archivePath);
    if (isDefined(contents)) {
      archivedExpectedLogs.set(archivePath, contents);
    }
  }
  expect(archivedExpectedLogs).toEqual(expectedLogs);
});
