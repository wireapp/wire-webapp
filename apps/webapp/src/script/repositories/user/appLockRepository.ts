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

import {isNonEmptyString} from '@sindresorhus/is';
import sodium, {ready} from 'libsodium-wrappers-sumo';
import {container, singleton} from 'tsyringe';

import {AppLockState} from './appLockState';
import {UserState} from './userState';

import {PrimaryModal} from '../../components/modals/primaryModal';
import type {Translate} from '../../util/localizerUtil/translationTypes';

const APP_LOCK_STORAGE = 'app_lock';
const APP_LOCK_ENABLED_STORAGE = 'app_lock_enabled';

export interface AppLockCrypto {
  readonly cryptoPwhashMemLimitInteractive: number;
  readonly cryptoPwhashOpsLimitInteractive: number;
  readonly ready: Promise<void>;
  cryptoPwhashStr(code: string, opsLimit: number, memLimit: number): Uint8Array | string;
  cryptoPwhashStrVerify(hashedCode: string, code: string): boolean;
}

const defaultAppLockCrypto: AppLockCrypto = {
  get cryptoPwhashMemLimitInteractive(): number {
    return sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE;
  },
  get cryptoPwhashOpsLimitInteractive(): number {
    return sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE;
  },
  ready,
  cryptoPwhashStr: (code: string, opsLimit: number, memLimit: number): Uint8Array | string => {
    return sodium.crypto_pwhash_str(code, opsLimit, memLimit);
  },
  cryptoPwhashStrVerify: (hashedCode: string, code: string): boolean => {
    return sodium.crypto_pwhash_str_verify(hashedCode, code);
  },
};

// libsodium-wrappers-sumo currently returns a string here despite the published typings.
// Upstream report: https://github.com/jedisct1/libsodium.js/issues/364
const getStoredHash = (hashed: Uint8Array | string): string => {
  if (typeof hashed !== 'string') {
    throw new TypeError('Unexpected crypto_pwhash_str output type');
  }

  return hashed;
};

@singleton()
export class AppLockRepository {
  getPassphraseStorageKey: () => string;
  getEnabledStorageKey: () => string;
  constructor(
    private readonly translate: Translate,
    private readonly userState = container.resolve(UserState),
    private readonly appLockState = container.resolve(AppLockState),
    private readonly appLockCrypto: AppLockCrypto = defaultAppLockCrypto,
  ) {
    this.getPassphraseStorageKey = (): string => {
      return `${APP_LOCK_STORAGE}_${this.userState.self().id}`;
    };
    this.getEnabledStorageKey = (): string => {
      return `${APP_LOCK_ENABLED_STORAGE}_${this.userState.self().id}`;
    };
    const hasPassphrase = isNonEmptyString(this.getStoredPassphrase());
    this.appLockState.hasPassphrase(hasPassphrase);
    this.appLockState.isActivatedInPreferences(this.getStoredEnabled() === 'true');
    if (hasPassphrase) {
      this.startPassphraseObserver();
    }

    this.appLockState.isAppLockDisabledOnTeam.subscribe(this.handleDisabledOnTeam);
    this.handleDisabledOnTeam(this.appLockState.isAppLockDisabledOnTeam());
  }

  getStoredPassphrase = (): string | null => {
    return window.localStorage.getItem(this.getPassphraseStorageKey());
  };

  getStoredEnabled = (): string | null => {
    return window.localStorage.getItem(this.getEnabledStorageKey());
  };

  handlePassphraseStorageEvent = ({key, oldValue}: StorageEvent): void => {
    const storageKey = this.getPassphraseStorageKey();
    if (key === storageKey && oldValue !== null) {
      window.localStorage.setItem(storageKey, oldValue);
    }
  };

  private readonly handleDisabledOnTeam = (isDisabled: boolean): void => {
    if (isDisabled) {
      this.removeCode();
    }
  };

  private readonly startPassphraseObserver = (): void => {
    window.addEventListener('storage', this.handlePassphraseStorageEvent);
  };

  private readonly stopPassphraseObserver = (): void => {
    window.removeEventListener('storage', this.handlePassphraseStorageEvent);
  };

  disableFeature = (): void => {
    this.appLockState.isActivatedInPreferences(false);
    window.localStorage.removeItem(this.getEnabledStorageKey());
    if (!this.appLockState.isAppLockEnforced()) {
      this.removeCode();
    }
  };

  setEnabled = (enabled: boolean): void => {
    if (enabled) {
      window.localStorage.setItem(this.getEnabledStorageKey(), 'true');
      this.appLockState.isActivatedInPreferences(true);
    } else if (this.appLockState.hasPassphrase()) {
      // If the user has set a passphrase we want to ask confirmation before disabling the feature
      PrimaryModal.show(
        PrimaryModal.type.CONFIRM,
        {
          primaryAction: {
            action: this.disableFeature,
            text: this.translate('AppLockDisableTurnOff'),
          },
          secondaryAction: {
            text: this.translate('AppLockDisableCancel'),
          },
          text: {
            title: this.translate('ApplockDisableHeadline'),
            message: this.translate('AppLockDisableInfo'),
          },
        },
        undefined,
        this.translate,
      );
    } else {
      this.disableFeature();
    }
  };

  setCode = async (code: string): Promise<void> => {
    this.stopPassphraseObserver();
    await this.appLockCrypto.ready;
    const hashed = this.appLockCrypto.cryptoPwhashStr(
      code,
      this.appLockCrypto.cryptoPwhashOpsLimitInteractive,
      this.appLockCrypto.cryptoPwhashMemLimitInteractive,
    );
    window.localStorage.setItem(this.getPassphraseStorageKey(), getStoredHash(hashed));
    this.startPassphraseObserver();
    this.appLockState.hasPassphrase(true);
  };

  removeCode = (): void => {
    this.stopPassphraseObserver();
    window.localStorage.removeItem(this.getPassphraseStorageKey());
    this.appLockState.hasPassphrase(false);
  };

  checkCode = async (code: string): Promise<boolean> => {
    const hashedCode = this.getStoredPassphrase();
    if (!isNonEmptyString(hashedCode)) {
      return false;
    }

    await this.appLockCrypto.ready;
    return this.appLockCrypto.cryptoPwhashStrVerify(hashedCode, code);
  };
}
