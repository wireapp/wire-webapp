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

import {type FunctionComponent, useEffect, useLayoutEffect, useMemo} from 'react';

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString, isNullOrUndefined, isTruthy, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import cx from 'classnames';
import {ErrorBoundary} from 'react-error-boundary';
import {Maybe} from 'true-myth';
import {container} from 'tsyringe';

import {AppLock} from './appLock/appLock';
import {useE2EIFeatureConfigUpdate} from './components/featureConfigChange/featureConfigChangeHandler/features/useE2eIFeatureConfigUpdate';
import {FeatureConfigChangeNotifier} from './components/featureConfigChange/featureConfigChangeNotifier/featureConfigChangeNotifier';
import {ForceReloadModal} from './components/forceReloadModal/forceReloadModal';
import {UndoneChangeNotifier} from './components/undoneChangeNotifier';
import {WindowTitleUpdater} from './components/windowTitleUpdater';
import {LeftSidebar} from './leftSidebar/leftSidebar';
import {TeamCreationModalContainer} from './leftSidebar/panels/conversations/conversationTabs/teamCreation/teamCreationModalContainer';
import {SidebarTabs, useSidebarStore} from './leftSidebar/panels/conversations/useSidebarStore';
import {MainContent} from './mainContent/mainContent';
import {PanelEntity, PanelState, RightSidebar} from './rightSidebar/rightSidebar';
import {useAppMainState, ViewType} from './state';
import {ContentState, useAppState} from './useAppState';

import {isUUID} from '../auth/util/stringUtil';
import {CallingContainer} from '../components/calling/callingOverlayContainer';
import {ChooseScreen} from '../components/calling/chooseScreen';
import {DetachedCallingCell} from '../components/calling/detachedCallingCell/detachedCallingCell';
import {ConfigToolbar} from '../components/configToolbar/configToolbar';
import {SharedDriveUploadStatusScope} from '../components/conversation/conversationCells/sharedDriveUploadStatusContext';
import {ErrorFallback} from '../components/errorFallback/errorFallback';
import {useMeetingPrepModal} from '../components/meeting/meetingPrep/useMeetingPrepModal';
import {CreateConversationModal} from '../components/modals/createConversation/createConversaionModal';
import {FileHistoryModal} from '../components/modals/fileHistoryModal/fileHistoryModal';
import {GroupCreationModal} from '../components/modals/groupCreation/groupCreationModal';
import {LegalHoldModal} from '../components/modals/legalHoldModal/legalHoldModal';
import {PrimaryModal} from '../components/modals/primaryModal';
import {UserModal} from '../components/modals/userModal/userModal';
import {showUserModal} from '../components/modals/userModal/userModal.state';
import {Config} from '../config';
import {
  driveBulkActionProgressFeatureToggleName,
  type StartupFeatureToggleName,
} from '../featureToggles/startupFeatureToggleNames';
import {useActiveWindow} from '../hooks/useActiveWindow';
import {useInitializeRootFontSize} from '../hooks/useRootFontSize';
import {App} from '../main/app';
import {isMLSSupportedByEnvironment} from '../mls/isMlsSupportedByEnvironment';
import {finaliseMigrationOfMixedConversations} from '../mls/mlsMigration/migrationFinaliser/migrationFinaliser';
import {joinUnestablishedMixedConversations} from '../mls/mlsMigration/migrationInitialiser/joinUnestablishedMixedConversations/joinUnestablishedMixedConversations';
import {initialiseMigrationOfProteusConversations} from '../mls/mlsMigration/migrationInitialiser/migrationInitialiser';
import {initialiseMLSMigrationFlow} from '../mls/mlsMigration/mlsMigration';
import {parsePendingMeetingPrep} from '../navigation/meetingJoinDestination';
import {CallingViewMode, CallState, DesktopScreenShareMenu} from '../repositories/calling/callState';
import {ConversationState} from '../repositories/conversation/conversationState';
import {User} from '../repositories/entity/user/user';
import {TeamState} from '../repositories/team/teamState';
import {AppLockRepository} from '../repositories/user/appLockRepository';
import {showInitialModal} from '../repositories/user/availabilityModal';
import {UserState} from '../repositories/user/userState';
import {generateConversationUrl, isDomainRouteParameter} from '../router/routeGenerator';
import {configureRouterClock, configureRoutes, navigate} from '../router/router';
import {Core} from '../service/coreSingleton';
import {THEME_ID} from '../uiKit/identity/theme/theme';
import {useMatchMedia} from '../uiKit/layout/matchMedia/matchMedia';
import {StyledApp} from '../uiKit/layout/styledApp/styledApp';
import {QUERY} from '../uiKit/utils/mediaQueries';
import {canViewMeetings} from '../util/canUseMeetings';
import {useKoSubscribableChildren} from '../util/componentUtil';
import {isDetachedCallingFeatureEnabled} from '../util/isDetachedCallingFeatureEnabled';
import {MainViewModel} from '../viewModel/mainViewModel';
import {useWarningOffset} from '../viewModel/warningsContainer/useWarningOffset';
import {WarningsContainer} from '../viewModel/warningsContainer/warningsContainer';
import {WebAppEvents} from '../webAppEvents';

export type RightSidebarParams = {
  entity: PanelEntity | null;
  showReactions?: boolean;
  highlighted?: User[];
};

type AppMainProps = {
  readonly app: App;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly selfUser: User;
  readonly mainView: MainViewModel;
  readonly conversationState?: ConversationState;
  readonly callState?: CallState;
  readonly clock: Clock;
  readonly isFeatureToggleEnabled: (featureName: StartupFeatureToggleName) => boolean;
  /** will block the user from being able to interact with the application (no notifications and no messages will be shown) */
  readonly locked: boolean;
};

export const AppMain: FunctionComponent<AppMainProps> = (properties: AppMainProps) => {
  const {
    app,
    fireAndForgetInvoker,
    mainView,
    selfUser,
    conversationState = container.resolve(ConversationState),
    callState = container.resolve(CallState),
    clock,
    isFeatureToggleEnabled,
    locked,
  } = properties;
  const translate = mainView.translate;
  const apiContext = app.getAPIContext();

  useActiveWindow(window);

  useInitializeRootFontSize();

  if (isNullOrUndefined(apiContext)) {
    throw new Error('API Context has not been set');
  }

  const {repository: repositories} = app;

  const {availability: userAvailability, isActivatedAccount} = useKoSubscribableChildren(selfUser, [
    'availability',
    'isActivatedAccount',
  ]);

  const {hasAvailableScreensToShare, desktopScreenShareMenu, viewMode} = useKoSubscribableChildren(callState, [
    'hasAvailableScreensToShare',
    'desktopScreenShareMenu',
    'viewMode',
  ]);

  const teamState = container.resolve(TeamState);
  const core = container.resolve(Core);
  const userState = container.resolve(UserState);
  const appLockRepository = useMemo(() => {
    return new AppLockRepository(translate);
  }, [translate]);

  const isScreenshareActive =
    hasAvailableScreensToShare && desktopScreenShareMenu === DesktopScreenShareMenu.MAIN_WINDOW;

  const {
    history,
    entity: currentEntity,
    close: closeRightSidebar,
    lastViewedMessageDetailsEntity,
    goTo,
  } = useAppMainState(state => {
    return state.rightSidebar;
  });
  const currentState = history[history.length - 1];

  const {currentTab} = useSidebarStore();

  const toggleRightSidebar = (panelState: PanelState, params: RightSidebarParams, compareEntityId = false): void => {
    const isDifferentState = currentState !== panelState;
    const isDifferentId = compareEntityId && currentEntity?.id !== params?.entity?.id;

    if (isDifferentId || isDifferentState) {
      goTo(panelState, params);
    } else {
      closeRightSidebar();
    }
  };

  // To be changed when design chooses a breakpoint, the conditional can be integrated to the ui-kit directly
  const isMobileView = useMatchMedia(QUERY.tabletSMDown);
  const {currentView} = useAppMainState(state => {
    return state.responsiveView;
  });
  const {isHidden: isLeftSidebarHidden} = useAppMainState(state => {
    return state.leftSidebar;
  });

  const isMobileLeftSidebarView = currentView == ViewType.MOBILE_LEFT_SIDEBAR;
  const isMobileCentralColumnView = currentView == ViewType.MOBILE_CENTRAL_COLUMN;

  const initializeApp = async (): Promise<void> => {
    const redirect = localStorage.getItem(App.LOCAL_STORAGE_LOGIN_REDIRECT_KEY);
    if (isNonEmptyString(redirect)) {
      localStorage.removeItem(App.LOCAL_STORAGE_LOGIN_REDIRECT_KEY);
      window.location.replace(redirect);
      return;
    }
    const conversationRedirect = localStorage.getItem(App.LOCAL_STORAGE_LOGIN_CONVERSATION_KEY);
    let destination: unknown;
    try {
      destination = isNonEmptyString(conversationRedirect) ? JSON.parse(conversationRedirect)?.data : undefined;
    } catch {
      destination = undefined;
    }
    const pendingMeetingPrep = parsePendingMeetingPrep(destination);
    const hasPendingMeetingJoin = !isUndefined(pendingMeetingPrep) && canViewMeetings(core.backendFeatures.version);
    const conversationDestination =
      typeof destination === 'object' &&
      destination !== null &&
      'conversation' in destination &&
      typeof destination.conversation === 'string' &&
      isNonEmptyString(destination.conversation)
        ? {
            conversation: destination.conversation,
            domain: 'domain' in destination && typeof destination.domain === 'string' ? destination.domain : '',
          }
        : undefined;

    if (isNonEmptyString(conversationRedirect)) {
      localStorage.removeItem(App.LOCAL_STORAGE_LOGIN_CONVERSATION_KEY);
    }

    const showMostRecentConversation = (): void => {
      const isShowingConversation = useAppState.getState().isShowingConversation();
      if (!isShowingConversation) {
        return;
      }

      const activeConversation = conversationState.activeConversation();

      if (selfUser.isTemporaryGuest()) {
        return mainView.list.showTemporaryGuest();
      }
      if (!isNullOrUndefined(activeConversation)) {
        // There is already an active conversation, keeping state as is
        return;
      }
      const mostRecentConversation = conversationState.getMostRecentConversation();
      if (!isNullOrUndefined(mostRecentConversation)) {
        navigate(generateConversationUrl(mostRecentConversation.qualifiedId));
      } else if (repositories.user['userState'].connectRequests().length > 0) {
        amplify.publish(WebAppEvents.CONTENT.SWITCH, ContentState.CONNECTION_REQUESTS);
      }
    };

    // on app load reset last message focus to ensure last message is focused
    // only when user enters a new conversation using keyboard(press enter)
    const historyState = window.history.state;
    if (isTruthy(historyState) && isTruthy(historyState.eventKey)) {
      historyState.eventKey = '';
      window.history.replaceState(historyState, '', window.location.hash);
    }

    const showConversationMessages = (conversationId: string, domain = apiContext.domain ?? ''): void => {
      fireAndForgetInvoker.fireAndForget(async () => {
        await mainView.content.showConversation({id: conversationId, domain});
      });
    };

    const showMeetingConversation = (conversationId: string, domain = apiContext.domain ?? ''): void => {
      if (!canViewMeetings(core.backendFeatures.version)) {
        navigate('/');
        return;
      }
      if (!isUUID(conversationId) || !isDomainRouteParameter(domain)) {
        navigate('/meetings');
        return;
      }
      fireAndForgetInvoker.fireAndForget(async () => {
        await mainView.content.showMeetingConversation({id: conversationId, domain});
      });
    };

    const showConversationFiles = async (
      conversationId: string,
      domain = apiContext.domain ?? '',
      path: string | string[] = '',
    ): Promise<void> => {
      const pathString = Array.isArray(path) ? path.join('/') : path;

      await mainView.content.showConversation(
        {id: conversationId, domain},
        {filePath: `files${isNonEmptyString(pathString) ? `/${pathString}` : ''}`},
      );
    };

    const showUserProfile = (param1: string, param2?: string): void => {
      // If param1 is a UUID, it's the userId, otherwise param2 must be the userId
      const userId = isUUID(param1) ? param1 : param2;
      let domain = param1;
      if (isUUID(param1)) {
        if (isNonEmptyString(param2)) {
          domain = param2;
        } else {
          domain = isNonEmptyString(apiContext.domain) ? apiContext.domain : '';
        }
      }

      if (!isNonEmptyString(userId)) {
        navigate('/');
        return;
      }

      if (!teamState.isProfileLinkEnabled()) {
        PrimaryModal.show(
          PrimaryModal.type.ACKNOWLEDGE,
          {
            text: {
              message: translate('profileLinkDisabled'),
              title: translate('profileLinkDisabledHeadline'),
            },
          },
          undefined,
          translate,
        );
        navigate('/');
        return;
      }

      showMostRecentConversation();
      showUserModal({domain, id: userId}, () => {
        return navigate('/');
      });
    };

    if (hasPendingMeetingJoin) {
      window.history.replaceState(window.history.state, '', '#/meetings');
    } else if (!isUndefined(conversationDestination)) {
      const {conversation, domain} = conversationDestination;
      window.history.replaceState(
        window.history.state,
        '',
        `#/conversation/${conversation}${isTruthy(domain) ? `/${domain}` : ''}`,
      );
    }

    configureRouterClock(clock);
    const routeDefinitions = {
      '/': showMostRecentConversation,
      '/conversation/:conversationId/:domain': showConversationMessages,
      '/conversation/:conversationId': showConversationMessages,
      '/conversation/:conversationId/:domain/files': showConversationFiles,
      '/conversation/:conversationId/files': showConversationFiles,
      '/conversation/:conversationId/:domain/files/*path': showConversationFiles,
      '/conversation/:conversationId/files/*path': showConversationFiles,
      '/preferences/about': () => {
        return mainView.list.openPreferencesAbout();
      },
      '/preferences/account': () => {
        return mainView.list.openPreferencesAccount();
      },
      '/preferences/av': () => {
        return mainView.list.openPreferencesAudioVideo();
      },
      '/preferences/troubleshooting': () => {
        return mainView.list.openPreferences(ContentState.PREFERENCES_TROUBLESHOOTING);
      },
      '/preferences/devices': () => {
        return mainView.list.openPreferencesDevices();
      },
      '/preferences/options': () => {
        return mainView.list.openPreferencesOptions();
      },
      '/meetings': () => {
        return canViewMeetings(core.backendFeatures.version) ? mainView.list.openMeetingsList() : navigate('/');
      },
      '/meetings/conversation/:conversationId/:domain': showMeetingConversation,
      '/meetings/conversation/:conversationId': showMeetingConversation,
      '/user/:userId/:domain': showUserProfile,
      '/user/:domain/:userId': showUserProfile,
      '/user/:userId': showUserProfile,
    };
    configureRoutes({routeDefinitions, fireAndForgetInvoker});

    if (hasPendingMeetingJoin && !isUndefined(pendingMeetingPrep)) {
      useMeetingPrepModal.getState().open(pendingMeetingPrep);
    }

    repositories.properties.checkTelemetrySharingPermission();
    window.setTimeout(() => {
      return repositories.notification.checkPermission();
    }, App.CONFIG.NOTIFICATION_CHECK);

    //after app is loaded, check mls migration configuration and start migration if needed
    await initialiseMLSMigrationFlow({
      selfUser,
      conversationRepository: repositories.conversation,
      getTeamMLSMigrationStatus: repositories.team.getTeamMLSMigrationStatus,
      refreshAllKnownUsers: repositories.user.refreshAllKnownUsers,
      dependencies: {
        isMLSSupportedByEnvironment,
        registerTask: core.recurringTaskScheduler.registerTask,
        initialiseMigrationOfProteusConversations: (conversations, selfUserId) => {
          return initialiseMigrationOfProteusConversations(conversations, selfUserId, repositories.conversation);
        },
        joinUnestablishedMixedConversations: (conversations, selfUserId) => {
          return joinUnestablishedMixedConversations(conversations, repositories.conversation, selfUserId, {core});
        },
        finaliseMigrationOfMixedConversations: conversations => {
          return finaliseMigrationOfMixedConversations(
            conversations,
            repositories.conversation.updateConversationProtocol,
            repositories.team.getTeamMLSMigrationStatus,
          );
        },
      },
    });
  };

  useEffect(() => {
    PrimaryModal.init();
    showInitialModal(userAvailability, translate);
    // userAvailability not needed for dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!locked) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await initializeApp();
      });
    }
    // `initializeApp` is intentionally invoked only when the lock state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  useE2EIFeatureConfigUpdate({teamRepository: repositories.team, clock, fireAndForgetInvoker});

  const showLeftSidebar = (isMobileView && isMobileLeftSidebarView) || (!isMobileView && !isLeftSidebarHidden);
  const showMainContent =
    currentTab === SidebarTabs.CELLS ||
    currentTab === SidebarTabs.MEETINGS ||
    !isMobileView ||
    isMobileCentralColumnView;
  const {hasLargeOffset, hasSmallOffset} = useWarningOffset();
  return (
    <StyledApp
      themeId={THEME_ID.DEFAULT}
      css={{backgroundColor: 'unset', height: '100%'}}
      id="wire-main"
      data-uie-name="status-webapp"
      data-uie-value="is-loaded"
    >
      {!locked && <WindowTitleUpdater translate={translate} />}
      {!locked && <UndoneChangeNotifier messageRepository={repositories.message} translate={translate} />}
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <ForceReloadModal reloadApplication={app.refresh} />
        {Config.getConfig().FEATURE.ENABLE_DEBUG && <ConfigToolbar />}
        {!locked && (
          <div
            id="app"
            className={cx('app', {
              'app--hide-main-content-on-mobile':
                currentTab !== SidebarTabs.CELLS && currentTab !== SidebarTabs.MEETINGS,
              'app--small-offset': hasSmallOffset,
              'app--large-offset': hasLargeOffset,
            })}
          >
            {showLeftSidebar && (
              <LeftSidebar listViewModel={mainView.list} selfUser={selfUser} isActivatedAccount={isActivatedAccount} />
            )}

            <SharedDriveUploadStatusScope
              enabled={isFeatureToggleEnabled(driveBulkActionProgressFeatureToggleName)}
              scopeKey={Maybe.nothing()}
            >
              {showMainContent && (
                <MainContent
                  selfUser={selfUser}
                  isRightSidebarOpen={isTruthy(currentState)}
                  openRightSidebar={toggleRightSidebar}
                  reloadApp={app.refresh}
                  appLockRepository={appLockRepository}
                />
              )}
            </SharedDriveUploadStatusScope>

            {isTruthy(currentState) ? (
              <RightSidebar
                lastViewedMessageDetailsEntity={lastViewedMessageDetailsEntity}
                currentEntity={currentEntity}
                repositories={repositories}
                actionsViewModel={mainView.actions}
                isFederated={mainView.isFederated}
                teamState={teamState}
                selfUser={selfUser}
                userState={userState}
              />
            ) : (
              currentState
            )}
          </div>
        )}

        <AppLock appLockRepository={appLockRepository} clientRepository={repositories.client} />
        <WarningsContainer onRefresh={app.refresh} />

        {!locked && (
          <>
            <FeatureConfigChangeNotifier selfUserId={selfUser.id} teamState={teamState} />

            {viewMode === CallingViewMode.FULL_SCREEN && (
              <CallingContainer
                propertiesRepository={repositories.properties}
                callingRepository={repositories.calling}
                fireAndForgetInvoker={fireAndForgetInvoker}
                toggleScreenshare={mainView.calling.callActions.toggleScreenshare}
              />
            )}

            {isDetachedCallingFeatureEnabled() && (
              <DetachedCallingCell
                propertiesRepository={repositories.properties}
                callingRepository={repositories.calling}
                fireAndForgetInvoker={fireAndForgetInvoker}
                toggleScreenshare={mainView.calling.callActions.toggleScreenshare}
              />
            )}

            {isScreenshareActive && <ChooseScreen choose={repositories.calling.onChooseScreen} />}

            <LegalHoldModal
              selfUser={selfUser}
              conversationRepository={repositories.conversation}
              searchRepository={repositories.search}
              teamRepository={repositories.team}
              clientRepository={repositories.client}
              messageRepository={repositories.message}
              cryptographyRepository={repositories.cryptography}
            />
          </>
        )}

        {/*The order of these elements matter to show proper modals stack upon each other*/}
        <UserModal selfUser={selfUser} userRepository={repositories.user} />
        <GroupCreationModal userState={userState} teamState={teamState} />
        <CreateConversationModal />
        <FileHistoryModal />
        <TeamCreationModalContainer
          selfUser={selfUser}
          teamRepository={repositories.team}
          userRepository={repositories.user}
        />
      </ErrorBoundary>

      <div id="app-notification"></div>
    </StyledApp>
  );
};
