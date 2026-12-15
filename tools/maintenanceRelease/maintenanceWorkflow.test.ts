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
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {isArray, isPlainObject, isString} from '@sindresorhus/is';
import {load} from 'js-yaml';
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

describe('maintenance distribution workflow boundaries', () => {
  it('supports artifact-only distribution and validates optional customer metadata before publishing', () => {
    const releaseWorkflowPath = path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml');
    const releaseWorkflowDocument = load(readFileSync(releaseWorkflowPath, 'utf8'));
    nodeAssert(isPlainObject(releaseWorkflowDocument));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch.inputs));
    nodeAssert(isPlainObject(releaseWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch));
    expect(releaseWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch.required).toBe(false);

    nodeAssert(isPlainObject(releaseWorkflowDocument.jobs));
    const validationJob = releaseWorkflowDocument.jobs.validate_request;
    nodeAssert(isPlainObject(validationJob));
    nodeAssert(isArray(validationJob.steps));
    const wireBuildsCheckout = findWorkflowStep(validationJob.steps, 'checkout_wire_builds_for_validation');
    const wireBuildsMetadataValidation = findWorkflowStep(validationJob.steps, 'validate_wire_builds_metadata');
    nodeAssert(wireBuildsCheckout !== undefined);
    nodeAssert(wireBuildsMetadataValidation !== undefined);
    expect(wireBuildsCheckout.if).toBe("${{ inputs.wire_builds_branch != '' }}");
    expect(wireBuildsMetadataValidation.if).toBe("${{ inputs.wire_builds_branch != '' }}");

    const publisherWorkflowPath = path.join(process.cwd(), '.github/workflows/publish-maintenance-distribution.yml');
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
    nodeAssert(isArray(publicationJob.steps));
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

    const repairWorkflowPath = path.join(process.cwd(), '.github/workflows/repair-maintenance-distribution.yml');
    const repairWorkflowDocument = load(readFileSync(repairWorkflowPath, 'utf8'));
    nodeAssert(isPlainObject(repairWorkflowDocument));
    nodeAssert(isPlainObject(repairWorkflowDocument.on));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch.inputs));
    nodeAssert(isPlainObject(repairWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch));
    expect(repairWorkflowDocument.on.workflow_dispatch.inputs.wire_builds_branch.required).toBe(false);
    nodeAssert(isPlainObject(repairWorkflowDocument.jobs));
    const recoveryPublisher = repairWorkflowDocument.jobs.publish_distribution;
    nodeAssert(isPlainObject(recoveryPublisher));
    nodeAssert(isPlainObject(recoveryPublisher.with));
    expect(recoveryPublisher.with.wire_builds_branch).toBe('${{ needs.validate_recovery.outputs.wire_builds_branch }}');
  });

  it('waits for maintenance validation and immutable tagging before publication', () => {
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml');
    const workflowDocument = load(readFileSync(workflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));

    const maintenanceJobs = workflowDocument.jobs;
    const tagCreationJob = maintenanceJobs.create_maintenance_tag;
    const publicationJob = maintenanceJobs.publish_distribution;
    nodeAssert(isPlainObject(tagCreationJob));
    nodeAssert(isPlainObject(publicationJob));
    nodeAssert(isArray(tagCreationJob.needs));
    nodeAssert(isArray(publicationJob.needs));

    expect(tagCreationJob.needs).toContain('validate_maintenance');
    expect(publicationJob.needs).toContain('validate_maintenance');
    expect(publicationJob.needs).toContain('create_maintenance_tag');
    expect(publicationJob.uses).toBe('./.github/workflows/publish-maintenance-distribution.yml');
  });

  it('builds through the exact maintenance source entry point and fails clearly when it is absent', () => {
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml');
    const workflowDocument = load(readFileSync(workflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const maintenanceJobs = workflowDocument.jobs;
    const buildJob = maintenanceJobs.build_maintenance_artifact;
    nodeAssert(isPlainObject(buildJob));
    nodeAssert(isArray(buildJob.steps));

    const sourceScriptCheck = findWorkflowStep(buildJob.steps, 'check_source_build_script');
    const maintenanceBuildStep = findWorkflowStep(buildJob.steps, 'build_application');
    nodeAssert(sourceScriptCheck !== undefined);
    nodeAssert(maintenanceBuildStep !== undefined);
    const sourceScriptCheckIndex = buildJob.steps.indexOf(sourceScriptCheck);
    const maintenanceBuildStepIndex = buildJob.steps.indexOf(maintenanceBuildStep);

    expect(sourceScriptCheckIndex).toBeLessThan(maintenanceBuildStepIndex);
    expect(sourceScriptCheck['working-directory']).toBe('maintenance-source');
    expect(sourceScriptCheck.run).toContain('if [[ ! -f tools/maintenance/build.sh ]]');
    expect(sourceScriptCheck.run).toContain('Backport the source-era build script with the reviewed maintenance fix.');
    expect(maintenanceBuildStep['working-directory']).toBe('maintenance-source');
    expect(maintenanceBuildStep.run).toBe('./tools/maintenance/build.sh');
    nodeAssert(isPlainObject(maintenanceBuildStep.env));
    expect(maintenanceBuildStep.env.WIRE_WEBAPP_BUILD_VERSION).toBe(
      '${{ needs.select_maintenance_tag.outputs.candidate_tag }}',
    );
    expect(maintenanceBuildStep.env.WIRE_WEBAPP_BUILD_COMMIT).toBe(
      '${{ needs.prepare_maintenance_branch.outputs.maintenance_commit_sha }}',
    );
  });

  it('restores the current runtime only after the historical source build', () => {
    const workflowDocument = load(
      readFileSync(path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const buildJob = workflowDocument.jobs.build_maintenance_artifact;
    nodeAssert(isPlainObject(buildJob));
    nodeAssert(isArray(buildJob.steps));

    const sourceRuntimeSetup = findWorkflowStepByName(buildJob.steps, 'Setup maintenance source Node.js');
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
      readFileSync(path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml'), 'utf8'),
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
      readFileSync(path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml'), 'utf8'),
    );
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const buildJob = workflowDocument.jobs.build_maintenance_artifact;
    nodeAssert(isPlainObject(buildJob));
    nodeAssert(isArray(buildJob.steps));
    const contextAssemblyStep = findWorkflowStep(buildJob.steps, 'artifact_metadata');
    nodeAssert(contextAssemblyStep !== undefined);
    nodeAssert(isString(contextAssemblyStep.run));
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
    const recoveryWorkflowFilePath = path.join(process.cwd(), '.github/workflows/repair-maintenance-distribution.yml');
    const workflowDocument = load(readFileSync(recoveryWorkflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const recoveryJobs = workflowDocument.jobs;
    const publicationJob = recoveryJobs.publish_distribution;
    nodeAssert(isPlainObject(publicationJob));
    expect(publicationJob.uses).toBe('./.github/workflows/publish-maintenance-distribution.yml');
  });

  it('serializes maintenance and regular publication through the shared distribution lock', () => {
    const publisherWorkflowFilePath = path.join(
      process.cwd(),
      '.github/workflows/publish-maintenance-distribution.yml',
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
      '.github/workflows/publish-maintenance-distribution.yml',
    );
    const workflowDocument = load(readFileSync(publisherWorkflowFilePath, 'utf8'));

    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));
    const publisherJobs = workflowDocument.jobs;
    const publicationJob = publisherJobs.publish_distribution;
    nodeAssert(isPlainObject(publicationJob));
    nodeAssert(isArray(publicationJob.steps));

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

    expect(dockerPublicationStep.env.PRODUCTION_TAG).toBe('${{ steps.validate_identity.outputs.release_version }}');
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
    const workflowFilePath = path.join(process.cwd(), '.github/workflows/release-maintenance-webapp.yml');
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
