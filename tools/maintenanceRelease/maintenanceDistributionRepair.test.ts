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

import nodeAssert from 'node:assert';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {isNonEmptyArray, isNonEmptyString, isPlainObject} from '@sindresorhus/is';
import {load} from 'js-yaml';
import {describe, expect, it} from 'vitest';

const sourceWorkflowRunId = '12345';

type MaintenanceDistributionFixtureOptions = {
  readonly maintenanceTag: string;
  readonly applicationVersion: string;
  readonly maintenanceLineKey: string;
  readonly sourceProductionTag: string;
  readonly releaseTrack: string;
  readonly isLegacyTag: boolean;
};

type MaintenanceDistributionFixture = {
  readonly rootDirectoryPath: string;
  readonly repositoryDirectoryPath: string;
  readonly artifactDirectoryPath: string;
  readonly extractedContextDirectoryPath: string;
  readonly githubOutputPath: string;
  readonly githubStepSummaryPath: string;
  readonly sourceCommitSha: string;
};

function executeGitCommand(repositoryDirectoryPath: string, command: readonly string[]): string {
  return execFileSync('git', [...command], {
    cwd: repositoryDirectoryPath,
    encoding: 'utf8',
  }).trim();
}

function createMaintenanceDistributionFixture(
  rootDirectoryPath: string,
  options: MaintenanceDistributionFixtureOptions,
): MaintenanceDistributionFixture {
  const distributionArtifactName = `maintenance-distribution-${options.maintenanceTag}-1`;
  const repositoryDirectoryPath = path.join(rootDirectoryPath, 'selected-release');
  const artifactDirectoryPath = path.join(rootDirectoryPath, 'downloaded-artifact');
  const extractedContextDirectoryPath = path.join(rootDirectoryPath, 'extracted-context');
  const githubOutputPath = path.join(rootDirectoryPath, 'github-output');
  const githubStepSummaryPath = path.join(rootDirectoryPath, 'github-step-summary');
  const dockerContextDirectoryPath = path.join(rootDirectoryPath, 'docker-context');
  const ebS3DirectoryPath = path.join(dockerContextDirectoryPath, 'apps/server/dist/s3');
  const staticDirectoryPath = path.join(rootDirectoryPath, 'ebs/static');

  mkdirSync(repositoryDirectoryPath, {recursive: true});
  mkdirSync(artifactDirectoryPath, {recursive: true});
  mkdirSync(ebS3DirectoryPath, {recursive: true});
  mkdirSync(staticDirectoryPath, {recursive: true});

  executeGitCommand(repositoryDirectoryPath, ['init']);
  executeGitCommand(repositoryDirectoryPath, ['config', 'user.name', 'Maintenance fixture']);
  executeGitCommand(repositoryDirectoryPath, ['config', 'user.email', 'maintenance-fixture@example.invalid']);

  const sourceFiles = new Map<string, string>([
    ['justfile', 'package-server-public: build-server-bundle\n'],
    [
      'apps/server/Dockerfile',
      'FROM node:22\nWORKDIR /app\nCOPY package.json package-lock.json .npmrc ./\nRUN npm clean-install --omit=dev --workspace=@wireapp/server --include-workspace-root=false --ignore-scripts\n',
    ],
    ['package.json', '{"name":"fixture","workspaces":["apps/server","libraries/config"]}\n'],
    ['package-lock.json', '{"lockfileVersion":3,"packages":{}}\n'],
    ['.npmrc', '\n'],
    ['apps/server/package.json', '{"name":"@wireapp/server"}\n'],
    ['libraries/config/package.json', '{"name":"@wireapp/config"}\n'],
    ['libraries/config/lib/index.js', 'module.exports = {};\n'],
    ['apps/server/dist/index.js', 'server fixture\n'],
    ['apps/server/dist/index.js.map', '{}\n'],
    ['apps/server/dist/dbs/GeoLite2-Country.mmdb', 'fixture database\n'],
    ['run.sh', '#!/usr/bin/env bash\n'],
    ['.env.defaults', 'BACKEND_NAME=fixture\n'],
  ]);

  for (const [sourceFilePath, sourceFileContents] of sourceFiles) {
    const repositoryFilePath = path.join(repositoryDirectoryPath, sourceFilePath);
    const contextFilePath = path.join(dockerContextDirectoryPath, sourceFilePath);
    mkdirSync(path.dirname(repositoryFilePath), {recursive: true});
    mkdirSync(path.dirname(contextFilePath), {recursive: true});
    writeFileSync(repositoryFilePath, sourceFileContents);
    writeFileSync(contextFilePath, sourceFileContents);
  }

  executeGitCommand(repositoryDirectoryPath, ['add', '--all']);
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'Create immutable maintenance fixture'], {
    cwd: repositoryDirectoryPath,
    stdio: 'ignore',
  });
  const sourceCommitSha = executeGitCommand(repositoryDirectoryPath, ['rev-parse', 'HEAD']);
  const assetVersion = `${options.applicationVersion}-${sourceCommitSha.slice(0, 7)}`;
  const artifactMetadata = {
    version: options.applicationVersion,
    assetVersion,
    commit: sourceCommitSha,
    builtAt: '2026-12-21T12:00:00.000Z',
  };

  writeFileSync(
    path.join(staticDirectoryPath, 'index.html'),
    `<!--! ${options.applicationVersion} -->\n<script src="min/app.js?v=${assetVersion}"></script>`,
  );
  writeFileSync(path.join(rootDirectoryPath, 'ebs/version.json'), JSON.stringify(artifactMetadata));
  writeFileSync(
    path.join(dockerContextDirectoryPath, 'apps/server/dist/version.json'),
    JSON.stringify(artifactMetadata),
  );
  execFileSync('zip', ['-q', '-r', path.join(ebS3DirectoryPath, 'ebs.zip'), '.'], {
    cwd: path.join(rootDirectoryPath, 'ebs'),
  });

  const ebsArtifactChecksum = createHash('sha256')
    .update(readFileSync(path.join(ebS3DirectoryPath, 'ebs.zip')))
    .digest('hex');
  const archivePath = path.join(artifactDirectoryPath, 'maintenance-docker-context.tar.gz');
  execFileSync('tar', ['-czf', archivePath, '.'], {cwd: dockerContextDirectoryPath});
  const dockerContextArchiveChecksum = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
  const manifest = {
    maintenanceTag: options.maintenanceTag,
    maintenanceLineKey: options.maintenanceLineKey,
    sourceProductionTag: options.sourceProductionTag,
    releaseTrack: options.releaseTrack,
    distributionArtifactName,
    maintenanceCommitSha: sourceCommitSha,
    artifactVersion: options.applicationVersion,
    artifactCommitSha: sourceCommitSha,
    ebsArtifactChecksum,
    dockerContextArchiveChecksum,
    sourceWorkflowRunId,
  };

  writeFileSync(path.join(artifactDirectoryPath, 'distribution-manifest.json'), JSON.stringify(manifest));

  const tagAnnotationFields = options.isLegacyTag
    ? [
        `Source Production tag: ${options.sourceProductionTag}`,
        'Maintenance validation: passed',
        `Source workflow run ID: ${sourceWorkflowRunId}`,
        `Distribution artifact: ${distributionArtifactName}`,
        `Distribution archive SHA-256: ${dockerContextArchiveChecksum}`,
        `EBS artifact SHA-256: ${ebsArtifactChecksum}`,
      ]
    : [
        `Release: ${options.maintenanceTag}`,
        'Release kind: maintenance',
        `Release track: ${options.releaseTrack}`,
        `Application version: ${options.applicationVersion}`,
        `Maintenance line key: ${options.maintenanceLineKey}`,
        `Source Production tag: ${options.sourceProductionTag}`,
        `Maintenance commit: ${sourceCommitSha}`,
        'Maintenance validation: passed',
        `Source workflow run ID: ${sourceWorkflowRunId}`,
        `Distribution artifact: ${distributionArtifactName}`,
        `Distribution archive SHA-256: ${dockerContextArchiveChecksum}`,
        `EBS artifact SHA-256: ${ebsArtifactChecksum}`,
        `Workflow run URL: https://github.com/wireapp/wire-webapp/actions/runs/${sourceWorkflowRunId}`,
        'Dispatch reason: deterministic maintenance repair fixture',
      ];
  execFileSync(
    'git',
    [
      '-c',
      'tag.gpgSign=false',
      'tag',
      '--annotate',
      options.maintenanceTag,
      '--message',
      tagAnnotationFields.join('\n'),
    ],
    {cwd: repositoryDirectoryPath, stdio: 'ignore'},
  );
  executeGitCommand(repositoryDirectoryPath, ['remote', 'add', 'origin', repositoryDirectoryPath]);

  return {
    rootDirectoryPath,
    repositoryDirectoryPath,
    artifactDirectoryPath,
    extractedContextDirectoryPath,
    githubOutputPath,
    githubStepSummaryPath,
    sourceCommitSha,
  };
}

function readMaintenanceRecoveryValidationScript(workflowPath: string): string {
  const workflowDocument = load(readFileSync(workflowPath, 'utf8'));
  nodeAssert(isPlainObject(workflowDocument));
  nodeAssert(isPlainObject(workflowDocument.jobs));
  const validationJob = workflowDocument.jobs.validate_recovery;
  nodeAssert(isPlainObject(validationJob));
  nodeAssert(isNonEmptyArray(validationJob.steps));

  for (const workflowStep of validationJob.steps) {
    if (isPlainObject(workflowStep) && workflowStep.id === 'validate_recovery' && isNonEmptyString(workflowStep.run)) {
      return workflowStep.run;
    }
  }

  throw new Error('Maintenance recovery validation shell script was not found.');
}

describe('maintenance distribution repair validation', () => {
  it.each([
    {
      description: 'v-prefixed legacy maintenance release',
      maintenanceTag: 'v1.1.0-airgap-a-maintenance.1',
      applicationVersion: 'v1.1.0-airgap-a-maintenance.1',
      maintenanceLineKey: 'v1.1.0-airgap-a',
      sourceProductionTag: 'v1.1.0',
      releaseTrack: '',
      isLegacyTag: true,
    },
    {
      description: 'stable SemVer maintenance release',
      maintenanceTag: 'v1.2.2',
      applicationVersion: '1.2.2',
      maintenanceLineKey: 'v1.2.1-track',
      sourceProductionTag: 'v1.2.1',
      releaseTrack: 'release/1.2',
      isLegacyTag: false,
    },
    {
      description: 'SemVer maintenance release candidate',
      maintenanceTag: 'v1.2.2-rc.1',
      applicationVersion: '1.2.2-rc.1',
      maintenanceLineKey: 'v1.2.1-track',
      sourceProductionTag: 'v1.2.1',
      releaseTrack: 'release/1.2',
      isLegacyTag: false,
    },
  ])('reuses the original artifact recorded by an immutable $description tag', fixtureOptions => {
    const rootDirectoryPath = mkdtempSync(path.join(tmpdir(), 'maintenance-distribution-repair-'));

    try {
      const fixture = createMaintenanceDistributionFixture(rootDirectoryPath, fixtureOptions);
      const distributionArtifactName = `maintenance-distribution-${fixtureOptions.maintenanceTag}-1`;
      const recoveryWorkflowValidation = readMaintenanceRecoveryValidationScript(
        path.join(process.cwd(), '.github/workflows/repair-release-line-distribution.yml'),
      )
        .replaceAll('node ./tools/releaseCli/maintenanceReleaseCli.mts', 'node "${MAINTENANCE_RELEASE_CLI}"')
        .replaceAll('node ./tools/releaseCli/releaseMetadataCli.mts', 'node "${RELEASE_METADATA_CLI}"');
      const validatorScriptPath = path.join(
        process.cwd(),
        'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
      );
      execFileSync('bash', ['-c', recoveryWorkflowValidation], {
        cwd: fixture.repositoryDirectoryPath,
        env: {
          ...process.env,
          CONFIRM_REPAIR: 'true',
          MAINTENANCE_TAG: fixtureOptions.maintenanceTag,
          REASON: 'Exercise temporary maintenance distribution recovery',
          WIRE_BUILDS_BRANCH: '',
          MAINTENANCE_RELEASE_CLI: path.resolve('tools/releaseCli/maintenanceReleaseCli.mts'),
          RELEASE_METADATA_CLI: path.resolve('tools/releaseCli/releaseMetadataCli.mts'),
          GITHUB_OUTPUT: fixture.githubOutputPath,
          GITHUB_STEP_SUMMARY: fixture.githubStepSummaryPath,
        },
      });
      const recoveryOutputs = readFileSync(fixture.githubOutputPath, 'utf8');
      expect(recoveryOutputs).toContain(`application_version=${fixtureOptions.applicationVersion}`);
      expect(recoveryOutputs).toContain(`maintenance_tag=${fixtureOptions.maintenanceTag}`);
      expect(recoveryOutputs).toContain(`maintenance_line_key=${fixtureOptions.maintenanceLineKey}`);

      execFileSync('bash', [validatorScriptPath], {
        cwd: fixture.repositoryDirectoryPath,
        env: {
          ...process.env,
          DISTRIBUTION_ARTIFACT_PATH: fixture.artifactDirectoryPath,
          DISTRIBUTION_CONTEXT_PATH: fixture.extractedContextDirectoryPath,
          DISTRIBUTION_ARTIFACT_NAME: distributionArtifactName,
          EXPECTED_MAINTENANCE_COMMIT_SHA: fixture.sourceCommitSha,
          EXPECTED_APPLICATION_VERSION: fixtureOptions.applicationVersion,
          MAINTENANCE_LINE_KEY: fixtureOptions.maintenanceLineKey,
          MAINTENANCE_TAG: fixtureOptions.maintenanceTag,
          EXPECTED_RELEASE_TRACK: fixtureOptions.releaseTrack,
          SOURCE_PRODUCTION_TAG: fixtureOptions.sourceProductionTag,
          SOURCE_WORKFLOW_RUN_ID: sourceWorkflowRunId,
          GITHUB_OUTPUT: fixture.githubOutputPath,
        },
      });

      const validationOutputs = readFileSync(fixture.githubOutputPath, 'utf8');
      expect(validationOutputs).toContain(`maintenance_tag_commit_sha=${fixture.sourceCommitSha}`);
      expect(validationOutputs).toContain(`maintenance_artifact_name=${distributionArtifactName}`);
      expect(readFileSync(path.join(fixture.extractedContextDirectoryPath, 'apps/server/dist/s3/ebs.zip'))).toEqual(
        readFileSync(path.join(fixture.rootDirectoryPath, 'docker-context/apps/server/dist/s3/ebs.zip')),
      );
    } finally {
      rmSync(rootDirectoryPath, {recursive: true, force: true});
    }
  });

  it('downloads the artifact from its original workflow run after workflow renaming without rebuilding', () => {
    const repairWorkflow = readFileSync(
      path.join(process.cwd(), '.github/workflows/repair-release-line-distribution.yml'),
      'utf8',
    );
    const distributionWorkflow = readFileSync(
      path.join(process.cwd(), '.github/workflows/publish-release-line-distribution.yml'),
      'utf8',
    );

    expect(distributionWorkflow).toContain('run-id: ${{ inputs.source_workflow_run_id }}');
    expect(repairWorkflow).toContain(
      'source_workflow_run_id: ${{ needs.validate_recovery.outputs.source_workflow_run_id }}',
    );
    expect(repairWorkflow).not.toContain('build_application');
    expect(repairWorkflow).not.toContain('tools/maintenance/build.sh');
    nodeAssert(distributionWorkflow.includes('name: Download validated release line distribution artifact'));
  });
});
