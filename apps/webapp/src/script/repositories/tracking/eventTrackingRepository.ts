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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNullOrUndefined, isTruthy, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {container} from 'tsyringe';

import {EventName} from './eventName';
import {getPlatform} from './helpers';
import {Segmentation} from './segmentation';
import {
  getForcedErrorReportingStatus,
  initForcedErrorReporting,
  isTelemetryEnabledAtCurrentEnvironment,
} from './telemetry.helpers';
import {UserData} from './userData';

import {HttpClient, LongRunningRetryDetails} from '../../apiClient/http/httpClient';
import {WebSocketClient} from '../../apiClient/tcp/webSocketClient';
import {URLParameter} from '../../auth/urlParameter';
import {Config} from '../../config';
import type {Logger} from '../../logger/logger';
import {APIClient} from '../../service/apiClientSingleton';
import {
  addAllConsentFeatures,
  beginSession,
  changeDeviceId,
  disableOfflineMode,
  endSession,
  initialize,
  isLoaded,
  removeAllConsentFeatures,
  setUserData,
  trackEvent,
} from '../../telemetry/telemetry';
import {getLogger} from '../../util/logger';
import {loadValue, storeValue, resetStoreValue} from '../../util/storageUtil';
import {includesString} from '../../util/stringUtil';
import {getParameter} from '../../util/urlUtil';
import {createUuid} from '../../util/uuid';
import {WebAppEvents} from '../../webAppEvents';
import type {ContributedSegmentations, MessageRepository} from '../conversation/messageRepository';
import {ClientEvent} from '../event/client';
import {TeamState} from '../team/teamState';
import {UserState} from '../user/userState';

const TEAM_SIZE_THRESHOLD_VALUE = 6;

type EventTrackingRepositoryConfig = {
  USER_ANALYTICS: {
    API_KEY: string;
    CLIENT_TYPE: string;
    COUNTLY_DEVICE_ID_LOCAL_STORAGE_KEY: string;
    COUNTLY_FAILED_TO_MIGRATE_DEVICE_ID: string;
    COUNTLY_SYNCED_AT_LEAST_ONCE_LOCAL_STORAGE_KEY: string;
    COUNTLY_UNSYNCED_DEVICE_ID_LOCAL_STORAGE_KEY: string;
    DISABLED_DOMAINS: string[];
  };
};

type HttpRetryReportingClient = {
  readonly on: (
    event: typeof HttpClient.TOPIC.ON_LONG_RUNNING_RETRY,
    listener: (retryDetails: LongRunningRetryDetails) => void,
  ) => unknown;
  readonly removeListener: (
    event: typeof HttpClient.TOPIC.ON_LONG_RUNNING_RETRY,
    listener: (retryDetails: LongRunningRetryDetails) => void,
  ) => unknown;
};

type WebSocketRetryReportingClient = {
  readonly on: (
    event: typeof WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY,
    listener: (retryDetails: LongRunningRetryDetails) => void,
  ) => unknown;
  readonly removeListener: (
    event: typeof WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY,
    listener: (retryDetails: LongRunningRetryDetails) => void,
  ) => unknown;
};

export class EventTrackingRepository {
  private isProductReportingActivated: boolean = false;
  private sendAppOpenEvent: boolean = true;
  private telemetryDeviceId: string | undefined;
  private readonly logger: Logger = getLogger('EventTrackingRepository');
  private readonly telemetryLogger: Logger = getLogger('Telemetry');
  private telemetryInitialized: boolean = false;
  isErrorReportingActivated: boolean = false;

  static get CONFIG(): EventTrackingRepositoryConfig {
    return {
      USER_ANALYTICS: {
        API_KEY: window.wire.env.ANALYTICS_API_KEY,
        CLIENT_TYPE: 'desktop',
        COUNTLY_DEVICE_ID_LOCAL_STORAGE_KEY: 'COUNTLY_DEVICE_ID',
        COUNTLY_FAILED_TO_MIGRATE_DEVICE_ID: 'COUNTLY_FAILED_TO_MIGRATE_DEVICE_ID',
        COUNTLY_SYNCED_AT_LEAST_ONCE_LOCAL_STORAGE_KEY: 'COUNTLY_SYNCED_AT_LEAST_ONCE_LOCAL_STORAGE_KEY',
        COUNTLY_UNSYNCED_DEVICE_ID_LOCAL_STORAGE_KEY: 'COUNTLY_OLD_DEVICE_ID',
        DISABLED_DOMAINS: ['localhost'],
      },
    };
  }

  constructor(
    private readonly messageRepository: MessageRepository,
    private readonly apiClient: APIClient,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly teamState = container.resolve(TeamState),
    private readonly userState = container.resolve(UserState),
  ) {
    amplify.subscribe(WebAppEvents.USER.EVENT_FROM_BACKEND, this.onUserEvent);
    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATE.PRIVACY.TELEMETRY_SHARING, this.toggleTelemetry);
    initForcedErrorReporting();
    this.logger.info('EventTrackingRepository initialized');
  }

  public readonly onUserEvent = (eventJson: any): void => {
    const type = eventJson.type;
    if (type === ClientEvent.USER.DATA_TRANSFER && this.teamState.isTeam()) {
      this.telemetryLogger.info('Received data transfer event with new telemetry tracking id', {data: eventJson.data});
      if (isTruthy(eventJson.data.trackingIdentifier) && eventJson.data.trackingIdentifier !== this.telemetryDeviceId) {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.migrateDeviceId(eventJson.data.trackingIdentifier);
        });
      }
    }
  };

  public migrateDeviceId = async (newId: string): Promise<void> => {
    if (!isLoaded()) {
      this.telemetryLogger.warn('Telemetry is not available');
      return;
    }

    if (!isTruthy(newId) || !isTruthy(newId.length)) {
      this.telemetryLogger.warn('New telemetry tracking id is not defined');
      return;
    }

    try {
      let stopOnFinish = false;
      if (!this.isProductReportingActivated) {
        await this.startProductReporting(this.telemetryDeviceId);
        stopOnFinish = true;
      }
      changeDeviceId(newId);
      storeValue(EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_DEVICE_ID_LOCAL_STORAGE_KEY, newId);
      this.telemetryLogger.info(`Telemetry tracking id has been changed from ${this.telemetryDeviceId} to ${newId}`);
      this.telemetryDeviceId = newId;
      if (stopOnFinish) {
        this.stopProductReporting();
      }
    } catch (error: unknown) {
      this.telemetryLogger.warn(`Failed to send new telemetry tracking id to other devices ${error}`);
      storeValue(EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_FAILED_TO_MIGRATE_DEVICE_ID, newId);
    }
  };

  async init(isTelemtryConsentGiven: boolean): Promise<void> {
    const previousTelemetryDeviceId = loadValue<string>(
      EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_DEVICE_ID_LOCAL_STORAGE_KEY,
    );
    const unsyncedTelemetryDeviceId = loadValue<string>(
      EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_UNSYNCED_DEVICE_ID_LOCAL_STORAGE_KEY,
    );
    const hasAtLeastSyncedOnce = loadValue<string>(
      EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_SYNCED_AT_LEAST_ONCE_LOCAL_STORAGE_KEY,
    );

    if (!isNullOrUndefined(unsyncedTelemetryDeviceId) && unsyncedTelemetryDeviceId !== '') {
      try {
        await this.messageRepository.sendCountlySync(this.telemetryDeviceId ?? '');
        resetStoreValue(EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_UNSYNCED_DEVICE_ID_LOCAL_STORAGE_KEY);
      } catch (error: unknown) {
        this.telemetryLogger.warn(`Failed to send new telemetry tracking id to other devices ${error}`);
      }
    }

    if (isTruthy(previousTelemetryDeviceId)) {
      this.telemetryDeviceId = previousTelemetryDeviceId;
      const notMigratedTelemetryTrackingId = loadValue<string>(
        EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_FAILED_TO_MIGRATE_DEVICE_ID,
      );

      // Migrate the device id if it has not been migrated yet and it is different from the previous one
      if (isTruthy(notMigratedTelemetryTrackingId) && notMigratedTelemetryTrackingId !== previousTelemetryDeviceId) {
        await this.migrateDeviceId(notMigratedTelemetryTrackingId);
      }
      if (!isTruthy(hasAtLeastSyncedOnce)) {
        try {
          await this.messageRepository.sendCountlySync(this.telemetryDeviceId);
          storeValue(
            EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_SYNCED_AT_LEAST_ONCE_LOCAL_STORAGE_KEY,
            true,
          );
        } catch {
          storeValue(
            EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_SYNCED_AT_LEAST_ONCE_LOCAL_STORAGE_KEY,
            false,
          );
        }
      }
    } else {
      this.telemetryDeviceId = createUuid();
      storeValue(
        EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_DEVICE_ID_LOCAL_STORAGE_KEY,
        this.telemetryDeviceId,
      );
      try {
        await this.messageRepository.sendCountlySync(this.telemetryDeviceId);
      } catch (error: unknown) {
        this.telemetryLogger.warn(`Failed to send new telemetry tracking id to other devices ${error}`);
        storeValue(EventTrackingRepository.CONFIG.USER_ANALYTICS.COUNTLY_UNSYNCED_DEVICE_ID_LOCAL_STORAGE_KEY, true);
      }
    }

    const isConsentGiven = isTelemtryConsentGiven || getForcedErrorReportingStatus();

    this.logger.info(`Initialize analytics and error reporting: ${isConsentGiven}`);

    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATE.PRIVACY.TELEMETRY_SHARING, this.toggleTelemetry);
    await this.toggleTelemetry(isConsentGiven);
  }

  private readonly toggleTelemetry = async (isEnabled: boolean): Promise<void> => {
    if (isEnabled && this.isDomainAllowedForAnalytics()) {
      addAllConsentFeatures();
      this.telemetryLogger.info('Consent was given due to user preferences');
      await this.startProductReporting();
    } else {
      removeAllConsentFeatures();
      this.telemetryLogger.info('Consent was removed due to user preferences');
      this.stopProductReporting();
    }
  };

  private stopProductReporting(): void {
    if (getForcedErrorReportingStatus()) {
      this.logger.warn('Telemetry can not be disabled on this environment');
      return;
    }

    this.logger.debug('Analytics was disabled due to user preferences');
    this.isProductReportingActivated = false;
    this.stopProductReportingSession();
    this.unsubscribeFromProductTrackingEvents();
  }

  private async startProductReporting(trackingId: string = ''): Promise<void> {
    if (!isLoaded()) {
      return;
    }

    if (!isTelemetryEnabledAtCurrentEnvironment() || this.isProductReportingActivated) {
      this.telemetryLogger.warn('Telemetry is not enabled at this environment');
      return;
    }

    this.isProductReportingActivated = true;

    const {COUNTLY_ENABLE_LOGGING, VERSION, COUNTLY_API_KEY, COUNTLY_SERVER_URL} = Config.getConfig();

    // Initialize telemetry if it is not initialized yet
    if (!this.telemetryInitialized) {
      if (COUNTLY_API_KEY.length === 0) {
        this.telemetryLogger.error('Countly API key is not defined in the environment');
        return;
      }

      initialize({
        appVersion: VERSION,
        provider: {
          apiKey: COUNTLY_API_KEY,
          enableLogging: COUNTLY_ENABLE_LOGGING,
          serverUrl: COUNTLY_SERVER_URL,
          autoErrorTracking: false,
        },
      });

      this.telemetryLogger.info('Telemetry has been initialized with version', {
        version: VERSION,
        loggingEnabled: COUNTLY_ENABLE_LOGGING,
        appKey: COUNTLY_API_KEY,
      });

      this.telemetryInitialized = true;
    }

    const device_id = isTruthy(trackingId.length) ? trackingId : this.telemetryDeviceId;

    if (!isTruthy(device_id)) {
      this.telemetryLogger.error('Telemetry device id is not defined');
      return;
    }

    changeDeviceId(device_id);
    disableOfflineMode(device_id);

    this.telemetryLogger.info(`Telemetry tracking id is now ${device_id}`);

    this.startProductReportingSession();
    this.subscribeToProductEvents();
  }

  private isDomainAllowedForAnalytics(): boolean {
    const trackingParameter = getParameter(URLParameter.TRACKING);
    return typeof trackingParameter === 'boolean'
      ? trackingParameter
      : !EventTrackingRepository.CONFIG.USER_ANALYTICS.DISABLED_DOMAINS.some(domain => {
          if (includesString(window.location.hostname, domain)) {
            this.logger.debug(`Analytics is disabled for domain '${window.location.hostname}'`);
            return true;
          }
          this.logger.debug(`Analytics is enabled for domain '${window.location.hostname}'`);
          return false;
        });
  }

  private readonly stopProductReportingSession = (): void => {
    if (!isLoaded()) {
      this.telemetryLogger.warn('Telemetry is not available');
      return;
    }

    if (getForcedErrorReportingStatus()) {
      this.telemetryLogger.warn('Telemetry can not be disabled on this environment');
      return;
    }

    if (this.isProductReportingActivated) {
      endSession();
    }
  };

  private subscribeToProductEvents(): void {
    amplify.subscribe(
      WebAppEvents.ANALYTICS.EVENT,
      this,
      (eventName: string, segmentations?: ContributedSegmentations) => {
        this.trackProductReportingEvent(eventName, segmentations);
      },
    );

    const httpRetryReportingClient = this.apiClient.transport.http as unknown as HttpRetryReportingClient;
    const webSocketRetryReportingClient = this.apiClient.transport.ws as unknown as WebSocketRetryReportingClient;

    httpRetryReportingClient.on(HttpClient.TOPIC.ON_LONG_RUNNING_RETRY, this.onLongRunningRetry);
    webSocketRetryReportingClient.on(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, this.onLongRunningWebSocketRetry);

    amplify.subscribe(WebAppEvents.LIFECYCLE.SIGNED_OUT, this.stopProductReportingSession);
  }

  private readonly onLongRunningRetry = (retryDetails: LongRunningRetryDetails): void => {
    this.trackLongRunningRetry('api', retryDetails);
  };

  private readonly onLongRunningWebSocketRetry = (retryDetails: LongRunningRetryDetails): void => {
    this.trackLongRunningRetry('websocket', retryDetails);
  };

  private trackLongRunningRetry(transport: 'api' | 'websocket', retryDetails: LongRunningRetryDetails): void {
    this.trackProductReportingEvent(EventName.CONNECTIVITY.RETRYING_FOR_ONE_MINUTE, {
      [Segmentation.CONNECTIVITY.RETRY_COUNT]: retryDetails.retryCount,
      [Segmentation.CONNECTIVITY.RETRY_DURATION_IN_MILLISECONDS]: retryDetails.retryDurationInMilliseconds,
      [Segmentation.CONNECTIVITY.TRANSPORT]: transport,
    });
  }

  private startProductReportingSession(): void {
    if (!isLoaded()) {
      this.telemetryLogger.warn('Telemetry is not available');
      return;
    }

    if (this.isProductReportingActivated || getForcedErrorReportingStatus()) {
      beginSession();
      if (this.sendAppOpenEvent) {
        this.sendAppOpenEvent = false;
        this.trackProductReportingEvent(EventName.APP_OPEN);
      }
      this.telemetryLogger.info('Telemetry session has been started');
    }
  }

  private getUserData(): ContributedSegmentations {
    const segmentation: ContributedSegmentations = {
      [UserData.IS_TEAM]: this.teamState.isTeam(),
    };

    if (this.teamState.isTeam()) {
      segmentation[Segmentation.COMMON.TEAM_IS_ENTERPRISE] = this.teamState.isConferenceCallingEnabled();
      if (this.teamState.teamSize() >= TEAM_SIZE_THRESHOLD_VALUE) {
        const selfRole = this.teamState.selfRole();
        segmentation[Segmentation.COMMON.TEAM_USER_TYPE] = isTruthy(selfRole) ? selfRole.toString() : '';
        const teamId = this.teamState.team().id;
        if (isUndefined(teamId)) {
          throw new Error('Team tracking data is missing the team id');
        }
        segmentation[Segmentation.COMMON.TEAM_TEAM_ID] = teamId;
        segmentation[Segmentation.COMMON.TEAM_TEAM_SIZE] = this.teamState.teamSize();
      }
    } else {
      segmentation[Segmentation.COMMON.USER_CONTACTS] = this.userState.connectedUsers().length;
    }

    return segmentation;
  }

  private trackProductReportingEvent(eventName: string, customSegmentations?: ContributedSegmentations): void {
    if (!isLoaded()) {
      this.telemetryLogger.warn('Telemetry is not available');
      return;
    }

    if (this.isProductReportingActivated || getForcedErrorReportingStatus()) {
      const userData = this.getUserData();

      setUserData(userData);

      this.telemetryLogger.info(`Reporting user data for product event ${eventName}@${JSON.stringify(userData)}`);

      const segmentation = {
        [Segmentation.APP_OPEN.DESKTOP_APP]: getPlatform(),
        [Segmentation.APP_OPEN.APP_VERSION]: Config.getConfig().VERSION,
        [Segmentation.APP_OPEN.OS_VERSION]: navigator.userAgent,
        [Segmentation.APP_OPEN.IS_TEAM_MEMBER]: this.teamState.isTeam(),
        ...customSegmentations,
      };

      trackEvent({
        name: eventName,
        segmentation,
      });

      this.telemetryLogger.info(`Reporting product event ${eventName}@${JSON.stringify(segmentation)}`);

      // NOTE: This log is required by QA
      this.logger.info(`Reporting custom data for product event ${eventName}@${JSON.stringify(userData)}`);
      this.logger.info(`Reporting product event ${eventName}@${JSON.stringify(segmentation)}`);
    }
  }

  private unsubscribeFromProductTrackingEvents(): void {
    this.logger.debug('Unsubscribing from product tracking events');

    const httpRetryReportingClient = this.apiClient.transport.http as unknown as HttpRetryReportingClient;
    const webSocketRetryReportingClient = this.apiClient.transport.ws as unknown as WebSocketRetryReportingClient;

    httpRetryReportingClient.removeListener(HttpClient.TOPIC.ON_LONG_RUNNING_RETRY, this.onLongRunningRetry);
    webSocketRetryReportingClient.removeListener(
      WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY,
      this.onLongRunningWebSocketRetry,
    );

    amplify.unsubscribeAll(WebAppEvents.ANALYTICS.EVENT);
  }
}
