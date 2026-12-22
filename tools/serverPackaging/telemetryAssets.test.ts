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
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {describe, expect, it} from 'vitest';

const workspaceDirectory = path.resolve(import.meta.dirname, '../..');
const nativeCompilerPath = path.join(workspaceDirectory, 'node_modules/@typescript/native-compiler/bin/tsc');
const upstreamSdkPath = path.join(workspaceDirectory, 'node_modules/countly-sdk-web/lib/countly.min.js');
const telemetryModuleUrl = pathToFileURL(
  path.join(workspaceDirectory, 'tools/serverPackaging/telemetryAssets.ts'),
).href;

describe('standalone telemetry SDK', () => {
  it('loads the original SDK into window without initializing it', () => {
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
      import assert from 'node:assert/strict';
      import {readFileSync} from 'node:fs';
      import {JSDOM} from 'jsdom';
      const browser = new JSDOM('', {url: 'https://webapp.example.test', runScripts: 'outside-only'});
      try {
        browser.window.eval(readFileSync(${JSON.stringify(upstreamSdkPath)}, 'utf8'));
        assert.equal(typeof browser.window.Countly.init, 'function');
        assert.equal(typeof browser.window.Countly.q.push, 'function');
        assert.equal(browser.window.Countly.app_key, undefined);
      } finally {
        browser.window.close();
      }
    `,
      ],
      {cwd: workspaceDirectory, timeout: 30_000},
    );
  });

  it('copies the original SDK to the deployed URL and overwrites stale assets on repeated copies', () => {
    const serverOutputDirectory = mkdtempSync(path.join(tmpdir(), 'telemetry-server-assets-'));
    try {
      const expectedEmbed = readFileSync(upstreamSdkPath);
      const deployedEmbedPath = path.join(serverOutputDirectory, 'libs/wire/telemetry/embed.js');

      for (const buildNumber of [1, 2]) {
        execFileSync(
          process.execPath,
          [
            '--input-type=module',
            '--eval',
            `import {copyTelemetryAsset} from ${JSON.stringify(telemetryModuleUrl)}; copyTelemetryAsset(${JSON.stringify(serverOutputDirectory)});`,
          ],
          {cwd: tmpdir(), timeout: 30_000},
        );

        const actualEmbed = readFileSync(deployedEmbedPath);
        expect({buildNumber, matchesUpstream: actualEmbed.equals(expectedEmbed)}).toEqual({
          buildNumber,
          matchesUpstream: true,
        });
        writeFileSync(deployedEmbedPath, 'stale asset');
      }
    } finally {
      rmSync(serverOutputDirectory, {recursive: true, force: true});
    }
  });

  it('copies server assets from the script location when invoked outside the repository', () => {
    const serverOutputDirectory = mkdtempSync(path.join(tmpdir(), 'server-native-esm-assets-'));
    const assetCopyScriptPath = path.join(workspaceDirectory, 'apps/server/bin/copyServerAssets.ts');

    try {
      execFileSync(process.execPath, [assetCopyScriptPath, '--bundle'], {
        cwd: tmpdir(),
        env: {...process.env, WIRE_WEBAPP_SERVER_OUTPUT_PATH: serverOutputDirectory},
        timeout: 30_000,
      });

      const actualCopiedResources = ['.ebextensions', 'robots', 'templates', 'certificate'].map(resourceName => {
        return existsSync(path.join(serverOutputDirectory, resourceName));
      });
      const actualHasGeoIpDatabase = existsSync(path.join(serverOutputDirectory, 'dbs/GeoLite2-Country.mmdb'));
      const actualHasTelemetryEmbed = existsSync(path.join(serverOutputDirectory, 'libs/wire/telemetry/embed.js'));

      expect(actualCopiedResources.every(Boolean)).toBe(true);
      expect(actualHasGeoIpDatabase).toBe(true);
      expect(actualHasTelemetryEmbed).toBe(true);
    } finally {
      rmSync(serverOutputDirectory, {recursive: true, force: true});
    }
  });

  it('preserves event and consent types for source consumers', () => {
    const consumerDirectory = mkdtempSync(path.join(tmpdir(), 'telemetry-type-consumer-'));
    const telemetrySourcePath = path.join(workspaceDirectory, 'apps/webapp/src/script/telemetry/telemetry.ts');
    const countlySourcePath = path.join(workspaceDirectory, 'apps/webapp/src/script/telemetry/countly.ts');
    try {
      writeFileSync(
        path.join(consumerDirectory, 'consumer.ts'),
        `
        import {initialize, trackEvent, type TelemetryEvent} from ${JSON.stringify(telemetrySourcePath)};
        import type {CountlyConsentFeatures as TelemetryConsentFeatures} from ${JSON.stringify(countlySourcePath)};
        const event: TelemetryEvent<number> = {name: 'example', segmentation: {duration: 1}};
        const consent: TelemetryConsentFeatures = 'sessions';
        initialize({appVersion: 'test', provider: {apiKey: 'test', serverUrl: 'https://example.test'}});
        trackEvent(event);
        // @ts-expect-error Source types must retain the consent union.
        const invalidConsent: TelemetryConsentFeatures = 'invalid-feature';
        // @ts-expect-error Source types must retain required event names.
        trackEvent({segmentation: {consent}});
        // @ts-expect-error Source types must retain generic segmentation values.
        const invalidEvent: TelemetryEvent<number> = {name: 'example', segmentation: {duration: 'one'}};
      `,
      );
      writeFileSync(
        path.join(consumerDirectory, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            module: 'NodeNext',
            target: 'es2024',
            lib: ['es2024', 'dom'],
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            types: [],
            allowImportingTsExtensions: true,
          },
          include: ['consumer.ts'],
        }),
      );
      execFileSync(process.execPath, [nativeCompilerPath, '--project', consumerDirectory], {
        cwd: workspaceDirectory,
        timeout: 30_000,
      });
    } finally {
      rmSync(consumerDirectory, {recursive: true, force: true});
    }
  });
});
