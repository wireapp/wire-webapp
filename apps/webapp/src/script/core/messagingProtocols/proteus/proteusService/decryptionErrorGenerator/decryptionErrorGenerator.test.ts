/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

import {generateDecryptionError, ProteusErrors} from './decryptionErrorGenerator';

import {CoreCryptoError, ProteusError} from '@wireapp/core-crypto';

import {DecryptionError} from '../../../../errors/decryptionError';
import {describe, expect, it} from 'vitest';

const basePayload = {userId: {id: 'user1', domain: 'domain'}, clientId: 'client1'};

const createStructuredProteusError = (errorCode: number): CoreCryptoError => {
  return CoreCryptoError.Proteus.new({exception: ProteusError.Other.new({errorCode})});
};

describe('generateDecryptionError', () => {
  it('does not load the legacy Proteus runtime with the mapper', () => {
    const mapperPath = resolve(
      process.cwd(),
      'apps/webapp/src/script/core/messagingProtocols/proteus/proteusService/decryptionErrorGenerator/decryptionErrorGenerator.ts',
    );
    const mapperUrl = pathToFileURL(mapperPath).href;
    const childScript = `
      import {readFileSync} from 'node:fs';
      import {registerHooks} from 'node:module';
      import {fileURLToPath} from 'node:url';
      import {transformSync} from '@swc/core';

      const mapperUrl = ${JSON.stringify(mapperUrl)};
      const mapperPath = fileURLToPath(mapperUrl);
      const mapperSource = readFileSync(mapperPath, 'utf8');
      const proteusEntryUrl = new URL(import.meta.resolve('@wireapp/proteus'));
      const proteusPackageName = '/@wireapp/proteus/';
      const packageNameIndex = proteusEntryUrl.pathname.lastIndexOf(proteusPackageName);
      if (packageNameIndex < 0) {
        throw new Error('Could not locate the resolved Proteus package root');
      }
      const proteusPackageRootUrl = new URL(
        proteusEntryUrl.pathname.slice(0, packageNameIndex + proteusPackageName.length),
        proteusEntryUrl,
      ).href;
      const protectedImportErrorMessage = 'Legacy Proteus runtime import was blocked';

      registerHooks({
        resolve(specifier, context, nextResolve) {
          const resolved = specifier === '../../../../errors/decryptionError' && context.parentURL === mapperUrl
            ? nextResolve(specifier + '.ts', context)
            : nextResolve(specifier, context);
          if (resolved.url.startsWith(proteusPackageRootUrl)) {
            throw new Error(protectedImportErrorMessage);
          }
          return resolved;
        },
        load(url, context, nextLoad) {
          if (url !== mapperUrl) {
            return nextLoad(url, context);
          }
          const transformedModule = transformSync(mapperSource, {
            filename: mapperPath,
            jsc: {parser: {syntax: 'typescript'}, target: 'es2022'},
            module: {type: 'es6'},
          });
          return {format: 'module', source: transformedModule.code, shortCircuit: true};
        },
      });

      await import(mapperUrl);

      let blockedPositiveControlError;
      try {
        await import('@wireapp/proteus');
      } catch (error) {
        blockedPositiveControlError = error;
      }
      if (!(blockedPositiveControlError instanceof Error) || blockedPositiveControlError.message !== protectedImportErrorMessage) {
        throw new Error('The Proteus runtime import guard did not reject its positive control');
      }

      console.log('PROTEUS_RUNTIME_IMPORT_GUARD_VERIFIED');
    `;

    const childProcess = spawnSync(process.execPath, ['--input-type=module', '--eval', childScript], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 5_000,
    });

    if (childProcess.status !== 0) {
      const processErrorMessage = childProcess.error?.message ?? 'no spawn error';
      throw new Error(
        `Proteus module-loading guard subprocess exited with ${String(childProcess.status)} (${processErrorMessage}).\n${childProcess.stderr}\n${childProcess.stdout}`,
      );
    }
    expect(childProcess.stdout).toContain('PROTEUS_RUNTIME_IMPORT_GUARD_VERIFIED');
  });

  it.each([ProteusErrors.TooDistantFuture, ProteusErrors.PreKeyMessageUnMatchedSignature])(
    'preserves structured CoreCrypto Proteus error code %s',
    errorCode => {
      const coreCryptoError = createStructuredProteusError(errorCode);

      const error = generateDecryptionError(basePayload, coreCryptoError);

      expect(error).toBeInstanceOf(DecryptionError);
      expect(error.code).toBe(errorCode);
    },
  );

  it.each([
    [ProteusError.SessionNotFound.new(), ProteusErrors.SessionNotFound],
    [ProteusError.RemoteIdentityChanged.new(), ProteusErrors.RemoteIdentityChanged],
    [ProteusError.DuplicateMessage.new(), ProteusErrors.DuplicateMessage],
  ])('maps a nested V11 Proteus error variant', (proteusError, expectedCode) => {
    const coreCryptoError = CoreCryptoError.Proteus.new({exception: proteusError});

    expect(generateDecryptionError(basePayload, coreCryptoError).code).toBe(expectedCode);
  });

  it.each([ProteusErrors.InvalidMessage, 0])('handles legacy Proteus errors from Cryptobox', code => {
    const legacyError = Object.assign(new Error('decryption error'), {code});
    const error = generateDecryptionError(basePayload, legacyError);
    expect(error).toBeInstanceOf(DecryptionError);
    expect(error.message).toBe(`Decryption error from user1 (client1) (name: Error) (message: ${legacyError.message})`);
    expect(error.code).toBe(legacyError.code);
  });

  it('does not accept unrelated objects which happen to carry a code', () => {
    const error = generateDecryptionError(basePayload, {code: ProteusErrors.InvalidMessage});

    expect(error.code).toBe(ProteusErrors.Unknown);
  });
});
