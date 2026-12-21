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

import {isError, isNonEmptyString, isPlainObject, isString} from '@sindresorhus/is';
import dotenv from 'dotenv';

import {spawnSync, type SpawnSyncOptions} from 'node:child_process';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';

const shortenedCommitIdentifierLength = 7;

type ReleaseCommitSelectionOptions = {
  readonly releaseCommitSha?: string;
  readonly commandLineCommitSha?: string;
  readonly githubSha?: string;
};

type UniqueImageTagOptions = {
  readonly versionTag: string;
  readonly configurationVersion: string;
  readonly releaseCommitSha: string;
};

type ConfigurationVersionOptions = {
  readonly configurationEntry: string;
  readonly configurationManifestPath: string;
  readonly readFile?: (filePath: string, encoding: 'utf8') => string;
};

type DockerProcessResult = {
  readonly error?: Error;
  readonly status: number | null;
};

type DockerProcessFunction = (
  command: string,
  commandArguments: string[],
  processOptions: SpawnSyncOptions,
) => DockerProcessResult;

type DockerPublicationProcessFunction = (
  command: string,
  commandArguments: string[],
  processOptions: SpawnSyncOptions,
) => void;

type DockerPublicationDependencies = {
  readonly runProcess?: DockerPublicationProcessFunction;
  readonly writeFile?: typeof writeImageTag;
  readonly readFile?: ConfigurationVersionOptions['readFile'];
};

type DockerPublicationOptions = {
  readonly commandLineArguments: string[];
  readonly environment: NodeJS.ProcessEnv;
  readonly dependencies?: DockerPublicationDependencies;
};

function selectReleaseCommit(options: ReleaseCommitSelectionOptions): string | undefined {
  const {releaseCommitSha, commandLineCommitSha, githubSha} = options;

  return releaseCommitSha || commandLineCommitSha || githubSha;
}

function createUniqueImageTag(options: UniqueImageTagOptions): string {
  const {versionTag, configurationVersion, releaseCommitSha} = options;

  return `${versionTag.replace('/', '-')}-${configurationVersion}-${releaseCommitSha.substring(0, shortenedCommitIdentifierLength)}`;
}

function readConfigurationVersion(options: ConfigurationVersionOptions): string {
  const {configurationEntry, configurationManifestPath, readFile = readFileSync} = options;
  let configurationManifestContents: string;

  try {
    configurationManifestContents = readFile(configurationManifestPath, 'utf8');
  } catch (error: unknown) {
    const errorMessage = isError(error) ? error.message : String(error);
    throw new Error(`Failed to read WebApp configuration manifest at ${configurationManifestPath}: ${errorMessage}`, {
      cause: error,
    });
  }

  let parsedConfigurationManifest: unknown;

  try {
    parsedConfigurationManifest = JSON.parse(configurationManifestContents);
  } catch (error: unknown) {
    throw new Error(`WebApp configuration manifest is not valid JSON: ${configurationManifestPath}`, {cause: error});
  }

  const configurationDependencies =
    isPlainObject(parsedConfigurationManifest) && isPlainObject(parsedConfigurationManifest.dependencies)
      ? parsedConfigurationManifest.dependencies
      : undefined;
  const configurationDependency = configurationDependencies?.[configurationEntry];
  if (!isString(configurationDependency)) {
    throw new Error(
      `WebApp configuration manifest is missing dependency ${configurationEntry}: ${configurationManifestPath}`,
    );
  }

  const configurationVersion = configurationDependency.split('#')[1];
  if (!isNonEmptyString(configurationVersion)) {
    throw new Error(
      `WebApp configuration dependency ${configurationEntry} must include a non-empty Git reference after #: ${configurationManifestPath}`,
    );
  }

  return configurationVersion;
}

function selectWebAppConfigurationEntry(versionTag: string, productionTag: string | undefined): string {
  const isProductionRelease = versionTag.includes('production') || productionTag === versionTag;

  return isProductionRelease ? 'wire-web-config-default-master' : 'wire-web-config-default-staging';
}

function runProcess(
  command: string,
  commandArguments: string[],
  processOptions: SpawnSyncOptions = {},
  spawnProcess: DockerProcessFunction = spawnSync,
): DockerProcessResult {
  const result = spawnProcess(command, commandArguments, {
    ...processOptions,
    shell: false,
  });

  if (result.error) {
    throw new Error(`${command} failed with status ${result.status ?? 'unknown'}: ${result.error.message}`, {
      cause: result.error,
    });
  }

  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`);
  }

  return result;
}

function resolveDockerContextPath(configuredPath: string | undefined, workingDirectory: string): string {
  if (!configuredPath) {
    return workingDirectory;
  }

  if (configuredPath.includes('\0')) {
    throw new Error('Docker context path must not contain null bytes');
  }

  const resolvedWorkingDirectory = path.resolve(workingDirectory);
  const resolvedDockerContextPath = path.resolve(resolvedWorkingDirectory, configuredPath);
  const relativeDockerContextPath = path.relative(resolvedWorkingDirectory, resolvedDockerContextPath);
  const escapesWorkingDirectory =
    relativeDockerContextPath === '..' ||
    relativeDockerContextPath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeDockerContextPath);

  if (escapesWorkingDirectory) {
    throw new Error('Docker context path must remain inside the working directory');
  }

  return resolvedDockerContextPath;
}

function requireDockerBuildPaths(dockerContextPath: string, dockerfilePath: string): void {
  if (!existsSync(dockerContextPath)) {
    throw new Error(`Docker context directory does not exist: ${dockerContextPath}`);
  }

  if (!statSync(dockerContextPath).isDirectory()) {
    throw new Error(`Docker context path is not a directory: ${dockerContextPath}`);
  }

  if (!existsSync(dockerfilePath)) {
    throw new Error(`Dockerfile does not exist: ${dockerfilePath}`);
  }

  if (!statSync(dockerfilePath).isFile()) {
    throw new Error(`Dockerfile path is not a file: ${dockerfilePath}`);
  }
}

function writeImageTag(outputPath: string, imageTag: string): void {
  if (!isNonEmptyString(outputPath)) {
    return;
  }

  writeFileSync(outputPath, imageTag);
}

function runDockerPublication(options: DockerPublicationOptions): string {
  const {commandLineArguments, environment, dependencies = {}} = options;
  const {runProcess: executeProcess = runProcess, writeFile = writeImageTag, readFile = readFileSync} = dependencies;
  const versionTag = commandLineArguments[0].replace('/', '-');
  const uniqueTagOut = commandLineArguments[1] || '';
  const publishReleaseAlias = !commandLineArguments.includes('--immutable-only');
  const releaseCommitArgumentIndex = 2;
  const commandLineCommitSha = commandLineArguments[releaseCommitArgumentIndex]?.startsWith('--')
    ? undefined
    : commandLineArguments[releaseCommitArgumentIndex];
  const releaseCommitSha = selectReleaseCommit({
    releaseCommitSha: environment.WIRE_WEBAPP_RELEASE_COMMIT_SHA,
    commandLineCommitSha,
    githubSha: environment.GITHUB_SHA,
  });
  const printImageTagOnly = commandLineArguments.includes('--print-image-tag');

  if (!releaseCommitSha) {
    throw new Error(
      'A release commit SHA is required through WIRE_WEBAPP_RELEASE_COMMIT_SHA, an argument, or GITHUB_SHA',
    );
  }

  const commitShortSha = releaseCommitSha.substring(0, shortenedCommitIdentifierLength);
  const dockerRegistryDomain = 'quay.io';
  const repository = `${dockerRegistryDomain}/wire/webapp`;
  const containerImageTags: string[] = [];
  const requiredEnvironmentDefaultKeys = [
    'BACKEND_NAME',
    'BRAND_NAME',
    'URL_ACCOUNT_BASE',
    'BACKEND_REST',
    'BACKEND_WS',
  ];
  const environmentDefaultsSmokeCheckCommand = [
    'test -s /dist/.env.defaults',
    ...requiredEnvironmentDefaultKeys.map(requiredEnvironmentDefaultKey => {
      return `grep -q "^${requiredEnvironmentDefaultKey}=" /dist/.env.defaults`;
    }),
  ].join(' && ');

  const configurationEntry = selectWebAppConfigurationEntry(versionTag, environment.PRODUCTION_TAG);
  const configuredManifestPath = environment.WIRE_WEBAPP_CONFIG_MANIFEST_PATH;
  const configurationManifestPath =
    configuredManifestPath === undefined
      ? path.resolve(import.meta.dirname, '../../apps/webapp/app-config/package.json')
      : path.resolve(configuredManifestPath);
  const configurationVersion = readConfigurationVersion({
    configurationEntry,
    configurationManifestPath,
    readFile,
  });
  const uniqueImageTag = createUniqueImageTag({versionTag, configurationVersion, releaseCommitSha});

  if (printImageTagOnly) {
    console.info(uniqueImageTag);

    return uniqueImageTag;
  }

  if (publishReleaseAlias) {
    containerImageTags.push(`${repository}:${versionTag}`);
  }

  containerImageTags.push(`${repository}:${uniqueImageTag}`);

  const dockerUsername = environment.DOCKER_USERNAME;
  const dockerPassword = environment.DOCKER_PASSWORD;
  if (!dockerUsername || !dockerPassword) {
    throw new Error('DOCKER_USERNAME and DOCKER_PASSWORD are required');
  }

  const dockerContextPath = resolveDockerContextPath(environment.WIRE_WEBAPP_DOCKER_CONTEXT_PATH, process.cwd());
  const dockerfilePath = path.join(dockerContextPath, 'apps/server/Dockerfile');
  requireDockerBuildPaths(dockerContextPath, dockerfilePath);

  executeProcess('docker', ['login', '--username', dockerUsername, '--password-stdin', dockerRegistryDomain], {
    env: environment,
    input: `${dockerPassword}\n`,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  executeProcess('docker', ['build', dockerContextPath, '--file', dockerfilePath, '--tag', commitShortSha], {
    stdio: 'inherit',
    env: environment,
  });
  executeProcess(
    'docker',
    ['run', '--rm', '--entrypoint', 'sh', commitShortSha, '-c', environmentDefaultsSmokeCheckCommand],
    {stdio: 'inherit', env: environment},
  );
  writeFile(uniqueTagOut, uniqueImageTag);

  containerImageTags.forEach(containerImageTagValue => {
    executeProcess('docker', ['tag', commitShortSha, containerImageTagValue], {
      stdio: 'inherit',
      env: environment,
    });
    executeProcess('docker', ['push', containerImageTagValue], {
      stdio: 'inherit',
      env: environment,
    });
  });

  executeProcess('docker', ['logout', dockerRegistryDomain], {
    stdio: 'inherit',
    env: environment,
  });

  return uniqueImageTag;
}

if (import.meta.main) {
  dotenv.config({quiet: true});

  const runtimeArgumentPrefixLength = 2;
  runDockerPublication({
    commandLineArguments: process.argv.slice(runtimeArgumentPrefixLength),
    environment: process.env,
  });
}

export {
  createUniqueImageTag,
  readConfigurationVersion,
  resolveDockerContextPath,
  runDockerPublication,
  runProcess,
  selectWebAppConfigurationEntry,
  selectReleaseCommit,
};
