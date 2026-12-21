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

import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {describe, expect, it} from 'vitest';

describe('Wire release track CLI', () => {
  it(
    'checks Wire version outputs against the actual track, tag history and concurrent reservations',
    {timeout: 20_000},
    () => {
      const directory = mkdtempSync(join(tmpdir(), 'webapp-track-'));

      function git(...command: string[]): string {
        return execFileSync('git', ['-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false', ...command], {
          cwd: directory,
          encoding: 'utf8',
        }).trim();
      }

      try {
        git('init', '-q', '--initial-branch=release/1.2');
        git('config', 'user.name', 'Release Test');
        git('config', 'user.email', 'release@example.invalid');
        git('remote', 'add', 'origin', directory);
        git('commit', '-q', '--allow-empty', '-m', 'source');
        const base = git('rev-parse', 'HEAD');
        git('tag', '-a', 'v1.2.1', '-m', 'Release v1.2.1');
        git('tag', '-a', 'v1.6.0', '-m', 'Release v1.6.0');
        git('branch', 'release/1.7.0');
        git('commit', '-q', '--allow-empty', '-m', 'backport');
        const candidate = git('rev-parse', 'HEAD');
        git('update-ref', 'refs/remotes/origin/release/1.2', candidate);

        function validate(version: string): number | null {
          const result = spawnSync(
            process.execPath,
            [
              resolve('tools/releaseCli/maintenanceTrackCli.mts'),
              'validate',
              'release/1.2',
              version,
              version.includes('-rc.') ? 'prerelease' : 'ga',
              candidate,
            ],
            {cwd: directory, encoding: 'utf8'},
          );

          if (result.status === 0) {
            expect(JSON.parse(result.stdout)).toMatchObject({
              applicationVersion: version,
              sourceCommitSha: base,
              sourceProductionTag: 'v1.2.1',
              releaseTrack: 'release/1.2',
            });
          }

          return result.status;
        }

        expect(validate('1.2.2-rc.1')).toBe(0);
        expect(validate('1.2.2')).toBe(0);
        git(
          'tag',
          '-a',
          'v1.2.2-rc.1',
          '-m',
          [
            'Release: v1.2.2-rc.1',
            'Release kind: maintenance',
            'Release track: release/1.2',
            'Application version: 1.2.2-rc.1',
            'Maintenance line key: v1.2.1-track',
            'Source Production tag: v1.2.1',
            `Maintenance commit: ${candidate}`,
            'Maintenance validation: passed',
            'Source workflow run ID: 123',
            'Distribution artifact: maintenance-distribution-v1.2.2-rc.1-1',
            `Distribution archive SHA-256: ${'a'.repeat(64)}`,
            `EBS artifact SHA-256: ${'b'.repeat(64)}`,
            'Workflow run URL: https://github.com/wireapp/wire-webapp/actions/runs/123',
            'Dispatch reason: Backport',
          ].join('\n'),
        );
        expect(validate('1.2.2-rc.2')).toBe(1);
        expect(validate('1.2.2')).toBe(0);
        git('update-ref', 'refs/remotes/origin/release/1.2', base);
        expect(validate('1.2.2')).toBe(1);
        git('update-ref', 'refs/remotes/origin/release/1.2', candidate);
        git('branch', 'release/1.2.2');
        expect(validate('1.2.2')).toBe(1);
      } finally {
        rmSync(directory, {recursive: true, force: true});
      }
    },
  );
});
