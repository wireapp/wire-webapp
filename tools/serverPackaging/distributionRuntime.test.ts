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

import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, dirname, join, resolve} from 'node:path';
import {describe, expect, it} from 'vitest';

const bundledBuildRecipes = 'package-server-public: build-server-bundle build-webapp-public';
const historicalBuildRecipes =
  'build-server-bundle:\n    rspack build\npackage-server-public: build-server build-webapp-public';
const commonRuntimePaths = ['apps/server/Dockerfile', 'run.sh', '.env.defaults', 'apps/server/dist/index.js'];
const bundleRuntimePaths = ['apps/server/dist/index.js.map', 'apps/server/dist/dbs/GeoLite2-Country.mmdb'];
const historicalManifestPaths = ['package.json', 'apps/server/package.json'];
const historicalProductionOnlyPaths = ['package-lock.json', '.npmrc'];
const historicalDockerContextPaths = [
  'libraries/config/package.json',
  'libraries/config/lib/index.js',
  'bin/yarn',
  '.yarn/releases/yarn-4.cjs',
  '.yarn/patches/fix.patch',
  '.yarn/patches/second.patch',
  'yarn.lock',
  '.yarnrc.yml',
];
const historicalNpmDockerfile = `FROM node:24-alpine
COPY package.json package-lock.json .npmrc ./
COPY apps/server/package.json ./apps/server/package.json
COPY libraries/config/package.json ./libraries/config/package.json
RUN npm clean-install --omit=dev --workspace=@wireapp/server --include-workspace-root=false --ignore-scripts
COPY libraries/config/lib ./libraries/config/lib
`;
const yarnDockerfileCopyInstructions = `FROM node:24-alpine
COPY package.json yarn.lock .yarnrc.yml .npmrc* ./
COPY bin/yarn ./bin/yarn
COPY .yarn ./.yarn
RUN chmod +x ./bin/yarn && ./bin/yarn workspaces focus @wireapp/server --production
COPY libraries/config/lib ./libraries/config/lib
`;

type DistributionFixtureOptions = {
  readonly validatorPath: string;
  readonly sourceBuildRecipes: string | undefined;
  readonly missingPaths?: readonly string[];
  readonly emptyPath?: string;
  readonly dockerfileContents?: string;
  readonly tamperedPath?: string;
  readonly extraYarnPath?: string;
  readonly sourceIsUnavailable?: boolean;
  readonly sourceRecipesAreUnreadable?: boolean;
};

function validateDistributionFixture(options: DistributionFixtureOptions): ReturnType<typeof spawnSync> {
  const fixtureDirectory = mkdtempSync(join(tmpdir(), 'distribution-runtime-'));

  try {
    const contextDirectory = join(fixtureDirectory, 'context');
    // Include legacy manifests even in bundled fixtures: they must not permit a downgrade.
    for (const runtimePath of [
      ...commonRuntimePaths,
      ...bundleRuntimePaths,
      ...historicalManifestPaths,
      ...historicalProductionOnlyPaths,
      ...historicalDockerContextPaths,
    ]) {
      if (options.missingPaths?.includes(runtimePath) !== true) {
        const destinationPath = join(contextDirectory, runtimePath);
        mkdirSync(dirname(destinationPath), {recursive: true});
        const fixtureContents = runtimePath === options.emptyPath ? '' : 'runtime fixture';
        const actualContents = runtimePath === options.tamperedPath ? 'tampered fixture' : fixtureContents;
        writeFileSync(destinationPath, actualContents, {
          mode: runtimePath === 'bin/yarn' ? 0o755 : 0o644,
        });
      }
    }
    if (options.extraYarnPath !== undefined) {
      const extraYarnFilePath = join(contextDirectory, options.extraYarnPath);
      mkdirSync(dirname(extraYarnFilePath), {recursive: true});
      writeFileSync(extraYarnFilePath, 'untracked fixture');
    }
    const dockerfileContents =
      options.dockerfileContents ??
      (options.validatorPath === 'tools/maintenanceRelease/validateMaintenanceDistribution.sh' &&
      options.sourceBuildRecipes !== bundledBuildRecipes
        ? historicalNpmDockerfile
        : 'FROM scratch');
    if (options.missingPaths?.includes('apps/server/Dockerfile') !== true) {
      writeFileSync(join(contextDirectory, 'apps/server/Dockerfile'), dockerfileContents);
    }
    const executableDirectory = join(fixtureDirectory, 'executables');
    mkdirSync(executableDirectory);
    // Stub only the Git boundary; runtime path checks execute against real files.
    writeFileSync(
      join(executableDirectory, 'git'),
      `#!/usr/bin/env bash
set -eu
if [[ "\${FIXTURE_SOURCE_IS_UNAVAILABLE}" == true ]]; then exit 1; fi
	case "$*" in
  'cat-file -e immutable-source^{commit}') exit 0 ;;
  'cat-file -e immutable-source:justfile') [[ "\${FIXTURE_HAS_JUSTFILE}" == true ]] ;;
	  'show immutable-source:justfile')
    if [[ "\${FIXTURE_SOURCE_RECIPES_ARE_UNREADABLE}" == true ]]; then
      echo 'Cannot read immutable source build recipes' >&2
      exit 1
    fi
	    printf '%s' "\${FIXTURE_BUILD_RECIPES}" ;;
	  'show immutable-source:apps/server/Dockerfile') printf '%s' "\${FIXTURE_DOCKERFILE}" ;;
	  'ls-tree -r --name-only immutable-source -- .yarn/releases') printf '%s\\n' '.yarn/releases/yarn-4.cjs' ;;
	  'ls-tree -r --name-only immutable-source -- .yarn/patches') printf '%s\\n' '.yarn/patches/fix.patch' '.yarn/patches/second.patch' ;;
	  'show immutable-source:.yarn/releases/yarn-4.cjs') printf '%s' 'runtime fixture' ;;
	  'show immutable-source:.yarn/patches/fix.patch') printf '%s' 'runtime fixture' ;;
	  'show immutable-source:.yarn/patches/second.patch') printf '%s' 'runtime fixture' ;;
  *) echo "Unexpected Git request: $*" >&2; exit 1 ;;
esac
`,
      {mode: 0o755},
    );

    const validatorContents = readFileSync(options.validatorPath, 'utf8');
    const runtimeValidationOffset = validatorContents.indexOf(
      'bash "${script_directory}/../serverPackaging/validateDistributionRuntime.sh"',
    );
    if (runtimeValidationOffset < 0) {
      throw new Error(`Distribution validator does not validate its runtime: ${options.validatorPath}`);
    }
    const runtimeValidationEnd = validatorContents.indexOf('\n\n', runtimeValidationOffset);
    const runtimeValidationCommand = validatorContents.slice(runtimeValidationOffset, runtimeValidationEnd);

    return spawnSync('bash', ['-c', runtimeValidationCommand], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${executableDirectory}${delimiter}${process.env.PATH ?? ''}`,
        script_directory: dirname(resolve(options.validatorPath)),
        DISTRIBUTION_CONTEXT_PATH: contextDirectory,
        production_tag_commit_sha: 'immutable-source',
        maintenance_tag_commit_sha: 'immutable-source',
        FIXTURE_HAS_JUSTFILE: String(options.sourceBuildRecipes !== undefined),
        FIXTURE_BUILD_RECIPES: options.sourceBuildRecipes ?? '',
        FIXTURE_DOCKERFILE: dockerfileContents,
        FIXTURE_SOURCE_IS_UNAVAILABLE: String(options.sourceIsUnavailable === true),
        FIXTURE_SOURCE_RECIPES_ARE_UNREADABLE: String(options.sourceRecipesAreUnreadable === true),
      },
    });
  } finally {
    rmSync(fixtureDirectory, {recursive: true, force: true});
  }
}

describe.each([
  'tools/productionDistribution/validateProductionDistribution.sh',
  'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
])('distribution runtime validation through %s', validatorPath => {
  it('accepts a complete bundled runtime without npm manifests, lockfiles, or configuration', () => {
    const verification = validateDistributionFixture({
      validatorPath,
      sourceBuildRecipes: bundledBuildRecipes,
      missingPaths: [...historicalManifestPaths, ...historicalProductionOnlyPaths],
    });
    expect(verification.status).toBe(0);
  });

  it.each([...commonRuntimePaths, ...bundleRuntimePaths])('rejects a bundled runtime missing %s', missingPath => {
    const verification = validateDistributionFixture({
      validatorPath,
      sourceBuildRecipes: bundledBuildRecipes,
      missingPaths: [missingPath],
    });
    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain(missingPath);
    expect(verification.stderr).toContain('source immutable-source');
  });

  it.each(bundleRuntimePaths)('rejects an empty bundled runtime file: %s', emptyPath => {
    const verification = validateDistributionFixture({
      validatorPath,
      sourceBuildRecipes: bundledBuildRecipes,
      emptyPath,
    });
    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain(emptyPath);
  });

  it.each([historicalBuildRecipes, undefined])(
    'accepts historical compiled runtimes without bundled assets: %s',
    sourceBuildRecipes => {
      const verification = validateDistributionFixture({
        validatorPath,
        sourceBuildRecipes,
        missingPaths: bundleRuntimePaths,
      });
      expect(verification.status).toBe(0);
    },
  );

  it.each(['apps/server/dist/index.js', ...historicalManifestPaths])(
    'rejects an incomplete historical runtime: %s',
    missingPath => {
      const verification = validateDistributionFixture({
        validatorPath,
        sourceBuildRecipes: historicalBuildRecipes,
        missingPaths: [missingPath],
      });
      expect(verification.status).toBe(1);
      expect(verification.stderr).toContain(missingPath);
    },
  );

  it.each(historicalProductionOnlyPaths)(
    'preserves the deployment-specific historical requirement for %s',
    missingPath => {
      const verification = validateDistributionFixture({
        validatorPath,
        sourceBuildRecipes: historicalBuildRecipes,
        missingPaths: [missingPath],
      });
      expect(verification.status).toBe(1);
      expect(verification.stderr).toContain(missingPath);
    },
  );

  it('fails closed when the source build recipes cannot be read', () => {
    const verification = validateDistributionFixture({
      validatorPath,
      sourceBuildRecipes: bundledBuildRecipes,
      sourceRecipesAreUnreadable: true,
    });
    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain('Cannot read immutable source build recipes');
  });

  it('preserves historical acceptance of an empty npm configuration file', () => {
    const verification = validateDistributionFixture({
      validatorPath,
      sourceBuildRecipes: historicalBuildRecipes,
      emptyPath: '.npmrc',
    });
    expect(verification.status).toBe(0);
  });

  it('validates every source-owned COPY input from the immutable historical Dockerfile', () => {
    const verification = validateDistributionFixture({
      validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
      sourceBuildRecipes: historicalBuildRecipes,
      dockerfileContents: yarnDockerfileCopyInstructions,
    });

    expect(verification.status).toBe(0);
  });

  it.each(['yarn.lock', 'libraries/config/package.json', 'libraries/config/lib/index.js'])(
    'rejects an empty historical Yarn Docker input: %s',
    emptyPath => {
      const verification = validateDistributionFixture({
        validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
        sourceBuildRecipes: historicalBuildRecipes,
        dockerfileContents: yarnDockerfileCopyInstructions,
        emptyPath,
      });

      expect(verification.status).toBe(1);
      expect(verification.stderr).toContain(`is empty: ${emptyPath}`);
    },
  );

  it.each(['package-lock.json', 'libraries/config/package.json', 'libraries/config/lib/index.js'])(
    'rejects an empty historical npm Docker input: %s',
    emptyPath => {
      const verification = validateDistributionFixture({
        validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
        sourceBuildRecipes: historicalBuildRecipes,
        emptyPath,
      });

      expect(verification.status).toBe(1);
      expect(verification.stderr).toContain(`is empty: ${emptyPath}`);
    },
  );

  it('rejects a missing tracked Yarn patch even when another tracked patch remains', () => {
    const verification = validateDistributionFixture({
      validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
      sourceBuildRecipes: historicalBuildRecipes,
      dockerfileContents: yarnDockerfileCopyInstructions,
      missingPaths: ['.yarn/patches/second.patch'],
    });

    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain('.yarn/patches/second.patch');
  });

  it('rejects Yarn release and patch contents that differ from the immutable source', () => {
    const verification = validateDistributionFixture({
      validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
      sourceBuildRecipes: historicalBuildRecipes,
      dockerfileContents: yarnDockerfileCopyInstructions,
      tamperedPath: '.yarn/patches/second.patch',
    });

    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain('does not match immutable source file .yarn/patches/second.patch');
  });

  it('rejects untracked files included under source-owned Yarn directories', () => {
    const verification = validateDistributionFixture({
      validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
      sourceBuildRecipes: historicalBuildRecipes,
      dockerfileContents: yarnDockerfileCopyInstructions,
      extraYarnPath: '.yarn/patches/untracked.patch',
    });

    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain('do not match the tracked files in immutable source');
  });

  it.each([
    ['bin/yarn', 'bin/yarn'],
    ['yarn.lock', 'yarn.lock'],
    ['.yarnrc.yml', '.yarnrc.yml'],
    ['.npmrc', '.npmrc'],
    ['.yarn/releases/yarn-4.cjs', '.yarn/releases'],
    ['.yarn/patches/fix.patch', '.yarn/patches'],
    ['libraries/config/package.json', 'libraries/config/package.json'],
    ['libraries/config/lib/index.js', 'libraries/config/lib/index.js'],
  ])('rejects historical Yarn context missing %s', (missingPath, expectedDiagnosticPath) => {
    const verification = validateDistributionFixture({
      validatorPath: 'tools/maintenanceRelease/validateMaintenanceDistribution.sh',
      sourceBuildRecipes: historicalBuildRecipes,
      dockerfileContents: yarnDockerfileCopyInstructions,
      missingPaths: [missingPath],
    });

    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain(expectedDiagnosticPath);
  });

  it('fails closed when the validated source revision cannot be inspected', () => {
    const verification = validateDistributionFixture({
      validatorPath,
      sourceBuildRecipes: bundledBuildRecipes,
      sourceIsUnavailable: true,
    });
    expect(verification.status).toBe(1);
    expect(verification.stderr).toContain('Cannot inspect distribution source commit: immutable-source');
  });
});
