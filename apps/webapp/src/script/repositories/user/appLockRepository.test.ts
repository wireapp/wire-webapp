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

/** @vitest-environment jsdom */

import '../../../../test/vitest/webappLegacyTestSetup';

import {beforeEach, describe, expect, it, vi} from 'vitest';

import {usePrimaryModalState, removeCurrentModal} from '../../components/modals/primaryModal/primaryModalState';
import {User} from '../entity/user/user';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../util/test/translateForTest';
import {createUuid} from '../../util/uuid';

import {AppLockCrypto, AppLockRepository} from './appLockRepository';
import {AppLockState} from './appLockState';
import {UserState} from './userState';
import {TeamEntity} from '../team/teamEntity';
import {TeamState} from '../team/teamState';
import {FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';

const mockCryptoPwhashStr = vi.fn();
const mockCryptoPwhashStrVerify = vi.fn();

const createAppLockRepository = (translate: Translate, appLockState = new AppLockState()): AppLockRepository => {
  const userState = new UserState();
  const appLockCrypto: AppLockCrypto = {
    cryptoPwhashMemLimitInteractive: 1,
    cryptoPwhashOpsLimitInteractive: 1,
    ready: Promise.resolve(),
    cryptoPwhashStr: (code: string, opsLimit: number, memLimit: number) => {
      return mockCryptoPwhashStr(code, opsLimit, memLimit);
    },
    cryptoPwhashStrVerify: (hashedCode: string, code: string) => {
      return mockCryptoPwhashStrVerify(hashedCode, code);
    },
  };

  userState.self(new User(createUuid(), '', translateForTest));

  return new AppLockRepository(translate, userState, appLockState, appLockCrypto);
};

describe('AppLockRepository', () => {
  beforeEach(() => {
    mockCryptoPwhashStr.mockReset();
    mockCryptoPwhashStrVerify.mockReset();
    globalThis.localStorage.clear();
    removeCurrentModal();
  });

  it('stores the pwhash output directly when libsodium returns a string', async () => {
    const repository = createAppLockRepository(translateForTest);
    const storedHash = '$argon2id$mocked';
    mockCryptoPwhashStr.mockReturnValue(storedHash);

    await repository.setCode('ValidPassword123!');

    expect(repository.getStoredPassphrase()).toBe(storedHash);
  });

  it('throws when libsodium returns a non-string hash', async () => {
    const repository = createAppLockRepository(translateForTest);
    const hashedBytes = new Uint8Array([1, 2, 3]);
    mockCryptoPwhashStr.mockReturnValue(hashedBytes);

    await expect(repository.setCode('ValidPassword123!')).rejects.toThrow('Unexpected crypto_pwhash_str output type');
    expect(repository.getStoredPassphrase()).toBeNull();
  });

  it('uses the injected translate function for the disable confirmation modal copy', async () => {
    const translate = vi.fn((translationKey: string) => {
      return `translated:${translationKey}`;
    });
    const repository = createAppLockRepository(translate);
    mockCryptoPwhashStr.mockReturnValue('$argon2id$mocked');

    await repository.setCode('ValidPassword123!');
    repository.setEnabled(false);

    const {currentModalContent} = usePrimaryModalState.getState();
    const secondaryActionButtons = Array.isArray(currentModalContent.secondaryAction)
      ? currentModalContent.secondaryAction
      : [currentModalContent.secondaryAction];
    const [cancelActionButton] = secondaryActionButtons;

    expect(currentModalContent.primaryAction?.text).toBe('translated:AppLockDisableTurnOff');
    expect(cancelActionButton?.text).toBe('translated:AppLockDisableCancel');
    expect(currentModalContent.titleText).toBe('translated:ApplockDisableHeadline');
    expect(currentModalContent.message).toBe('translated:AppLockDisableInfo');
  });

  it('keeps the stored passphrase when team features disappear and removes it on explicit disable', async () => {
    const teamState = new TeamState();
    teamState.team(new TeamEntity('team-id'));
    teamState.teamFeatures({
      appLock: {
        status: FEATURE_STATUS.ENABLED,
        config: {enforceAppLock: true, inactivityTimeoutSecs: 60},
      },
    });
    const repository = createAppLockRepository(translateForTest, new AppLockState(teamState));
    mockCryptoPwhashStr.mockReturnValue('$argon2id$mocked');
    await repository.setCode('ValidPassword123!');

    teamState.teamFeatures(undefined);
    expect(repository.getStoredPassphrase()).toBe('$argon2id$mocked');

    teamState.teamFeatures({});
    expect(repository.getStoredPassphrase()).toBe('$argon2id$mocked');

    teamState.teamFeatures({
      appLock: {
        status: FEATURE_STATUS.DISABLED,
        config: {enforceAppLock: false, inactivityTimeoutSecs: 60},
      },
    });
    expect(repository.getStoredPassphrase()).toBeNull();
  });

  it('removes the stored passphrase when the user disables app lock', async () => {
    const repository = createAppLockRepository(translateForTest);
    mockCryptoPwhashStr.mockReturnValue('$argon2id$mocked');
    await repository.setCode('ValidPassword123!');

    repository.disableFeature();

    expect(repository.getStoredPassphrase()).toBeNull();
  });
});
