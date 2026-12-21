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

import assert from 'node:assert';
import {execFileSync, spawnSync} from 'node:child_process';
import type {SpawnSyncOptions} from 'node:child_process';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

import {isString} from '@sindresorhus/is';

import {
  createUniqueImageTag,
  readConfigurationVersion,
  resolveDockerContextPath,
  runDockerPublication,
  runProcess,
  selectWebAppConfigurationEntry,
  selectReleaseCommit,
} from './pushDocker.mts';
import {isDefined} from 'ts-extras';
import {describe, expect, it} from 'vitest';

type DockerPublicationShellExecutionOptions = {
  readonly existingImmutableImage: boolean;
  readonly productionTag?: string;
  readonly maintenanceAliasState?: 'missing' | 'matching' | 'different' | 'registry-error';
};

type DockerPublicationShellExecution = {
  readonly exitStatus: number | null;
  readonly standardOutput: string;
  readonly standardError: string;
  readonly dockerCalls: string;
  readonly githubOutput: string;
  readonly imageTagOutput: string;
};

function runDockerPublicationShell(options: DockerPublicationShellExecutionOptions): DockerPublicationShellExecution {
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'wire-webapp-docker-publication-'));
  const fakeDockerDirectory = path.join(temporaryDirectory, 'fake-bin');
  const dockerContextDirectory = path.join(temporaryDirectory, 'docker-context');
  const serverDirectory = path.join(dockerContextDirectory, 'apps/server');
  const selectedReleaseDirectory = path.join(temporaryDirectory, 'selected-release');
  const selectedReleaseManifestPath = path.join(selectedReleaseDirectory, 'apps/webapp/app-config/package.json');
  const dockerCallLogPath = path.join(temporaryDirectory, 'docker-calls.txt');
  const dockerBuildMarkerPath = path.join(temporaryDirectory, 'docker-build-complete');
  const maintenanceAliasPushedMarkerPath = path.join(temporaryDirectory, 'maintenance-alias-pushed');
  const githubOutputPath = path.join(temporaryDirectory, 'github-output.txt');
  const imageTagOutputPath = path.join(temporaryDirectory, 'image-tag.txt');
  const fakeDockerPath = path.join(fakeDockerDirectory, 'docker');

  try {
    mkdirSync(fakeDockerDirectory, {recursive: true});
    mkdirSync(serverDirectory, {recursive: true});
    mkdirSync(path.dirname(selectedReleaseManifestPath), {recursive: true});
    writeFileSync(path.join(serverDirectory, 'Dockerfile'), 'FROM scratch\n');
    writeFileSync(
      selectedReleaseManifestPath,
      JSON.stringify({
        dependencies: {
          'wire-web-config-default-master': 'https://github.com/wireapp/wire-web-config-wire#v0.12.4-0',
        },
      }),
    );
    writeFileSync(
      fakeDockerPath,
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'printf "%s\\n" "$*" >> "${DOCKER_CALL_LOG}"',
        'if [[ "$1" == "manifest" && "${MAINTENANCE_RELEASE:-}" == true ]]; then',
        '  inspected_reference="${3}"',
        '  if [[ "${inspected_reference}" == *":${PRODUCTION_TAG}" ]]; then',
        '    case "${MAINTENANCE_ALIAS_STATE}" in',
        '      missing)',
        '        if [[ -f "${MAINTENANCE_ALIAS_PUSHED_MARKER}" ]]; then',
        '          printf \'{"schemaVersion":2,"config":{"digest":"sha256:matching"},"layers":[]}\\n\'',
        '          exit 0',
        '        fi',
        "        echo 'manifest unknown' >&2",
        '        exit 1',
        '        ;;',
        '      matching) digest="matching" ;;',
        '      different) digest="different" ;;',
        "      registry-error) echo 'unauthorized: authentication required' >&2; exit 1 ;;",
        "      *) echo 'unknown alias state' >&2; exit 1 ;;",
        '    esac',
        '    printf \'{"schemaVersion":2,"config":{"digest":"sha256:%s"},"layers":[]}\\n\' "${digest}"',
        '    exit 0',
        '  fi',
        '  if [[ "${DOCKER_IMAGE_EXISTS}" == "true" || -f "${DOCKER_BUILD_MARKER}" ]]; then',
        '    printf \'{"schemaVersion":2,"config":{"digest":"sha256:matching"},"layers":[]}\\n\'',
        '    exit 0',
        '  fi',
        "  echo 'manifest unknown' >&2",
        '  exit 1',
        'fi',
        'if [[ "$1" == "manifest" ]]; then',
        '  if [[ "${DOCKER_IMAGE_EXISTS}" == "true" || -f "${DOCKER_BUILD_MARKER}" ]]; then exit 0; fi',
        '  exit 1',
        'fi',
        'if [[ "$1" == "push" && "${MAINTENANCE_RELEASE:-}" == true && "$2" == *":${PRODUCTION_TAG}" ]]; then',
        '  touch "${MAINTENANCE_ALIAS_PUSHED_MARKER}"',
        '  exit 0',
        'fi',
        'if [[ "$1" == "build" ]]; then',
        '  touch "${DOCKER_BUILD_MARKER}"',
        'fi',
      ].join('\n'),
    );
    chmodSync(fakeDockerPath, 0o755);

    const publishScriptPath = path.join(process.cwd(), 'tools/dockerPublication/publishProductionDocker.sh');
    const processResult = spawnSync('bash', [publishScriptPath], {
      cwd: temporaryDirectory,
      encoding: 'utf8',
      env: {
        ...process.env,
        DOCKER_CALL_LOG: dockerCallLogPath,
        DOCKER_BUILD_MARKER: dockerBuildMarkerPath,
        DOCKER_IMAGE_EXISTS: options.existingImmutableImage ? 'true' : 'false',
        DOCKER_PASSWORD: 'test-password',
        DOCKER_REPOSITORY: 'quay.io/wire/webapp',
        DOCKER_USERNAME: 'test-user',
        GITHUB_OUTPUT: githubOutputPath,
        PRODUCTION_IMAGE_TAG_OUTPUT_PATH: imageTagOutputPath,
        MAINTENANCE_ALIAS_PUSHED_MARKER: maintenanceAliasPushedMarkerPath,
        MAINTENANCE_RELEASE: String(isDefined(options.maintenanceAliasState)),
        MAINTENANCE_ALIAS_STATE: options.maintenanceAliasState ?? 'missing',
        PRODUCTION_TAG: options.productionTag ?? '2026-07-15.1-production',
        RELEASE_COMMIT_SHA: '1234567890abcdef',
        WIRE_WEBAPP_CONFIG_MANIFEST_PATH: selectedReleaseManifestPath,
        WIRE_WEBAPP_DOCKER_CONTEXT_PATH: 'docker-context',
        WIRE_WEBAPP_RELEASE_COMMIT_SHA: '1234567890abcdef',
        PATH: `${fakeDockerDirectory}${path.delimiter}${process.env.PATH}`,
      },
    });

    return {
      exitStatus: processResult.status,
      standardOutput: processResult.stdout,
      standardError: processResult.stderr,
      dockerCalls: existsSync(dockerCallLogPath) ? readFileSync(dockerCallLogPath, 'utf8') : '',
      githubOutput: existsSync(githubOutputPath) ? readFileSync(githubOutputPath, 'utf8') : '',
      imageTagOutput: existsSync(imageTagOutputPath) ? readFileSync(imageTagOutputPath, 'utf8') : '',
    };
  } finally {
    rmSync(temporaryDirectory, {recursive: true, force: true});
  }
}

type ProcessEvent =
  | {
      kind: 'process';
      command: string;
      commandArguments: string[];
      processOptions: SpawnSyncOptions;
    }
  | {
      kind: 'write';
      filePath: string;
      fileContents: string;
    };

describe('pushDocker metadata', () => {
  it('runs the native ESM command entry point outside the repository', () => {
    const dockerPublicationScriptPath = path.join(process.cwd(), 'tools/dockerPublication/pushDocker.mts');
    const configurationEntry = selectWebAppConfigurationEntry('dev', undefined);
    const configurationVersion = readConfigurationVersion({
      configurationEntry,
      configurationManifestPath: path.join(process.cwd(), 'apps/webapp/app-config/package.json'),
    });
    const expectedImageTag = createUniqueImageTag({
      versionTag: 'dev',
      configurationVersion,
      releaseCommitSha: '1234567890abcdef',
    });

    const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'wire-webapp-docker-cli-'));
    try {
      writeFileSync(path.join(temporaryDirectory, '.env'), 'WIRE_WEBAPP_RELEASE_COMMIT_SHA=1234567890abcdef\n');

      const actualImageTag = execFileSync(process.execPath, [dockerPublicationScriptPath, 'dev', '--print-image-tag'], {
        cwd: temporaryDirectory,
        encoding: 'utf8',
        env: {},
        timeout: 30_000,
      }).trim();

      expect(actualImageTag).toBe(expectedImageTag);
    } finally {
      rmSync(temporaryDirectory, {recursive: true, force: true});
    }
  });

  it('does not load dotenv or execute Docker publication when imported as a native ESM module', () => {
    const dockerPublicationScriptPath = path.join(process.cwd(), 'tools/dockerPublication/pushDocker.mts');
    const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'wire-webapp-docker-import-'));
    const importStatement = `
      import assert from 'node:assert/strict';
      await import(${JSON.stringify(pathToFileURL(dockerPublicationScriptPath).href)});
      assert.equal(process.env.WIRE_WEBAPP_RELEASE_COMMIT_SHA, undefined);
    `;

    try {
      writeFileSync(path.join(temporaryDirectory, '.env'), 'WIRE_WEBAPP_RELEASE_COMMIT_SHA=dotenv-should-not-load\n');

      const actualOutput = execFileSync(process.execPath, ['--input-type=module', '--eval', importStatement], {
        cwd: temporaryDirectory,
        encoding: 'utf8',
        env: {},
        timeout: 30_000,
      });

      expect(actualOutput).toBe('');
    } finally {
      rmSync(temporaryDirectory, {recursive: true, force: true});
    }
  });

  it('selects production configuration for a stable SemVer Production tag', () => {
    const actualConfigurationEntry = selectWebAppConfigurationEntry('v1.1.0', 'v1.1.0');

    expect(actualConfigurationEntry).toBe('wire-web-config-default-master');
  });

  it('preserves production configuration selection for legacy Production tags', () => {
    const actualConfigurationEntry = selectWebAppConfigurationEntry('2026-10-06.1-production', undefined);

    expect(actualConfigurationEntry).toBe('wire-web-config-default-master');
  });

  it('selects production configuration for a maintenance tag through its explicit production identity', () => {
    const maintenanceTag = 'v1.1.0-airgap-a-maintenance.1';
    const actualConfigurationEntry = selectWebAppConfigurationEntry(maintenanceTag, maintenanceTag);

    expect(actualConfigurationEntry).toBe('wire-web-config-default-master');
  });

  it('keeps Beta tags on staging configuration', () => {
    const actualConfigurationEntry = selectWebAppConfigurationEntry('v1.1.0-beta.1', undefined);

    expect(actualConfigurationEntry).toBe('wire-web-config-default-staging');
  });

  it('prefers the explicit release environment over the caller SHA and argument', () => {
    const actualReleaseCommitSha = selectReleaseCommit({
      releaseCommitSha: 'release-commit-sha',
      commandLineCommitSha: 'argument-commit-sha',
      githubSha: 'caller-commit-sha',
    });

    expect(actualReleaseCommitSha).toBe('release-commit-sha');
  });

  it('uses the explicit release argument before GITHUB_SHA', () => {
    const actualReleaseCommitSha = selectReleaseCommit({
      commandLineCommitSha: 'argument-commit-sha',
      githubSha: 'caller-commit-sha',
    });

    expect(actualReleaseCommitSha).toBe('argument-commit-sha');
  });

  it('falls back to GITHUB_SHA for legacy callers without an explicit release commit', () => {
    const actualReleaseCommitSha = selectReleaseCommit({githubSha: 'caller-commit-sha'});

    expect(actualReleaseCommitSha).toBe('caller-commit-sha');
  });

  it('generates immutable image metadata from the config version and short release commit', () => {
    const actualImageTag = createUniqueImageTag({
      versionTag: '2026-07-15.1-production',
      configurationVersion: 'v0.34.9-0',
      releaseCommitSha: '1234567890abcdef',
    });

    const expectedImageTag = '2026-07-15.1-production-v0.34.9-0-1234567';

    assert.equal(actualImageTag, expectedImageTag);
  });

  it('generates the expected immutable dev image tag', () => {
    const actualImageTag = createUniqueImageTag({
      versionTag: 'dev',
      configurationVersion: 'v0.34.9-0',
      releaseCommitSha: '1234567890abcdef',
    });

    const expectedImageTag = 'dev-v0.34.9-0-1234567';

    assert.equal(actualImageTag, expectedImageTag);
  });

  it('reads the configuration version from the selected release manifest', () => {
    const selectedReleaseManifestPath = '/workspace/selected-release/apps/webapp/app-config/package.json';
    const selectedReleaseManifestContents = JSON.stringify({
      dependencies: {
        'wire-web-config-default-master': 'https://github.com/wireapp/wire-web-config-wire#v0.12.4-0',
      },
    });

    const actualConfigurationVersion = readConfigurationVersion({
      configurationEntry: 'wire-web-config-default-master',
      configurationManifestPath: selectedReleaseManifestPath,
      readFile(filePath: string, encoding: 'utf8') {
        expect(filePath).toBe(selectedReleaseManifestPath);
        expect(encoding).toBe('utf8');

        return selectedReleaseManifestContents;
      },
    });

    expect(actualConfigurationVersion).toBe('v0.12.4-0');
  });

  it('keeps the existing image tag when the selected release and tooling versions match', () => {
    const configurationManifestPath = path.join(process.cwd(), 'apps/webapp/app-config/package.json');
    const actualConfigurationVersion = readConfigurationVersion({
      configurationEntry: 'wire-web-config-default-master',
      configurationManifestPath,
    });

    const actualImageTag = createUniqueImageTag({
      versionTag: '2026-07-15.1-production',
      configurationVersion: actualConfigurationVersion,
      releaseCommitSha: '1234567890abcdef',
    });

    expect(actualConfigurationVersion).toBe('v0.34.9-0');
    expect(actualImageTag).toBe('2026-07-15.1-production-v0.34.9-0-1234567');
  });

  it('fails clearly when selected release configuration metadata is missing', () => {
    const configurationManifestPath = '/workspace/selected-release/apps/webapp/app-config/package.json';

    expect(() => {
      return readConfigurationVersion({
        configurationEntry: 'wire-web-config-default-master',
        configurationManifestPath,
        readFile() {
          throw new Error('ENOENT');
        },
      });
    }).toThrow(`Failed to read WebApp configuration manifest at ${configurationManifestPath}: ENOENT`);
  });

  it.each([
    ['invalid JSON', '{'],
    ['missing configuration dependency', JSON.stringify({dependencies: {}})],
    [
      'missing Git reference',
      JSON.stringify({dependencies: {'wire-web-config-default-master': 'https://example.com/repo'}}),
    ],
    [
      'empty Git reference',
      JSON.stringify({dependencies: {'wire-web-config-default-master': 'https://example.com/repo#'}}),
    ],
  ])('fails clearly when selected release configuration metadata is malformed: %s', (_, manifestContents) => {
    const configurationManifestPath = '/workspace/selected-release/apps/webapp/app-config/package.json';

    expect(() => {
      return readConfigurationVersion({
        configurationEntry: 'wire-web-config-default-master',
        configurationManifestPath,
        readFile() {
          return manifestContents;
        },
      });
    }).toThrow(configurationManifestPath);
  });

  it('deploys the prebuilt server without npm installation or dependency search paths', () => {
    const dockerfilePath = path.join(process.cwd(), 'apps/server/Dockerfile');
    const dockerfileContents = readFileSync(dockerfilePath, 'utf8');

    assert.match(dockerfileContents, /COPY apps\/server\/dist \/dist/);
    assert.doesNotMatch(dockerfileContents, /npm|yarn|node_modules|NODE_PATH|ENV PATH|package\.json|package-lock/);
    const launcherContents = readFileSync(path.join(process.cwd(), 'run.sh'), 'utf8');
    assert.match(launcherContents, /PORT=\$port node --enable-source-maps \/dist\/index\.js/);
  });

  it('uses the working directory when no custom Docker context is configured', () => {
    const workingDirectory = '/workspace/wire-webapp';

    const actualContextPath = resolveDockerContextPath(undefined, workingDirectory);

    expect(actualContextPath).toBe(workingDirectory);
  });

  it('resolves a relative Docker context inside the working directory', () => {
    const workingDirectory = '/workspace/wire-webapp';

    const actualContextPath = resolveDockerContextPath('distribution-context', workingDirectory);

    expect(actualContextPath).toBe(path.join(workingDirectory, 'distribution-context'));
  });

  it('rejects a Docker context outside the working directory', () => {
    const workingDirectory = '/workspace/wire-webapp';

    assert.throws(() => {
      return resolveDockerContextPath('../outside', workingDirectory);
    }, /Docker context path must remain inside the working directory/);
    assert.throws(() => {
      return resolveDockerContextPath('/tmp/outside', workingDirectory);
    }, /Docker context path must remain inside the working directory/);
  });

  it('rejects a Docker context containing a null byte', () => {
    assert.throws(() => {
      return resolveDockerContextPath('distribution\0context', '/workspace/wire-webapp');
    }, /Docker context path must not contain null bytes/);
  });

  it('invokes Docker with separate arguments and writes the image tag without a shell', () => {
    const events: ProcessEvent[] = [];
    const environment = {
      DOCKER_PASSWORD: 'secret-password',
      DOCKER_USERNAME: 'docker-user',
      WIRE_WEBAPP_RELEASE_COMMIT_SHA: '1234567890abcdef',
      WIRE_WEBAPP_CONFIG_MANIFEST_PATH: '/workspace/selected-release/apps/webapp/app-config/package.json',
    };
    const outputPath = '/tmp/production-image-tag.txt';
    const actualImageTag = runDockerPublication({
      commandLineArguments: ['2026-07-15.1-production', outputPath],
      environment,
      dependencies: {
        readFile(filePath: string, encoding: 'utf8') {
          expect(filePath).toBe(environment.WIRE_WEBAPP_CONFIG_MANIFEST_PATH);
          expect(encoding).toBe('utf8');

          return JSON.stringify({
            dependencies: {
              'wire-web-config-default-master': 'https://github.com/wireapp/wire-web-config-wire#v0.12.4-0',
            },
          });
        },
        runProcess(command: string, commandArguments: string[], processOptions: SpawnSyncOptions) {
          events.push({kind: 'process', command, commandArguments, processOptions});
        },
        writeFile(filePath: string, fileContents: string) {
          events.push({kind: 'write', filePath, fileContents});
        },
      },
    });

    const processEvents = events.filter((event): event is Extract<ProcessEvent, {kind: 'process'}> => {
      return event.kind === 'process';
    });
    const loginEvent = processEvents.find(event => {
      return event.commandArguments[0] === 'login';
    });
    const buildEvent = processEvents.find(event => {
      return event.commandArguments[0] === 'build';
    });
    const runEvent = processEvents.find(event => {
      return event.commandArguments[0] === 'run';
    });
    const tagEvents = processEvents.filter(event => {
      return event.commandArguments[0] === 'tag';
    });
    const pushEvents = processEvents.filter(event => {
      return event.commandArguments[0] === 'push';
    });
    const writeEvent = events.find(event => {
      return event.kind === 'write';
    });

    assert.ok(loginEvent);
    assert.ok(buildEvent);
    assert.ok(runEvent);
    assert.ok(writeEvent);

    expect(loginEvent.commandArguments).toEqual(['login', '--username', 'docker-user', '--password-stdin', 'quay.io']);
    expect(loginEvent.processOptions.input).toBe('secret-password\n');
    expect(buildEvent.commandArguments).toEqual([
      'build',
      process.cwd(),
      '--file',
      path.join(process.cwd(), 'apps/server/Dockerfile'),
      '--tag',
      '1234567',
    ]);
    expect(runEvent.commandArguments.slice(0, 6)).toEqual(['run', '--rm', '--entrypoint', 'sh', '1234567', '-c']);
    expect(
      tagEvents.every(event => {
        return event.commandArguments.length === 3;
      }),
    ).toBe(true);
    expect(
      tagEvents.every(event => {
        return event.commandArguments[1] === '1234567';
      }),
    ).toBe(true);
    expect(
      tagEvents.map(event => {
        return event.commandArguments[2];
      }),
    ).toEqual([
      'quay.io/wire/webapp:2026-07-15.1-production',
      'quay.io/wire/webapp:2026-07-15.1-production-v0.12.4-0-1234567',
    ]);
    expect(
      pushEvents.every(event => {
        return event.commandArguments.length === 2;
      }),
    ).toBe(true);
    expect(
      pushEvents.every(event => {
        return isString(event.commandArguments[1]);
      }),
    ).toBe(true);
    expect(
      events
        .map(event => {
          return event.kind;
        })
        .slice(0, 4),
    ).toEqual(['process', 'process', 'process', 'write']);
    expect(writeEvent).toEqual({kind: 'write', filePath: outputPath, fileContents: actualImageTag});
  });

  it('does not write an image tag when no optional output path is supplied', () => {
    const processCommands: string[][] = [];
    const releaseCommitSha = '1234567890abcdef';
    const versionTag = '2026-07-15.1-production';
    const configurationEntry = selectWebAppConfigurationEntry(versionTag, undefined);
    const configurationVersion = readConfigurationVersion({
      configurationEntry,
      configurationManifestPath: path.join(process.cwd(), 'apps/webapp/app-config/package.json'),
    });
    const expectedImageTag = createUniqueImageTag({versionTag, configurationVersion, releaseCommitSha});

    const actualImageTag = runDockerPublication({
      commandLineArguments: [versionTag],
      environment: {
        DOCKER_PASSWORD: 'secret-password',
        DOCKER_USERNAME: 'docker-user',
        WIRE_WEBAPP_RELEASE_COMMIT_SHA: releaseCommitSha,
      },
      dependencies: {
        runProcess(command: string, commandArguments: string[]) {
          processCommands.push([command, ...commandArguments]);
        },
      },
    });

    expect(actualImageTag).toBe(expectedImageTag);
    expect(processCommands).toHaveLength(8);
  });

  it('can publish only the immutable image tag for maintenance releases', () => {
    const processCommands: string[][] = [];

    runDockerPublication({
      commandLineArguments: ['v1.2.2-rc.1', '/tmp/maintenance-image-tag.txt', '--immutable-only'],
      environment: {
        DOCKER_PASSWORD: 'secret-password',
        DOCKER_USERNAME: 'docker-user',
        PRODUCTION_TAG: 'v1.2.2-rc.1',
        WIRE_WEBAPP_RELEASE_COMMIT_SHA: '1234567890abcdef',
      },
      dependencies: {
        runProcess(command: string, commandArguments: string[]) {
          processCommands.push([command, ...commandArguments]);
        },
      },
    });

    const pushedImageReferences = processCommands
      .filter(command => {
        return command[1] === 'push';
      })
      .map(command => {
        return command[2];
      });

    expect(pushedImageReferences).toEqual(['quay.io/wire/webapp:v1.2.2-rc.1-v0.34.9-0-1234567']);
  });

  it('uses the selected release image tag for both reuse and new image creation', () => {
    const expectedImageTag = '2026-07-15.1-production-v0.12.4-0-1234567';
    const immutableImageReference = `quay.io/wire/webapp:${expectedImageTag}`;

    const reuseExecution = runDockerPublicationShell({existingImmutableImage: true});
    const buildExecution = runDockerPublicationShell({existingImmutableImage: false});

    expect(reuseExecution.exitStatus).toBe(0);
    expect(reuseExecution.dockerCalls).toContain(`manifest inspect ${immutableImageReference}`);
    expect(reuseExecution.dockerCalls).toContain(`pull ${immutableImageReference}`);
    expect(reuseExecution.dockerCalls).toContain(
      `tag ${immutableImageReference} quay.io/wire/webapp:2026-07-15.1-production`,
    );
    expect(reuseExecution.dockerCalls).not.toContain('build ');
    expect(reuseExecution.githubOutput).toContain(`docker_image_tag=${expectedImageTag}`);

    expect(buildExecution.exitStatus).toBe(0);
    expect(buildExecution.standardError).toBe('');
    expect(buildExecution.dockerCalls).toContain(`manifest inspect ${immutableImageReference}`);
    expect(buildExecution.dockerCalls).toContain(`tag 1234567 ${immutableImageReference}`);
    expect(buildExecution.dockerCalls).toContain(`push ${immutableImageReference}`);
    expect(buildExecution.imageTagOutput).toBe(expectedImageTag);
    expect(buildExecution.githubOutput).toContain(`docker_image_tag=${expectedImageTag}`);
  });

  it('reuses an existing maintenance alias only when it matches the immutable image', () => {
    const maintenanceTag = 'v1.2.2';
    const expectedImageTag = `${maintenanceTag}-v0.12.4-0-1234567`;
    const maintenanceExecution = runDockerPublicationShell({
      existingImmutableImage: true,
      productionTag: maintenanceTag,
      maintenanceAliasState: 'matching',
    });

    expect(maintenanceExecution.exitStatus).toBe(0);
    expect(maintenanceExecution.dockerCalls).not.toContain('build ');
    expect(maintenanceExecution.dockerCalls).not.toContain(`push quay.io/wire/webapp:${maintenanceTag}`);
    expect(maintenanceExecution.githubOutput).toContain(`docker_image_tag=${expectedImageTag}`);
    expect(maintenanceExecution.dockerCalls).toContain(`manifest inspect quay.io/wire/webapp:${expectedImageTag}`);
  });

  it('rejects a conflicting maintenance alias without overwriting it', () => {
    const maintenanceTag = 'v1.2.2';
    const maintenanceExecution = runDockerPublicationShell({
      existingImmutableImage: true,
      productionTag: maintenanceTag,
      maintenanceAliasState: 'different',
    });

    expect(maintenanceExecution.exitStatus).not.toBe(0);
    expect(maintenanceExecution.standardError).toContain(`already points to different content`);
    expect(maintenanceExecution.dockerCalls).not.toContain(`push quay.io/wire/webapp:${maintenanceTag}`);
    expect(maintenanceExecution.dockerCalls).not.toContain(`tag quay.io/wire/webapp:${maintenanceTag}`);
  });

  it('publishes the maintenance alias only after creating the immutable image', () => {
    const maintenanceTag = 'v1.2.2-rc.1';
    const expectedImageTag = `${maintenanceTag}-v0.12.4-0-1234567`;
    const maintenanceExecution = runDockerPublicationShell({
      existingImmutableImage: false,
      productionTag: maintenanceTag,
      maintenanceAliasState: 'missing',
    });
    const dockerCalls = maintenanceExecution.dockerCalls.split('\n');
    const immutableImagePushIndex = dockerCalls.indexOf(`push quay.io/wire/webapp:${expectedImageTag}`);
    const aliasTagIndex = dockerCalls.indexOf(
      `tag quay.io/wire/webapp:${expectedImageTag} quay.io/wire/webapp:${maintenanceTag}`,
    );
    const aliasPushIndex = dockerCalls.indexOf(`push quay.io/wire/webapp:${maintenanceTag}`);

    expect(maintenanceExecution.exitStatus).toBe(0);
    expect(immutableImagePushIndex).toBeGreaterThanOrEqual(0);
    expect(aliasTagIndex).toBeGreaterThan(immutableImagePushIndex);
    expect(aliasPushIndex).toBeGreaterThan(aliasTagIndex);
    expect(maintenanceExecution.githubOutput).toContain(`docker_image_tag=${expectedImageTag}`);
  });

  it('fails closed when maintenance alias inspection returns a registry error', () => {
    const maintenanceTag = 'v1.2.2-rc.1';
    const maintenanceExecution = runDockerPublicationShell({
      existingImmutableImage: true,
      productionTag: maintenanceTag,
      maintenanceAliasState: 'registry-error',
    });

    expect(maintenanceExecution.exitStatus).not.toBe(0);
    expect(maintenanceExecution.standardError).toContain('unauthorized: authentication required');
    expect(maintenanceExecution.dockerCalls).not.toContain(`push quay.io/wire/webapp:${maintenanceTag}`);
  });

  it('does not publish an immutable image when its maintenance alias already exists alone', () => {
    const maintenanceTag = 'v1.2.2';
    const maintenanceExecution = runDockerPublicationShell({
      existingImmutableImage: false,
      productionTag: maintenanceTag,
      maintenanceAliasState: 'different',
    });

    expect(maintenanceExecution.exitStatus).not.toBe(0);
    expect(maintenanceExecution.standardError).toContain('exists without its immutable image');
    expect(maintenanceExecution.dockerCalls).not.toContain('build ');
    expect(maintenanceExecution.dockerCalls).not.toContain(`push quay.io/wire/webapp:${maintenanceTag}`);
  });

  it('always disables the shell at the process boundary', () => {
    let actualProcessOptions: SpawnSyncOptions | undefined;

    runProcess(
      'docker',
      ['push', 'quay.io/wire/webapp:production'],
      {stdio: 'inherit'},
      (_command: string, _commandArguments: string[], processOptions: SpawnSyncOptions) => {
        actualProcessOptions = processOptions;
        return {error: undefined, status: 0};
      },
    );

    expect(actualProcessOptions?.shell).toBe(false);
  });

  it('reports process failures with the executable and status', () => {
    assert.throws(() => {
      return runProcess('docker', ['push', 'quay.io/wire/webapp:production'], {}, () => {
        return {error: undefined, status: 7};
      });
    }, /docker exited with status 7/);
  });

  it('reports process startup errors without exposing unrelated input', () => {
    assert.throws(() => {
      return runProcess('docker', ['login', '--username', 'docker-user', '--password-stdin', 'quay.io'], {}, () => {
        return {
          error: new Error('not found'),
          status: null,
        };
      });
    }, /docker failed with status unknown: not found/);
  });
});
