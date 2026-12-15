/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

//@ts-check

import {ensureDir, readFile, readdirSync, remove, writeFile} from 'fs-extra';
import JSZip from 'jszip';
import {arrayFirst, assertDefined, objectEntries} from 'ts-extras';

import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {Readable} from 'node:stream';
import path from 'node:path';

import {CopyConfig} from './copyConfig.mts';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
const LIB_ROOT = path.resolve(__dirname);
const SPEC_FIXTURES = './spec/fixtures';
let temporaryDirectoryPath: string | undefined;

function getTemporaryDirectoryPath(): string {
  assertDefined(temporaryDirectoryPath, 'The per-test temporary directory has not been created');

  return temporaryDirectoryPath;
}

type DownloadRequest = {
  readonly url: string;
};

async function createConfigurationArchive(): Promise<Buffer> {
  const archive = new JSZip();
  archive.folder('wire-web-config-default-master');
  archive.file('wire-web-config-default-master/package.json', '{"name":"wire-web-config-default"}');

  return archive.generateAsync({type: 'nodebuffer'});
}

describe('CopyConfig', () => {
  beforeEach(async () => {
    temporaryDirectoryPath = await mkdtemp(path.join(tmpdir(), 'wire-configuration-test-'));
  });

  afterEach(async () => {
    const temporaryDirectoryPathForCleanup = getTemporaryDirectoryPath();
    temporaryDirectoryPath = undefined;
    await remove(temporaryDirectoryPathForCleanup);
  });

  describe('constructor', () => {
    it('can be configured using environment variables', async () => {
      process.env.WIRE_CONFIGURATION_EXTERNAL_DIR = 'externalDir';
      process.env.WIRE_CONFIGURATION_FILES = `${SPEC_FIXTURES}/**:${getTemporaryDirectoryPath()};${SPEC_FIXTURES}/test1.txt:[${getTemporaryDirectoryPath()}/test1.txt,${getTemporaryDirectoryPath()}/test2.txt]`;

      const copyConfig = new CopyConfig({
        files: {},
        repositoryUrl: '',
      });

      // @ts-ignore
      expect(copyConfig.options.externalDir.endsWith('externalDir')).toBe(true);
      // @ts-ignore
      expect(copyConfig.options.files).toEqual({
        [`${SPEC_FIXTURES}/**`]: getTemporaryDirectoryPath(),
        [`${SPEC_FIXTURES}/test1.txt`]: [
          `${getTemporaryDirectoryPath()}/test1.txt`,
          `${getTemporaryDirectoryPath()}/test2.txt`,
        ],
      });

      delete process.env.WIRE_CONFIGURATION_EXTERNAL_DIR;
      delete process.env.WIRE_CONFIGURATION_FILES;
    });
  });

  describe('copy', () => {
    it('copies a single file', async () => {
      const copyConfig = new CopyConfig({
        externalDir: LIB_ROOT,
        files: {
          [`${SPEC_FIXTURES}/test1.txt`]: `${getTemporaryDirectoryPath()}/test1.txt`,
        },
        repositoryUrl: '',
      });

      const copiedResult = await copyConfig.copy();

      expect(copiedResult.length).toBe(1);

      const copiedFiles = readdirSync(getTemporaryDirectoryPath());
      expect(copiedFiles.includes('test1.txt')).toBe(true);
    });

    it('copies dot files', async () => {
      const copyConfig = new CopyConfig({
        externalDir: LIB_ROOT,
        files: {
          [`${SPEC_FIXTURES}/.env.test`]: `${getTemporaryDirectoryPath()}/.env`,
        },
        repositoryUrl: '',
      });

      const copiedResult = await copyConfig.copy();

      expect(copiedResult.length).toBe(1);
    });

    it('copies all files', async () => {
      const copyConfig = new CopyConfig({
        externalDir: LIB_ROOT,
        files: {
          [`${SPEC_FIXTURES}/**`]: getTemporaryDirectoryPath(),
        },
        repositoryUrl: '',
      });

      const copiedResult = await copyConfig.copy();

      expect(copiedResult.length).toBe(1 + 1);

      const copiedFiles = readdirSync(getTemporaryDirectoryPath());

      expect(copiedFiles.includes('test1.txt')).toBe(true);
      expect(copiedFiles.includes('test2.txt')).toBe(true);
    });

    it('reports errors', async () => {
      const copyConfig = new CopyConfig({
        externalDir: LIB_ROOT,
        files: {
          'non-existant': getTemporaryDirectoryPath(),
        },
        repositoryUrl: '',
      });
      let errorMessage;
      try {
        await copyConfig.copy();
        throw new Error('Should throw');
      } catch (error) {
        errorMessage = error;
      } finally {
        expect((errorMessage as {code: string}).code).toBe('ENOENT');
      }
    });

    it('overwrites destination files', async () => {
      await ensureDir(getTemporaryDirectoryPath());
      await writeFile(path.join(getTemporaryDirectoryPath(), 'test1.txt'), '');

      const copyConfig = new CopyConfig({
        externalDir: LIB_ROOT,
        files: {
          [`${SPEC_FIXTURES}/test1.txt`]: `${getTemporaryDirectoryPath()}/test1.txt`,
        },
        repositoryUrl: '',
      });

      const copiedResult = await copyConfig.copy();

      expect(copiedResult.length).toBe(1);
    });

    it('downloads zip archives from an https url', async () => {
      const HTTPS_URL = 'https://github.com/wireapp/wire-web-config-default#master';
      const ZIP_URL = 'https://github.com/wireapp/wire-web-config-default/archive/master.zip';
      const REPOSITORY_DIRECTORY = path.join(getTemporaryDirectoryPath(), 'repository');
      const OUTPUT_DIRECTORY = path.join(getTemporaryDirectoryPath(), 'output');
      const downloadRequests: DownloadRequest[] = [];
      const archiveBytes = await createConfigurationArchive();

      const copyConfig = new CopyConfig({
        baseDir: REPOSITORY_DIRECTORY,
        files: {
          './package.json': OUTPUT_DIRECTORY,
        },
        forceDownload: true,
        repositoryUrl: HTTPS_URL,
      });

      await copyConfig.copy(async url => {
        downloadRequests.push({url});

        return Readable.from([archiveBytes]);
      });

      expect(downloadRequests).toStrictEqual([{url: ZIP_URL}]);
      expect(await readFile(path.join(OUTPUT_DIRECTORY, 'package.json'), 'utf8')).toBe(
        '{"name":"wire-web-config-default"}',
      );
    });
  });

  it('downloads zip archives from a git url', async () => {
    const GIT_URL = 'git@github.com:wireapp/wire-web-config-default#master';
    const ZIP_URL = 'https://github.com/wireapp/wire-web-config-default/archive/master.zip';
    const REPOSITORY_DIRECTORY = path.join(getTemporaryDirectoryPath(), 'repository');
    const OUTPUT_DIRECTORY = path.join(getTemporaryDirectoryPath(), 'output');
    const downloadRequests: DownloadRequest[] = [];
    const archiveBytes = await createConfigurationArchive();

    const copyConfig = new CopyConfig({
      baseDir: REPOSITORY_DIRECTORY,
      files: {
        './package.json': OUTPUT_DIRECTORY,
      },
      forceDownload: true,
      repositoryUrl: GIT_URL,
    });

    await copyConfig.copy(async url => {
      downloadRequests.push({url});

      return Readable.from([archiveBytes]);
    });

    expect(downloadRequests).toStrictEqual([{url: ZIP_URL}]);
    expect(await readFile(path.join(OUTPUT_DIRECTORY, 'package.json'), 'utf8')).toBe(
      '{"name":"wire-web-config-default"}',
    );
  });

  it('reports archive stream errors', async () => {
    const archiveStreamError = new Error('Configuration archive stream failed');
    const archiveStream = new Readable({
      read() {
        this.destroy(archiveStreamError);
      },
    });
    const copyConfig = new CopyConfig({
      baseDir: path.join(getTemporaryDirectoryPath(), 'repository'),
      files: {
        './package.json': path.join(getTemporaryDirectoryPath(), 'output'),
      },
      forceDownload: true,
      repositoryUrl: 'https://github.com/wireapp/wire-web-config-default#master',
    });

    await expect(
      copyConfig.copy(async () => {
        return archiveStream;
      }),
    ).rejects.toThrow(archiveStreamError);
  });

  describe('getFilesFromString', () => {
    it('is compatible with Windows paths', () => {
      const copyString = 'C:\\source:D:\\target';

      const copyConfig = new CopyConfig({
        externalDir: LIB_ROOT,
        files: {},
        repositoryUrl: '',
      });

      // @ts-ignore
      const resolvedPaths = copyConfig.getFilesFromString(copyString);
      expect(arrayFirst(objectEntries(resolvedPaths))).toStrictEqual(['C:\\source', 'D:\\target']);
    });
  });
});
