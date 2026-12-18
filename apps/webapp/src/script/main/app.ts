/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

// Polyfill for "tsyringe" dependency injection

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyArray, isNonEmptyString, isTruthy} from '@sindresorhus/is';
import {amplify} from 'amplify';
import 'core-js/full/reflect';
import pWaitFor from 'p-wait-for';
import platform from 'platform';
import {pdfjs} from 'react-pdf';
import {task, type Maybe} from 'true-myth';
import {container} from 'tsyringe';
import {uniq} from 'underscore';

import {refreshApplication} from './applicationRefresh';
import {startGuestCleanup} from './guestCleanup';
import {loadAuthenticatedSelfUser} from './loadAuthenticatedSelfUser';
import {isRetryableClientStartupFailure, loadLocalClient} from './loadLocalClient';
import {reportStartupFailure} from './reportStartupFailure';

import '../../style/default.less';
import {Context} from '../apiClient/auth/context';
import {ClientClassification} from '../apiClient/client/clientClassification';
import {ClientType} from '../apiClient/client/clientType';
import {FEATURE_KEY, FEATURE_STATUS, FeatureList} from '../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../apiClient/user/qualifiedId';
import {SIGN_OUT_REASON} from '../auth/signOutReason';
import {createBrowserSystemNotificationApi} from '../browser/notification/createSystemNotificationApiFromBrowserNotification';
import {Runtime} from '../commons/util/runtime';
import {PrimaryModal} from '../components/modals/primaryModal';
import {Config, Configuration} from '../config';
import {EVENTS as CoreEvents} from '../core/account';
import {MLSServiceEvents} from '../core/messagingProtocols/mls/mlsService/mlsService';
import {
  clearTeamMembersFetchRequest,
  isTeamMembersFetchRequested,
  tryRequestTeamMembersFetch,
} from '../core/teamMembersFetchRequest/teamMembersFetchRequest';
import {stringifyQualifiedId} from '../core/util/qualifiedIdUtil';
import {E2EIHandler} from '../e2eIdentity/e2eIdentityEnrollment';
import {getModalOptions, ModalType} from '../e2eIdentity/modals/modals';
import {AccessTokenError} from '../error/accessTokenError';
import {AuthError} from '../error/authError';
import {BASE_ERROR_TYPE, BaseError} from '../error/baseError';
import {CLIENT_ERROR_TYPE, ClientError} from '../error/clientError';
import {TeamError} from '../error/teamError';
import {isPendingOfflineMessagesEnabled} from '../featureToggles/pendingOfflineMessagesToggle';
import {createStartupFeatureTogglesFromLocationSearch} from '../featureToggles/startupFeatureToggles';
import {
  createNewVersionPollingCallback,
  type FetchLatestBuildMetadata,
  NEW_VERSION_POLLING_INTERVAL_MILLISECONDS,
  startNewVersionPolling,
} from '../lifecycle/newVersionHandler';
import {scheduleApiVersionUpdate, updateApiVersion} from '../lifecycle/updateRemoteConfigs';
import type {Logger} from '../logger/logger';
import {
  initialiseSelfAndTeamConversations,
  initMLSGroupConversations,
  recoverMLSConversationsInBatches,
} from '../mls/mlsConversations';
import {joinConversationsAfterMigrationFinalisation} from '../mls/mlsMigration/migrationFinaliser/joinConversationsAfterMigrationFinalisation/joinConversationsAfterMigrationFinalisation';
import type {ApplicationObservability} from '../observability/applicationObservability';
import type {ApplicationStartupReport} from '../observability/applicationStartupReport';
import {reportApplicationStartup} from '../observability/reportApplicationStartup';
import type {Outbox} from '../outbox/types';
import {configureDownloadPath} from '../page/components/featureConfigChange/featureConfigChangeHandler/features/downloadPath';
import {configureE2EI} from '../page/components/featureConfigChange/featureConfigChangeHandler/features/e2eIdentity';
import {AssetRepository} from '../repositories/assets/assetRepository';
import {AudioRepository} from '../repositories/audio/audioRepository';
import {BackupRepository} from '../repositories/backup/backupRepository';
import {BackupService} from '../repositories/backup/backupService';
import {CallingRepository} from '../repositories/calling/callingRepository';
import {CellsRepository} from '../repositories/cells/cellsRepository';
import type {ClientEntity} from '../repositories/client/clientEntity';
import {getClientMLSConfig} from '../repositories/client/clientMlsConfig';
import {ClientRepository} from '../repositories/client/clientRepository';
import {ClientService} from '../repositories/client/clientService';
import {subscribeToMLSKeyPackageUpdates} from '../repositories/client/subscribeToMlsKeyPackageUpdates';
import {ConnectionRepository} from '../repositories/connection/connectionRepository';
import {ConnectionService} from '../repositories/connection/connectionService';
import {
  ConversationRepository,
  type ConversationRepositoryOptions,
} from '../repositories/conversation/conversationRepository';
import {ConversationService} from '../repositories/conversation/conversationService';
import {ConversationVerificationState} from '../repositories/conversation/conversationVerificationState';
import type {OnConversationE2EIVerificationStateChange} from '../repositories/conversation/conversationVerificationStateHandler/shared/changeHandler';
import {EventBuilder} from '../repositories/conversation/eventBuilder/eventBuilder';
import {MessageRepository} from '../repositories/conversation/messageRepository';
import {CryptographyRepository} from '../repositories/cryptography/cryptographyRepository';
import {Conversation} from '../repositories/entity/conversation';
import {User} from '../repositories/entity/user/user';
import {EventRepository} from '../repositories/event/eventRepository';
import {EventService} from '../repositories/event/eventService';
import {NOTIFICATION_HANDLING_STATE} from '../repositories/event/notificationHandlingState';
import {NotificationService} from '../repositories/event/notificationService';
import {EventStorageMiddleware} from '../repositories/event/preprocessor/eventStorageMiddleware/eventStorageMiddleware';
import {QuotedMessageMiddleware} from '../repositories/event/preprocessor/quoteDecoderMiddleware';
import {ReceiptsMiddleware} from '../repositories/event/preprocessor/receiptsMiddleware';
import {RepliesUpdaterMiddleware} from '../repositories/event/preprocessor/repliesUpdaterMiddleware';
import {ServiceMiddleware} from '../repositories/event/preprocessor/serviceMiddleware';
import {FederationEventProcessor} from '../repositories/event/processor/federationEventProcessor/federationEventProcessor';
import {GiphyRepository} from '../repositories/extension/giphyRepository';
import {GiphyService} from '../repositories/extension/giphyService';
import {IntegrationRepository} from '../repositories/integration/integrationRepository';
import {IntegrationService} from '../repositories/integration/integrationService';
import {LifeCycleRepository} from '../repositories/lifeCycleRepository/lifeCycleRepository';
import {BackgroundEffectsController} from '../repositories/media/backgroundEffects/backgroundEffectsController';
import {BackgroundEffectsHandler} from '../repositories/media/backgroundEffectsHandler';
import {MediaConstraintsHandler} from '../repositories/media/mediaConstraintsHandler';
import {MediaDevicesHandler} from '../repositories/media/mediaDevicesHandler';
import {MediaStreamHandler} from '../repositories/media/mediaStreamHandler';
import {MeetingsApiDataSource} from '../repositories/meetings/meetingsApiDataSource';
import {MeetingsRepository} from '../repositories/meetings/meetingsRepository';
import {NotificationRepository} from '../repositories/notification/notificationRepository';
import {PreferenceNotificationRepository} from '../repositories/notification/preferenceNotificationRepository';
import {createApplicationOutbox} from '../repositories/outbox/createApplicationOutbox';
import {initializePermissions} from '../repositories/permission/permissionHandlers';
import {PropertiesRepository} from '../repositories/properties/propertiesRepository';
import {PropertiesService} from '../repositories/properties/propertiesService';
import {SearchRepository} from '../repositories/search/searchRepository';
import {SelfRepository} from '../repositories/self/selfRepository';
import {SelfService} from '../repositories/self/selfService';
import type {UserRecord} from '../repositories/storage/record/userRecord';
import {StorageRepository} from '../repositories/storage/storageRepository';
import {StorageService} from '../repositories/storage/storageService';
import {TeamRepository} from '../repositories/team/teamRepository';
import {TeamService} from '../repositories/team/teamService';
import {EventTrackingRepository} from '../repositories/tracking/eventTrackingRepository';
import {UserRepository} from '../repositories/user/userRepository';
import {UserService} from '../repositories/user/userService';
import {UserState} from '../repositories/user/userState';
import {APIClient} from '../service/apiClientSingleton';
import {Core} from '../service/coreSingleton';
import {AppInitStatisticsValue} from '../telemetry/appInit/appInitStatisticsValue';
import {AppInitTelemetry} from '../telemetry/appInit/appInitTelemetry';
import {AppInitTimingsStep} from '../telemetry/appInit/appInitTimingsStep';
import {serverTimeHandler} from '../time/serverTimeHandler';
import {WindowHandler} from '../ui/windowHandler';
import {initializeDataDog} from '../util/dataDog';
import {DebugUtil} from '../util/debugUtil';
import {Environment} from '../util/environment';
import type {Translate} from '../util/localizerUtil/translationTypes';
import {getLogger} from '../util/logger';
import {matchQualifiedIds} from '../util/qualifiedId';
import {durationFrom, formatCoarseDuration, TIME_IN_MILLIS} from '../util/timeUtil';
import {AppInitializationStep, checkIndexedDb, InitializationEventLogger} from '../util/util';
import {ViewModelRepositories} from '../viewModel/mainViewModel';
import {Warnings} from '../viewModel/warningsContainer';
import {WebAppEvents} from '../webAppEvents';

type AppConfig = {
  COOKIES_CHECK: {COOKIE_NAME: string};
  NOTIFICATION_CHECK: number;
};
type AppServices = {
  conversation: ConversationService;
  event: EventService;
  integration: IntegrationService;
  notification: NotificationService;
  storage: StorageService;
};

const notificationCheckIntervalInSeconds = 10;
const connectionStatisticsRoundingFactor = 50;
const conversationStatisticsRoundingFactor = 50;
const notificationStatisticsRoundingFactor = 100;
const clientStatisticsRoundingFactor = 5;

// Initialize PDF.js worker for react-pdf package
pdfjs.GlobalWorkerOptions.workerSrc = '/min/pdf.worker.mjs';

type WaitUntilAllMessagesAreProcessedDependencies = {
  eventRepository: EventRepository;
};

type ApplicationStartupTimingInput = {
  readonly applicationBootstrapStartedAtMonotonicMicroseconds: bigint;
  readonly domContentLoadedAtMonotonicMicroseconds: bigint;
};

type ApplicationStartupDependencies = {
  readonly onAuthenticatedAccount: (qualifiedId: Readonly<QualifiedId>) => Promise<void>;
  readonly applicationObservability: ApplicationObservability;
  readonly fetchLatestBuildMetadata: FetchLatestBuildMetadata;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly isOnline: () => boolean;
  readonly clock: Clock;
};

type ApplicationStartupInput = {
  readonly dependencies: ApplicationStartupDependencies;
  readonly timing: ApplicationStartupTimingInput;
};

export async function waitUntilAllMessagesAreProcessed(
  dependencies: WaitUntilAllMessagesAreProcessedDependencies,
): Promise<void> {
  const {eventRepository} = dependencies;

  await pWaitFor(
    () => {
      return eventRepository.notificationHandlingState() === NOTIFICATION_HANDLING_STATE.WEB_SOCKET;
    },
    {interval: 500},
  );
}
export class App {
  static readonly LOCAL_STORAGE_LOGIN_REDIRECT_KEY = 'LOGIN_REDIRECT_KEY';
  static readonly LOCAL_STORAGE_LOGIN_CONVERSATION_KEY = 'LOGIN_CONVERSATION_KEY';
  logger: Logger;
  service: {
    conversation: ConversationService;
    event: EventService;
    integration: IntegrationService;
    notification: NotificationService;
    storage: StorageService;
  };
  repository: ViewModelRepositories = {} as ViewModelRepositories;
  debug?: DebugUtil;
  util?: {debug: DebugUtil};
  /** Created only when the outbox toggle is on */
  private outbox: Outbox | undefined;
  private newVersionPollingCleanup: (() => void) | undefined;
  private mlsConversationRecoveryCleanup: (() => void) | undefined;

  static get CONFIG(): AppConfig {
    return {
      COOKIES_CHECK: {
        COOKIE_NAME: 'cookies_enabled',
      },
      NOTIFICATION_CHECK: TIME_IN_MILLIS.SECOND * notificationCheckIntervalInSeconds,
    };
  }

  /**
   * @param core
   * @param apiClient Configured backend client
   * @param config
   * @param translate
   * @param clock
   * @param fireAndForgetInvoker
   */
  constructor(
    private readonly core: Core,
    private readonly apiClient: APIClient,
    private readonly config: Configuration,
    private readonly translate: Translate,
    private readonly clock: Clock,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly conversationRepositoryOptions: ConversationRepositoryOptions,
    private readonly cleanupAccountLogs: (qualifiedId: Maybe<Readonly<QualifiedId>>) => Promise<void>,
  ) {
    this.config = config;
    this.apiClient.on(APIClient.TOPIC.ON_LOGOUT, () => {
      return this.repository.lifeCycle.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);
    });
    this.logger = getLogger('App');

    new WindowHandler();

    this.service = this._setupServices();
    this.repository = this._setupRepositories();

    if (config.FEATURE.ENABLE_DEBUG) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await import('../util/debugUtil').then(({DebugUtil}) => {
          this.debug = new DebugUtil(this.repository);
          this.util = {debug: this.debug}; // Alias for QA
        });
      });
    }

    this._subscribeToEvents();
  }

  //##############################################################################
  // Instantiation
  //##############################################################################

  /**
   * Create all app repositories.
   * @returns All repositories
   */
  private _setupRepositories(): ViewModelRepositories {
    const repositories: ViewModelRepositories = {} as ViewModelRepositories;
    const selfService = new SelfService();
    const teamService = new TeamService();
    // Initialize permissions
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await initializePermissions();
    });

    const mediaConstraintsHandler = new MediaConstraintsHandler(container.resolve(UserState));

    const mediaStreamHandler = new MediaStreamHandler(mediaConstraintsHandler);
    const mediaDevicesHandler = new MediaDevicesHandler(this.fireAndForgetInvoker);
    const backgroundEffectsHandler = new BackgroundEffectsHandler(
      new BackgroundEffectsController(this.fireAndForgetInvoker),
      this.fireAndForgetInvoker,
    );

    container.registerInstance(MediaDevicesHandler, mediaDevicesHandler);
    container.registerInstance(MediaConstraintsHandler, mediaConstraintsHandler);
    container.registerInstance(MediaStreamHandler, mediaStreamHandler);

    repositories.asset = container.resolve(AssetRepository);

    repositories.giphy = new GiphyRepository(new GiphyService());
    repositories.properties = new PropertiesRepository(
      new PropertiesService(),
      selfService,
      this.translate,
      this.fireAndForgetInvoker,
    );
    repositories.serverTime = serverTimeHandler;
    repositories.storage = new StorageRepository();

    repositories.cryptography = new CryptographyRepository();
    repositories.client = new ClientRepository(new ClientService(), repositories.cryptography, this.translate, () => {
      return repositories.message.countPendingMessages();
    });
    repositories.audio = new AudioRepository();

    repositories.user = new UserRepository(
      new UserService(),
      repositories.asset,
      selfService,
      repositories.client,
      serverTimeHandler,
      repositories.properties,
      this.translate,
      this.fireAndForgetInvoker,
    );
    repositories.connection = new ConnectionRepository(
      new ConnectionService(),
      repositories.user,
      selfService,
      teamService,
      this.translate,
    );
    repositories.event = new EventRepository(
      this.service.event,
      this.service.notification,
      serverTimeHandler,
      this.fireAndForgetInvoker,
    );

    repositories.team = new TeamRepository(
      repositories.user,
      repositories.asset,
      () => {
        return this.repository.lifeCycle.logout(SIGN_OUT_REASON.ACCOUNT_DELETED, true);
      },
      teamService,
      this.translate,
      this.fireAndForgetInvoker,
    );

    repositories.search = new SearchRepository(repositories.user, repositories.team);

    const startupFeatureToggles = createStartupFeatureTogglesFromLocationSearch(window.location.search);
    const isOutboxEnabled = isPendingOfflineMessagesEnabled({
      override: this.config.FEATURE.PENDING_OFFLINE_MESSAGES_TOGGLE_OVERRIDE,
      startupFeatureToggles,
    });
    Conversation.keepUnsentMessagesLast = isOutboxEnabled;
    this.outbox = isOutboxEnabled
      ? createApplicationOutbox({
          storageService: this.service.storage,
          serverTimeHandler,
          fireAndForgetInvoker: this.fireAndForgetInvoker,
        })
      : undefined;

    repositories.message = new MessageRepository(
      /*
       * ToDo: there is a cyclic dependency between message and conversation repos.
       * MessageRepository should NOT depend upon ConversationRepository.
       * We need to remove all usages of conversationRepository inside the messageRepository
       */
      () => {
        return repositories.conversation;
      },
      repositories.cryptography,
      repositories.event,
      repositories.properties,
      serverTimeHandler,
      repositories.user,
      repositories.asset,
      repositories.audio,
      this.translate,
      this.fireAndForgetInvoker,
      this.outbox,
    );

    repositories.calling = new CallingRepository(
      repositories.message,
      repositories.event,
      repositories.user,
      mediaStreamHandler,
      mediaDevicesHandler,
      serverTimeHandler,
      backgroundEffectsHandler,
      this.translate,
      this.fireAndForgetInvoker,
    );

    repositories.self = new SelfRepository(
      selfService,
      repositories.user,
      repositories.team,
      repositories.client,
      this.fireAndForgetInvoker,
    );

    repositories.conversation = new ConversationRepository(
      this.service.conversation,
      repositories.message,
      repositories.connection,
      repositories.event,
      repositories.team,
      repositories.user,
      repositories.self,
      repositories.properties,
      repositories.calling,
      serverTimeHandler,
      this.translate,
      this.conversationRepositoryOptions,
      this.fireAndForgetInvoker,
    );

    repositories.eventTracker = new EventTrackingRepository(
      repositories.message,
      this.apiClient,
      this.fireAndForgetInvoker,
    );

    repositories.backup = new BackupRepository(
      new BackupService(),
      repositories.conversation,
      this.fireAndForgetInvoker,
    );

    repositories.integration = new IntegrationRepository(
      this.service.integration,
      repositories.conversation,
      repositories.team,
    );
    repositories.notification = new NotificationRepository(
      repositories.conversation,
      repositories.audio,
      repositories.calling,
      this.translate,
      this.clock,
      createBrowserSystemNotificationApi(),
      this.fireAndForgetInvoker,
    );
    repositories.preferenceNotification = new PreferenceNotificationRepository(repositories.user['userState'].self);

    repositories.cells = container.resolve(CellsRepository);

    repositories.meetings = new MeetingsRepository(new MeetingsApiDataSource(this.apiClient.api.meetings));

    // Initialize LifeCycleRepository with all required dependencies
    repositories.lifeCycle = new LifeCycleRepository({
      cleanupAccountLogs: this.cleanupAccountLogs,
      clientRepository: repositories.client,
      conversationRepository: repositories.conversation,
      eventRepository: repositories.event,
      storageRepository: repositories.storage,
      userRepository: repositories.user,
      core: this.core,
      outbox: this.outbox,
    });

    return repositories;
  }

  /** A failed start leaves the outbox unstarted, so every enqueue is refused; the app carries on */
  private async startOutbox(): Promise<void> {
    const startResult = await this.outbox?.start();
    this.repository.message.reviewRestoredHolds();
    if (startResult?.outcome === 'storage-failed' || startResult?.outcome === 'storage-full') {
      this.logger.error('Outbox failed to start and stays unstarted', {outcome: startResult.outcome});
    }
  }

  /**
   * Create all app services.
   * @param Encrypted database handler
   * @returns All services
   */
  private _setupServices(): AppServices {
    container.registerInstance(StorageService, new StorageService());
    const storageService = container.resolve(StorageService);
    const eventService = new EventService();

    return {
      conversation: new ConversationService(eventService),
      event: eventService,
      integration: new IntegrationService(),
      notification: new NotificationService(),
      storage: storageService,
    };
  }

  getAPIContext(): Context | undefined {
    return this.apiClient.context;
  }

  /**
   * Subscribe to amplify events.
   */
  private _subscribeToEvents(): void {
    amplify.subscribe(WebAppEvents.LIFECYCLE.SIGN_OUT, this.repository.lifeCycle.logout);
  }

  private initializeCells({cellsRepository, selfUser}: {cellsRepository: CellsRepository; selfUser: User}): void {
    const cellPydioApiKey = Config.getConfig().CELLS_TOKEN_SHARED_SECRET;
    const cellsInitWithZauthToken = Config.getConfig().FEATURE.CELLS_INIT_WITH_ZAUTH_TOKEN;

    const cellsApiKey = cellsInitWithZauthToken
      ? undefined
      : `${cellPydioApiKey}:${selfUser.qualifiedId.id}@${selfUser.qualifiedId.domain}`;

    cellsRepository.initialize({
      pydio: {
        apiKey: cellsApiKey,
        segment: Config.getConfig().CELLS_PYDIO_SEGMENT,
        url: Config.getConfig().CELLS_PYDIO_URL,
      },
      s3: {
        apiKey: cellsApiKey,
        bucket: Config.getConfig().CELLS_S3_BUCKET,
        endpoint: Config.getConfig().CELLS_S3_ENDPOINT,
        region: Config.getConfig().CELLS_S3_REGION,
      },
    });
  }

  //##############################################################################
  // Initialization
  //##############################################################################

  /**
   * Initialize the app.
   *
   * @note Locally known clients and sessions must not be touched until after the notification stream has been handled.
   *   Any failure in the Promise chain will result in a logout.
   * @todo Check if we really need to logout the user in all these error cases or how to recover from them
   *
   * @param clientType
   * @param config
   * @param onProgress
   */
  async initApp(
    clientType: ClientType,
    onProgress: (message?: string) => void,
    startupInput: ApplicationStartupInput,
  ): Promise<User | undefined> {
    const application = this;
    const {applicationObservability, fetchLatestBuildMetadata, fireAndForgetInvoker, isOnline, clock} =
      startupInput.dependencies;
    const {applicationBootstrapStartedAtMonotonicMicroseconds, domContentLoadedAtMonotonicMicroseconds} =
      startupInput.timing;
    const appInitStartedAtMonotonicMicroseconds = clock.currentMonotonicMicroseconds;
    const applicationStartupReportingDependencies = {applicationObservability, logger: this.logger};

    const telemetry = new AppInitTelemetry(clock, applicationBootstrapStartedAtMonotonicMicroseconds);
    telemetry.timeStepAt(AppInitTimingsStep.DOM_CONTENT_LOADED, domContentLoadedAtMonotonicMicroseconds);
    telemetry.timeStepAt(AppInitTimingsStep.INIT_APP_STARTED, appInitStartedAtMonotonicMicroseconds);

    function reportStartup(result: ApplicationStartupReport['result']): Promise<void> {
      return reportApplicationStartup(
        {
          result,
          timings: telemetry.timings,
          statistics: telemetry.getStatistics(),
          lastStep: telemetry.lastStep,
        },
        applicationStartupReportingDependencies,
      );
    }

    async function handleBaseError(baseError: BaseError): Promise<void> {
      await application._appInitFailure(baseError);
    }

    // add body information
    await updateApiVersion();
    await scheduleApiVersionUpdate();

    const osCssClass = Runtime.isMacOS() ? 'os-mac' : 'os-pc';
    const platformCssClass = Runtime.isDesktopApp() ? 'platform-electron' : 'platform-web';
    document.body.classList.add(osCssClass, platformCssClass);

    try {
      const {
        audio: audioRepository,
        calling: callingRepository,
        client: clientRepository,
        connection: connectionRepository,
        conversation: conversationRepository,
        event: eventRepository,
        eventTracker: eventTrackerRepository,
        properties: propertiesRepository,
        team: teamRepository,
        user: userRepository,
        self: selfRepository,
        cells: cellsRepository,
      } = this.repository;
      const bgEffectsHandler = callingRepository.getBackgroundEffectsHandler();
      await checkIndexedDb();

      telemetry.timeStep(AppInitTimingsStep.RECEIVED_ACCESS_TOKEN);

      let selfUser: User;

      try {
        selfUser = await loadAuthenticatedSelfUser({
          getSelf() {
            return application.repository.user.getSelf([{position: 'App.initiateSelfUser', vendor: 'webapp'}]);
          },
          onAuthenticatedAccount: startupInput.dependencies.onAuthenticatedAccount,
        });
      } catch (error: unknown) {
        this.logger.error('Could not get self user', {error});
        await reportStartup('failure');
        await this.repository.lifeCycle.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);
        return undefined;
      }

      this.initializeCells({cellsRepository, selfUser});

      await initializeDataDog(this.config, selfUser.qualifiedId);
      const eventLogger = new InitializationEventLogger(selfUser.id);
      eventLogger.log(AppInitializationStep.AppInitialize);

      onProgress(this.translate('initReceivedSelfUser', {user: selfUser.name()}, {}, true));

      try {
        await this.core.init(clientType);
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : error;
        this.logger.error(`Error when initializing core: "${errorMessage}"`, {error});
        throw new AccessTokenError(AccessTokenError.TYPE.REQUEST_FORBIDDEN, 'Session has expired');
      }
      this.core.on(CoreEvents.NEW_SESSION, ({userId, clientId}) => {
        const newClient = {class: ClientClassification.UNKNOWN, id: clientId};
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await userRepository.addClientToUser(userId, newClient, true);
        });
      });

      this.core.service?.mls?.on(MLSServiceEvents.MLS_CLIENT_MISMATCH, async () => {
        return await this.showForceLogoutModal(SIGN_OUT_REASON.MLS_CLIENT_MISMATCH);
      });

      await this.initiateSelfUser(selfUser);
      eventLogger.log(AppInitializationStep.UserInitialize);
      const localClientResult = await loadLocalClient(() => {
        return this.core.getLocalClient();
      }, this.logger);
      if (localClientResult.isErr) {
        throw localClientResult.error;
      }
      const localClient = localClientResult.value;

      let teamFeatures: FeatureList = {};
      let fetchedTeamMembers: QualifiedId[] = [];
      let storedTeamMembers: UserRecord[] = [];
      let teamMembers: QualifiedId[] = [];
      let isTeamMembersFetchNeeded = false;

      if (isNonEmptyString(selfUser.teamId)) {
        const hasStoredTeamMemberRoles = await teamRepository.restoreStoredTeamMemberRoles();
        storedTeamMembers = await userRepository.getStoredTeamMembers(selfUser.teamId);
        const {features} = await teamRepository.initTeam(selfUser.teamId);
        teamFeatures = features;
        isTeamMembersFetchNeeded = isTeamMembersFetchRequested(localStorage) || !hasStoredTeamMemberRoles;
        if (isTeamMembersFetchNeeded) {
          // Without stored roles (e.g. first start after an update) the members have to be fetched once.
          // `initTeam` already stored the self role, so the request makes the next start retry if this start fails.
          tryRequestTeamMembersFetch(localStorage, this.logger);
          fetchedTeamMembers = await teamRepository.fetchInitialTeamMembers(selfUser.teamId);
        }
        const storedTeamMemberIds = storedTeamMembers.map(storedTeamMember => {
          return storedTeamMember.qualified_id;
        });
        teamMembers = uniq([...fetchedTeamMembers, ...storedTeamMemberIds], false, stringifyQualifiedId);
      } else {
        const commonFeatures = (await this.core.service?.team.getCommonFeatureConfig()) ?? {};
        teamFeatures = {
          mls: commonFeatures[FEATURE_KEY.MLS],
          mlsMigration: commonFeatures[FEATURE_KEY.MLS_MIGRATION],
        };
      }

      try {
        await this.core.initClient(
          localClient,
          getClientMLSConfig(teamFeatures, clock, () => {
            return teamFeatures;
          }),
        );
      } catch (error: unknown) {
        this.logger.error('Failed to initialize client', {error});
        const clientError = new ClientError(BASE_ERROR_TYPE.UNKNOWN, 'Failed to initialize the local client');
        clientError.cause = error;
        throw clientError;
      }

      subscribeToMLSKeyPackageUpdates({
        clock,
        teamRepository,
        fireAndForgetInvoker,
        getFeatures: () => {
          return teamFeatures;
        },
        setFeatures: features => {
          teamFeatures = features;
        },
        refreshKeyPackages: async () => {
          await this.core.service?.mls?.refreshKeyPackages(localClient.id);
        },
      });

      const e2eiHandler = await configureE2EI({
        teamFeatures,
        clock,
        fireAndForgetInvoker: this.fireAndForgetInvoker,
      });
      configureDownloadPath(teamFeatures, this.translate);

      this.core.configureCoreCallbacks({
        groupIdFromConversationId: async conversationId => {
          const conversation = await conversationRepository.getConversationById(conversationId);
          return conversation?.groupId;
        },
      });

      // Setup all event middleware
      const eventStorageMiddleware = new EventStorageMiddleware(this.service.event, selfUser);
      const serviceMiddleware = new ServiceMiddleware(conversationRepository, userRepository, selfUser);
      const quotedMessageMiddleware = new QuotedMessageMiddleware(this.service.event);
      const readReceiptMiddleware = new ReceiptsMiddleware(
        this.service.event,
        conversationRepository,
        selfUser,
        this.fireAndForgetInvoker,
      );
      const repliesUpdaterMiddleware = new RepliesUpdaterMiddleware(this.service.event);

      eventRepository.setEventProcessMiddlewares([
        serviceMiddleware,
        readReceiptMiddleware,
        quotedMessageMiddleware,
        eventStorageMiddleware,
        repliesUpdaterMiddleware,
      ]);
      // Setup all the event processors
      const federationEventProcessor = new FederationEventProcessor(
        eventRepository,
        serverTimeHandler,
        selfUser,
        this.fireAndForgetInvoker,
      );
      eventRepository.setEventProcessors([federationEventProcessor]);
      eventLogger.log(AppInitializationStep.SetupEventProcessors);
      telemetry.timeStep(AppInitTimingsStep.RECEIVED_SELF_USER);
      const clientEntity = await this._initiateSelfUserClients(selfUser, clientRepository);
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await callingRepository.initAvs(selfUser, clientEntity.id);
      });

      onProgress(this.translate('initValidatedClient'));

      telemetry.timeStep(AppInitTimingsStep.VALIDATED_CLIENT);
      telemetry.addStatistic(AppInitStatisticsValue.CLIENT_TYPE, clientEntity.type ?? clientType);
      eventLogger.log(AppInitializationStep.ValidatedClient);
      telemetry.timeStep(AppInitTimingsStep.INITIALIZED_CRYPTOGRAPHY);

      const {connections, deadConnections} = await connectionRepository.getConnections(teamMembers);

      telemetry.timeStep(AppInitTimingsStep.RECEIVED_USER_DATA);

      telemetry.addStatistic(
        AppInitStatisticsValue.CONNECTIONS,
        connections.length,
        connectionStatisticsRoundingFactor,
      );

      const conversations = await conversationRepository.loadConversations(connections, deadConnections);
      eventLogger.log(AppInitializationStep.ConversationsLoaded);
      // We load all the users the self user is connected with
      await userRepository.loadUsers(selfUser, connections, conversations, fetchedTeamMembers);
      userRepository.restoreStoredUsers(storedTeamMembers);
      // Only cleared once the members and their profiles were fetched, so an interrupted start retries.
      clearTeamMembersFetchRequest(localStorage);

      if (isNonEmptyString(selfUser.teamId)) {
        const teamId = selfUser.teamId;
        const fetchedTeamMemberIds = new Set(fetchedTeamMembers.map(stringifyQualifiedId));
        const storedTeamMemberIds = storedTeamMembers
          .filter(storedTeamMember => {
            return !fetchedTeamMemberIds.has(stringifyQualifiedId(storedTeamMember.qualified_id));
          })
          .map(storedTeamMember => {
            return storedTeamMember.id;
          });
        fireAndForgetInvoker.fireAndForget(() => {
          // When the members were fetched, the stored roles of members outside the first page may be stale.
          const updateRoles = isTeamMembersFetchNeeded
            ? teamRepository.updateTeamMembersByIds(teamId, storedTeamMemberIds, true)
            : teamRepository.fetchMissingTeamMemberRoles(teamId, storedTeamMemberIds);
          return updateRoles.catch((error: unknown) => {
            this.logger.warn('Failed to update the roles of the stored team members', {error});
          });
        });
      }

      fireAndForgetInvoker.fireAndForget(() => {
        return bgEffectsHandler.preloadResources().catch((error: unknown) => {
          this.logger.warn('[virtual-background] preload failed, starting without resources', {error});
        });
      });

      if (this.core.hasMLSDevice) {
        //if mls is supported, we need to initialize the callbacks (they are used when decrypting messages)
        conversationRepository.initMLSConversationRecoveredListener();
        conversationRepository.initMLSEventDistributedListener();
        conversationRepository.registerMLSConversationVerificationStateHandler(
          this.updateConversationE2EIVerificationState,
          this.showClientCertificateRevokedWarning,
        );
      }

      onProgress(this.translate('initReceivedUserData'));
      telemetry.addStatistic(
        AppInitStatisticsValue.CONVERSATIONS,
        conversations.length,
        conversationStatisticsRoundingFactor,
      );
      this._subscribeToUnloadEvents(selfUser);
      this._subscribeToBeforeUnload();
      eventLogger.log(AppInitializationStep.UserDataLoaded);

      await conversationRepository.conversationRoleRepository.loadTeamRoles();

      let totalNotifications = 0;
      const useAsyncNotificationStream =
        teamFeatures[FEATURE_KEY.CONSUMABLE_NOTIFICATIONS]?.status === FEATURE_STATUS.ENABLED;
      const useLegacyNotificationStream = !useAsyncNotificationStream;

      let previousMessage = '';

      telemetry.timeStep(AppInitTimingsStep.NOTIFICATION_PROCESSING_STARTED);
      await eventRepository.connectWebSocket(
        this.core,
        useLegacyNotificationStream,
        (currentProcessingNotificationTimestamp: string) => {
          /**
           * NOTE: this call back is now also called when client was already open but websocket
           * was offline for a while hence it can be used to demonstrate number of pending messages
           * even when app is already loaded and in the main screen view
           */
          const message = this.config.FEATURE.SHOW_LOADING_INFORMATION
            ? formatCoarseDuration(durationFrom(currentProcessingNotificationTimestamp), this.translate)
            : '';

          totalNotifications++;
          if (message !== previousMessage) {
            onProgress(message);
            previousMessage = message;
          }
        },
      );

      await waitUntilAllMessagesAreProcessed({eventRepository});
      telemetry.timeStep(AppInitTimingsStep.NOTIFICATION_PROCESSING_COMPLETED);

      this.logger.info(`Finished loading notifications, total: ${totalNotifications}`);

      // Pause the notification queue until we've fully initialized
      this.core.pauseNotificationQueue();

      eventLogger.log(AppInitializationStep.DecryptionCompleted, {count: totalNotifications});

      await conversationRepository.init1To1Conversations(connections, conversations);
      if (this.core.hasMLSDevice) {
        // add the potential `self` and `team` conversations
        await initialiseSelfAndTeamConversations(
          conversations,
          conversationRepository,
          selfUser,
          clientEntity.id,
          this.core,
        );

        this.logger.info('Finished initializing self and team conversations after migration finalization');

        // join all the mls groups that are known by the user but were migrated to mls
        await joinConversationsAfterMigrationFinalisation({
          conversations,
          conversationRepository,
          core: this.core,
          onSuccess: conversationRepository.injectJoinedAfterMigrationFinalisationMessage,
          onError: ({id}, error) => {
            return this.logger.error(`Failed when joining a migrated mls conversation with id ${id}, error: `, {error});
          },
        });

        this.logger.info('Finished joining conversations after migration finalization');

        // join all the mls groups we're member of and have not yet joined (eg. we were not send welcome message)
        await initMLSGroupConversations(conversations, conversationRepository, {
          core: this.core,
          onError: ({id}, error) => {
            return this.logger.error(`Failed when initialising mls conversation with id ${id}, error: `, {error});
          },
        });

        this.logger.info('Finished initializing MLS group conversations');
      }

      eventLogger.log(AppInitializationStep.SetupMLS);
      telemetry.timeStep(AppInitTimingsStep.UPDATED_FROM_NOTIFICATIONS);
      telemetry.addStatistic(
        AppInitStatisticsValue.NOTIFICATIONS,
        totalNotifications,
        notificationStatisticsRoundingFactor,
      );
      onProgress(this.translate('initUpdatedFromNotifications', {brandName: this.config.BRAND_NAME}));

      const clientEntities = await clientRepository.updateClientsForSelf();

      // We unblock the lock screen by loading this code asynchronously, to make it appear to the user that the app is done loading earlier.
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await eventTrackerRepository.init(propertiesRepository.getUserConsentStatus().isTelemetryConsentGiven);
      });

      eventLogger.log(AppInitializationStep.ClientsUpdated, {count: clientEntities.length});
      telemetry.addStatistic(AppInitStatisticsValue.CLIENTS, clientEntities.length, clientStatisticsRoundingFactor);
      telemetry.timeStep(AppInitTimingsStep.APP_PRE_LOADED);

      selfUser.devices(clientEntities);

      this._handleUrlParams();
      await conversationRepository.updateConversationsOnAppInit();

      // Load conversation labels with proper error handling
      try {
        await conversationRepository.conversationLabelRepository.loadLabels();
      } catch (error: unknown) {
        this.logger.error('Failed to load conversation labels', {error});
        // Continue with empty labels rather than breaking the app
      }

      await selfRepository.initialisePeriodicSelfSupportedProtocolsCheck();

      amplify.publish(WebAppEvents.LIFECYCLE.LOADED);
      telemetry.timeStep(AppInitTimingsStep.UI_LOADED);

      telemetry.timeStep(AppInitTimingsStep.UPDATED_CONVERSATIONS);
      if (selfUser.isActivatedAccount()) {
        // start regularly polling the server to check if there is a new version of Wire
        const runNewVersionCheck = createNewVersionPollingCallback({
          localAssetVersion: application.config.ASSET_VERSION,
          isOnline,
          fetchLatestBuildMetadata,
          onNewVersionAvailable() {
            application.update();
          },
          invokeAsynchronously: fireAndForgetInvoker.fireAndForget,
        });

        this.newVersionPollingCleanup = startNewVersionPolling({
          clock,
          pollingIntervalMilliseconds: NEW_VERSION_POLLING_INTERVAL_MILLISECONDS,
          runUpdateCheck: runNewVersionCheck,
        });
      }
      audioRepository.init();
      await conversationRepository.cleanupEphemeralMessages();
      callingRepository.setReady();
      telemetry.timeStep(AppInitTimingsStep.APP_LOADED);
      await reportApplicationStartup(
        {
          result: 'success',
          timings: telemetry.timings,
          statistics: telemetry.getStatistics(),
          lastStep: telemetry.lastStep,
        },
        {applicationObservability, logger: this.logger},
      );

      await e2eiHandler?.startTimers();
      const appInitDurationMilliseconds =
        Number(clock.currentMonotonicMicroseconds - appInitStartedAtMonotonicMicroseconds) / TIME_IN_MILLIS.SECOND;
      this.logger.info(`App version ${Environment.version()} loaded in ${appInitDurationMilliseconds}ms`);

      eventLogger.log(AppInitializationStep.AppInitCompleted);

      // resume the notification queue now that we're fully initialized
      this.core.resumeNotificationQueue();

      await this.startOutbox();

      this.initializeMLSConversationRecovery({
        conversationRepository,
        eventRepository,
        fireAndForgetInvoker,
      });

      return selfUser;
    } catch (error: unknown) {
      return reportStartupFailure(error, {
        handleBaseError,
        reportStartup,
      });
    }
  }

  private initializeMLSConversationRecovery({
    conversationRepository,
    eventRepository,
    fireAndForgetInvoker,
  }: {
    conversationRepository: ConversationRepository;
    eventRepository: EventRepository;
    fireAndForgetInvoker: FireAndForgetInvoker;
  }): void {
    const mlsService = this.core.service?.mls;
    if (mlsService === undefined) {
      return;
    }

    let recoveryInProgress = false;
    const isApplicationActive = (): boolean => {
      return document.visibilityState === 'visible';
    };
    const isNotificationSyncLive = (): boolean => {
      return eventRepository.notificationHandlingState() === NOTIFICATION_HANDLING_STATE.WEB_SOCKET;
    };

    const recoverConversations = async (): Promise<void> => {
      // Atomic check-and-set to prevent concurrent recovery attempts
      if (recoveryInProgress || !isApplicationActive() || !isNotificationSyncLive()) {
        return;
      }

      recoveryInProgress = true;
      const recoveryTask = await task.tryOrElse(
        error => {
          return error;
        },
        async () => {
          if (!(await mlsService.prepareMLSConversationRecovery(this.core.clientId))) {
            return;
          }

          const allConversations = await conversationRepository.refreshConversationsForMLSRecovery();
          const pendingIds = await mlsService.getPendingRecoveryConversationIds();

          // Only process conversations that haven't been recovered yet
          const conversations = isNonEmptyArray(pendingIds)
            ? allConversations.filter(conv => {
                return pendingIds.some(pending => {
                  return matchQualifiedIds(pending, conv.qualifiedId);
                });
              })
            : allConversations;

          const result = await recoverMLSConversationsInBatches({
            conversations,
            conversationRepository,
            core: this.core,
            isActive: isApplicationActive,
            mlsService,
          });

          if (result.completed && isApplicationActive()) {
            await mlsService.completeMLSConversationRecovery();
            this.logger.info('Completed MLS conversation recovery', {
              recoveredConversationCount: result.recoveredConversationCount,
            });
          }
        },
      );
      recoveryInProgress = false;

      if (recoveryTask.isErr) {
        this.logger.error('Failed to run MLS conversation recovery', {error: recoveryTask.error});
      }
    };

    const triggerRecovery = (): void => {
      return fireAndForgetInvoker.fireAndForget(recoverConversations);
    };
    const handleVisibilityChange = (): void => {
      if (isApplicationActive()) {
        triggerRecovery();
      }
    };

    mlsService.on(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED, triggerRecovery);
    window.addEventListener('focus', triggerRecovery);
    window.addEventListener('online', triggerRecovery);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    this.mlsConversationRecoveryCleanup = () => {
      mlsService.off(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED, triggerRecovery);
      window.removeEventListener('focus', triggerRecovery);
      window.removeEventListener('online', triggerRecovery);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };

    triggerRecovery();
  }

  private _appInitFailure(error: BaseError): void | Promise<void> {
    const {message, type} = error;
    let logMessage = `Could not initialize app version '${Environment.version(false)}'`;

    if (Runtime.isDesktopApp()) {
      logMessage += ` - Electron '${platform.os?.family}' '${Environment.version()}'`;
    }

    this.logger.warn(`${logMessage}: ${message}`, {error});

    const isAuthError = error instanceof AuthError;
    if (isAuthError) {
      const isTypeMultipleTabs = type === AuthError.TYPE.MULTIPLE_TABS;
      const signOutReason = isTypeMultipleTabs ? SIGN_OUT_REASON.MULTIPLE_TABS : SIGN_OUT_REASON.INDEXED_DB;
      return this.repository.lifeCycle.redirectToLogin(signOutReason);
    }

    if (navigator.onLine) {
      if (isRetryableClientStartupFailure(error)) {
        this.showStartupFailureModal();
        return;
      }

      const isReload = this._isReload();
      switch (type) {
        case CLIENT_ERROR_TYPE.NO_VALID_CLIENT: {
          this.logger.warn(`Redirecting to login: ${message}`, {error});
          return this.repository.lifeCycle.logout(SIGN_OUT_REASON.CLIENT_REMOVED, true);
        }
        case AccessTokenError.TYPE.NOT_FOUND_IN_CACHE:
        case AccessTokenError.TYPE.RETRIES_EXCEEDED:
        case AccessTokenError.TYPE.REQUEST_FORBIDDEN: {
          this.logger.warn(`Redirecting to login: ${message}`, {error});
          return isReload
            ? this.repository.lifeCycle.redirectToLogin(SIGN_OUT_REASON.SESSION_EXPIRED)
            : this.repository.lifeCycle.redirectToLogin(SIGN_OUT_REASON.NOT_SIGNED_IN);
        }
        case TeamError.TYPE.NO_APP_CONFIG: {
          this.logger.warn(`Logging out user: ${message}`, {error});
          return this.repository.lifeCycle.redirectToLogin(SIGN_OUT_REASON.NO_APP_CONFIG);
        }

        default: {
          this.logger.error(`Caused by: ${isNonEmptyString(message) ? message : error}`, {error});

          const isAccessTokenError = error instanceof AccessTokenError;
          if (isAccessTokenError) {
            this.logger.error(`Could not get access token: ${error.message}. Logging out user.`, {error});
          }

          return this.repository.lifeCycle.logout(SIGN_OUT_REASON.APP_INIT, false);
        }
      }
    }

    this.logger.warn("No internet connectivity. Refreshing the page to show the browser's offline page...", {error});
    window.location.reload();
  }

  /**
   * Initiate the self user by getting it from the backend.
   * @returns Resolves with the self user entity
   */
  private async initiateSelfUser(selfUser: User): Promise<User> {
    if (!selfUser.hasActivatedIdentity()) {
      if (!selfUser.isTemporaryGuest()) {
        throw new Error('User does not have an activated identity');
      }
    }

    if (this.core.storage === undefined) {
      throw new Error('Cannot initialize self user before core storage is available');
    }
    container.resolve(StorageService).init(this.core.storage);
    this.repository.client.init(selfUser);
    await this.repository.properties.init(selfUser);

    return selfUser;
  }

  /**
   * Initiate the current client of the self user.
   * @returns Resolves with the local client entity
   */
  private async _initiateSelfUserClients(selfUser: User, clientRepository: ClientRepository): Promise<ClientEntity> {
    // Add the local client to the user
    selfUser.localClient = await clientRepository.getValidLocalClient();
    await this.repository.client.getClientsForSelf();
    return selfUser.localClient;
  }

  /**
   * Handle URL params.
   */
  private _handleUrlParams(): void {
    // Currently no URL params to be handled
  }

  /**
   * Check whether the page has been reloaded.
   */
  private _isReload(): boolean {
    const NAVIGATION_TYPE_RELOAD = 1;
    return window.performance.navigation.type === NAVIGATION_TYPE_RELOAD;
  }

  /**
   * Subscribe to 'beforeunload' to stop calls and disconnect the WebSocket.
   */
  private _subscribeToUnloadEvents(selfUser: User): void {
    window.addEventListener('unload', () => {
      this.logger.info("'window.onunload' was triggered, disconnecting from backend.");
      this.repository.event.disconnectWebSocket();
      this.repository.calling.destroy();

      if (this.newVersionPollingCleanup !== undefined) {
        this.newVersionPollingCleanup();
        this.newVersionPollingCleanup = undefined;
      }

      if (this.mlsConversationRecoveryCleanup !== undefined) {
        this.mlsConversationRecoveryCleanup();
        this.mlsConversationRecoveryCleanup = undefined;
      }

      if (selfUser.isActivatedAccount()) {
        this.repository.storage.terminate('window.onunload');
      } else {
        startGuestCleanup({
          fireAndForgetInvoker: this.fireAndForgetInvoker,
          leaveGuestRoom: () => {
            return this.repository.conversation.leaveGuestRoom();
          },
          deleteDatabase: () => {
            return this.repository.storage.deleteDatabase();
          },
        });
      }

      this.repository.notification.clearNotifications();
    });
  }

  /**
   * Subscribe to 'beforeunload' to stop calls and disconnect the WebSocket.
   */
  private _subscribeToBeforeUnload(): void {
    window.addEventListener('beforeunload', event => {
      if (this.repository.calling.hasActiveCall()) {
        event.preventDefault();

        // Included for legacy support, e.g. Chrome/Edge < 119
        event.returnValue = true;
      }
    });
  }

  //##############################################################################
  // Lifecycle
  //##############################################################################

  /**
   * Refresh the web app or desktop wrapper
   */
  readonly refresh = (): void => {
    refreshApplication({
      isDesktopApplication: Runtime.isDesktopApp,
      supportsWebViewRefresh: () => {
        return Config.getDesktopConfig()?.supportsWebViewRefresh === true;
      },
      publishLifecycleEvent: lifecycleEventName => {
        amplify.publish(lifecycleEventName);
      },
      reloadWindowLocation: () => {
        window.location.reload();
      },
      focusWindow: () => {
        window.focus();
      },
    });
  };

  /**
   * Notify about found update
   */
  private readonly update = (): void => {
    Warnings.showWarning(Warnings.TYPE.LIFECYCLE_UPDATE);
  };

  private readonly updateConversationE2EIVerificationState: OnConversationE2EIVerificationStateChange = async ({
    conversationEntity,
    conversationVerificationState,
    VerificationMessageType,
    userIds,
  }) => {
    switch (conversationVerificationState) {
      case ConversationVerificationState.VERIFIED:
        const allVerifiedEvent = EventBuilder.buildAllE2EIVerified(conversationEntity);
        await this.repository.event.injectEvent(allVerifiedEvent);
        break;
      case ConversationVerificationState.DEGRADED:
        if (isTruthy(VerificationMessageType)) {
          const degradedEvent = EventBuilder.buildE2EIDegraded(conversationEntity, VerificationMessageType, userIds);
          await this.repository.event.injectEvent(degradedEvent);
        } else {
          this.logger.error('updateConversationE2EIVerificationState: Missing VerificationMessageType while degrading');
        }
        break;
      default:
        break;
    }
  };

  private readonly showClientCertificateRevokedWarning = async (): Promise<void> => {
    const {modalOptions, modalType} = getModalOptions(
      {
        type: ModalType.SELF_CERTIFICATE_REVOKED,
        primaryActionFn: () => {
          this.fireAndForgetInvoker.fireAndForget(async () => {
            await this.repository.lifeCycle.logout(SIGN_OUT_REASON.APP_INIT, false);
          });
        },
      },
      this.translate,
    );

    PrimaryModal.show(modalType, modalOptions, undefined, this.translate);
  };

  private readonly showStartupFailureModal = (): void => {
    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        hideCloseBtn: true,
        preventClose: true,
        hideSecondary: true,
        primaryAction: {
          action: () => {
            this.refresh();
          },
          text: this.translate('unknownApplicationErrorReload'),
        },
        text: {
          title: this.translate('unknownApplicationErrorTitle'),
          message: this.translate('authErrorMisc'),
        },
      },
      undefined,
      this.translate,
    );
  };

  // Todo: Move this to a separate hook or service
  private readonly showForceLogoutModal = (reason: SIGN_OUT_REASON): void => {
    // ToDo: Extract the softlock logic to a separate hook instead of using the E2EIHandler directly
    // This is a temporary solution until we have a proper softlock implementation
    const e2eiHandler = E2EIHandler.getInstance();
    e2eiHandler.emit('deviceStatusUpdated', {status: 'locked'});

    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        hideCloseBtn: true,
        preventClose: true,
        hideSecondary: true,
        primaryAction: {
          action: async () => {
            await this.repository.lifeCycle.logout(reason, false);
          },
          text: this.translate('modalAccountLogoutAction'),
        },
        text: {
          title: this.translate('unknownApplicationErrorTitle'),
          message: this.translate('modalUnableToReceiveMessages'),
        },
      },
      undefined,
      this.translate,
    );
  };
}
