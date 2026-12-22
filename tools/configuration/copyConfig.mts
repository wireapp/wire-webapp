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

import {copy} from 'fs-extra';
import logdown from 'logdown';
import {rimraf as rimrafAsync} from 'rimraf';

import path from 'node:path';

import {
  copyAsync,
  downloadArchiveFromHttp,
  downloadFileAsync,
  execAsync,
  isFile,
  type DownloadArchive,
} from './configurationFileOperations.mts';
import type {CopyConfigOptions} from './copyConfigOptions.mts';

const defaultOptions: Required<CopyConfigOptions> = {
  baseDir: 'config',
  externalDir: '',
  files: {},
  logLevel: 'info',
  forceDownload: false,
  repositoryUrl: 'https://github.com/wireapp/wire-web-config-default#master',
};

export class CopyConfig {
  private readonly options: Required<CopyConfigOptions>;
  private readonly noClone: boolean = false;
  private readonly noCleanup: boolean = false;
  private readonly filterFiles: string[] = ['.DS_Store'];
  private readonly logger?: logdown.Logger;

  constructor(options: CopyConfigOptions | undefined, logger?: logdown.Logger) {
    this.logger = logger;
    this.options = {...defaultOptions, ...options};
    this.readEnvVars();

    if (!Boolean(this.options.repositoryUrl) && !Boolean(this.options.externalDir)) {
      throw new Error('Option "repositoryUrl" or "externalDir" required');
    }

    if (Boolean(this.options.externalDir)) {
      this.noClone = true;
      this.noCleanup = true;
      this.options.baseDir = this.options.externalDir;
    }
    this.options.baseDir = path.resolve(this.options.baseDir);
  }

  private readEnvVars(): void {
    const externalDir = process.env.WIRE_CONFIGURATION_EXTERNAL_DIR;
    const repositoryUrl = process.env.WIRE_CONFIGURATION_REPOSITORY;
    const configurationFiles = process.env.WIRE_CONFIGURATION_FILES;

    if (typeof externalDir !== 'undefined') {
      this.options.externalDir = String(externalDir);
    }

    if (typeof repositoryUrl !== 'undefined') {
      this.options.repositoryUrl = String(repositoryUrl);
    }

    if (typeof configurationFiles !== 'undefined') {
      const files = this.getFilesFromString(configurationFiles);
      Object.assign(this.options.files, files);
    }
  }

  private getFilesFromString(files: string): Record<string, string | string[]> {
    const resolvedPaths: Record<string, string | string[]> = {};
    const fileArrayRegex = /^\[(.*)\]$/;

    files
      .split(';')
      .map(fileTuple => {
        return String.raw`${fileTuple}`.split(/:(?!\\)/);
      })
      .forEach(([source, dest]) => {
        if (source === undefined || source === '' || dest === undefined) {
          return;
        }
        let destination: string | string[] = dest;
        if (fileArrayRegex.test(destination)) {
          destination = dest.replace(fileArrayRegex, '$1').split(',');
        }
        resolvedPaths[source] = destination;
      });

    return resolvedPaths;
  }

  private resolveFiles(): void {
    const filesArray = Object.keys(this.options.files);
    if (!Boolean(filesArray.length)) {
      throw new Error('No source files or directories specified.');
    }

    filesArray.forEach(source => {
      const destination = this.options.files[source];
      if (destination === undefined) {
        return;
      }

      const joinedSource = path.join(this.options.baseDir, source);
      const resolvedDestination =
        destination instanceof Array
          ? destination.map(dest => {
              return path.resolve(dest);
            })
          : path.resolve(destination);

      delete this.options.files[source];

      this.options.files[joinedSource] = resolvedDestination;
    });
  }

  public async copyDirOrFile(source: string, destination: string): Promise<string[]> {
    const filter = (src: string): boolean => {
      for (const fileName in this.filterFiles) {
        if (src.endsWith(fileName)) {
          return false;
        }
      }
      return true;
    };

    const isGlob = (path: string): boolean => {
      return path.includes('*');
    };

    if (isFile(destination) && !isFile(source)) {
      throw new Error('Cannot copy a directory into a file.');
    }

    if (isGlob(source)) {
      this.logger?.info(`Resolving "${source}"`);

      const copiedFiles = await copyAsync(source, destination);

      for (const copiedFile of copiedFiles) {
        const [copiedFrom, copiedTo] = copiedFile.history;
        this.logger?.debug(`Copying "${copiedFrom}" -> "${copiedTo}"`);
      }

      return copiedFiles.map(file => {
        return file.path;
      });
    }

    if (isFile(source) && !isFile(destination)) {
      destination = path.join(destination, path.basename(source));
    }

    this.logger?.debug(`Copying "${source}" -> "${destination}"`);

    // Info: "fs.copy" creates all sub-folders which are needed along the way:
    // see https://github.com/jprichardson/node-fs-extra/blob/7.0.1/lib/copy/copy.js#L43
    // by default, fs.copy() copies folders recursively
    await copy(source, destination, {filter, overwrite: true});

    return [destination];
  }

  private async clone(downloadArchive: DownloadArchive): Promise<void> {
    const repositoryData = this.options.repositoryUrl.split('#');
    let bareUrl = repositoryData[0] ?? '';
    const branch = repositoryData[1] ?? 'master';
    const {stderr: stderrVersion} = await execAsync('git --version');

    if (!this.noCleanup) {
      await this.removeBasedir();
    }

    if (Boolean(stderrVersion)) {
      this.logger?.error(`No git installation found: (error: "${stderrVersion}"). Trying to download the zip file...`);
    }

    if (Boolean(stderrVersion) || this.options.forceDownload) {
      if (bareUrl.startsWith('git')) {
        const gitProtocolRegex = new RegExp('^git(?::\\/\\/([^@]+@)?|@)([^:]+):(.*)(?:\\.git)?');
        bareUrl = bareUrl.replace(gitProtocolRegex, 'https://$1$2/$3');
      }
      const url = `${bareUrl}/archive/${branch}.zip`;
      this.logger?.info(`Downloading "${url}" ...`);
      await downloadFileAsync({
        baseDir: this.options.baseDir,
        downloadArchive,
        url,
      });
    } else {
      this.logger?.info(`Cloning "${bareUrl}" (branch "${branch}") ...`);
      const command = `git clone --depth 1 -b ${branch} ${bareUrl} ${this.options.baseDir}`;

      const {stderr: stderrClone} = await execAsync(command);

      if (stderrClone.includes('fatal')) {
        throw new Error(stderrClone);
      }
    }
  }

  private async removeBasedir(): Promise<void> {
    this.logger?.debug(`Cleaning up "${this.options.baseDir}" ...`);
    await rimrafAsync(this.options.baseDir);
  }

  public async copy(downloadArchive: DownloadArchive = downloadArchiveFromHttp): Promise<string[]> {
    let copiedFiles: string[] = [];

    if (!this.noClone) {
      await this.clone(downloadArchive);
    }

    this.resolveFiles();

    for (const file in this.options.files) {
      const destination = this.options.files[file];
      if (destination === undefined) {
        continue;
      }
      if (destination instanceof Array) {
        const results = await Promise.all(
          destination.map(dest => {
            return this.copyDirOrFile(file, dest);
          }),
        );
        results.forEach(result => {
          copiedFiles = copiedFiles.concat(result);
        });
      } else if (typeof destination === 'string') {
        const result = await this.copyDirOrFile(file, destination);
        copiedFiles = copiedFiles.concat(result);
      }
    }

    if (!this.noCleanup) {
      await this.removeBasedir();
    }

    return copiedFiles.toSorted();
  }
}
