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

import {useCallback, useEffect, useMemo, useState, type FunctionComponent} from 'react';

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {amplify} from 'amplify';
import ky from 'ky';
import type {Maybe} from 'true-myth';
import {container} from 'tsyringe';

import {getOtherInstanceAction} from './getOtherInstanceAction';
import {useAccentColor} from './hooks/useAccentColor';
import {useTheme} from './hooks/useTheme';

import {ClientType} from '../../apiClient/client/clientType';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {runClientVersionCheck} from '../../applicationPeriodicChecks/runClientVersionCheck';
import {startApplicationPeriodicChecks} from '../../applicationPeriodicChecks/startApplicationPeriodicChecks';
import {SIGN_OUT_REASON} from '../../auth/signOutReason';
import {Config, Configuration} from '../../config';
import {
  markAsUnreadFeatureToggleName,
  type StartupFeatureToggleName,
} from '../../featureToggles/startupFeatureToggleNames';
import {useAppSoftLock} from '../../hooks/useAppSoftLock';
import {useSingleInstance} from '../../hooks/useSingleInstance';
import {useUserPropertyValue} from '../../hooks/useUserProperty';
import type {FetchLatestBuildMetadata} from '../../lifecycle/newVersionHandler';
import {setAppLocale} from '../../localization/localizer';
import type {ApplicationLogDownload} from '../../logger/applicationLogDownload';
import {App} from '../../main/app';
import type {ApplicationObservability} from '../../observability/applicationObservability';
import {AppMain} from '../../page/appMain';
import {RootProvider} from '../../page/rootProvider';
import {PROPERTIES_TYPE} from '../../repositories/properties/propertiesType';
import {APIClient} from '../../service/apiClientSingleton';
import {Core} from '../../service/coreSingleton';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {MainViewModel} from '../../viewModel/mainViewModel';
import {WebAppEvents} from '../../webAppEvents';
import {AppLoader} from '../appLoader/appLoader';
import {MeetingLinkConfirmationFeatureGuard} from '../meeting/meetingLink/meetingLinkConfirmationFeatureGuard';
import {MeetingStoreRoot} from '../meeting/meetingStore/meetingStoreRoot';
import {CallGuestsModal} from '../modals/callGuestsModal/callGuestsModal';
import {LeaveGroupAdminModal} from '../modals/leaveGroupAdminModal/leaveGroupAdminModal';
import {PrimaryModalComponent} from '../modals/primaryModal/primaryModal';
import {QualityFeedbackModal} from '../modals/qualityFeedbackModal/qualityFeedbackModal';

type AppProps = {
  readonly downloadApplicationLogs: Maybe<ApplicationLogDownload>;
  readonly cleanupAccountLogs: (qualifiedId: Maybe<Readonly<QualifiedId>>) => Promise<void>;
  readonly onAuthenticatedAccount: (qualifiedId: Readonly<QualifiedId>) => Promise<void>;
  readonly config: Configuration;
  readonly clientType: ClientType;
  readonly applicationObservability: ApplicationObservability;
  readonly applicationBootstrapStartedAtMonotonicMicroseconds: bigint;
  readonly domContentLoadedAtMonotonicMicroseconds: bigint;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly fetchLatestBuildMetadata: FetchLatestBuildMetadata;
  readonly isOnline: () => boolean;
  readonly isFeatureToggleEnabled: (featureName: StartupFeatureToggleName) => boolean;
  readonly clock: Clock;
  readonly translate: Translate;
};

export const AppContainer: FunctionComponent<AppProps> = (properties: AppProps) => {
  const {
    downloadApplicationLogs,
    cleanupAccountLogs,
    onAuthenticatedAccount,
    config,
    clientType,
    applicationObservability,
    applicationBootstrapStartedAtMonotonicMicroseconds,
    domContentLoadedAtMonotonicMicroseconds,
    fireAndForgetInvoker,
    fetchLatestBuildMetadata,
    isOnline,
    isFeatureToggleEnabled,
    clock,
    translate,
  } = properties;
  setAppLocale();
  const isMarkAsUnreadFeatureEnabled = isFeatureToggleEnabled(markAsUnreadFeatureToggleName);
  const app = useMemo(() => {
    return new App(
      container.resolve(Core),
      container.resolve(APIClient),
      config,
      translate,
      clock,
      fireAndForgetInvoker,
      {isMarkAsUnreadFeatureEnabled},
      cleanupAccountLogs,
    );
  }, [config, fireAndForgetInvoker, translate, clock, isMarkAsUnreadFeatureEnabled, cleanupAccountLogs]);
  const enableAutoLogin = Config.getConfig().FEATURE.ENABLE_AUTO_LOGIN;
  // Publishing application on the global scope for debug and testing purposes.
  window.wire.app = app;
  const mainView = useMemo(() => {
    return new MainViewModel(app.repository, translate, fireAndForgetInvoker);
  }, [app.repository, fireAndForgetInvoker, translate]);
  useTheme(() => {
    return app.repository.properties.getPreference(PROPERTIES_TYPE.INTERFACE.THEME);
  });
  useAccentColor();
  const themePreference = useUserPropertyValue(() => {
    return app.repository.properties.getPreference(PROPERTIES_TYPE.INTERFACE.THEME);
  }, WebAppEvents.PROPERTIES.UPDATE.INTERFACE.THEME);
  const themeId = themePreference === 'dark' ? THEME_ID.DARK : THEME_ID.DEFAULT;

  const {hasOtherInstance, registerInstance} = useSingleInstance(clock);

  useEffect(() => {
    if (hasOtherInstance) {
      return;
    }
    const killInstance = registerInstance();
    /* We need to wait the very last moment to de-register the instance.
     * If we do it too early (like beforeunload event) then the app could detect it's no longer the single instance running and redirect to the login page
     */
    window.addEventListener('pagehide', killInstance);
  }, []);

  useEffect(() => {
    // Prevent Chrome (and Electron) from pushing the content out of the
    // viewport when using form elements (e.g. in the preferences)
    const resetWindowScroll = (): void => {
      return window.scrollTo(0, 0);
    };
    document.addEventListener('scroll', resetWindowScroll);

    return () => {
      return document.removeEventListener('scroll', resetWindowScroll);
    };
  }, []);

  const {repository: repositories} = app;

  const {softLockEnabled} = useAppSoftLock(repositories.calling, repositories.notification);
  const [doesApplicationNeedForceReload, setDoesApplicationNeedForceReload] = useState(false);
  const clientAssetVersion = Config.getConfig().ASSET_VERSION;
  const runApplicationPeriodicCheck: () => void = useCallback(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await runClientVersionCheck({ky, clientAssetVersion, setDoesApplicationNeedForceReload});
    });
  }, [clientAssetVersion, fireAndForgetInvoker]);

  useEffect(() => {
    return startApplicationPeriodicChecks({
      clock,
      periodicChecksIntervalDelayInMilliseconds: TIME_IN_MILLIS.FIVE_MINUTES,
      runPeriodicCheck: runApplicationPeriodicCheck,
    });
  }, [clock, runApplicationPeriodicCheck]);

  const rootContextValue = useMemo(() => {
    return {
      downloadApplicationLogs,
      fireAndForgetInvoker,
      mainViewModel: mainView,
      clock,
      doesApplicationNeedForceReload,
      isFeatureToggleEnabled,
      translate,
      applicationNavigation: {
        get currentPathname(): string {
          return window.location.pathname;
        },
        get currentSearch(): string {
          return window.location.search;
        },
        get currentHash(): string {
          return window.location.hash;
        },
        navigateTo(url: string) {
          window.location.assign(url);
        },
      },
    };
  }, [
    clock,
    doesApplicationNeedForceReload,
    downloadApplicationLogs,
    fireAndForgetInvoker,
    isFeatureToggleEnabled,
    mainView,
    translate,
  ]);

  const otherInstanceAction = getOtherInstanceAction({
    hasOtherInstance,
    isLoggingOut: app.repository.lifeCycle.getIsLoggingOut(),
    isAutoLoginEnabled: enableAutoLogin,
  });

  if (otherInstanceAction === 'sign-out') {
    amplify.publish(WebAppEvents.LIFECYCLE.SIGN_OUT, SIGN_OUT_REASON.MULTIPLE_TABS);
    return null;
  }

  if (otherInstanceAction === 'redirect-to-login') {
    app.repository.lifeCycle.redirectToLogin(SIGN_OUT_REASON.MULTIPLE_TABS);
    return null;
  }

  return (
    <RootProvider value={rootContextValue}>
      <AppLoader
        fireAndForgetInvoker={fireAndForgetInvoker}
        init={onProgress => {
          return app.initApp(clientType, onProgress, {
            dependencies: {
              onAuthenticatedAccount,
              applicationObservability,
              fetchLatestBuildMetadata,
              fireAndForgetInvoker,
              isOnline,
              clock,
            },
            timing: {
              applicationBootstrapStartedAtMonotonicMicroseconds,
              domContentLoadedAtMonotonicMicroseconds,
            },
          });
        }}
      >
        {selfUser => {
          return (
            <MeetingStoreRoot>
              <AppMain
                app={app}
                selfUser={selfUser}
                mainView={mainView}
                locked={softLockEnabled}
                fireAndForgetInvoker={fireAndForgetInvoker}
                clock={clock}
                isFeatureToggleEnabled={isFeatureToggleEnabled}
              />
            </MeetingStoreRoot>
          );
        }}
      </AppLoader>

      <StyledApp themeId={themeId} css={{backgroundColor: 'unset', height: '100%'}}>
        <MeetingLinkConfirmationFeatureGuard />
        <PrimaryModalComponent translate={translate} fireAndForgetInvoker={fireAndForgetInvoker} />
        <LeaveGroupAdminModal translate={translate} fireAndForgetInvoker={fireAndForgetInvoker} />
        <QualityFeedbackModal callingRepository={app.repository.calling} translate={translate} />
        <CallGuestsModal
          callingRepository={app.repository.calling}
          userRepository={app.repository.user}
          translate={translate}
        />
      </StyledApp>

      {/* Wrapper which will hold the audio elements for playing e.g. the ringtone. The elements are created within AudioRepository.ts */}
      <div id="audio-elements" />
      {/* Wrapper which will hold the audio elements for the calling speaker */}
      <div id="calling-audio-speaker-elements" />
    </RootProvider>
  );
};
