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

import {isError, isNonEmptyString} from '@sindresorhus/is';
import {Command, CommanderError} from 'commander';

import {execFileSync} from 'node:child_process';
import process from 'node:process';

import {createRuntimeKyHttpClient} from '../releaseGithub/githubHttpClient.ts';
import {readHostedProductionTagCommitFromGit} from '../releaseMetadata/webappReleaseEligibilityGit.ts';
import {
  createWebAppVersionSynchronizationOutput,
  serializeWebAppVersionSynchronizationOutput,
} from '../releaseMetadata/webappVersionSynchronizationCli.ts';
import {
  createRuntimeWebAppVersionSynchronizationFileSystem,
  createSimpleGitWebAppVersionSynchronizationClient,
} from '../releaseMetadata/webappVersionSynchronizationGit.ts';
import {createWebAppVersionSynchronizationGitHubClient} from '../releaseMetadata/webappVersionSynchronizationGitHubClient.ts';
import type {WebAppVersionSynchronizationGitHubClient} from '../releaseMetadata/webappVersionSynchronizationGitHubClient.ts';
import {synchronizeWebAppVersion} from '../releaseMetadata/webappVersionSynchronizationOrchestration.ts';
import type {
  WebAppVersionSynchronizationDependencies,
  WebAppVersionSynchronizationOptions,
} from '../releaseMetadata/webappVersionSynchronizationOrchestration.ts';
import {readSynchronizationRuntimeEnvironment} from '../releaseMetadata/webappVersionSynchronizationRuntime.ts';

type SynchronizeCommand = {
  readonly productionTagName: string;
};

type CreateWebAppVersionSynchronizationCommandOptions = {
  readonly validateHostedProductionTag: (tagName: string) => Promise<void> | void;
  readonly executeCommand: (command: SynchronizeCommand) => Promise<void> | void;
  readonly writeOutput: (message: string) => void;
  readonly writeError: (message: string) => void;
};

type RunWebAppVersionSynchronizationCommandOptions = {
  readonly commandLineArguments: readonly string[];
};

const ottoTheBotName = 'otto-the-bot';
const ottoTheBotEmail = '8736538+otto-the-bot@users.noreply.github.com';
const runtimeCommandLineArgumentStartIndex = 2;

function writeRuntimeError(message: string): void {
  process.stderr.write(`${message}\n`);
}

function writeRuntimeOutput(message: string): void {
  process.stdout.write(`${message}\n`);
}

type RuntimeGitHubClientOptions = {
  readonly githubApiUrl: URL;
  readonly githubRepository: string;
  readonly githubToken: string;
};

function createRuntimeGitHubClient(options: RuntimeGitHubClientOptions): WebAppVersionSynchronizationGitHubClient {
  return createWebAppVersionSynchronizationGitHubClient({
    httpClient: createRuntimeKyHttpClient({reportRateLimitWait: writeRuntimeOutput}),
    githubApiUrl: options.githubApiUrl,
    githubRepository: options.githubRepository,
    githubToken: options.githubToken,
  });
}

function createCommand(createCommandOptions: CreateWebAppVersionSynchronizationCommandOptions): Command {
  const command = new Command()
    .name('webappVersionSynchronization')
    .description('Synchronize the root WebApp package and lockfile versions to a stable Production tag.')
    .configureOutput({
      writeOut: createCommandOptions.writeOutput,
      writeErr: createCommandOptions.writeError,
    })
    .exitOverride();

  command
    .command('synchronize')
    .argument('<production-tag>')
    .action(async (productionTagName: string): Promise<void> => {
      await createCommandOptions.validateHostedProductionTag(productionTagName);
      await createCommandOptions.executeCommand({productionTagName});
    });

  return command;
}

export async function runWebAppVersionSynchronizationCommand(
  options: RunWebAppVersionSynchronizationCommandOptions,
  dependencies: CreateWebAppVersionSynchronizationCommandOptions,
): Promise<number> {
  const {commandLineArguments} = options;
  const command = createCommand(dependencies);

  try {
    await command.parseAsync(['node', 'webappVersionSynchronization', ...commandLineArguments]);

    return 0;
  } catch (error: unknown) {
    if (error instanceof CommanderError) {
      return error.exitCode;
    }

    const errorMessage = isError(error) ? error.message : String(error);
    dependencies.writeError(`${errorMessage}\n`);

    return 1;
  }
}

async function executeRuntimeCommand(command: SynchronizeCommand): Promise<void> {
  const runtimeEnvironmentResult = readSynchronizationRuntimeEnvironment(process.env);
  if (runtimeEnvironmentResult.isErr) {
    throw runtimeEnvironmentResult.error;
  }

  const runtimeEnvironment = runtimeEnvironmentResult.value;
  const githubClient = createRuntimeGitHubClient({
    githubApiUrl: runtimeEnvironment.githubApiUrl,
    githubRepository: runtimeEnvironment.githubRepository,
    githubToken: runtimeEnvironment.ottoTheBotGitHubToken,
  });
  const gitClient = createSimpleGitWebAppVersionSynchronizationClient({
    repositoryPath: runtimeEnvironment.repositoryPath,
    fileSystem: createRuntimeWebAppVersionSynchronizationFileSystem(),
    authentication: {githubToken: runtimeEnvironment.ottoTheBotGitHubToken},
  });
  const synchronizationOptions: WebAppVersionSynchronizationOptions = {
    productionTagName: command.productionTagName,
    commitAuthorName: ottoTheBotName,
    commitAuthorEmail: ottoTheBotEmail,
  };
  const dependencies: WebAppVersionSynchronizationDependencies = {githubClient, gitClient};
  const synchronizationResult = await synchronizeWebAppVersion(synchronizationOptions, dependencies).toPromise();

  if (synchronizationResult.isErr) {
    throw synchronizationResult.error;
  }

  const output = createWebAppVersionSynchronizationOutput(synchronizationResult.value);
  writeRuntimeOutput(serializeWebAppVersionSynchronizationOutput(output));
}

async function validateRuntimeHostedProductionTag(tagName: string): Promise<void> {
  const productionCommitResult = await readHostedProductionTagCommitFromGit({
    async executeGitCommand(commandArguments) {
      return execFileSync('git', [...commandArguments], {encoding: 'utf8'});
    },
    tagName,
  }).toPromise();
  if (productionCommitResult.isErr) {
    throw productionCommitResult.error;
  }
}

async function main(): Promise<void> {
  process.exitCode = await runWebAppVersionSynchronizationCommand(
    {commandLineArguments: process.argv.slice(runtimeCommandLineArgumentStartIndex)},
    {
      validateHostedProductionTag: validateRuntimeHostedProductionTag,
      executeCommand: executeRuntimeCommand,
      writeError: writeRuntimeError,
      writeOutput: writeRuntimeOutput,
    },
  );
}

const entrypointPath = process.argv[1];
if (isNonEmptyString(entrypointPath) && entrypointPath.endsWith('webappVersionSynchronization.mts')) {
  await main();
}
