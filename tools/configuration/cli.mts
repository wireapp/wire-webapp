#!/usr/bin/env node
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

import {cosmiconfig} from 'cosmiconfig';
import logdown from 'logdown';
import {noop} from 'noop-esm';

import {CopyConfig} from './copyConfig.mts';
import type {CopyConfigOptions} from './copyConfigOptions.mts';

async function runCopyConfigCommand(): Promise<void> {
  try {
    const configExplorer = cosmiconfig('copyconfig');
    const configFile = await configExplorer.search();
    const config: CopyConfigOptions | undefined = configFile !== null ? configFile.config : undefined;

    const logLevel = config?.logLevel ?? 'info';
    const logger = logLevel !== 'silent' ? logdown('@wireapp/copy-config', {markdown: false}) : undefined;
    if (logger !== undefined) {
      logger.state.isEnabled = true;
      if (configFile !== null) {
        logger.info(`Found configuration file "${configFile.filepath}".`);
      }
      if (logLevel !== 'verbose') {
        // Disable debug logging when not in verbose mode
        logger.debug = noop;
      }
    }

    const copiedFiles = await new CopyConfig(config, logger).copy();
    const copyMessage = Boolean(copiedFiles.length) ? `Copied ${copiedFiles.length}` : "Didn't copy any";
    logger?.info(`${copyMessage} file${copiedFiles.length === 1 ? '' : 's'}.`);
  } catch (error: unknown) {
    console.error(error);
    process.exitCode = 1;
  }
}

await runCopyConfigCommand();
