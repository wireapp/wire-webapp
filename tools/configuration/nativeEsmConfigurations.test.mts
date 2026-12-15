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
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {describe, expect, it} from 'vitest';

const workspaceDirectory = path.resolve(import.meta.dirname, '../..');

function resolveModuleUrl(relativePath: string): string {
  return pathToFileURL(path.join(workspaceDirectory, relativePath)).href;
}

describe('native ESM configuration loading', () => {
  it('loads project configurations and formatter from an unrelated working directory', () => {
    const applicationDirectory = path.join(workspaceDirectory, 'apps/webapp');
    const forcedConfigurationUrl = 'https://example.test/configuration.git#v1';
    const nodeScript = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import {cosmiconfig} from 'cosmiconfig';
      import {loadConfig} from 'postcss-loader/dist/utils.js';

      process.chdir(${JSON.stringify(tmpdir())});

      const prettierConfigurationModule = await import(${JSON.stringify(resolveModuleUrl('prettier.config.mjs'))});
      const postcssConfigurationModule = await import(${JSON.stringify(resolveModuleUrl('apps/webapp/postcss.config.mjs'))});
      const babelConfigurationModule = await import(${JSON.stringify(resolveModuleUrl('apps/webapp/babel.config.mjs'))});
      const formatterModule = await import(
        ${JSON.stringify(resolveModuleUrl('apps/webapp/bin/translationsExtractFormatter.mjs'))}
      );
      const copyConfig = await cosmiconfig('copyconfig').search(${JSON.stringify(applicationDirectory)});
      const postcssLoaderContext = {
        resourcePath: path.join(${JSON.stringify(applicationDirectory)}, 'src/example.css'),
        fs,
        addBuildDependency() {},
        addDependency() {},
      };
      const loadedPostcssConfiguration = await loadConfig(postcssLoaderContext, undefined, {});

      const prettierConfiguration = prettierConfigurationModule.default;
      const postcssConfiguration = postcssConfigurationModule.default;
      const babelConfiguration = babelConfigurationModule.default;
      const {format} = formatterModule;

      assert.equal(prettierConfiguration.singleQuote, true);
      assert.equal(postcssConfiguration.parser, 'postcss-scss');
      assert.equal(loadedPostcssConfiguration.config.parser, 'postcss-scss');
      assert.equal(loadedPostcssConfiguration.filepath, ${JSON.stringify(path.join(applicationDirectory, 'postcss.config.mjs'))});
      assert.equal(babelConfiguration.presets[0][0], '@babel/preset-typescript');
      assert.equal(babelConfiguration.presets[1][0], '@babel/preset-env');
      assert.equal(babelConfiguration.presets[1][1].modules, false);
      assert.equal(copyConfig.filepath, ${JSON.stringify(path.join(applicationDirectory, '.copyconfigrc.mjs'))});
      assert.equal(copyConfig.config.repositoryUrl, ${JSON.stringify(forcedConfigurationUrl)});
      assert.equal(copyConfig.config.files['wire-webapp/.env.defaults'], ${JSON.stringify(path.join(workspaceDirectory, '.env.defaults'))});

      const formattedMessages = format({
        'native-esm-static-message': {defaultMessage: 'Static message'},
        'native-esm-dynamic-message': {},
      });
      assert.equal(formattedMessages['native-esm-static-message'], 'Static message');
      assert.equal(formattedMessages['native-esm-dynamic-message'], undefined);
    `;

    expect(() => {
      execFileSync(process.execPath, ['--input-type=module', '--eval', nodeScript], {
        cwd: workspaceDirectory,
        env: {...process.env, FORCED_CONFIG_URL: forcedConfigurationUrl},
        stdio: 'pipe',
        timeout: 30_000,
      });
    }).not.toThrow();
  });
});
