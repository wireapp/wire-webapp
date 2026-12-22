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

import {execFileSync} from 'node:child_process';
import {chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {describe, expect, it} from 'vitest';

type WireBuildsUpdateOptions = {
  readonly targetBranchName: string;
  readonly workingDirectory?: string;
  readonly allowCustomBranches?: boolean;
};

const expectedReleaseChartVersion = '1.2.2-rc.1';
const expectedReleaseImageTag = 'v1.2.2-rc.1-v0.34.9-0-1234567';
const expectedReleaseCommitSha = '1234567890abcdef1234567890abcdef12345678';

function attemptWireBuildsUpdate(options: WireBuildsUpdateOptions): string {
  const updateScriptPath = path.join(process.cwd(), 'tools/wireBuilds/updateWireBuilds.sh');
  const workingDirectory = options.workingDirectory ?? process.cwd();

  return execFileSync('bash', [updateScriptPath], {
    encoding: 'utf8',
    cwd: workingDirectory,
    env: {
      ...process.env,
      DOCKER_IMAGE_TAG: expectedReleaseImageTag,
      GITHUB_OUTPUT: path.join(workingDirectory, 'github-output'),
      HELM_CHART_VERSION: expectedReleaseChartVersion,
      RELEASE_COMMIT_SHA: expectedReleaseCommitSha,
      WIRE_BUILDS_ALLOW_CUSTOM_BRANCHES: String(options.allowCustomBranches ?? true),
      WIRE_BUILDS_TARGET_BRANCH: options.targetBranchName,
    },
  });
}

function writeExecutableFixture(options: {readonly filePath: string; readonly contents: string}): void {
  writeFileSync(options.filePath, options.contents);
  chmodSync(options.filePath, 0o755);
}

function createFakeWireBuildsCommands(workingDirectory: string): void {
  const binaryDirectoryPath = path.join(workingDirectory, 'bin');
  mkdirSync(binaryDirectoryPath, {recursive: true});

  writeExecutableFixture({
    filePath: path.join(binaryDirectoryPath, 'set-chart-fields'),
    contents: `#!/usr/bin/env node
const fs = require('node:fs');
const [componentName, ...fieldAssignments] = process.argv.slice(2);
const buildMetadata = JSON.parse(fs.readFileSync(0, 'utf8'));
buildMetadata.helmCharts ??= {};
buildMetadata.helmCharts[componentName] ??= {};
for (const fieldAssignment of fieldAssignments) {
  const equalsIndex = fieldAssignment.indexOf('=');
  const fieldPath = fieldAssignment.slice(0, equalsIndex).split('.');
  const fieldValue = fieldAssignment.slice(equalsIndex + 1);
  let destination = buildMetadata.helmCharts[componentName];
  for (const fieldName of fieldPath.slice(0, -1)) {
    destination[fieldName] ??= {};
    destination = destination[fieldName];
  }
  destination[fieldPath.at(-1)] = fieldValue;
}
process.stdout.write(JSON.stringify(buildMetadata, null, 2));
`,
  });

  writeExecutableFixture({
    filePath: path.join(binaryDirectoryPath, 'bump-prerelease'),
    contents: `#!/usr/bin/env node
const fs = require('node:fs');
const buildMetadata = JSON.parse(fs.readFileSync(0, 'utf8'));
const versionMatch = /^(\\d+\\.\\d+\\.\\d+)-(\\d+)$/.exec(buildMetadata.version);
if (versionMatch === null) {
  throw new Error('Fake bump-prerelease expects a numeric SemVer prerelease');
}
buildMetadata.version = versionMatch[1] + '-' + (Number(versionMatch[2]) + 1);
process.stdout.write(JSON.stringify(buildMetadata, null, 2));
`,
  });
}

describe('maintenance wire-builds publication boundary', () => {
  it.each(['main', 'dev', 'bad..branch'])(
    'rejects protected or invalid wire-builds/%s before modifying the branch',
    targetBranchName => {
      expect(() => {
        attemptWireBuildsUpdate({targetBranchName});
      }).toThrow();
    },
  );

  it('rejects an incompatible top-level version before changing build.json', () => {
    const workingDirectory = mkdtempSync(path.join(tmpdir(), 'wire-builds-maintenance-'));
    const buildJsonPath = path.join(workingDirectory, 'build.json');
    const initialBuildJson = JSON.stringify(
      {
        version: '2026.09.0',
        helmCharts: {
          webapp: {
            repo: 'https://s3-eu-west-1.amazonaws.com/public.wire.com/charts-webapp',
            version: '0.8.0-pre.3713',
          },
        },
        unrelatedMetadata: {owner: 'integration'},
      },
      null,
      2,
    );
    writeFileSync(buildJsonPath, `${initialBuildJson}\n`);

    try {
      expect(() => {
        attemptWireBuildsUpdate({targetBranchName: 'customers/gov-2027', workingDirectory});
      }).toThrow('must be a SemVer version');

      const actualBuildJson = readFileSync(buildJsonPath, 'utf8');
      const expectedBuildJson = `${initialBuildJson}\n`;
      expect(actualBuildJson).toBe(expectedBuildJson);
    } finally {
      rmSync(workingDirectory, {recursive: true, force: true});
    }
  });

  it('reuses an exact legacy S3 distribution without changing build.json or adding a commit', () => {
    const workingDirectory = mkdtempSync(path.join(tmpdir(), 'wire-builds-maintenance-'));
    const buildJsonPath = path.join(workingDirectory, 'build.json');
    const releaseCommitSha = '1234567890abcdef1234567890abcdef12345678';
    const initialBuildJson = JSON.stringify(
      {
        version: '1.0.0-174',
        helmCharts: {
          webapp: {
            repo: 'https://s3-eu-west-1.amazonaws.com/public.wire.com/charts-webapp',
            version: expectedReleaseChartVersion,
            meta: {
              appVersion: expectedReleaseImageTag,
              commitURL: `https://github.com/wireapp/wire-webapp/commit/${releaseCommitSha}`,
              commit: releaseCommitSha,
            },
          },
          backend: {repo: 'https://charts.example.invalid/backend', version: '3.2.1'},
        },
        unrelatedMetadata: {owner: 'integration'},
      },
      null,
      2,
    );
    writeFileSync(buildJsonPath, `${initialBuildJson}\n`);

    try {
      execFileSync('git', ['init', '--quiet', '-b', 'customers/gov-2027'], {cwd: workingDirectory});
      execFileSync('git', ['config', 'user.email', 'test@example.invalid'], {cwd: workingDirectory});
      execFileSync('git', ['config', 'user.name', 'Maintenance test'], {cwd: workingDirectory});
      execFileSync('git', ['add', 'build.json'], {cwd: workingDirectory});
      execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Create distribution metadata'], {
        cwd: workingDirectory,
      });
      const initialCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: workingDirectory,
        encoding: 'utf8',
      }).trim();

      const actualUpdateOutput = attemptWireBuildsUpdate({targetBranchName: 'customers/gov-2027', workingDirectory});
      const actualBuildJson = readFileSync(buildJsonPath, 'utf8');
      const actualCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: workingDirectory,
        encoding: 'utf8',
      }).trim();

      expect(actualUpdateOutput).toContain('already contains the exact WebApp distribution fields');
      expect(actualBuildJson).toBe(`${initialBuildJson}\n`);
      expect(actualCommit).toBe(initialCommit);
    } finally {
      rmSync(workingDirectory, {recursive: true, force: true});
    }
  });

  it('updates wire-builds with the aligned chart version and keeps its build version independent', () => {
    const workingDirectory = mkdtempSync(path.join(tmpdir(), 'wire-builds-aligned-release-'));
    const remoteRepositoryPath = path.join(workingDirectory, 'wire-builds.git');
    const checkoutDirectoryPath = path.join(workingDirectory, 'checkout');
    const buildJsonPath = path.join(checkoutDirectoryPath, 'build.json');
    const initialBuildJson = {
      version: '1.2.1-174',
      helmCharts: {
        webapp: {
          repo: 'https://s3-eu-west-1.amazonaws.com/public.wire.com/charts-webapp',
          version: '1.2.1',
          meta: {
            appVersion: 'v1.2.1-v0.34.9-0-7654321',
            commitURL: `https://github.com/wireapp/wire-webapp/commit/${'7'.repeat(40)}`,
            commit: '7'.repeat(40),
          },
        },
        backend: {repo: 'https://charts.example.invalid/backend', version: '3.2.1'},
      },
      unrelatedMetadata: {owner: 'integration'},
    };

    try {
      mkdirSync(checkoutDirectoryPath, {recursive: true});
      createFakeWireBuildsCommands(checkoutDirectoryPath);
      writeFileSync(buildJsonPath, `${JSON.stringify(initialBuildJson, null, 2)}\n`);
      execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', remoteRepositoryPath]);
      execFileSync('git', ['init', '--quiet', '-b', 'main'], {cwd: checkoutDirectoryPath});
      execFileSync('git', ['config', 'user.email', 'test@example.invalid'], {cwd: checkoutDirectoryPath});
      execFileSync('git', ['config', 'user.name', 'Wire builds test'], {cwd: checkoutDirectoryPath});
      execFileSync('git', ['config', 'commit.gpgsign', 'false'], {cwd: checkoutDirectoryPath});
      execFileSync('git', ['add', 'build.json'], {cwd: checkoutDirectoryPath});
      execFileSync('git', ['commit', '--quiet', '-m', 'Create initial wire-builds metadata'], {
        cwd: checkoutDirectoryPath,
      });
      execFileSync('git', ['remote', 'add', 'origin', remoteRepositoryPath], {cwd: checkoutDirectoryPath});
      execFileSync('git', ['push', '--quiet', '--set-upstream', 'origin', 'main'], {cwd: checkoutDirectoryPath});

      attemptWireBuildsUpdate({
        targetBranchName: 'main',
        workingDirectory: checkoutDirectoryPath,
        allowCustomBranches: false,
      });

      const updatedBuildJson = JSON.parse(readFileSync(buildJsonPath, 'utf8')) as typeof initialBuildJson;
      expect(updatedBuildJson.version).toBe('1.2.1-175');
      expect(updatedBuildJson.version).not.toBe(expectedReleaseChartVersion);
      expect(updatedBuildJson.helmCharts.webapp.version).toBe(expectedReleaseChartVersion);
      expect(updatedBuildJson.helmCharts.webapp.meta.appVersion).toBe(expectedReleaseImageTag);
      expect(updatedBuildJson.helmCharts.backend).toEqual(initialBuildJson.helmCharts.backend);
      expect(updatedBuildJson.unrelatedMetadata).toEqual(initialBuildJson.unrelatedMetadata);
    } finally {
      rmSync(workingDirectory, {recursive: true, force: true});
    }
  });
});
