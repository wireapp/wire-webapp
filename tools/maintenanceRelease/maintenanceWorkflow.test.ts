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
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

import {isNonEmptyArray, isNonEmptyString, isPlainObject} from '@sindresorhus/is';
import {load} from 'js-yaml';
import {isDefined} from 'ts-extras';
import {describe, expect, it} from 'vitest';

function findWorkflowStep(steps: readonly unknown[], expectedStepId: string): Record<string, unknown> | undefined {
  for (const workflowStep of steps) {
    if (isPlainObject(workflowStep) && workflowStep.id === expectedStepId) {
      return workflowStep;
    }
  }

  return undefined;
}

function findWorkflowStepByName(
  steps: readonly unknown[],
  expectedStepName: string,
): Record<string, unknown> | undefined {
  for (const workflowStep of steps) {
    if (isPlainObject(workflowStep) && workflowStep.name === expectedStepName) {
      return workflowStep;
    }
  }

  return undefined;
}

type CreateLocalReleaseFetchFixtureOptions = {
  readonly malformedLegacyMaintenanceTag?: string;
};

type LocalReleaseFetchFixture = {
  readonly fixtureDirectory: string;
  readonly shallowRepositoryDirectory: string;
};

type ExecuteFixtureGitCommandOptions = {
  readonly workingDirectory: string;
  readonly commandArguments: readonly string[];
};

function executeFixtureGitCommand(options: ExecuteFixtureGitCommandOptions): string {
  return execFileSync('git', [...options.commandArguments], {
    cwd: options.workingDirectory,
    encoding: 'utf8',
    env: {...process.env, GIT_CONFIG_GLOBAL: '/dev/null'},
  }).trim();
}

function createLocalReleaseFetchFixture(options: CreateLocalReleaseFetchFixtureOptions = {}): LocalReleaseFetchFixture {
  const fixtureDirectory = mkdtempSync(path.join(tmpdir(), 'maintenance-track-fetch-'));
  const sourceRepositoryDirectory = path.join(fixtureDirectory, 'source-repository');
  const shallowRepositoryDirectory = path.join(fixtureDirectory, 'shallow-repository');
  mkdirSync(sourceRepositoryDirectory);
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['init', '--initial-branch', 'release/1.2'],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['config', 'user.name', 'Release Test'],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['config', 'user.email', 'release-test@example.test'],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['config', 'commit.gpgsign', 'false'],
  });

  const baseCommitPath = path.join(sourceRepositoryDirectory, 'release-source.txt');
  writeFileSync(baseCommitPath, 'production source\n');
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['add', 'release-source.txt'],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['commit', '--message', 'Add source release'],
  });
  const productionCommitSha = executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['rev-parse', 'HEAD'],
  });

  writeFileSync(baseCommitPath, 'maintenance source\n');
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['commit', '--all', '--message', 'Add maintenance change'],
  });
  const maintenanceCommitSha = executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['rev-parse', 'HEAD'],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['tag', 'v1.2.1', productionCommitSha],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['tag', 'v1.2.2-rc.1', maintenanceCommitSha],
  });
  executeFixtureGitCommand({
    workingDirectory: sourceRepositoryDirectory,
    commandArguments: ['tag', 'v1.2.2', maintenanceCommitSha],
  });
  for (const tagName of ['v0.9.9-airgap-a-maintenance.1', 'v1.2.1-avs-maintenance.1']) {
    executeFixtureGitCommand({
      workingDirectory: sourceRepositoryDirectory,
      commandArguments: ['tag', tagName, productionCommitSha],
    });
  }
  if (isDefined(options.malformedLegacyMaintenanceTag)) {
    executeFixtureGitCommand({
      workingDirectory: sourceRepositoryDirectory,
      commandArguments: ['tag', options.malformedLegacyMaintenanceTag, productionCommitSha],
    });
  }

  executeFixtureGitCommand({
    workingDirectory: fixtureDirectory,
    commandArguments: [
      'clone',
      '--branch',
      'release/1.2',
      '--depth',
      '1',
      '--no-tags',
      pathToFileURL(sourceRepositoryDirectory).href,
      shallowRepositoryDirectory,
    ],
  });
  symlinkSync(process.cwd(), path.join(shallowRepositoryDirectory, 'workflow-source'), 'dir');

  return {fixtureDirectory, shallowRepositoryDirectory};
}

function executeTrackHistoryFetchScript(options: {
  readonly workingDirectory: string;
  readonly scriptText: string;
}): ReturnType<typeof spawnSync> {
  const preservedMainSymlinkOptions = '--preserve-symlinks-main';
  const nodeOptions = [process.env.NODE_OPTIONS, preservedMainSymlinkOptions].filter(Boolean).join(' ');

  return spawnSync('bash', ['-c', options.scriptText], {
    cwd: options.workingDirectory,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      NODE_OPTIONS: nodeOptions,
      TRACK: 'release/1.2',
    },
  });
}

describe('maintenance distribution workflow boundaries', () => {
  it('supports artifact-only distribution and validates optional customer metadata before publishing', () => {
    const releaseWorkflowPath = path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml');
    const releaseWorkflowDocument = load(readFileSync(releaseWorkflowPath, 'utf8'));
    nodeAssert(isPlainObject(releaseWorkflowDocument));
    expect(releaseWorkflowDocument.name).toBe('Release WebApp from release line');
    nodeAssert(isPlainObject(releaseWorkflowDocument.on));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch.inputs));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch));
    expect(releaseWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch.required).toBe(false);
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch.inputs.confirm_release));
    expect(releaseWorkflowDocument.on.workflow_dispatch.inputs.confirm_release.description).toBe(
      'Confirm release for distribution without hosted deployment',
    );

    nodeAssert(isPlainObject(releaseWorkflowDocument.jobs));
    const validationJob = releaseWorkflowDocument.jobs.validate_request;
    nodeAssert(isPlainObject(validationJob));
    const maintenanceValidationJob = releaseWorkflowDocument.jobs.validate_maintenance;
    nodeAssert(isPlainObject(maintenanceValidationJob));
    nodeAssert(isPlainObject(maintenanceValidationJob.with));
    expect(maintenanceValidationJob.with.testinyRunName).toBe(
      'WebApp maintenance ${{ needs.build_maintenance_artifact.outputs.artifact_version }}',
    );
    nodeAssert(isNonEmptyArray(validationJob.steps));
    expect(JSON.stringify(releaseWorkflowDocument)).toContain('# WebApp release line summary');
    const wireBuildsCheckout = findWorkflowStep(validationJob.steps, 'checkout_wire_builds_for_validation');
    const wireBuildsMetadataValidation = findWorkflowStep(validationJob.steps, 'validate_wire_builds_metadata');
    nodeAssert(wireBuildsCheckout !== undefined);
    nodeAssert(wireBuildsMetadataValidation !== undefined);
    expect(wireBuildsCheckout.if).toBe("${{ inputs.wire_builds_branch != '' }}");
    expect(wireBuildsMetadataValidation.if).toBe("${{ inputs.wire_builds_branch != '' }}");

    const publisherWorkflowPath = path.join(process.cwd(), '.github/workflows/publish-release-line-distribution.yml');
    const publisherWorkflowDocument = load(readFileSync(publisherWorkflowPath, 'utf8'));
    nodeAssert(isPlainObject(publisherWorkflowDocument));
    nodeAssert(isPlainObject(publisherWorkflowDocument.on));
    nodeAssert(isPlainObject(publisherWorkflowDocument.on.workflow_call));
    nodeAssert(isPlainObject(publisherWorkflowDocument.on.workflow_call.inputs));
    nodeAssert(isPlainObject(publisherWorkflowDocument.on.workflow_call.inputs.wire_builds_branch));
    expect(publisherWorkflowDocument.on.workflow_call.inputs.wire_builds_branch.required).toBe(false);

    nodeAssert(isPlainObject(publisherWorkflowDocument.jobs));
    const publicationJob = publisherWorkflowDocument.jobs.publish_distribution;
    nodeAssert(isPlainObject(publicationJob));
    expect(publisherWorkflowDocument.name).toBe('Publish WebApp release line distribution');
    expect(publicationJob.name).toBe('Publish WebApp release line distribution');
    nodeAssert(isNonEmptyArray(publicationJob.steps));
    const publicationSteps = publicationJob.steps;
    const validateWireBuildsBranch = findWorkflowStep(publicationSteps, 'validate_wire_builds_branch');
    const checkoutWireBuilds = findWorkflowStep(publicationSteps, 'checkout_wire_builds');
    const validateWireBuildsMetadata = findWorkflowStep(publicationSteps, 'validate_wire_builds_metadata');
    const publishDocker = findWorkflowStep(publicationSteps, 'publish_docker');
    const updateWireBuilds = findWorkflowStep(publicationSteps, 'update_wire_builds');
    const distributionSummary = findWorkflowStep(publicationSteps, 'distribution_summary');
    nodeAssert(validateWireBuildsBranch !== undefined);
    nodeAssert(checkoutWireBuilds !== undefined);
    nodeAssert(validateWireBuildsMetadata !== undefined);
    nodeAssert(publishDocker !== undefined);
    nodeAssert(updateWireBuilds !== undefined);
    nodeAssert(distributionSummary !== undefined);
    expect(validateWireBuildsBranch.if).toBe("${{ inputs.wire_builds_branch != '' }}");
    expect(checkoutWireBuilds.if).toBe("${{ inputs.wire_builds_branch != '' }}");
    expect(validateWireBuildsMetadata.if).toBe("${{ inputs.wire_builds_branch != '' }}");
    expect(publicationSteps.indexOf(validateWireBuildsBranch)).toBeLessThan(
      publicationSteps.indexOf(checkoutWireBuilds),
    );
    expect(publicationSteps.indexOf(checkoutWireBuilds)).toBeLessThan(
      publicationSteps.indexOf(validateWireBuildsMetadata),
    );
    expect(publicationSteps.indexOf(validateWireBuildsMetadata)).toBeLessThan(publicationSteps.indexOf(publishDocker));
    expect(updateWireBuilds.if).toBe("${{ inputs.wire_builds_branch != '' }}");
    expect(distributionSummary.run).toContain('if [[ -z "${WIRE_BUILDS_BRANCH}" ]]');
    expect(distributionSummary.run).toContain('wire-builds update: skipped (no branch selected)');
    expect(distributionSummary.run).toContain('## WebApp release line distribution');

    const repairWorkflowPath = path.join(process.cwd(), '.github/workflows/repair-release-line-distribution.yml');
    const repairWorkflowDocument = load(readFileSync(repairWorkflowPath, 'utf8'));
    nodeAssert(isPlainObject(repairWorkflowDocument));
    expect(repairWorkflowDocument.name).toBe('Repair WebApp release line distribution');
    expect(JSON.stringify(repairWorkflowDocument)).toContain('## WebApp release line distribution repair');
    nodeAssert(isPlainObject(repairWorkflowDocument.on));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch.inputs));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch.inputs.tag));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch.inputs.confirm_repair));
    expect(repairWorkflowDocument.on.workflow_dispatch.inputs.confirm_repair.description).toContain('release line');
    expect(repairWorkflowDocument.on.workflow_dispatch.inputs).not.toHaveProperty('maintenance_tag');
    expect(repairWorkflowDocument.on.workflow_dispatch.inputs).not.toHaveProperty('confirm_maintenance_repair');
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch));
    expect(repairWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch.required).toBe(false);
    nodeAssert(isPlainObject(repairWorkflowDocument.jobs));
    const recoveryValidation = repairWorkflowDocument.jobs.validate_recovery;
    nodeAssert(isPlainObject(recoveryValidation));
    nodeAssert(isNonEmptyArray(recoveryValidation.steps));
    const validateRecoveryRequest = findWorkflowStep(recoveryValidation.steps, 'validate_recovery');
    nodeAssert(validateRecoveryRequest !== undefined);
    nodeAssert(isPlainObject(validateRecoveryRequest.env));
    expect(validateRecoveryRequest.env.CONFIRM_REPAIR).toBe('${{ inputs.confirm_repair }}');
    expect(validateRecoveryRequest.env.MAINTENANCE_TAG).toBe('${{ inputs.tag }}');
    const recoveryPublisher = repairWorkflowDocument.jobs.publish_distribution;
    nodeAssert(isPlainObject(recoveryPublisher));
    nodeAssert(isPlainObject(recoveryPublisher.with));
    expect(recoveryPublisher.with.wire_builds_branch).toBe('${{ needs.validate_recovery.outputs.wire_builds_branch }}');
  });

  it('waits for maintenance validation and immutable tagging before publication', () => {
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml');
    const workflowDocument = load(readFileSync(workflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));

    const maintenanceJobs = workflowDocument.jobs;
    const tagCreationJob = maintenanceJobs.create_maintenance_tag;
    const publicationJob = maintenanceJobs.publish_distribution;
    nodeAssert(isPlainObject(tagCreationJob));
    nodeAssert(isPlainObject(publicationJob));
    nodeAssert(isNonEmptyArray(tagCreationJob.needs));
    nodeAssert(isNonEmptyArray(publicationJob.needs));

    expect(tagCreationJob.needs).toContain('validate_maintenance');
    expect(publicationJob.needs).toContain('validate_maintenance');
    expect(publicationJob.needs).toContain('create_maintenance_tag');
    expect(publicationJob.uses).toBe('./.github/workflows/publish-release-line-distribution.yml');
  });

  it('builds through the exact release line source entry point and fails clearly when it is absent', () => {
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml');
    const workflowDocument = load(readFileSync(workflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const maintenanceJobs = workflowDocument.jobs;
    const buildJob = maintenanceJobs.build_maintenance_artifact;
    nodeAssert(isPlainObject(buildJob));
    nodeAssert(isNonEmptyArray(buildJob.steps));

    const sourceScriptCheck = findWorkflowStep(buildJob.steps, 'check_source_build_script');
    const maintenanceBuildStep = findWorkflowStep(buildJob.steps, 'build_application');
    nodeAssert(sourceScriptCheck !== undefined);
    nodeAssert(maintenanceBuildStep !== undefined);
    const sourceScriptCheckIndex = buildJob.steps.indexOf(sourceScriptCheck);
    const maintenanceBuildStepIndex = buildJob.steps.indexOf(maintenanceBuildStep);

    expect(sourceScriptCheckIndex).toBeLessThan(maintenanceBuildStepIndex);
    expect(sourceScriptCheck['working-directory']).toBe('maintenance-source');
    expect(sourceScriptCheck.run).toContain('if [[ ! -f tools/maintenance/build.sh ]]');
    expect(sourceScriptCheck.run).toContain(
      'Backport the source-era build script with the reviewed release-line change.',
    );
    expect(maintenanceBuildStep['working-directory']).toBe('maintenance-source');
    expect(maintenanceBuildStep.run).toBe('./tools/maintenance/build.sh');
    nodeAssert(isPlainObject(maintenanceBuildStep.env));
    expect(maintenanceBuildStep.env.WIRE_WEBAPP_BUILD_VERSION).toBe(
      '${{ needs.prepare_maintenance_branch.outputs.application_version }}',
    );
    expect(maintenanceBuildStep.env.WIRE_WEBAPP_BUILD_COMMIT).toBe(
      '${{ needs.prepare_maintenance_branch.outputs.maintenance_commit_sha }}',
    );
  });

  it('offers opt-in release candidates and gates release line mutations', () => {
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml');
    const workflowDocument = load(readFileSync(workflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.on));
    nodeAssert(isPlainObject(workflowDocument.on.workflow_dispatch));
    nodeAssert(isPlainObject(workflowDocument.on.workflow_dispatch.inputs));
    const prereleaseInput = workflowDocument.on.workflow_dispatch.inputs.prerelease;
    nodeAssert(isPlainObject(prereleaseInput));
    expect(prereleaseInput.required).toBe(false);
    expect(prereleaseInput.default).toBe(false);
    expect(prereleaseInput.type).toBe('boolean');

    nodeAssert(isPlainObject(workflowDocument.concurrency));
    expect(workflowDocument.concurrency.group).toBe('release-maintenance-${{ inputs.source_branch }}');
    expect(workflowDocument.concurrency['cancel-in-progress']).toBe(false);
    expect(workflowDocument.concurrency.queue).toBe('max');

    nodeAssert(isPlainObject(workflowDocument.jobs));
    const validationJob = workflowDocument.jobs.validate_request;
    nodeAssert(isPlainObject(validationJob));
    nodeAssert(isNonEmptyArray(validationJob.steps));
    const releaseLineGate = findWorkflowStepByName(validationJob.steps, 'Require release line dispatch on main');
    nodeAssert(isDefined(releaseLineGate));
    expect(validationJob.steps.at(0)).toBe(releaseLineGate);
    nodeAssert(isNonEmptyString(releaseLineGate.run));
    const requestValidation = findWorkflowStep(validationJob.steps, 'validate_request');
    nodeAssert(isDefined(requestValidation));
    nodeAssert(isNonEmptyString(requestValidation.run));
    const requestValidationCases = [
      [releaseLineGate.run, {GITHUB_REF: 'refs/heads/main', TRACK: 'release/1.2'}, 0],
      [releaseLineGate.run, {GITHUB_REF: 'refs/heads/release/1.2', TRACK: 'release/1.2'}, 1],
      [releaseLineGate.run, {GITHUB_REF: 'refs/heads/main', TRACK: 'release/1.02'}, 1],
      [
        requestValidation.run,
        {
          CONFIRM_RELEASE: 'false',
          REASON: 'Release reason',
          WIRE_BUILDS_BRANCH: '',
          WIRE_BUILDS_WRITE_ACCESS_GH_TOKEN: '',
          GITHUB_OUTPUT: '/dev/null',
        },
        1,
      ],
      [
        requestValidation.run,
        {
          CONFIRM_RELEASE: 'true',
          REASON: '  \t ',
          WIRE_BUILDS_BRANCH: '',
          WIRE_BUILDS_WRITE_ACCESS_GH_TOKEN: '',
          GITHUB_OUTPUT: '/dev/null',
        },
        1,
      ],
    ] as const;
    for (const [scriptText, environment, expectedStatus] of requestValidationCases) {
      const actualValidation = spawnSync('bash', ['-c', scriptText], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          ...environment,
        },
      });
      expect(actualValidation.status).toBe(expectedStatus);
    }

    const preparationJob = workflowDocument.jobs.prepare_maintenance_branch;
    nodeAssert(isPlainObject(preparationJob));
    nodeAssert(isNonEmptyArray(preparationJob.steps));
    const versionSelection = findWorkflowStepByName(preparationJob.steps, 'Compute Wire patch version');
    nodeAssert(isDefined(versionSelection));
    nodeAssert(isPlainObject(versionSelection.with));
    expect(versionSelection.uses).toBe('wireapp/wire-rm-actions/version@1879eef853f3b9c5d55872c9fcfe04583db9d9bf');
    expect(versionSelection.with['version-bump']).toBe('patch');
    expect(versionSelection.with['release-type']).toBe("${{ inputs.prerelease && 'rc' || 'ga' }}");
  });

  it('revalidates the selected track version after blocking E2E and creates an annotated tag without force', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const tagCreationJob = workflowDocument.jobs.create_maintenance_tag;
    nodeAssert(isPlainObject(tagCreationJob));
    expect(tagCreationJob.needs).toEqual([
      'prepare_maintenance_branch',
      'build_maintenance_artifact',
      'validate_maintenance',
    ]);
    nodeAssert(isNonEmptyArray(tagCreationJob.steps));

    const versionRevalidation = findWorkflowStepByName(tagCreationJob.steps, 'Compute Wire patch version');
    const createTag = findWorkflowStepByName(tagCreationJob.steps, 'Verify validated release and create immutable tag');
    nodeAssert(isDefined(versionRevalidation));
    nodeAssert(isDefined(createTag));
    nodeAssert(isPlainObject(versionRevalidation.with));
    expect(versionRevalidation.with['expected-version']).toBe(
      '${{ needs.prepare_maintenance_branch.outputs.application_version }}',
    );
    expect(createTag.run).toContain('git tag --annotate "${TAG}"');
    expect(createTag.run).toContain('git push origin "${tag_ref}:${tag_ref}"');
    expect(createTag.run).not.toContain('git push --force');
    expect(createTag.run).toContain('Release kind: maintenance');
  });

  it('fetches complete release history while excluding validated legacy maintenance tags', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const preparationJob = workflowDocument.jobs.prepare_maintenance_branch;
    const tagCreationJob = workflowDocument.jobs.create_maintenance_tag;
    nodeAssert(isPlainObject(preparationJob));
    nodeAssert(isPlainObject(tagCreationJob));
    nodeAssert(isNonEmptyArray(preparationJob.steps));
    nodeAssert(isNonEmptyArray(tagCreationJob.steps));

    const preparationCheckoutStep = findWorkflowStepByName(
      preparationJob.steps,
      'Checkout release line before filtered history fetch',
    );
    const preparationFetchStep = findWorkflowStepByName(
      preparationJob.steps,
      'Fetch release line history without legacy line-specific tags',
    );
    const preparationSourceStep = findWorkflowStep(preparationJob.steps, 'source');
    const tagCreationCheckoutStep = findWorkflowStepByName(
      tagCreationJob.steps,
      'Checkout release line before filtered history fetch',
    );
    const tagCreationFetchStep = findWorkflowStepByName(
      tagCreationJob.steps,
      'Fetch release line history without legacy line-specific tags',
    );
    const tagCreationSourceStep = findWorkflowStep(tagCreationJob.steps, 'source');
    nodeAssert(isDefined(preparationFetchStep));
    nodeAssert(isDefined(preparationCheckoutStep));
    nodeAssert(isDefined(preparationSourceStep));
    nodeAssert(isDefined(tagCreationCheckoutStep));
    nodeAssert(isDefined(tagCreationFetchStep));
    nodeAssert(isDefined(tagCreationSourceStep));
    nodeAssert(isNonEmptyString(preparationFetchStep.run));
    nodeAssert(isPlainObject(preparationCheckoutStep.with));
    nodeAssert(isPlainObject(tagCreationCheckoutStep.with));
    expect(preparationCheckoutStep.with['fetch-depth']).toBe(1);
    expect(preparationCheckoutStep.with['fetch-tags']).toBe(false);
    expect(tagCreationCheckoutStep.with['fetch-depth']).toBe(1);
    expect(tagCreationCheckoutStep.with['fetch-tags']).toBe(false);
    expect(tagCreationFetchStep.run).toBe(preparationFetchStep.run);
    expect(preparationJob.steps.indexOf(preparationFetchStep)).toBeLessThan(
      preparationJob.steps.indexOf(preparationSourceStep),
    );
    expect(tagCreationJob.steps.indexOf(tagCreationFetchStep)).toBeLessThan(
      tagCreationJob.steps.indexOf(tagCreationSourceStep),
    );

    const fixture = createLocalReleaseFetchFixture();
    try {
      const actualFetchResult = executeTrackHistoryFetchScript({
        workingDirectory: fixture.shallowRepositoryDirectory,
        scriptText: preparationFetchStep.run,
      });
      expect(actualFetchResult.status).toBe(0);

      const fetchedTagNames = executeFixtureGitCommand({
        workingDirectory: fixture.shallowRepositoryDirectory,
        commandArguments: ['tag', '--list'],
      }).split(/\r?\n/u);
      expect(fetchedTagNames).toContain('v1.2.1');
      expect(fetchedTagNames).toContain('v1.2.2');
      expect(fetchedTagNames).toContain('v1.2.2-rc.1');
      expect(fetchedTagNames).not.toContain('v0.9.9-airgap-a-maintenance.1');
      expect(fetchedTagNames).not.toContain('v1.2.1-avs-maintenance.1');
      expect(
        executeFixtureGitCommand({
          workingDirectory: fixture.shallowRepositoryDirectory,
          commandArguments: ['rev-list', '--count', 'HEAD'],
        }),
      ).toBe('2');
    } finally {
      rmSync(fixture.fixtureDirectory, {recursive: true, force: true});
    }
  });

  it('fails before fetching when a legacy maintenance tag is malformed', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const preparationJob = workflowDocument.jobs.prepare_maintenance_branch;
    nodeAssert(isPlainObject(preparationJob));
    nodeAssert(isNonEmptyArray(preparationJob.steps));
    const fetchStep = findWorkflowStepByName(
      preparationJob.steps,
      'Fetch release line history without legacy line-specific tags',
    );
    nodeAssert(isDefined(fetchStep));
    nodeAssert(isNonEmptyString(fetchStep.run));

    const fixture = createLocalReleaseFetchFixture({
      malformedLegacyMaintenanceTag: 'v1.2.1-avs-maintenance.invalid',
    });
    try {
      const actualFetchResult = executeTrackHistoryFetchScript({
        workingDirectory: fixture.shallowRepositoryDirectory,
        scriptText: fetchStep.run,
      });
      const fetchOutput = `${actualFetchResult.stdout}\n${actualFetchResult.stderr}`;

      expect(actualFetchResult.status).not.toBe(0);
      expect(fetchOutput).toContain('Malformed legacy line-specific tag on origin: v1.2.1-avs-maintenance.invalid');
      expect(
        executeFixtureGitCommand({
          workingDirectory: fixture.shallowRepositoryDirectory,
          commandArguments: ['tag', '--list'],
        }),
      ).toBe('');
      expect(
        executeFixtureGitCommand({
          workingDirectory: fixture.shallowRepositoryDirectory,
          commandArguments: ['rev-parse', '--is-shallow-repository'],
        }),
      ).toBe('true');
    } finally {
      rmSync(fixture.fixtureDirectory, {recursive: true, force: true});
    }
  });

  it('restores the current runtime only after the historical source build', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const buildJob = workflowDocument.jobs.build_maintenance_artifact;
    nodeAssert(isPlainObject(buildJob));
    nodeAssert(isNonEmptyArray(buildJob.steps));

    const sourceRuntimeSetup = findWorkflowStepByName(buildJob.steps, 'Setup release line source Node.js');
    const sourceBuild = findWorkflowStep(buildJob.steps, 'build_application');
    const workflowRuntimeSetup = findWorkflowStepByName(buildJob.steps, 'Restore workflow tooling Node.js');
    const workflowDependencies = findWorkflowStepByName(
      buildJob.steps,
      'Install current workflow tooling dependencies',
    );
    const artifactValidation = findWorkflowStep(buildJob.steps, 'validate_artifact_metadata');
    nodeAssert(sourceRuntimeSetup !== undefined);
    nodeAssert(sourceBuild !== undefined);
    nodeAssert(workflowRuntimeSetup !== undefined);
    nodeAssert(workflowDependencies !== undefined);
    nodeAssert(artifactValidation !== undefined);
    nodeAssert(isPlainObject(sourceRuntimeSetup.with));
    nodeAssert(isPlainObject(workflowRuntimeSetup.with));

    expect(sourceRuntimeSetup.with['node-version-file']).toBe('maintenance-source/.nvmrc');
    expect(workflowRuntimeSetup.with['node-version-file']).toBe('workflow-source/.nvmrc');
    expect(buildJob.steps.indexOf(sourceRuntimeSetup)).toBeLessThan(buildJob.steps.indexOf(sourceBuild));
    expect(buildJob.steps.indexOf(sourceBuild)).toBeLessThan(buildJob.steps.indexOf(workflowRuntimeSetup));
    expect(buildJob.steps.indexOf(workflowRuntimeSetup)).toBeLessThan(buildJob.steps.indexOf(workflowDependencies));
    expect(buildJob.steps.indexOf(workflowDependencies)).toBeLessThan(buildJob.steps.indexOf(artifactValidation));
  });

  it('selects E2E compatibility from the validated release branch or Production tag', () => {
    const precommitWorkflow = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/precommit-slot-run.yml'), 'utf8'),
    );
    const maintenanceWorkflow = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml'), 'utf8'),
    );
    const releaseWorkflow = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(precommitWorkflow));
    nodeAssert(isPlainObject(precommitWorkflow.on));
    nodeAssert(isPlainObject(precommitWorkflow.on.workflow_call));
    nodeAssert(isPlainObject(precommitWorkflow.on.workflow_call.inputs));
    nodeAssert(isPlainObject(precommitWorkflow.jobs));
    const e2eWorkflowCall = precommitWorkflow.jobs.e2e_tests;
    nodeAssert(isPlainObject(e2eWorkflowCall));
    nodeAssert(isPlainObject(e2eWorkflowCall.with));
    expect(precommitWorkflow.on.workflow_call.inputs).toHaveProperty('sourceCompatibilityIdentity');
    expect(e2eWorkflowCall.with.sourceCompatibilityIdentity).toBe('${{ inputs.sourceCompatibilityIdentity }}');

    nodeAssert(isPlainObject(maintenanceWorkflow));
    nodeAssert(isPlainObject(maintenanceWorkflow.jobs));
    const maintenanceValidation = maintenanceWorkflow.jobs.validate_maintenance;
    nodeAssert(isPlainObject(maintenanceValidation));
    nodeAssert(isPlainObject(maintenanceValidation.with));
    expect(maintenanceValidation.with.sourceCompatibilityIdentity).toBe(
      '${{ needs.prepare_maintenance_branch.outputs.source_production_tag }}',
    );

    nodeAssert(isPlainObject(releaseWorkflow));
    nodeAssert(isPlainObject(releaseWorkflow.jobs));
    const releaseE2E = releaseWorkflow.jobs.run_e2e;
    nodeAssert(isPlainObject(releaseE2E));
    nodeAssert(isPlainObject(releaseE2E.with));
    expect(releaseE2E.with.sourceCompatibilityIdentity).toBe('${{ needs.build_artifact.outputs.release_branch }}');
  });

  it('uses workflow-owned tools to tag a continued release commit by its reserved SHA', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const createBetaTagJob = workflowDocument.jobs.create_beta_tag;
    nodeAssert(isPlainObject(createBetaTagJob));
    nodeAssert(isNonEmptyArray(createBetaTagJob.steps));

    const workflowToolsCheckout = findWorkflowStepByName(
      createBetaTagJob.steps,
      'Checkout workflow-owned release tools',
    );
    const betaTagCreation = findWorkflowStepByName(createBetaTagJob.steps, 'Create and push Beta tag');
    nodeAssert(isDefined(workflowToolsCheckout));
    nodeAssert(isDefined(betaTagCreation));
    nodeAssert(isPlainObject(workflowToolsCheckout.with));
    nodeAssert(isNonEmptyString(betaTagCreation.run));
    expect(workflowToolsCheckout.with.ref).toBe('${{ github.sha }}');
    expect(betaTagCreation.env).toMatchObject({
      RELEASE_COMMIT_SHA: '${{ needs.build_artifact.outputs.release_commit_sha }}',
    });
    expect(betaTagCreation.run).toContain(
      'run_authenticated_git fetch --no-tags --depth=1 origin "$RELEASE_COMMIT_SHA"',
    );
    expect(
      betaTagCreation.run.indexOf('run_authenticated_git fetch --no-tags --depth=1 origin "$RELEASE_COMMIT_SHA"'),
    ).toBeLessThan(
      betaTagCreation.run.indexOf(
        'git tag --annotate "$beta_tag_name" --message "Release $beta_tag_name" "$RELEASE_COMMIT_SHA"',
      ),
    );
    expect(betaTagCreation.run).toContain(
      'git tag --annotate "$beta_tag_name" --message "Release $beta_tag_name" "$RELEASE_COMMIT_SHA"',
    );
  });

  it('keeps the main source build entry point on the npm and Just process', () => {
    const buildScriptPath = path.join(process.cwd(), 'tools/maintenance/build.sh');
    const maintenanceBuildScript = readFileSync(buildScriptPath, 'utf8');

    expect(maintenanceBuildScript).toContain('npm clean-install');
    expect(maintenanceBuildScript).toContain('npx just setup');
    expect(maintenanceBuildScript).toContain('npx just package-server-public');
    expect(maintenanceBuildScript).not.toContain('./bin/yarn');
    expect(maintenanceBuildScript).not.toContain('nx run');
  });

  it('archives bundled maintenance artifacts without source manifests or an npm installation context', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const buildJob = workflowDocument.jobs.build_maintenance_artifact;
    nodeAssert(isPlainObject(buildJob));
    nodeAssert(isNonEmptyArray(buildJob.steps));
    const contextAssemblyStep = findWorkflowStep(buildJob.steps, 'artifact_metadata');
    nodeAssert(contextAssemblyStep !== undefined);
    nodeAssert(isNonEmptyString(contextAssemblyStep.run));
    const checksumStepOffset = contextAssemblyStep.run.indexOf('\nartifact_checksum=');
    nodeAssert(checksumStepOffset > 0);

    const fixtureDirectory = mkdtempSync(path.join(tmpdir(), 'maintenance-context-'));
    try {
      const sourceDirectory = path.join(fixtureDirectory, 'source');
      const runtimeValidatorPath = path.join(
        fixtureDirectory,
        'workflow-source/tools/serverPackaging/validateDistributionRuntime.sh',
      );
      mkdirSync(path.join(sourceDirectory, 'apps/server/dist/dbs'), {recursive: true});
      mkdirSync(path.dirname(runtimeValidatorPath), {recursive: true});
      writeFileSync(
        runtimeValidatorPath,
        '#!/usr/bin/env bash\nset -euo pipefail\n[[ "${3}" == --validate-maintenance-docker-inputs ]]\n',
        {mode: 0o755},
      );
      writeFileSync(path.join(sourceDirectory, 'apps/server/dist/dbs/GeoLite2-Country.mmdb'), 'country database');
      writeFileSync(path.join(sourceDirectory, 'apps/server/dist/index.js'), 'server bundle');
      writeFileSync(path.join(sourceDirectory, 'apps/server/Dockerfile'), 'FROM scratch');
      writeFileSync(path.join(sourceDirectory, 'run.sh'), 'node --enable-source-maps /dist/index.js');
      writeFileSync(path.join(sourceDirectory, '.env.defaults'), 'BACKEND_NAME=example');
      writeFileSync(path.join(sourceDirectory, 'package.json'), 'must stay out of the context');
      writeFileSync(
        path.join(sourceDirectory, 'justfile'),
        'package-server-public: build-server-bundle build-webapp-public',
      );

      execFileSync('bash', ['-c', contextAssemblyStep.run.slice(0, checksumStepOffset)], {
        cwd: sourceDirectory,
        env: {
          ...process.env,
          GITHUB_WORKSPACE: fixtureDirectory,
          RUNNER_TEMP: fixtureDirectory,
          SOURCE_COMMIT_SHA: 'immutable-source',
        },
      });

      const archivePath = path.join(fixtureDirectory, 'maintenance-distribution/maintenance-docker-context.tar.gz');
      const archiveEntries = execFileSync('tar', ['-tzf', archivePath], {encoding: 'utf8'}).trim().split('\n');
      expect(archiveEntries).toEqual(
        expect.arrayContaining([
          './apps/server/Dockerfile',
          './apps/server/dist/index.js',
          './run.sh',
          './.env.defaults',
        ]),
      );
      expect(archiveEntries).not.toContain('./package.json');
      expect(archiveEntries).not.toContain('./apps/server/package.json');
      expect(archiveEntries).not.toContain('./package-lock.json');
    } finally {
      rmSync(fixtureDirectory, {recursive: true, force: true});
    }
  });

  it('uses the same serialized distribution workflow for safe recovery', () => {
    const recoveryWorkflowFilePath = path.join(process.cwd(), '.github/workflows/repair-release-line-distribution.yml');
    const workflowDocument = load(readFileSync(recoveryWorkflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const recoveryJobs = workflowDocument.jobs;
    const publicationJob = recoveryJobs.publish_distribution;
    nodeAssert(isPlainObject(publicationJob));
    nodeAssert(isPlainObject(publicationJob.with));
    expect(publicationJob.uses).toBe('./.github/workflows/publish-release-line-distribution.yml');
    expect(publicationJob.with.maintenance_tag).toBe('${{ needs.validate_recovery.outputs.maintenance_tag }}');
    expect(publicationJob.with.source_workflow_run_id).toBe(
      '${{ needs.validate_recovery.outputs.source_workflow_run_id }}',
    );
  });

  it('serializes maintenance and regular publication through the shared distribution lock', () => {
    const publisherWorkflowFilePath = path.join(
      process.cwd(),
      '.github/workflows/publish-release-line-distribution.yml',
    );
    const workflowDocument = load(readFileSync(publisherWorkflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const publisherJobs = workflowDocument.jobs;
    const publicationJob = publisherJobs.publish_distribution;
    nodeAssert(isPlainObject(publicationJob));
    nodeAssert(isPlainObject(publicationJob.concurrency));

    expect(publicationJob.concurrency.group).toBe('publish-webapp-distribution');
    expect(publicationJob.concurrency['cancel-in-progress']).toBe(false);
  });

  it('validates the recorded artifact before retry-safe distribution and selects production Docker config', () => {
    const publisherWorkflowFilePath = path.join(
      process.cwd(),
      '.github/workflows/publish-release-line-distribution.yml',
    );
    const workflowDocument = load(readFileSync(publisherWorkflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const publisherJobs = workflowDocument.jobs;
    const publicationJob = publisherJobs.publish_distribution;
    nodeAssert(isPlainObject(publicationJob));
    nodeAssert(isNonEmptyArray(publicationJob.steps));

    const publicationSteps = publicationJob.steps;
    const stepIds = publicationSteps.map((workflowStep: unknown) => {
      nodeAssert(isPlainObject(workflowStep));

      return workflowStep.id;
    });
    const identityValidationIndex = stepIds.indexOf('validate_identity');
    const dockerPublicationIndex = stepIds.indexOf('publish_docker');
    const helmPublicationIndex = stepIds.indexOf('publish_helm');
    const wireBuildsUpdateIndex = stepIds.indexOf('update_wire_builds');

    expect(identityValidationIndex).toBeGreaterThanOrEqual(0);
    expect(identityValidationIndex).toBeLessThan(dockerPublicationIndex);
    expect(identityValidationIndex).toBeLessThan(helmPublicationIndex);
    expect(identityValidationIndex).toBeLessThan(wireBuildsUpdateIndex);

    const dockerPublicationStep = findWorkflowStep(publicationSteps, 'publish_docker');
    nodeAssert(dockerPublicationStep !== undefined);
    nodeAssert(isPlainObject(dockerPublicationStep.env));

    expect(dockerPublicationStep.env.PRODUCTION_TAG).toBe('${{ inputs.maintenance_tag }}');
    expect(dockerPublicationStep.env.WIRE_WEBAPP_RELEASE_COMMIT_SHA).toBe(
      '${{ steps.validate_identity.outputs.maintenance_tag_commit_sha }}',
    );
    expect(dockerPublicationStep['working-directory']).toBe('${{ runner.temp }}');

    const distributionSummaryStep = findWorkflowStep(publicationSteps, 'distribution_summary');
    nodeAssert(distributionSummaryStep !== undefined);
    nodeAssert(isPlainObject(distributionSummaryStep.env));
    expect(distributionSummaryStep.env.MAINTENANCE_COMMIT_SHA).toBe(
      '${{ steps.validate_identity.outputs.maintenance_tag_commit_sha }}',
    );
    expect(distributionSummaryStep.env.DISTRIBUTION_ARTIFACT_NAME).toBe('${{ inputs.distribution_artifact_name }}');
    expect(distributionSummaryStep.run).toContain('Validated distribution artifact: ${DISTRIBUTION_ARTIFACT_NAME}');
  });

  it('keeps the maintenance lifecycle isolated from hosted Production and main or dev publication', () => {
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-webapp-from-release-line.yml');
    const workflowDocument = load(readFileSync(workflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));

    const maintenanceJobs = workflowDocument.jobs;
    expect(maintenanceJobs).not.toHaveProperty('deploy_to_beta');
    expect(maintenanceJobs).not.toHaveProperty('deploy_to_production');
    expect(maintenanceJobs).not.toHaveProperty('publish_main');
    expect(maintenanceJobs).not.toHaveProperty('publish_dev');
  });
});
