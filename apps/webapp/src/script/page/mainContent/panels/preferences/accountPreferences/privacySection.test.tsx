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
import '@testing-library/jest-dom/vitest';
import '../../../../../../../test/vitest/testIdAttributeTestSetup';

import 'core-js/full/reflect';

import './../../../../../util/test/mock/wireEnvMock';

import {translate as translateForRootContext} from '../../../../../util/localizerUtil/translate';

import '../../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../../test/vitest/reactActTestSetup';

import {render, screen} from '@testing-library/react';

import {afterEach, beforeEach, describe, expect, it, type MockInstance, vi} from 'vitest';

import {PropertiesRepository} from '../../../../../repositories/properties/propertiesRepository';
import {AppLockRepository} from '../../../../../repositories/user/appLockRepository';
import {AppLockState} from '../../../../../repositories/user/appLockState';
import {Config} from '../../../../../config';
import {ThemeProvider} from '../../../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import ko from 'knockout';

import {PrivacySection} from './privacySection';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const createMockAppLockState = (overrides?: Partial<AppLockState>): AppLockState => {
  const hasPassphrase = ko.observable(false);
  const isActivatedInPreferences = ko.observable(false);

  // Create observables for computed values that can be overridden
  const isAppLockEnforcedValue = ko.observable(overrides?.isAppLockEnforced?.() ?? false);
  const isAppLockAvailableValue = ko.observable(overrides?.isAppLockAvailable?.() ?? true);
  const isAppLockEnabledValue = ko.observable(overrides?.isAppLockEnabled?.() ?? false);
  const appLockInactivityTimeoutSecsValue = ko.observable(overrides?.appLockInactivityTimeoutSecs?.() ?? 10);
  const isAppLockDisabledOnTeamValue = ko.observable(overrides?.isAppLockDisabledOnTeam?.() ?? false);
  const isAppLockActivatedValue = ko.observable(overrides?.isAppLockActivated?.() ?? false);

  return {
    isAppLockEnabled: ko.pureComputed(() => {
      return isAppLockEnabledValue();
    }),
    isAppLockAvailable: ko.pureComputed(() => {
      return isAppLockAvailableValue();
    }),
    isAppLockEnforced: ko.pureComputed(() => {
      return isAppLockEnforcedValue();
    }),
    appLockInactivityTimeoutSecs: ko.pureComputed(() => {
      return appLockInactivityTimeoutSecsValue();
    }),
    isAppLockActivated: ko.pureComputed(() => {
      return isAppLockActivatedValue();
    }),
    hasPassphrase,
    isActivatedInPreferences,
    isAppLockDisabledOnTeam: ko.pureComputed(() => {
      return isAppLockDisabledOnTeamValue();
    }),
  };
};

const createMockPropertiesRepository = (): PropertiesRepository => {
  return {
    receiptMode: ko.observable(0),
    typingIndicatorMode: ko.observable(0),
  } as unknown as PropertiesRepository;
};

const createMockAppLockRepository = (): AppLockRepository => {
  return {
    setEnabled: vi.fn(),
  } as unknown as AppLockRepository;
};

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('PrivacySection', () => {
  let configSpy: MockInstance;
  let desktopConfigSpy: MockInstance;

  beforeEach(() => {
    configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_MDM_CONFIG: false,
      },
    } as unknown as ReturnType<typeof Config.getConfig>);
    desktopConfigSpy = vi.spyOn(Config, 'getDesktopConfig').mockReturnValue(undefined);
  });

  afterEach(() => {
    configSpy.mockRestore();
    desktopConfigSpy.mockRestore();
    vi.clearAllMocks();
  });

  describe('app lock checkbox', () => {
    it('should render the app lock checkbox when available', () => {
      const appLockState = createMockAppLockState({
        isAppLockAvailable: ko.pureComputed(() => {
          return true;
        }),
      });
      const propertiesRepository = createMockPropertiesRepository();
      const appLockRepository = createMockAppLockRepository();

      render(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <PrivacySection
                appLockRepository={appLockRepository}
                appLockState={appLockState}
                propertiesRepository={propertiesRepository}
              />
            ),
          })}
        </ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(screen.getByTestId('status-preference-applock')).toBeInTheDocument();
    });

    it('should not render the app lock checkbox when not available', () => {
      const appLockState = createMockAppLockState({
        isAppLockAvailable: ko.pureComputed(() => {
          return false;
        }),
      });
      const propertiesRepository = createMockPropertiesRepository();
      const appLockRepository = createMockAppLockRepository();

      render(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <PrivacySection
                appLockRepository={appLockRepository}
                appLockState={appLockState}
                propertiesRepository={propertiesRepository}
              />
            ),
          })}
        </ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(screen.queryByTestId('status-preference-applock')).not.toBeInTheDocument();
    });

    describe('when MDM config is enabled', () => {
      beforeEach(() => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: true,
          },
        });
      });

      describe('and MDM override is enabled', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue({
            version: '1.0',
            managedConfig: {
              applockOverride: true,
            },
          });
        });

        it('should disable the app lock checkbox', () => {
          const appLockState = createMockAppLockState({
            isAppLockAvailable: ko.pureComputed(() => {
              return true;
            }),
            isAppLockEnabled: ko.pureComputed(() => {
              return true;
            }),
          });
          const propertiesRepository = createMockPropertiesRepository();
          const appLockRepository = createMockAppLockRepository();

          render(
            <ThemeProvider>
              {defaultTranslateRootProviderWrapper({
                children: (
                  <PrivacySection
                    appLockRepository={appLockRepository}
                    appLockState={appLockState}
                    propertiesRepository={propertiesRepository}
                  />
                ),
              })}
            </ThemeProvider>,
            {wrapper: rootProviderWrapper},
          );

          const checkbox = screen.getByRole('checkbox', {name: /applock/i});
          expect(checkbox).toBeDisabled();
        });

        it('should uncheck the app lock checkbox when MDM override is active', () => {
          const appLockState = createMockAppLockState({
            isAppLockAvailable: ko.pureComputed(() => {
              return true;
            }),
            isAppLockEnabled: ko.pureComputed(() => {
              return false;
            }),
          });
          const propertiesRepository = createMockPropertiesRepository();
          const appLockRepository = createMockAppLockRepository();

          render(
            <ThemeProvider>
              {defaultTranslateRootProviderWrapper({
                children: (
                  <PrivacySection
                    appLockRepository={appLockRepository}
                    appLockState={appLockState}
                    propertiesRepository={propertiesRepository}
                  />
                ),
              })}
            </ThemeProvider>,
            {wrapper: rootProviderWrapper},
          );

          const checkbox = screen.getByRole('checkbox', {name: /applock/i});
          expect(checkbox).not.toBeChecked();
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
        });

        it('should not disable the app lock checkbox', () => {
          const appLockState = createMockAppLockState({
            isAppLockAvailable: ko.pureComputed(() => {
              return true;
            }),
            isAppLockEnabled: ko.pureComputed(() => {
              return false;
            }),
          });
          const propertiesRepository = createMockPropertiesRepository();
          const appLockRepository = createMockAppLockRepository();

          render(
            <ThemeProvider>
              {defaultTranslateRootProviderWrapper({
                children: (
                  <PrivacySection
                    appLockRepository={appLockRepository}
                    appLockState={appLockState}
                    propertiesRepository={propertiesRepository}
                  />
                ),
              })}
            </ThemeProvider>,
            {wrapper: rootProviderWrapper},
          );

          const checkbox = screen.getByRole('checkbox', {name: /applock/i});
          expect(checkbox).not.toBeDisabled();
        });
      });

      describe('and managedConfig is missing', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue({
            version: '1.0',
          });
        });

        it('should not disable the app lock checkbox', () => {
          const appLockState = createMockAppLockState({
            isAppLockAvailable: ko.pureComputed(() => {
              return true;
            }),
            isAppLockEnabled: ko.pureComputed(() => {
              return false;
            }),
          });
          const propertiesRepository = createMockPropertiesRepository();
          const appLockRepository = createMockAppLockRepository();

          render(
            <ThemeProvider>
              {defaultTranslateRootProviderWrapper({
                children: (
                  <PrivacySection
                    appLockRepository={appLockRepository}
                    appLockState={appLockState}
                    propertiesRepository={propertiesRepository}
                  />
                ),
              })}
            </ThemeProvider>,
            {wrapper: rootProviderWrapper},
          );

          const checkbox = screen.getByRole('checkbox', {name: /applock/i});
          expect(checkbox).not.toBeDisabled();
        });
      });

      describe('and desktopConfig is missing entirely', () => {
        beforeEach(() => {
          desktopConfigSpy.mockReturnValue(undefined);
        });

        it('should not disable the app lock checkbox', () => {
          const appLockState = createMockAppLockState({
            isAppLockAvailable: ko.pureComputed(() => {
              return true;
            }),
            isAppLockEnabled: ko.pureComputed(() => {
              return false;
            }),
          });
          const propertiesRepository = createMockPropertiesRepository();
          const appLockRepository = createMockAppLockRepository();

          render(
            <ThemeProvider>
              {defaultTranslateRootProviderWrapper({
                children: (
                  <PrivacySection
                    appLockRepository={appLockRepository}
                    appLockState={appLockState}
                    propertiesRepository={propertiesRepository}
                  />
                ),
              })}
            </ThemeProvider>,
            {wrapper: rootProviderWrapper},
          );

          const checkbox = screen.getByRole('checkbox', {name: /applock/i});
          expect(checkbox).not.toBeDisabled();
        });
      });
    });

    describe('when MDM config is disabled', () => {
      beforeEach(() => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: false,
          },
        });
      });

      it('should not disable the app lock checkbox even if desktopConfig has applockOverride', () => {
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: true,
          },
        });

        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        expect(checkbox).not.toBeDisabled();
      });
    });

    describe('when app lock is enforced by team', () => {
      it('should disable the app lock checkbox', () => {
        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnforced: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        expect(checkbox).toBeDisabled();
      });

      it('should still be disabled if also overridden by MDM', () => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: true,
          },
        });
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: true,
          },
        });

        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnforced: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        expect(checkbox).toBeDisabled();
      });
    });

    describe('edge cases', () => {
      it('should handle applockOverride as non-boolean value safely', () => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: true,
          },
        });
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: 1, // Invalid: number instead of boolean
          },
        });

        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        // Should not be disabled because 1 !== true (strict comparison)
        expect(checkbox).not.toBeDisabled();
      });

      it('should handle stale desktop config gracefully', () => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: true,
          },
        });
        // Old config format without managedConfig
        desktopConfigSpy.mockReturnValue({
          version: '0.5',
          supportsCallingPopoutWindow: true,
        });

        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        expect(checkbox).not.toBeDisabled();
      });

      it('should handle applockOverride with undefined value', () => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: true,
          },
        });
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: undefined,
          },
        });

        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        expect(checkbox).not.toBeDisabled();
      });

      it('should handle applockOverride with null value', () => {
        configSpy.mockReturnValue({
          FEATURE: {
            ENABLE_MDM_CONFIG: true,
          },
        });
        desktopConfigSpy.mockReturnValue({
          version: '1.0',
          managedConfig: {
            applockOverride: null,
          },
        });

        const appLockState = createMockAppLockState({
          isAppLockAvailable: ko.pureComputed(() => {
            return true;
          }),
          isAppLockEnabled: ko.pureComputed(() => {
            return true;
          }),
        });
        const propertiesRepository = createMockPropertiesRepository();
        const appLockRepository = createMockAppLockRepository();

        render(
          <ThemeProvider>
            {defaultTranslateRootProviderWrapper({
              children: (
                <PrivacySection
                  appLockRepository={appLockRepository}
                  appLockState={appLockState}
                  propertiesRepository={propertiesRepository}
                />
              ),
            })}
          </ThemeProvider>,
          {wrapper: rootProviderWrapper},
        );

        const checkbox = screen.getByRole('checkbox', {name: /applock/i});
        expect(checkbox).not.toBeDisabled();
      });
    });
  });
});
