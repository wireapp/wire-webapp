/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import dotenv from 'dotenv-extended';

import {existsSync, readFileSync} from 'fs';
import path from 'path';

import {loadBuildMetadata} from './buildMetadata.ts';
import {generateConfig as generateClientConfig} from './configuration/client.config.ts';
import type {Env} from './configuration/env.ts';
import {generateConfig as generateServerConfig} from './configuration/server.config.ts';

function readBuildMetadataFile(metadataFilePath: string): string {
  return readFileSync(metadataFilePath, 'utf8');
}

const buildMetadataResult = loadBuildMetadata(path.resolve(import.meta.dirname, './version.json'), {
  readFile: readBuildMetadataFile,
});

if (buildMetadataResult.isErr) {
  throw buildMetadataResult.error;
}

export const buildMetadata = buildMetadataResult.value;
const dotenvConfigurationIndentationSpaces = 2;

// Determine the correct root path based on the directory structure
// In monorepo (dev/CI): the runtime directory is apps/server/dist, so go up to workspace root (3 levels)
// In AWS EB deployment: the runtime directory is /var/app/current (files are at root level)
// Check if .env.defaults exists in current directory (deployment) or 3 levels up (monorepo)
const deploymentRootPath = import.meta.dirname;
const monorepoRootPath = path.resolve(import.meta.dirname, '../../..');
const isMonorepo =
  existsSync(path.join(monorepoRootPath, '.env.defaults')) &&
  !existsSync(path.join(deploymentRootPath, '.env.defaults'));
const rootPath = isMonorepo ? monorepoRootPath : deploymentRootPath;

console.info('[Config] Loading environment from:', rootPath);
console.info('[Config] Runtime directory:', import.meta.dirname);
console.info('[Config] Is monorepo:', isMonorepo);

const dotenvConfig = {
  path: path.join(rootPath, '.env'),
  defaults: path.join(rootPath, '.env.defaults'),
  includeProcessEnv: true,
  silent: false, // Don't fail silently
};

console.info('[Config] dotenv config:', JSON.stringify(dotenvConfig, null, dotenvConfigurationIndentationSpaces));

const env = dotenv.load(dotenvConfig) as Env;

console.info('[Config] Environment loaded. APP_BASE:', Boolean(env.APP_BASE) ? 'SET' : 'NOT SET');

type ServerUrls = {
  base: string;
  api: string;
  ws: string;
};

function generateUrls(): ServerUrls {
  const federation = env.FEDERATION;

  if (!Boolean(federation)) {
    if (!Boolean(env.APP_BASE) || !Boolean(env.BACKEND_REST) || !Boolean(env.BACKEND_WS)) {
      console.error('[Config] Missing required environment variables!');
      console.error('[Config] APP_BASE:', env.APP_BASE);
      console.error('[Config] BACKEND_REST:', env.BACKEND_REST);
      console.error('[Config] BACKEND_WS:', env.BACKEND_WS);
      console.error('[Config] Root path used:', rootPath);
      console.error('[Config] .env.defaults exists:', existsSync(path.join(rootPath, '.env.defaults')));
      throw new Error('missing environment variables');
    }
    return {
      base: env.APP_BASE,
      api: env.BACKEND_REST,
      ws: env.BACKEND_WS,
    };
  }

  return {
    base: `https://local.${federation}.wire.link:8081`,
    api: `https://nginz-https.${federation}.wire.link`,
    ws: `wss://nginz-ssl.${federation}.wire.link`,
  };
}

const commonConfig = {
  assetVersion: buildMetadata.assetVersion,
  commit: buildMetadata.commit,
  version: buildMetadata.version,
  env: Boolean(env.NODE_ENV) ? env.NODE_ENV : 'production',
  urls: generateUrls(),
};

export const clientConfig = generateClientConfig(commonConfig, env);
export const serverConfig = generateServerConfig(commonConfig, env);
