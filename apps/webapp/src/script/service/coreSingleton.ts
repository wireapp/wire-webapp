/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isUndefined} from '@sindresorhus/is';
import {singleton} from 'tsyringe';

import {APIClient} from './apiClientSingleton';
import {createStorageEngine, DatabaseTypes} from './storeEngineProvider';
import {SystemCrypto, wrapSystemCrypto} from './utils/systemCryptoWrapper';

import {isCoreCryptoEnabled} from '../browser/coreCryptoSupport';
import {supportsMLS} from '../browser/supportsMls';
import {Config} from '../config';
import {Account} from '../core/account';
import type {CRUDEngine} from '../core/storage/engine/crudEngine';

declare global {
  interface Window {
    systemCrypto?: SystemCrypto;
  }
}

@singleton()
export class Core extends Account {
  public key?: Uint8Array;

  constructor(apiClient: APIClient, fireAndForgetInvoker: FireAndForgetInvoker) {
    const {
      FEATURE: {USE_CORE_CRYPTO, ENABLE_ENCRYPTION_AT_REST},
    } = Config.getConfig();

    const enableCoreCrypto = isCoreCryptoEnabled({
      supportsMls: supportsMLS(),
      useCoreCryptoOverride: USE_CORE_CRYPTO,
    });
    super(apiClient, {
      clock: apiClient.clock,
      fireAndForgetInvoker,
      createStore: async (storeName, key) => {
        this.key = key;
        return createStorageEngine(storeName, DatabaseTypes.PERMANENT, {
          key: ENABLE_ENCRYPTION_AT_REST ? key : undefined,
          // Ask the browser to treat the local database as persistent so that it is not evicted under storage pressure.
          requestPersistentStorage: true,
        });
      },

      /*
       * When in an electron context, the window.systemCrypto will be populated by the renderer process.
       * We then give those crypto primitives to the key generator that will use them to encrypt secrets.
       * When in a browser context, then this systemCrypto will be undefined and the key generator will then use it's internal encryption system
       */
      systemCrypto: !isUndefined(window.systemCrypto) ? wrapSystemCrypto(window.systemCrypto) : undefined,
      coreCryptoConfig: {
        enabled: enableCoreCrypto,
        // `initWasmModule` fetches this URL directly, so it must point at the wasm file copied into `min/`.
        wasmFilePath: `/min/core-crypto-ffi_bg.wasm`,
      },
      nbPrekeys: 100,
    });
  }
  get storage(): CRUDEngine | undefined {
    return this['storeEngine'];
  }
}
