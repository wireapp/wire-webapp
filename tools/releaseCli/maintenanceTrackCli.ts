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
import {resolve} from 'node:path';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

import {
  parseMaintenanceReleaseTrack,
  validateMaintenanceTrackRelease,
} from '../maintenanceRelease/maintenanceReleaseTrack.ts';
import {isStableProductionReleaseIdentity} from '../releaseMetadata/webappReleaseEligibility.ts';
import {inspectActiveWebAppReleaseReservations} from '../releaseMetadata/webappReleaseReservation.ts';
import {readRemoteWebAppReleaseBranches} from '../releaseMetadata/webappReleaseReservationGit.ts';
import {
  discoverWebAppReleaseIdentities,
  selectLatestStableWebAppRelease,
} from '../releaseMetadata/webappStableReleaseGit.ts';
import type {StableWebAppRelease} from '../releaseMetadata/webappStableReleaseGit.ts';

type ValidateMaintenanceReleaseTrackOptions = {
  readonly releaseTrack: string;
  readonly applicationVersion: string;
  readonly releaseKind: 'ga' | 'prerelease';
  readonly releaseCommitSha: string;
};

type MaintenanceReleaseTrackPlan = {
  readonly maintenanceLineKey: string;
  readonly releaseTrack: string;
  readonly sourceProductionTag: string;
  readonly sourceCommitSha: string;
  readonly applicationVersion: string;
  readonly releaseKind: 'ga' | 'prerelease';
};

function executeGitCommand(commandArguments: readonly string[]): Promise<string> {
  return Promise.resolve(execFileSync('git', [...commandArguments], {encoding: 'utf8'}));
}

function readGitCommandOutput(commandArguments: readonly string[]): string {
  return execFileSync('git', [...commandArguments], {encoding: 'utf8'}).trim();
}

async function readRegularReleaseReservations(
  stableReleases: readonly StableWebAppRelease[],
): Promise<readonly string[]> {
  const branches = await readRemoteWebAppReleaseBranches({executeGitCommand, remoteName: 'origin'}).toPromise();
  if (branches.isErr) {
    throw branches.error;
  }

  const reservations = inspectActiveWebAppReleaseReservations({stableReleases, releaseBranches: branches.value});
  if (reservations.isErr) {
    throw reservations.error;
  }

  return reservations.value.map(reservation => {
    return reservation.releaseBranch.slice('release/'.length);
  });
}

function isCommitAncestor(baseCommitSha: string, targetCommitSha: string): boolean {
  try {
    readGitCommandOutput(['merge-base', '--is-ancestor', baseCommitSha, targetCommitSha]);

    return true;
  } catch {
    return false;
  }
}

function readCurrentReleaseCommitSha(releaseTrack: string): string {
  const remoteTrackCommitSha = readGitCommandOutput([
    'rev-parse',
    '--verify',
    '--end-of-options',
    `refs/remotes/origin/${releaseTrack}^{commit}`,
  ]).toLowerCase();
  const checkedOutCommitSha = readGitCommandOutput([
    'rev-parse',
    '--verify',
    '--end-of-options',
    'HEAD^{commit}',
  ]).toLowerCase();

  if (checkedOutCommitSha !== remoteTrackCommitSha) {
    throw new Error(`Checked out ${checkedOutCommitSha}, but ${releaseTrack} is ${remoteTrackCommitSha}`);
  }

  return remoteTrackCommitSha;
}

function selectSourceProductionRelease(options: {
  readonly releaseTrack: string;
  readonly regularProductionReleases: readonly StableWebAppRelease[];
}): StableWebAppRelease {
  const releaseSeriesResult = parseMaintenanceReleaseTrack(options.releaseTrack);
  if (releaseSeriesResult.isErr) {
    throw releaseSeriesResult.error;
  }

  const releaseSeriesPrefix = `${releaseSeriesResult.value.major}.${releaseSeriesResult.value.minor}.`;
  const regularReleasesInSeries = options.regularProductionReleases.filter(release => {
    return release.version.startsWith(releaseSeriesPrefix);
  });
  const latestProductionReleaseResult = selectLatestStableWebAppRelease({stableReleases: regularReleasesInSeries});
  if (latestProductionReleaseResult.isErr) {
    throw latestProductionReleaseResult.error;
  }

  return latestProductionReleaseResult.value;
}

export async function validateMaintenanceReleaseTrack(
  options: ValidateMaintenanceReleaseTrackOptions,
): Promise<MaintenanceReleaseTrackPlan> {
  const {releaseTrack, applicationVersion, releaseKind, releaseCommitSha} = options;
  const checkedOutCommitSha = readCurrentReleaseCommitSha(releaseTrack);
  if (checkedOutCommitSha !== releaseCommitSha.toLowerCase()) {
    throw new Error(
      `Release version action resolved ${releaseCommitSha}, but ${releaseTrack} is ${checkedOutCommitSha}`,
    );
  }

  const inventory = await discoverWebAppReleaseIdentities({executeGitCommand}).toPromise();
  if (inventory.isErr) {
    throw inventory.error;
  }

  const regularProductionReleases = inventory.value.filter(isStableProductionReleaseIdentity);
  const priorTrackReleases = inventory.value
    .filter(release => {
      return release.kind === 'maintenance';
    })
    .filter(release => {
      return release.releaseTrack === releaseTrack;
    });
  const sourceProductionRelease = selectSourceProductionRelease({releaseTrack, regularProductionReleases});
  const sourceCommitSha = sourceProductionRelease.commitSha;
  const cumulativeCommitShas = [sourceProductionRelease, ...priorTrackReleases].flatMap(release => {
    return isCommitAncestor(release.commitSha, releaseCommitSha) ? [release.commitSha] : [];
  });

  const releaseValidationResult = validateMaintenanceTrackRelease({
    releaseTrack,
    sourceProductionTag: sourceProductionRelease.tagName,
    sourceCommitSha,
    applicationVersion,
    releaseKind,
    releaseCommitSha,
    regularProductionReleases,
    regularReleaseReservations: await readRegularReleaseReservations(regularProductionReleases),
    maintenanceTrackReleases: priorTrackReleases,
    cumulativeCommitShas: [releaseCommitSha, ...cumulativeCommitShas],
  });
  if (releaseValidationResult.isErr) {
    throw releaseValidationResult.error;
  }

  return {
    maintenanceLineKey: `${sourceProductionRelease.tagName}-track`,
    releaseTrack,
    sourceProductionTag: sourceProductionRelease.tagName,
    sourceCommitSha,
    applicationVersion,
    releaseKind,
  };
}

function createMaintenanceReleaseTrackCommand(): Command {
  const command = new Command()
    .name('maintenanceTrackCli')
    .description('Validate a historical WebApp release line.')
    .exitOverride();

  command
    .command('validate')
    .argument('<release-track>')
    .argument('<application-version>')
    .argument('<ga|prerelease>')
    .argument('<source-commit-sha>')
    .action(
      async (releaseTrack: string, applicationVersion: string, releaseKindText: string, releaseCommitSha: string) => {
        if (releaseKindText !== 'ga' && releaseKindText !== 'prerelease') {
          throw new Error(`Invalid release kind: ${releaseKindText}`);
        }

        const releasePlan = await validateMaintenanceReleaseTrack({
          releaseTrack,
          applicationVersion,
          releaseKind: releaseKindText,
          releaseCommitSha,
        });

        process.stdout.write(`${JSON.stringify(releasePlan)}\n`);
      },
    );

  return command;
}

async function main(): Promise<void> {
  try {
    await createMaintenanceReleaseTrackCommand().parseAsync(process.argv);
  } catch (error: unknown) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;

      return;
    }

    const errorMessage = isError(error) ? error.message : String(error);
    process.stderr.write(`${errorMessage}\n`);
    process.exitCode = 1;
  }
}

function isCurrentModuleEntrypoint(): boolean {
  const entrypointPath = process.argv[1];

  return isNonEmptyString(entrypointPath) && fileURLToPath(import.meta.url) === resolve(entrypointPath);
}

if (isCurrentModuleEntrypoint()) {
  await main();
}
