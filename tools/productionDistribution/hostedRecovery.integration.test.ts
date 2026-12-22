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
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {isNonEmptyArray, isNonEmptyString, isPlainObject} from '@sindresorhus/is';
import {load} from 'js-yaml';
import {describe, expect, it} from 'vitest';

function readVerificationStep(workflow: string): string {
  const definition = load(readFileSync(`.github/workflows/${workflow}.yml`, 'utf8'));
  nodeAssert(isPlainObject(definition));
  nodeAssert(isPlainObject(definition.jobs));
  for (const job of Object.values(definition.jobs)) {
    if (isPlainObject(job) && isNonEmptyArray(job.steps)) {
      for (const step of job.steps) {
        if (isPlainObject(step) && isNonEmptyString(step.run) && step.run.includes('validate-hosted-production-tag')) {
          return step.run;
        }
      }
    }
  }

  throw new Error(`Missing Production validation in ${workflow}`);
}

describe('hosted recovery against annotated release tracks', () => {
  it.each([
    'rollback-production',
    'redeploy-production-from-tag',
    'repair-production-distribution',
    'synchronize-webapp-version',
  ])('checks the immutable tag before %s', workflow => {
    const directory = mkdtempSync(join(tmpdir(), 'webapp-recovery-'));
    const output = join(directory, 'output');
    function git(...command: string[]): string {
      return execFileSync('git', ['-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false', ...command], {
        cwd: directory,
        encoding: 'utf8',
      }).trim();
    }

    try {
      git('init', '-q');
      git('config', 'user.name', 'Release Test');
      git('config', 'user.email', 'test@example.invalid');
      git('remote', 'add', 'origin', directory);
      git('commit', '-q', '--allow-empty', '-m', 'source');
      git('tag', '-a', 'v1.2.1', '-m', 'Release v1.2.1');
      git('tag', '-a', 'v1.0.0', '-m', 'Bootstrap WebApp SemVer v1.0.0 from 2026-10-06.1-production');
      git('tag', '-a', 'v1.7.0', '-m', 'Release: v1.7.0\nRelease kind: production');
      git('commit', '-q', '--allow-empty', '-m', 'backport');
      const commit = git('rev-parse', 'HEAD');
      const script = readVerificationStep(workflow).replaceAll(
        './tools/releaseCli/releaseMetadataCli.mts',
        '"${RELEASE_METADATA_CLI}"',
      );

      const hostedTags = ['v1.0.0', 'v1.2.1', 'v1.7.0'];
      const unsupportedTags = ['2026-03-09-production.0', '2026-10-06.1-production'];
      for (const tag of unsupportedTags) {
        git('tag', '-a', tag, '-m', `Release ${tag}`);
      }

      for (const tag of ['v1.2.2-rc.1', 'v1.2.2', ...unsupportedTags, ...hostedTags]) {
        if (tag.startsWith('v1.2.2')) {
          const annotation = [
            `Release: ${tag}`,
            'Release kind: maintenance',
            'Release track: release/1.2',
            `Application version: ${tag.slice(1)}`,
            'Maintenance line key: v1.2.1-track',
            'Source Production tag: v1.2.1',
            `Maintenance commit: ${commit}`,
            'Maintenance validation: passed',
            'Source workflow run ID: 123',
            `Distribution artifact: maintenance-distribution-${tag}-1`,
            `Distribution archive SHA-256: ${'a'.repeat(64)}`,
            `EBS artifact SHA-256: ${'b'.repeat(64)}`,
            'Workflow run URL: https://github.com/wireapp/wire-webapp/actions/runs/123',
            'Dispatch reason: Backport',
          ].join('\n');
          git('tag', '-a', tag, '-m', annotation);
        }

        const result = spawnSync('bash', ['-c', script], {
          cwd: directory,
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            RELEASE_METADATA_CLI: resolve('tools/releaseCli/releaseMetadataCli.mts'),
            GITHUB_OUTPUT: output,
            GITHUB_TOKEN: 'fixture',
            PRODUCTION_TAG: tag,
            PRODUCTION_TAG_NAME: tag,
            TAG: tag,
            CONFIRM_REPAIR: 'true',
            REASON: 'Exercise recovery',
          },
        });
        expect(result.status, result.stderr).toBe(hostedTags.includes(tag) ? 0 : 1);
      }
      const outputs = readFileSync(output, 'utf8');
      expect(outputs).not.toContain('v1.2.2');
      expect(outputs).not.toContain(commit);
      expect(outputs).toMatch(/v1\.2\.1|[a-f0-9]{40}/u);
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });
});
