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
import {spawnSync, type SpawnSyncReturns} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {isArray, isPlainObject, isString} from '@sindresorhus/is';
import {load} from 'js-yaml';
import {describe, expect, it} from 'vitest';

const workflowRoot = process.cwd();
const sourceProfileResolver = path.join(
  workflowRoot,
  '.github/actions/checkout-e2e-test-source/resolve-end-to-end-source-profile.sh',
);
const legacyAdapter = path.join(workflowRoot, '.github/actions/checkout-e2e-test-source/legacy-end-to-end-adapter.sh');
const modernContract = path.join(workflowRoot, 'tools/endToEnd/continuous-integration.sh');

type FixtureFileOptions = {
  readonly root: string;
  readonly relativePath: string;
  readonly contents: string;
  readonly executable?: boolean;
};

type BashRunOptions = {
  readonly scriptPath: string;
  readonly workingDirectory: string;
  readonly arguments: readonly string[];
  readonly environment?: NodeJS.ProcessEnv;
};

type LegacyProfileCase = {
  readonly identity: string;
  readonly profile: string;
  readonly testDirectory: string;
  readonly startupPath: string;
  readonly testinyPath: string;
};

type WorkspaceSetupCase = {
  readonly profile: string;
  readonly expectedCommands: readonly string[];
};

function createFixtureDirectory(): string {
  return mkdtempSync(path.join(tmpdir(), 'wire-end-to-end-compatibility-'));
}

function writeFixtureFile(options: FixtureFileOptions): string {
  const filePath = path.join(options.root, options.relativePath);
  mkdirSync(path.dirname(filePath), {recursive: true});
  writeFileSync(filePath, options.contents, {mode: options.executable === true ? 0o755 : 0o644});

  return filePath;
}

function runBashScript(options: BashRunOptions): SpawnSyncReturns<string> {
  return spawnSync('bash', [options.scriptPath, ...options.arguments], {
    cwd: options.workingDirectory,
    encoding: 'utf8',
    env: {...process.env, ...options.environment},
  });
}

function createLegacySourceFixture(sourceRoot: string, profileCase: LegacyProfileCase): void {
  writeFixtureFile({
    root: sourceRoot,
    relativePath: 'apps/webapp/playwright.config.ts',
    contents: 'export default {};',
  });
  writeFixtureFile({
    root: sourceRoot,
    relativePath: `${profileCase.testDirectory}/.env.tpl`,
    contents: 'WEBAPP_URL=example',
  });
  writeFixtureFile({root: sourceRoot, relativePath: profileCase.startupPath, contents: 'test startup'});
  writeFixtureFile({root: sourceRoot, relativePath: profileCase.testinyPath, contents: 'test publication'});
}

function findWorkflowStep(steps: readonly unknown[], stepName: string): Record<string, unknown> | undefined {
  for (const step of steps) {
    if (isPlainObject(step) && step.name === stepName) {
      return step;
    }
  }

  return undefined;
}

function findWorkflowStepUsing(
  steps: readonly unknown[],
  actionReference: string,
): Record<string, unknown> | undefined {
  for (const step of steps) {
    if (isPlainObject(step) && step.uses === actionReference) {
      return step;
    }
  }

  return undefined;
}

function readWorkflowDocumentStep(jobName: string, stepName: string): Record<string, unknown> {
  const workflowDocument = load(readFileSync(path.join(workflowRoot, '.github/workflows/e2e-tests.yml'), 'utf8'));
  nodeAssert(isPlainObject(workflowDocument));
  nodeAssert(isPlainObject(workflowDocument.jobs));
  const workflowJob: unknown = workflowDocument.jobs[jobName];
  nodeAssert(isPlainObject(workflowJob));
  nodeAssert(isArray(workflowJob.steps));
  const workflowStep = findWorkflowStep(workflowJob.steps, stepName);
  nodeAssert(workflowStep !== undefined);

  return workflowStep;
}

function readWorkflowRunScript(jobName: string, stepName: string): string {
  const workflowDocument = load(readFileSync(path.join(workflowRoot, '.github/workflows/e2e-tests.yml'), 'utf8'));
  nodeAssert(isPlainObject(workflowDocument));
  nodeAssert(isPlainObject(workflowDocument.jobs));
  const workflowJob = workflowDocument.jobs[jobName];
  nodeAssert(isPlainObject(workflowJob));
  nodeAssert(isArray(workflowJob.steps));
  const workflowStep = findWorkflowStep(workflowJob.steps, stepName);
  nodeAssert(workflowStep !== undefined);
  nodeAssert(isString(workflowStep.run));

  return workflowStep.run;
}

function readCompositeActionRunScript(actionPath: string, stepName: string): string {
  const actionDocument = load(readFileSync(actionPath, 'utf8'));
  nodeAssert(isPlainObject(actionDocument));
  nodeAssert(isPlainObject(actionDocument.runs));
  nodeAssert(isArray(actionDocument.runs.steps));
  const actionStep = findWorkflowStep(actionDocument.runs.steps, stepName);
  nodeAssert(actionStep !== undefined);
  nodeAssert(isString(actionStep.run));

  return actionStep.run;
}

const legacyProfiles: readonly LegacyProfileCase[] = [
  {
    identity: 'v1.0.0',
    profile: 'legacy-yarn-nx',
    testDirectory: 'apps/webapp/test/e2e_tests',
    startupPath: 'apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts',
    testinyPath: 'apps/webapp/test/e2e_tests/scripts/send-playwright-results-to-testiny.ts',
  },
  {
    identity: 'v1.1.0',
    profile: 'legacy-npm-nx',
    testDirectory: 'apps/webapp/test/e2e_tests',
    startupPath: 'apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts',
    testinyPath: 'apps/webapp/test/e2e_tests/scripts/send-playwright-results-to-testiny.ts',
  },
  {
    identity: 'v1.2.0',
    profile: 'legacy-npm-just-build-libraries',
    testDirectory: 'apps/webapp/test/e2e_tests',
    startupPath: 'apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts',
    testinyPath: 'apps/webapp/test/e2e_tests/scripts/send-playwright-results-to-testiny.ts',
  },
  {
    identity: 'v1.2.1',
    profile: 'legacy-npm-just-build-libraries',
    testDirectory: 'apps/webapp/test/e2e_tests',
    startupPath: 'apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts',
    testinyPath: 'apps/webapp/test/e2e_tests/scripts/send-playwright-results-to-testiny.ts',
  },
  {
    identity: 'v1.3.0',
    profile: 'legacy-npm-just-snake-case',
    testDirectory: 'apps/webapp/test/e2e_tests',
    startupPath: 'apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts',
    testinyPath: 'apps/webapp/test/e2e_tests/scripts/send-playwright-results-to-testiny.ts',
  },
  {
    identity: 'v1.4.0',
    profile: 'legacy-npm-just-camel-case',
    testDirectory: 'apps/webapp/test/e2eTests',
    startupPath: 'apps/webapp/test/e2eTests/specs/criticalFlow/startupHasNoConsoleErrors.spec.ts',
    testinyPath: 'apps/webapp/test/e2eTests/scripts/sendPlaywrightResultsToTestiny.ts',
  },
];

const legacyWorkspaceSetupCases: readonly WorkspaceSetupCase[] = [
  {
    profile: 'legacy-yarn-nx',
    expectedCommands: ['--immutable', 'nx run webapp:build-libs'],
  },
  {
    profile: 'legacy-npm-nx',
    expectedCommands: ['clean-install', 'exec --no -- nx run webapp:build-libs'],
  },
  {
    profile: 'legacy-npm-just-build-libraries',
    expectedCommands: ['clean-install', 'exec --no -- just setup', 'exec --no -- just build-libraries'],
  },
];

describe('source-owned E2E compatibility contract', () => {
  it('identifies the current source-owned contract and requires its declared version', () => {
    const actualContractVersion = runBashScript({
      scriptPath: modernContract,
      workingDirectory: workflowRoot,
      arguments: ['contract-version'],
    });

    expect(actualContractVersion.status).toBe(0);
    expect(actualContractVersion.stdout.trim()).toBe('wire-e2e-v1');

    const sourceRoot = createFixtureDirectory();
    try {
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'tools/endToEnd/continuous-integration.sh',
        contents: '#!/usr/bin/env bash\nprintf "wire-e2e-v2\\n"\n',
      });
      const actualUnsupportedContract = runBashScript({
        scriptPath: sourceProfileResolver,
        workingDirectory: workflowRoot,
        arguments: [sourceRoot, 'release/9.9.9'],
      });

      expect(actualUnsupportedContract.status).toBe(1);
      expect(actualUnsupportedContract.stderr).toContain('does not implement wire-e2e-v1');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it.each(legacyProfiles)('selects and validates the explicit $identity profile', profileCase => {
    const sourceRoot = createFixtureDirectory();
    try {
      createLegacySourceFixture(sourceRoot, profileCase);
      const actualProfile = runBashScript({
        scriptPath: sourceProfileResolver,
        workingDirectory: workflowRoot,
        arguments: [sourceRoot, profileCase.identity],
      });
      expect(actualProfile.status).toBe(0);
      expect(actualProfile.stdout.trim()).toBe(profileCase.profile);

      const actualPaths = runBashScript({
        scriptPath: legacyAdapter,
        workingDirectory: sourceRoot,
        arguments: ['paths'],
        environment: {E2E_COMPATIBILITY_PROFILE: profileCase.profile},
      });
      expect(actualPaths.status).toBe(0);
      expect(actualPaths.stdout).toContain(`playwrightConfig=apps/webapp/playwright.config.ts`);
      expect(actualPaths.stdout).toContain(`startupTest=${profileCase.startupPath}`);
      expect(actualPaths.stdout).toContain(`environmentTemplate=${profileCase.testDirectory}/.env.tpl`);
      expect(actualPaths.stdout).toContain(`blobReportRoot=apps/webapp/playwright-report/blob-reports`);
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it.each([
    ['release/1.1.0', 'legacy-npm-nx'],
    ['release/1.2.0', 'legacy-npm-just-build-libraries'],
    ['release/1.2.1', 'legacy-npm-just-build-libraries'],
    ['release/1.3.0', 'legacy-npm-just-snake-case'],
    ['release/1.4.0', 'legacy-npm-just-camel-case'],
  ])('selects the supported $0 active release branch profile', (releaseBranch, expectedProfile) => {
    const sourceRoot = createFixtureDirectory();
    try {
      const actualProfile = runBashScript({
        scriptPath: sourceProfileResolver,
        workingDirectory: workflowRoot,
        arguments: [sourceRoot, releaseBranch],
      });

      expect(actualProfile.status).toBe(0);
      expect(actualProfile.stdout.trim()).toBe(expectedProfile);
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('fails with an actionable error for an unknown source identity or missing required path', () => {
    const sourceRoot = createFixtureDirectory();
    try {
      const actualUnknownProfile = runBashScript({
        scriptPath: sourceProfileResolver,
        workingDirectory: workflowRoot,
        arguments: [sourceRoot, 'release/9.9.9'],
      });
      expect(actualUnknownProfile.status).toBe(1);
      expect(actualUnknownProfile.stderr).toContain('Add the source-owned E2E contract');

      const actualUnsupportedDateIdentity = runBashScript({
        scriptPath: sourceProfileResolver,
        workingDirectory: workflowRoot,
        arguments: [sourceRoot, '2026-09-23.1-production'],
      });
      expect(actualUnsupportedDateIdentity.status).toBe(1);
      expect(actualUnsupportedDateIdentity.stderr).toContain('has no supported legacy profile');

      const profileCase = legacyProfiles[2];
      nodeAssert(profileCase !== undefined);
      createLegacySourceFixture(sourceRoot, profileCase);
      const startupPath = path.join(sourceRoot, profileCase.startupPath);
      rmSync(startupPath);
      const actualMissingStartup = runBashScript({
        scriptPath: legacyAdapter,
        workingDirectory: sourceRoot,
        arguments: ['paths'],
        environment: {E2E_COMPATIBILITY_PROFILE: profileCase.profile},
      });
      expect(actualMissingStartup.status).toBe(1);
      expect(actualMissingStartup.stderr).toContain('selected profile does not match the checked out test source');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('uses the source local npm dependencies and Playwright binary for current source revisions', () => {
    const sourceRoot = createFixtureDirectory();
    const commandCapturePath = path.join(sourceRoot, 'commands.log');
    try {
      const contractContents = readFileSync(modernContract, 'utf8');
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'tools/endToEnd/continuous-integration.sh',
        contents: contractContents,
      });
      writeFixtureFile({root: sourceRoot, relativePath: 'apps/webapp/playwright.config.ts', contents: 'config'});
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'apps/webapp/test/e2eTests/.env.tpl',
        contents: 'template',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'apps/webapp/test/e2eTests/specs/criticalFlow/startupHasNoConsoleErrors.spec.ts',
        contents: 'startup test',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'apps/webapp/test/e2eTests/scripts/sendPlaywrightResultsToTestiny.ts',
        contents: 'publish results',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'apps/webapp/playwright-report/report.json',
        contents: '{}',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'node_modules/.bin/playwright',
        executable: true,
        contents: '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@" >> "${COMMAND_CAPTURE_PATH}"\n',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'fake-bin/npm',
        executable: true,
        contents: '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "${COMMAND_CAPTURE_PATH}"\n',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'fake-bin/node',
        executable: true,
        contents: '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@" >> "${COMMAND_CAPTURE_PATH}"\n',
      });

      const actualSetup = runBashScript({
        scriptPath: path.join(sourceRoot, 'tools/endToEnd/continuous-integration.sh'),
        workingDirectory: sourceRoot,
        arguments: ['setup'],
        environment: {
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          COMMAND_CAPTURE_PATH: commandCapturePath,
        },
      });
      expect(actualSetup.status).toBe(0);

      const actualPlaywrightCall = runBashScript({
        scriptPath: path.join(sourceRoot, 'tools/endToEnd/continuous-integration.sh'),
        workingDirectory: sourceRoot,
        arguments: ['test', '--grep', '@regression|@crit-flow-web'],
        environment: {COMMAND_CAPTURE_PATH: commandCapturePath},
      });
      expect(actualPlaywrightCall.status).toBe(0);

      const actualTestinyPublication = runBashScript({
        scriptPath: path.join(sourceRoot, 'tools/endToEnd/continuous-integration.sh'),
        workingDirectory: sourceRoot,
        arguments: ['publish-test-results', 'main release'],
        environment: {
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          COMMAND_CAPTURE_PATH: commandCapturePath,
        },
      });
      expect(actualTestinyPublication.status).toBe(0);

      const actualCommands = readFileSync(commandCapturePath, 'utf8');
      expect(actualCommands).toContain('clean-install');
      expect(actualCommands).toContain('exec --no -- just setup');
      expect(actualCommands).toContain('<@regression|@crit-flow-web>');
      expect(actualCommands).toContain('/apps/webapp/test/e2eTests/scripts/sendPlaywrightResultsToTestiny.ts');
      expect(actualCommands).toContain('<main release>');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it.each(legacyWorkspaceSetupCases)('prepares the $profile workspace using its declared toolchain', setupCase => {
    const sourceRoot = createFixtureDirectory();
    const capturePath = path.join(sourceRoot, 'commands.log');
    try {
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'fake-bin/npm',
        executable: true,
        contents: '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "${COMMAND_CAPTURE_PATH}"\n',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'bin/yarn',
        executable: true,
        contents: '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "${COMMAND_CAPTURE_PATH}"\n',
      });

      const actualSetup = runBashScript({
        scriptPath: legacyAdapter,
        workingDirectory: sourceRoot,
        arguments: ['setup'],
        environment: {
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          COMMAND_CAPTURE_PATH: capturePath,
          E2E_COMPATIBILITY_PROFILE: setupCase.profile,
        },
      });

      expect(actualSetup.status).toBe(0);
      const actualCommands = readFileSync(capturePath, 'utf8').trim().split('\n');
      expect(actualCommands).toEqual(setupCase.expectedCommands);
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('installs only missing browser dependencies and retains the source Playwright browser version', () => {
    const sourceRoot = createFixtureDirectory();
    const commandCapturePath = path.join(sourceRoot, 'commands.log');
    try {
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'fake-bin/npm',
        executable: true,
        contents: `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "\${COMMAND_CAPTURE_PATH}"
if [[ "$*" == 'exec --no -- playwright install-deps --dry-run chromium' ]]; then
  exit "\${PLAYWRIGHT_DRY_RUN_EXIT_CODE:-0}"
fi
`,
      });
      const browserInstallScript = readWorkflowRunScript(
        'bootstrap_smoke_test',
        'Install Chromium dependencies and headless shell for the checked-out Playwright version',
      );

      const browserInstallation = spawnSync('bash', ['-c', browserInstallScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          E2E_SOURCE_SCRIPT: legacyAdapter,
          E2E_COMPATIBILITY_PROFILE: 'legacy-npm-just-build-libraries',
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          COMMAND_CAPTURE_PATH: commandCapturePath,
          PLAYWRIGHT_DRY_RUN_EXIT_CODE: '1',
        },
      });

      expect(browserInstallation.status).toBe(0);
      expect(readFileSync(commandCapturePath, 'utf8').trim().split('\n')).toEqual([
        'exec --no -- playwright install-deps --dry-run chromium',
        'exec --no -- playwright install-deps chromium',
        'exec --no -- playwright install --only-shell chromium',
      ]);
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it.each([legacyProfiles[0], legacyProfiles[1], legacyProfiles[2], legacyProfiles[4], legacyProfiles[5]])(
    'passes literal Playwright arguments through the $profile invocation',
    profileCase => {
      nodeAssert(profileCase !== undefined);
      const sourceRoot = createFixtureDirectory();
      const capturePath = path.join(sourceRoot, 'commands.log');
      try {
        createLegacySourceFixture(sourceRoot, profileCase);
        writeFixtureFile({
          root: sourceRoot,
          relativePath: 'fake-bin/npm',
          executable: true,
          contents: '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@" >> "${COMMAND_CAPTURE_PATH}"\n',
        });
        writeFixtureFile({
          root: sourceRoot,
          relativePath: 'bin/yarn',
          executable: true,
          contents: '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@" >> "${COMMAND_CAPTURE_PATH}"\n',
        });
        const literalGrepExpression = '@regression|@crit-flow-web';

        const actualInvocation = runBashScript({
          scriptPath: legacyAdapter,
          workingDirectory: sourceRoot,
          arguments: ['test', '--grep', literalGrepExpression],
          environment: {
            PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
            COMMAND_CAPTURE_PATH: capturePath,
            E2E_COMPATIBILITY_PROFILE: profileCase.profile,
          },
        });

        expect(actualInvocation.status).toBe(0);
        expect(readFileSync(capturePath, 'utf8')).toContain(`<${literalGrepExpression}>`);
      } finally {
        rmSync(sourceRoot, {recursive: true, force: true});
      }
    },
  );

  it.each([legacyProfiles[0], legacyProfiles[5]])(
    'publishes a merged report through the $profile Testiny source path',
    profileCase => {
      nodeAssert(profileCase !== undefined);
      const sourceRoot = createFixtureDirectory();
      const commandCapturePath = path.join(sourceRoot, 'node-arguments.txt');
      try {
        createLegacySourceFixture(sourceRoot, profileCase);
        writeFixtureFile({
          root: sourceRoot,
          relativePath: 'apps/webapp/playwright-report/report.json',
          contents: '{}',
        });
        writeFixtureFile({
          root: sourceRoot,
          relativePath: 'fake-bin/node',
          executable: true,
          contents: '#!/usr/bin/env bash\nprintf "<%s>\\n" "$@" >> "${COMMAND_CAPTURE_PATH}"\n',
        });

        const actualPublication = runBashScript({
          scriptPath: legacyAdapter,
          workingDirectory: sourceRoot,
          arguments: ['publish-test-results', 'maintenance run'],
          environment: {
            PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
            COMMAND_CAPTURE_PATH: commandCapturePath,
            E2E_COMPATIBILITY_PROFILE: profileCase.profile,
          },
        });

        expect(actualPublication.status).toBe(0);
        const actualArguments = readFileSync(commandCapturePath, 'utf8');
        expect(actualArguments).toContain(profileCase.testinyPath);
        expect(actualArguments).toContain('<--report>');
        expect(actualArguments).toContain('<--run-name>');
        expect(actualArguments).toContain('<maintenance run>');
      } finally {
        rmSync(sourceRoot, {recursive: true, force: true});
      }
    },
  );

  it('keeps diagnostic blobs when merge fails and removes them only after a successful merge', () => {
    const sourceRoot = createFixtureDirectory();
    const commandCapturePath = path.join(sourceRoot, 'commands.log');
    const blobReportPath = path.join(sourceRoot, 'apps/webapp/playwright-report/blob-reports/report-1.zip');
    try {
      const profileCase = legacyProfiles[2];
      nodeAssert(profileCase !== undefined);
      createLegacySourceFixture(sourceRoot, profileCase);
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'fake-bin/npm',
        executable: true,
        contents:
          '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "${COMMAND_CAPTURE_PATH}"\nexit "${COMMAND_EXIT_CODE:-0}"\n',
      });
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'apps/webapp/playwright-report/blob-reports/report-1.zip',
        contents: 'blob',
      });

      const failingMerge = runBashScript({
        scriptPath: legacyAdapter,
        workingDirectory: sourceRoot,
        arguments: ['merge'],
        environment: {
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          COMMAND_CAPTURE_PATH: commandCapturePath,
          COMMAND_EXIT_CODE: '9',
          E2E_COMPATIBILITY_PROFILE: profileCase.profile,
        },
      });
      expect(failingMerge.status).toBe(9);
      expect(readFileSync(blobReportPath, 'utf8')).toBe('blob');

      const successfulMerge = runBashScript({
        scriptPath: legacyAdapter,
        workingDirectory: sourceRoot,
        arguments: ['merge'],
        environment: {
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          COMMAND_CAPTURE_PATH: commandCapturePath,
          COMMAND_EXIT_CODE: '0',
          E2E_COMPATIBILITY_PROFILE: profileCase.profile,
        },
      });
      expect(successfulMerge.status).toBe(0);
      expect(() => {
        readFileSync(blobReportPath, 'utf8');
      }).toThrow();
      expect(readFileSync(commandCapturePath, 'utf8')).toContain(
        'exec --no -- playwright merge-reports --config ./playwright.config.ts playwright-report/blob-reports',
      );
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });
});

describe('immutable E2E source checkout', () => {
  it('uses the artifact commit in every E2E job and rejects a different checked out SHA', () => {
    const workflowDocument = load(readFileSync(path.join(workflowRoot, '.github/workflows/e2e-tests.yml'), 'utf8'));
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.jobs));

    for (const jobName of ['bootstrap_smoke_test', 'compute_shards', 'test', 'e2e-report']) {
      const e2eJob: unknown = workflowDocument.jobs[jobName];
      nodeAssert(isPlainObject(e2eJob));
      nodeAssert(isArray(e2eJob.steps));
      const checkoutStep = findWorkflowStep(e2eJob.steps, 'Check out E2E test source');
      nodeAssert(checkoutStep !== undefined);
      nodeAssert(isPlainObject(checkoutStep.with));
      expect(checkoutStep.with.testCommit).toBe('${{ inputs.testCommit }}');
      expect(checkoutStep.with.sourceCompatibilityIdentity).toBe('${{ inputs.sourceCompatibilityIdentity }}');

      const sourceNodeRuntimeSetup = findWorkflowStepUsing(
        e2eJob.steps,
        'actions/setup-node@53b83947a5a98c8d113130e565377fae1a50d02f',
      );
      nodeAssert(sourceNodeRuntimeSetup !== undefined);
      nodeAssert(isPlainObject(sourceNodeRuntimeSetup.with));
      expect(sourceNodeRuntimeSetup.with['node-version-file']).toBe('.nvmrc');
    }

    const actionPath = path.join(workflowRoot, '.github/actions/checkout-e2e-test-source/action.yml');
    const actionDocument = load(readFileSync(actionPath, 'utf8'));
    nodeAssert(isPlainObject(actionDocument));
    nodeAssert(isPlainObject(actionDocument.runs));
    nodeAssert(isArray(actionDocument.runs.steps));
    const checkoutStep = findWorkflowStep(actionDocument.runs.steps, 'Check out requested E2E test commit');
    nodeAssert(checkoutStep !== undefined);
    nodeAssert(isPlainObject(checkoutStep.with));
    expect(checkoutStep.with.ref).toBe('${{ inputs.testCommit }}');

    const sourceRoot = createFixtureDirectory();
    try {
      const checkedOutCommit = 'a'.repeat(40);
      const fakeGit = `#!/usr/bin/env bash
set -euo pipefail
if [[ "$*" == 'config --global --add safe.directory '* ]]; then
  exit 0
fi
if [[ "$*" == 'rev-parse HEAD' ]]; then
  printf '%s\\n' "\${FIXTURE_CHECKED_OUT_COMMIT}"
  exit 0
fi
echo "Unexpected Git request: $*" >&2
exit 1
`;
      writeFixtureFile({root: sourceRoot, relativePath: 'fake-bin/git', contents: fakeGit, executable: true});
      const verificationScript = readCompositeActionRunScript(actionPath, 'Verify E2E test commit');

      const matchingCommit = spawnSync('bash', ['-c', verificationScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          GITHUB_WORKSPACE: sourceRoot,
          GIT_CONFIG_GLOBAL: path.join(sourceRoot, 'gitconfig'),
          TEST_COMMIT: checkedOutCommit,
          WORKFLOW_COMMIT: 'b'.repeat(40),
          FIXTURE_CHECKED_OUT_COMMIT: checkedOutCommit,
        },
      });
      expect(matchingCommit.status).toBe(0);

      const differentCommit = spawnSync('bash', ['-c', verificationScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${path.join(sourceRoot, 'fake-bin')}:${process.env.PATH ?? ''}`,
          GITHUB_WORKSPACE: sourceRoot,
          GIT_CONFIG_GLOBAL: path.join(sourceRoot, 'gitconfig'),
          TEST_COMMIT: checkedOutCommit,
          WORKFLOW_COMMIT: 'b'.repeat(40),
          FIXTURE_CHECKED_OUT_COMMIT: 'c'.repeat(40),
        },
      });
      expect(differentCommit.status).toBe(1);
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('rejects a test commit selector that is not a full SHA', () => {
    const actionPath = path.join(workflowRoot, '.github/actions/checkout-e2e-test-source/action.yml');
    const validationScript = readCompositeActionRunScript(actionPath, 'Validate requested E2E test commit');
    const validation = spawnSync('bash', ['-c', validationScript], {
      cwd: workflowRoot,
      encoding: 'utf8',
      env: {...process.env, TEST_COMMIT: '038ae288'},
    });

    expect(validation.status).toBe(1);
  });
});

describe('shared E2E workflow orchestration', () => {
  it('runs workflow steps with Bash semantics required by its shell scripts', () => {
    const workflowDocument = load(readFileSync(path.join(workflowRoot, '.github/workflows/e2e-tests.yml'), 'utf8'));
    nodeAssert(isPlainObject(workflowDocument));
    nodeAssert(isPlainObject(workflowDocument.defaults));
    nodeAssert(isPlainObject(workflowDocument.defaults.run));
    expect(workflowDocument.defaults.run.shell).toBe('bash');

    const bashOnlyScript = 'set -euo pipefail; selected_value=expected; [[ "${selected_value}" == expected ]]';
    const executedBashScript = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', bashOnlyScript], {
      cwd: workflowRoot,
      encoding: 'utf8',
    });
    expect(executedBashScript.status).toBe(0);
  });

  it('discovers tests from the selected source and rejects an empty selection', () => {
    const sourceRoot = createFixtureDirectory();
    const outputPath = path.join(sourceRoot, 'discovery-output.txt');
    const commandCapturePath = path.join(sourceRoot, 'playwright-arguments.txt');
    try {
      const e2eSourceScript = writeFixtureFile({
        root: sourceRoot,
        relativePath: 'source-entry.sh',
        executable: true,
        contents: `#!/usr/bin/env bash
set -euo pipefail
printf '<%s>\\n' "$@" >> "\${COMMAND_CAPTURE_PATH}"
printf '%s\\n' "\${FIXTURE_PLAYWRIGHT_LISTING}"
`,
      });
      const discoveryScript = readWorkflowRunScript('compute_shards', 'Discover selected Playwright tests');
      const sharedEnvironment = {
        E2E_SOURCE_SCRIPT: e2eSourceScript,
        PLAYWRIGHT_CONFIG: 'apps/webapp/playwright.config.ts',
        GREP: '@regression|@crit-flow-web',
        COMMAND_CAPTURE_PATH: commandCapturePath,
        GITHUB_OUTPUT: outputPath,
      };

      const successfulDiscovery = spawnSync('bash', ['-c', discoveryScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, ...sharedEnvironment, FIXTURE_PLAYWRIGHT_LISTING: 'Total: 7 tests'},
      });
      expect(successfulDiscovery.status).toBe(0);
      expect(readFileSync(outputPath, 'utf8')).toContain('numberOfTests=7');
      expect(readFileSync(commandCapturePath, 'utf8')).toContain('<@regression|@crit-flow-web>');

      const emptyDiscovery = spawnSync('bash', ['-c', discoveryScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, ...sharedEnvironment, FIXTURE_PLAYWRIGHT_LISTING: 'Total: 0 tests'},
      });
      expect(emptyDiscovery.status).toBe(1);
      expect(emptyDiscovery.stderr).toContain('Playwright discovered no tests');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('calculates only discovered shards and caps the matrix at 64', () => {
    const sourceRoot = createFixtureDirectory();
    try {
      const outputPath = path.join(sourceRoot, 'shard-output.txt');
      const shardScript = readWorkflowRunScript('compute_shards', 'Compute shard matrix');
      const sevenTestMatrix = spawnSync('bash', ['-c', shardScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, NUMBER_OF_TESTS: '7', GITHUB_OUTPUT: outputPath},
      });
      expect(sevenTestMatrix.status).toBe(0);
      expect(readFileSync(outputPath, 'utf8')).toContain('matrixShards=[1,2,3,4,5,6,7]');

      const sixtyFourShardMatrix = spawnSync('bash', ['-c', shardScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, NUMBER_OF_TESTS: '100', GITHUB_OUTPUT: outputPath},
      });
      expect(sixtyFourShardMatrix.status).toBe(0);
      expect(readFileSync(outputPath, 'utf8')).toContain('matrixShards=[1,2,3');
      expect(readFileSync(outputPath, 'utf8')).toContain('64]');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('fails a successful shard that does not produce a blob and counts only Playwright archives', () => {
    const sourceRoot = createFixtureDirectory();
    try {
      const reportDirectory = path.join(sourceRoot, 'blob-reports');
      mkdirSync(reportDirectory, {recursive: true});
      const reportCheckScript = readWorkflowRunScript('test', 'Require a blob report from a successful shard');
      const reportCheckEnvironment = {
        BLOB_REPORT_DIRECTORY: reportDirectory,
      };

      const missingReport = spawnSync('bash', ['-c', reportCheckScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, ...reportCheckEnvironment},
      });
      expect(missingReport.status).toBe(1);
      expect(missingReport.stderr).toContain('exactly one blob report');

      writeFixtureFile({root: sourceRoot, relativePath: 'blob-reports/report-1.zip', contents: 'blob'});
      writeFixtureFile({root: sourceRoot, relativePath: 'blob-reports/diagnostic.txt', contents: 'not a report'});
      const validReport = spawnSync('bash', ['-c', reportCheckScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, ...reportCheckEnvironment},
      });
      expect(validReport.status).toBe(0);

      writeFixtureFile({root: sourceRoot, relativePath: 'blob-reports/report-2.zip', contents: 'duplicate'});
      const multipleReports = spawnSync('bash', ['-c', reportCheckScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {...process.env, ...reportCheckEnvironment},
      });
      expect(multipleReports.status).toBe(1);
      expect(multipleReports.stderr).toContain('found 2');

      const completenessScript = readWorkflowRunScript('e2e-report', 'Check available shard reports');
      const completenessOutput = path.join(sourceRoot, 'completeness-output.txt');
      const downloadedBlobReportDirectory = path.join(sourceRoot, 'downloaded-blob-reports');
      writeFixtureFile({
        root: sourceRoot,
        relativePath: 'downloaded-blob-reports/report-hash-1.zip',
        contents: 'blob',
      });
      const incompleteMerge = spawnSync('bash', ['-c', completenessScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          BLOB_REPORT_DIRECTORY: downloadedBlobReportDirectory,
          EXPECTED_SHARDS: '[1,2]',
          TEST_JOB_RESULT: 'failure',
          GITHUB_OUTPUT: completenessOutput,
          GITHUB_STEP_SUMMARY: path.join(sourceRoot, 'summary.md'),
        },
      });
      expect(incompleteMerge.status).toBe(0);
      expect(readFileSync(completenessOutput, 'utf8')).toContain('hasReports=true');
      expect(readFileSync(completenessOutput, 'utf8')).toContain('reportsComplete=false');

      const downloadStep = readWorkflowDocumentStep('e2e-report', 'Download available shard reports');
      nodeAssert(isPlainObject(downloadStep.with));
      expect(downloadStep.with.path).toBe('${{ runner.temp }}/playwright-shard-artifacts');
      expect(downloadStep.with['merge-multiple']).toBe(true);
      expect(downloadStep.with['skip-decompress']).toBe(true);
      expect(downloadStep.with).not.toHaveProperty('if-no-artifact-found');

      const artifactDirectory = path.join(sourceRoot, 'playwright-shard-artifacts');
      const artifactContents = path.join(sourceRoot, 'artifact-contents');
      const extractedReportDirectory = path.join(sourceRoot, 'extracted-blob-reports');
      mkdirSync(artifactDirectory, {recursive: true});
      mkdirSync(extractedReportDirectory, {recursive: true});
      writeFixtureFile({root: artifactContents, relativePath: 'report-hash-1.zip', contents: 'blob'});
      const archive = spawnSync('zip', ['-q', path.join(artifactDirectory, 'blob-report-1.zip'), 'report-hash-1.zip'], {
        cwd: artifactContents,
        encoding: 'utf8',
      });
      expect(archive.status).toBe(0);

      const extractScript = readWorkflowRunScript('e2e-report', 'Extract shard reports from artifact archives');
      const extractedReport = spawnSync('bash', ['-c', extractScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: sourceRoot,
          BLOB_REPORT_DIRECTORY: extractedReportDirectory,
        },
      });
      expect(extractedReport.status).toBe(0);
      expect(readFileSync(path.join(extractedReportDirectory, 'report-hash-1.zip'), 'utf8')).toBe('blob');

      const singleShardOutput = path.join(sourceRoot, 'single-shard-output.txt');
      const singleShardReport = spawnSync('bash', ['-c', completenessScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          BLOB_REPORT_DIRECTORY: downloadedBlobReportDirectory,
          EXPECTED_SHARDS: '[1]',
          TEST_JOB_RESULT: 'success',
          GITHUB_OUTPUT: singleShardOutput,
          GITHUB_STEP_SUMMARY: path.join(sourceRoot, 'single-shard-summary.md'),
        },
      });
      expect(singleShardReport.status).toBe(0);
      expect(readFileSync(singleShardOutput, 'utf8')).toContain('hasReports=true');
      expect(readFileSync(singleShardOutput, 'utf8')).toContain('reportsComplete=true');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });

  it('executes startup tests and shards using source-selected paths and literal Playwright arguments', () => {
    const sourceRoot = createFixtureDirectory();
    const commandCapturePath = path.join(sourceRoot, 'playwright-arguments.txt');
    const blobReportDirectory = path.join(sourceRoot, 'blob-reports');
    try {
      const e2eSourceScript = writeFixtureFile({
        root: sourceRoot,
        relativePath: 'source-entry.sh',
        executable: true,
        contents: `#!/usr/bin/env bash
set -euo pipefail
printf '<%s>\\n' "$@" >> "\${COMMAND_CAPTURE_PATH}"
if [[ "\${CREATE_BLOB_REPORT:-false}" == true ]]; then
  mkdir -p "\${PLAYWRIGHT_BLOB_OUTPUT_DIR}"
  touch "\${PLAYWRIGHT_BLOB_OUTPUT_DIR}/report-1.zip"
fi
`,
      });
      const startupScript = readWorkflowRunScript('bootstrap_smoke_test', 'Run bootstrap smoke test');
      const startup = spawnSync('bash', ['-c', startupScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          E2E_SOURCE_SCRIPT: e2eSourceScript,
          PLAYWRIGHT_CONFIG: 'apps/webapp/playwright.config.ts',
          STARTUP_TEST: 'apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts',
          WEBAPP_URL: 'https://example.invalid/',
          TEAM_MANAGEMENT_URL_OVERRIDE: '',
          COMMAND_CAPTURE_PATH: commandCapturePath,
        },
      });
      expect(startup.status).toBe(0);
      expect(readFileSync(commandCapturePath, 'utf8')).toContain(
        '<apps/webapp/test/e2e_tests/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts>',
      );

      const shardScript = readWorkflowRunScript('test', 'Run E2E test shard');
      const shard = spawnSync('bash', ['-c', shardScript], {
        cwd: workflowRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          E2E_SOURCE_SCRIPT: e2eSourceScript,
          PLAYWRIGHT_CONFIG: 'apps/webapp/playwright.config.ts',
          TEAM_MANAGEMENT_URL_OVERRIDE: '',
          WEBAPP_URL: 'https://example.invalid/',
          TEST_SERVICE_URL: 'http://testservice:8080',
          GREP: '@regression|@crit-flow-web',
          SHARD_NUMBER: '2',
          SHARD_COUNT: '7',
          BLOB_REPORT_DIRECTORY: blobReportDirectory,
          PLAYWRIGHT_BLOB_OUTPUT_DIR: blobReportDirectory,
          COMMAND_CAPTURE_PATH: commandCapturePath,
          CREATE_BLOB_REPORT: 'true',
        },
      });
      expect(shard.status).toBe(0);
      expect(readFileSync(commandCapturePath, 'utf8')).toContain('<--shard=2/7>');
      expect(readFileSync(commandCapturePath, 'utf8')).toContain('<@regression|@crit-flow-web>');
      expect(readFileSync(path.join(blobReportDirectory, 'report-1.zip'), 'utf8')).toBe('');
    } finally {
      rmSync(sourceRoot, {recursive: true, force: true});
    }
  });
});
