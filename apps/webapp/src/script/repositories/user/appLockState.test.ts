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

import {afterEach, beforeEach, describe, expect, it, type MockInstance, vi} from 'vitest';

import {FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';
import {container} from 'tsyringe';

import {TeamState} from '../team/teamState';
import {TeamEntity} from '../team/teamEntity';
import {Config} from '../../config';
import {AppLockState} from './appLockState';

describe('AppLockState', () => {
  function createConfigWithMdmEnabled(isMdmEnabled: boolean): ReturnType<typeof Config.getConfig> {
    return {
      FEATURE: {
        ENABLE_MDM_CONFIG: isMdmEnabled,
      },
    } as unknown as ReturnType<typeof Config.getConfig>;
  }

  let appLockState: AppLockState;
  let teamState: TeamState;
  let configSpy: MockInstance;
  let desktopConfigSpy: MockInstance;

  beforeEach(() => {
    teamState = container.resolve(TeamState);
    appLockState = new AppLockState(teamState);
    configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue(createConfigWithMdmEnabled(false));
    desktopConfigSpy = vi.spyOn(Config, 'getDesktopConfig').mockReturnValue(undefined);
  });

  afterEach(() => {
    configSpy.mockRestore();
    desktopConfigSpy.mockRestore();
    vi.restoreAllMocks();
  });

  describe('isAppLockEnabled', () => {
    it('keeps an existing team passphrase active while app lock configuration is unknown', () => {
      const localTeamState = new TeamState();
      localTeamState.team(new TeamEntity('team-id'));
      const localAppLockState = new AppLockState(localTeamState);
      localAppLockState.hasPassphrase(true);

      expect(localAppLockState.isAppLockDisabledOnTeam()).toBe(false);
      expect(localAppLockState.isAppLockEnabled()).toBe(true);

      localTeamState.teamFeatures({});

      expect(localAppLockState.isAppLockDisabledOnTeam()).toBe(false);
      expect(localAppLockState.isAppLockEnabled()).toBe(true);

      localTeamState.teamFeatures({
        appLock: {
          status: FEATURE_STATUS.ENABLED,
          config: {enforceAppLock: false, inactivityTimeoutSecs: 60},
        },
      });

      expect(localAppLockState.isAppLockEnabled()).toBe(false);
      expect(localAppLockState.hasPassphrase()).toBe(true);

      localTeamState.isTeamFeatureConfigFallback(true);
      expect(localAppLockState.isAppLockEnabled()).toBe(true);
      localTeamState.isTeamFeatureConfigFallback(false);
      expect(localAppLockState.isAppLockEnabled()).toBe(false);

      localTeamState.teamFeatures({
        appLock: {
          status: FEATURE_STATUS.DISABLED,
          config: {enforceAppLock: false, inactivityTimeoutSecs: 60},
        },
      });

      expect(localAppLockState.isAppLockDisabledOnTeam()).toBe(true);
      expect(localAppLockState.isAppLockEnabled()).toBe(false);
    });

    describe('when MDM config is disabled', () => {
      beforeEach(() => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(false));
      });

      it('should return false when app lock is not enforced and not activated in preferences', () => {
        expect(appLockState.isAppLockEnabled()).toBe(false);
      });

      it('should return true when app lock is activated in preferences', () => {
        appLockState.isActivatedInPreferences(true);

        expect(appLockState.isAppLockEnabled()).toBe(true);
      });
    });

    describe('when MDM config is enabled', () => {
      beforeEach(() => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(true));
      });

      describe('and MDM override is enabled', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue({
            version: '1.0',
            managedConfig: {
              applockOverride: true,
            },
          });
          // Mock teamState for this group
          vi.spyOn(teamState, 'isTeam').mockReturnValue(true);
          vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
            appLock: {
              status: FEATURE_STATUS.ENABLED,
              config: {
                enforceAppLock: false,
                inactivityTimeoutSecs: 10,
              },
            },
          });
        });

        it('should force app lock to be disabled regardless of preferences', () => {
          appLockState.isActivatedInPreferences(true);

          expect(appLockState.isAppLockEnabled()).toBe(false);
        });

        it('should disable app lock even when enforced by team', () => {
          // Override enforceAppLock for this specific test
          vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
            appLock: {
              status: FEATURE_STATUS.ENABLED,
              config: {
                enforceAppLock: true,
                inactivityTimeoutSecs: 10,
              },
            },
          });

          expect(appLockState.isAppLockEnabled()).toBe(false);
        });
      });

      describe('and MDM override is disabled', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue({
            version: '1.0',
            managedConfig: {
              applockOverride: false,
            },
          });
          // Ensure teamState is properly mocked
          vi.spyOn(teamState, 'isTeam').mockReturnValue(false);
          vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
            appLock: {
              status: FEATURE_STATUS.DISABLED,
              config: {enforceAppLock: false, inactivityTimeoutSecs: 10},
            },
          });
        });

        it('should allow app lock to be controlled by preferences', () => {
          appLockState.isActivatedInPreferences(true);

          expect(appLockState.isAppLockEnabled()).toBe(true);
        });

        it('should return false when not activated in preferences', () => {
          appLockState.isActivatedInPreferences(false);

          expect(appLockState.isAppLockEnabled()).toBe(false);
        });
      });

      describe('and managedConfig is missing', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue({
            version: '1.0',
          }); // Ensure teamState is properly mocked
          vi.spyOn(teamState, 'isTeam').mockReturnValue(false);
          vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
            appLock: {
              status: FEATURE_STATUS.DISABLED,
              config: {enforceAppLock: false, inactivityTimeoutSecs: 10},
            },
          });
        });

        it('should allow app lock to be controlled by preferences', () => {
          appLockState.isActivatedInPreferences(true);

          expect(appLockState.isAppLockEnabled()).toBe(true);
        });
      });

      describe('and desktopConfig is missing entirely', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue(undefined);
          // Ensure teamState is properly mocked
          vi.spyOn(teamState, 'isTeam').mockReturnValue(false);
          vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
            appLock: {
              status: FEATURE_STATUS.DISABLED,
              config: {enforceAppLock: false, inactivityTimeoutSecs: 10},
            },
          });
        });

        it('should allow app lock to be controlled by preferences', () => {
          appLockState.isActivatedInPreferences(true);

          expect(appLockState.isAppLockEnabled()).toBe(true);
        });
      });
    });

    describe('edge cases', () => {
      beforeEach(() => {
        // Ensure teamState is properly mocked for all edge case tests
        vi.spyOn(teamState, 'isTeam').mockReturnValue(false);
        vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
          appLock: {
            status: FEATURE_STATUS.DISABLED,
            config: {enforceAppLock: false, inactivityTimeoutSecs: 10},
          },
        });
      });

      it('should handle applockOverride as non-boolean value safely', () => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(true));
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: 1, // Invalid: number instead of boolean
          },
        });

        appLockState.isActivatedInPreferences(true);

        // Should still work with strict comparison
        expect(appLockState.isAppLockEnabled()).toBe(true);
      });

      it('should handle stale desktop config gracefully', () => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(true));
        // Old config format without managedConfig
        desktopConfigSpy.mockReturnValue({
          version: '0.5',
          supportsCallingPopoutWindow: true,
        });

        appLockState.isActivatedInPreferences(true);

        expect(appLockState.isAppLockEnabled()).toBe(true);
      });

      it('should handle applockOverride with undefined value', () => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(true));
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: undefined,
          },
        });

        appLockState.isActivatedInPreferences(true);

        expect(appLockState.isAppLockEnabled()).toBe(true);
      });

      it('should handle applockOverride with null value', () => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(true));
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: null,
          },
        });

        appLockState.isActivatedInPreferences(true);

        expect(appLockState.isAppLockEnabled()).toBe(true);
      });
    });

    describe('isAppLockActivated', () => {
      beforeEach(() => {
        // Ensure teamState is properly mocked
        vi.spyOn(teamState, 'isTeam').mockReturnValue(false);
        vi.spyOn(teamState, 'teamFeatures').mockReturnValue({
          appLock: {
            status: FEATURE_STATUS.DISABLED,
            config: {enforceAppLock: false, inactivityTimeoutSecs: 10},
          },
        });
      });

      it('should return true when app lock is enabled and passphrase is set', () => {
        appLockState.isActivatedInPreferences(true);
        appLockState.hasPassphrase(true);

        expect(appLockState.isAppLockActivated()).toBe(true);
      });

      it('should return false when app lock is disabled even if passphrase is set', () => {
        appLockState.hasPassphrase(true);

        expect(appLockState.isAppLockActivated()).toBe(false);
      });

      it('should return false when MDM overrides app lock even with passphrase', () => {
        configSpy.mockReturnValue(createConfigWithMdmEnabled(true));
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: true,
          },
        });
        appLockState.isActivatedInPreferences(true);
        appLockState.hasPassphrase(true);

        expect(appLockState.isAppLockActivated()).toBe(false);
      });
    });
  });
});
