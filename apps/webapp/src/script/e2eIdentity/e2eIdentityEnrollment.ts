/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isArray, isNonEmptyString, isTruthy, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {SigninResponse} from 'oidc-client-ts';
import {container} from 'tsyringe';

import {CredentialType} from '@wireapp/core-crypto';

import {hasActiveCertificate, getActiveWireIdentity, isFreshMLSSelfClient} from './e2eIdentityVerification';
import {getEnrollmentStore} from './enrollment.store';
import {
  getEnrollmentTimer,
  getRemainingGracePeriodDelay,
  hasGracePeriodStartedForSelfClient,
} from './enrollmentTimer/enrollmentTimer';
import {MLSStatuses} from './mlsStatus';
import {getModalOptions, ModalType} from './modals/modals';
import {OIDCService} from './oidcService/oidcService';
import {OIDCServiceStore} from './oidcService/oidcServiceStorage';

import {TypedEventEmitter} from '../commons/typedEventEmitter/typedEventEmitter';
import {PrimaryModal} from '../components/modals/primaryModal';
import {removeCurrentModal} from '../components/modals/primaryModal/primaryModalState';
import type {E2EIServiceExternal} from '../core/messagingProtocols/mls/e2eIdentityService/e2eiServiceExternal';
import {LowPrecisionTaskScheduler} from '../core/util/lowPrecisionTaskScheduler/lowPrecisionTaskScheduler';
import {UserState} from '../repositories/user/userState';
import {Core} from '../service/coreSingleton';
import {translate} from '../util/localizerUtil/translate';
import {getLogger} from '../util/logger';
import {formatDelayTime, TIME_IN_MILLIS} from '../util/timeUtil';
import {removeUrlParameters} from '../util/urlUtil';
import {WebAppEvents} from '../webAppEvents';

const enrollmentProgressPollingIntervalInSeconds = 10;
type EnrollmentStore = ReturnType<typeof getEnrollmentStore>;
type EnrollmentTimerDelays = {nextReminderDelay: number; remainingGracePeriodDelay: number};

type E2EIHandlerParams = {
  readonly discoveryUrl: string;
  readonly gracePeriodInSeconds: number;
  readonly crlProxy?: string;
  readonly clock: Clock;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};

export type E2EIDeviceStatus = 'valid' | 'locked';
type Events = {
  deviceStatusUpdated: {status: E2EIDeviceStatus};
};

export type EnrollmentConfig = {
  discoveryUrl: string;
  gracePeriodInMs: number;
};

export class E2EIHandler extends TypedEventEmitter<Events> {
  private logger = getLogger('E2EIHandler');
  private static instance: E2EIHandler | null = null;
  private readonly core = container.resolve(Core);
  private readonly userState = container.resolve(UserState);
  #config?: EnrollmentConfig;
  private applicationClock?: Clock;
  private configuredFireAndForgetInvoker?: FireAndForgetInvoker;
  private oidcService?: OIDCService;
  public certificateTtl?: number;

  private get coreE2EIService(): E2EIServiceExternal {
    const e2eiService = this.core.service?.e2eIdentity;

    if (isUndefined(e2eiService)) {
      throw new Error('E2EI Service not available');
    }

    return e2eiService;
  }

  private get enrollmentStore(): EnrollmentStore {
    const selfUserId = this.userState.self()?.qualifiedId;

    if (isUndefined(selfUserId)) {
      throw new Error('Self user not found');
    }

    const enrollmentStore = getEnrollmentStore(selfUserId, this.core.clientId);
    return enrollmentStore;
  }

  private createOIDCService(): OIDCService {
    const key = this.core.key;
    const targetURL = OIDCServiceStore.get.targetURL();
    if (isUndefined(key) || !isNonEmptyString(targetURL)) {
      throw new Error('encryption key or targetURL not set');
    }
    return new OIDCService(key, targetURL);
  }

  /**
   * Get the singleton instance of GracePeriodTimer or create a new one
   * For the first time, params are required to create the instance
   * After that, params are optional and can be used to update the grace period timer
   * @param params The params to create the grace period timer
   * @returns The singleton instance of GracePeriodTimer
   */
  public static getInstance(): E2EIHandler {
    E2EIHandler.instance = E2EIHandler.instance ?? new E2EIHandler();
    return E2EIHandler.instance;
  }

  private get config(): EnrollmentConfig {
    if (isUndefined(this.#config)) {
      throw new Error('Trying to access config without initializing the E2EIHandler');
    }
    return this.#config;
  }

  private get clock(): Clock {
    if (isUndefined(this.applicationClock)) {
      throw new Error('Trying to access the clock without initializing the E2EIHandler');
    }

    return this.applicationClock;
  }

  private get fireAndForgetInvoker(): FireAndForgetInvoker {
    if (isUndefined(this.configuredFireAndForgetInvoker)) {
      throw new Error('Trying to invoke detached work before initializing the E2EIHandler');
    }

    return this.configuredFireAndForgetInvoker;
  }

  /**
   * Reset the instance
   */
  public static resetInstance(): void {
    E2EIHandler.instance = null;
  }

  /**
   * Returns true if the current instance has been configured with team settings params
   * @returns
   */
  public isE2EIEnabled(): boolean {
    return !isUndefined(this.#config);
  }

  /** will initialize the e2ei enrollment handler eventually triggering an enrollment flow if the device is a fresh new one */
  public async initialize({
    discoveryUrl,
    gracePeriodInSeconds,
    crlProxy,
    clock,
    fireAndForgetInvoker,
  }: E2EIHandlerParams): Promise<this> {
    this.applicationClock = clock;
    this.configuredFireAndForgetInvoker = fireAndForgetInvoker;
    const gracePeriodInMs = gracePeriodInSeconds * TIME_IN_MILLIS.SECOND;
    this.#config = {
      discoveryUrl,
      gracePeriodInMs,
    };

    await this.coreE2EIService.initialize(
      discoveryUrl,
      params => {
        return this.authenticateWithIdentityProvider(params);
      },
      {crlProxy},
    );

    const isFreshClient = await isFreshMLSSelfClient();

    if (await this.coreE2EIService.isEnrollmentInProgress()) {
      // If we have an enrollment in progress, we can just finish it (meaning we are coming back from an idp redirect)
      if (this.wasJustRedirected()) {
        // We should not allow to snooze the enorollment if the client is still fresh and the user is coming back from an idp redirect
        await this.enroll({snoozable: !isFreshClient});
      } else {
        // If we have an enrollment in progress but we are not coming back from an idp redirect, we need to clear the progress and start over
        await this.coreE2EIService.clearAllProgress();
        await this.startEnrollment(ModalType.ENROLL, !isFreshClient);
      }
    } else if (isFreshClient) {
      // When the user logs in to a new device in an environment that has e2ei enabled, they should be forced to enroll
      await this.startEnrollment(ModalType.ENROLL, false);
    }
    return this;
  }

  public wasJustRedirected(): boolean {
    const searchParams = new URLSearchParams(window.location.search);

    const {state, session_state, code} = new SigninResponse(searchParams);

    return isNonEmptyString(state) && isNonEmptyString(session_state) && isNonEmptyString(code);
  }

  public async hasGracePeriodStartedForSelfClient(): Promise<boolean> {
    const identity = await getActiveWireIdentity();
    return hasGracePeriodStartedForSelfClient(
      identity,
      this.enrollmentStore.get.e2eiActivatedAt(),
      this.config.gracePeriodInMs,
      this.clock,
    );
  }

  /**
   * Will initiate the timer that will regularly prompt the user to enroll (or to renew the certificate if it is about to expire)
   * - If the client is a brand new device (never logged in before) and the feature is enabled, the timer will start immediately, and the user will be forced to enroll
   * - If the client is an existing MLS device, and the E2EI feature was just activated, the timer will start immediately (but the grace period will be respected)
   * - If the client has already enrolled, but the cert is about to expire, they will be reminded to renew the certificate during the grace period
   * - If the client has already enrolled, and the cert has already expired, they will be forced to enroll
   * @returns the delay under which the next enrollment/renewal modal will be prompted
   */
  public async startTimers(): Promise<EnrollmentTimerDelays> {
    const clock = this.clock;
    // We store the first time the user was prompted with the enrollment modal
    const storedE2eActivatedAt = this.enrollmentStore.get.e2eiActivatedAt();
    const e2eActivatedAt = isTruthy(storedE2eActivatedAt) ? storedE2eActivatedAt : clock.currentUnixEpochMilliseconds;
    this.enrollmentStore.store.e2eiActivatedAt(e2eActivatedAt);

    const timerKey = 'enrollmentTimer';
    const identity = await getActiveWireIdentity();

    const isNotActivated = identity?.status === MLSStatuses.NOT_ACTIVATED;
    const isBasicDevice = identity?.credentialType === CredentialType.Basic;
    const isFirstE2EIActivation =
      !isTruthy(storedE2eActivatedAt) && (isUndefined(identity) || isNotActivated || isBasicDevice);

    const {firingDate: computedFiringDate, isSnoozable} = getEnrollmentTimer(
      identity,
      e2eActivatedAt,
      this.config.gracePeriodInMs,
      clock,
    );

    const task = async (isSnoozable: boolean): Promise<void> => {
      await this.processEnrollmentUponExpiry(isSnoozable, () => {
        return this.enrollmentStore.clear.timer();
      });
    };

    const storedFiringDate = this.enrollmentStore.get.timer();
    let firingDate = computedFiringDate;
    if (isFirstE2EIActivation) {
      firingDate = clock.currentUnixEpochMilliseconds;
    } else if (isTruthy(storedFiringDate)) {
      firingDate = storedFiringDate;
    }
    this.enrollmentStore.store.timer(firingDate);

    if (firingDate <= clock.currentUnixEpochMilliseconds) {
      // We want to automatically trigger the enrollment modal if it's a devices in team that just activated e2eidentity
      // Or if the timer is supposed to fire now
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await task(isSnoozable);
      });
    } else {
      LowPrecisionTaskScheduler.addTask({
        fireAndForgetInvoker: this.fireAndForgetInvoker,
        key: timerKey,
        task: () => {
          const {isSnoozable} = getEnrollmentTimer(identity, e2eActivatedAt, this.config.gracePeriodInMs, clock);
          return task(isSnoozable);
        },
        firingDate: firingDate,
        intervalDelay: TIME_IN_MILLIS.SECOND * enrollmentProgressPollingIntervalInSeconds,
      });
    }
    return {
      nextReminderDelay: firingDate - clock.currentUnixEpochMilliseconds,
      remainingGracePeriodDelay: getRemainingGracePeriodDelay(
        identity,
        e2eActivatedAt,
        this.config.gracePeriodInMs,
        clock,
      ),
    };
  }

  private async processEnrollmentUponExpiry(snoozable: boolean, onUserAction: () => void): Promise<void> {
    const hasCertificate = await hasActiveCertificate();
    const enrollmentType = hasCertificate ? ModalType.CERTIFICATE_RENEWAL : ModalType.ENROLL;
    this.emit('deviceStatusUpdated', {status: snoozable ? 'valid' : 'locked'});
    await this.startEnrollment(enrollmentType, snoozable, onUserAction);
  }

  /**
   * Used to clean the state/storage after a failed run
   */
  private async cleanUp(includeOidcServiceUserData: boolean): Promise<void> {
    // Remove the url parameters of the failed enrolment
    removeUrlParameters();
    // Clear the oidc service progress
    this.oidcService = this.createOIDCService();
    await this.oidcService.clearProgress(includeOidcServiceUserData);
    // Clear the e2e identity progress
    await this.coreE2EIService.clearAllProgress();
  }

  /**
   * Authenticates the user against the identity provider during the X509 credential acquisition.
   *
   * CoreCrypto calls this through `PkiEnvironmentHooks.authenticate`: either before redirecting the
   * user to the identity provider, or once the user comes back from it. In the first case the
   * redirect interrupts the flow, in the second case the id token is returned.
   */
  private async authenticateWithIdentityProvider({
    idp,
    keyAuth,
    acmeAudience,
  }: {
    idp: string;
    keyAuth: string;
    acmeAudience: string;
  }): Promise<string> {
    OIDCServiceStore.store.targetURL(idp);
    const oidcService = this.createOIDCService();

    if (this.wasJustRedirected()) {
      const userData = await oidcService.getUser();
      const idToken = userData?.id_token;
      if (!isNonEmptyString(idToken)) {
        throw new Error('No id token received from the identity provider');
      }
      return idToken;
    }

    // For now we cannot do silent login as keycloak refresh token extension is not supported
    // We can fix this condition when the plugin is enabled on keycloak
    await oidcService.authenticate(keyAuth, acmeAudience, false);

    // `signinRedirect` navigates away from the application, so this is only reached if the
    // identity provider never redirected the user.
    throw new Error('No user data received from the identity provider');
  }

  public async enroll({
    snoozable = true,
    resetTimers = false,
  }: {snoozable?: boolean; resetTimers?: boolean} = {}): Promise<void> {
    if (resetTimers) {
      this.enrollmentStore.clear.timer();
    }

    try {
      // Notify user about E2EI enrolment in progress
      const isCertificateRenewal = await hasActiveCertificate();
      this.showLoadingMessage();

      const displayName = this.userState.self()?.name();
      const handle = this.userState.self()?.username();
      const teamId = this.userState.self()?.teamId;
      // If the user has no username or handle, we cannot enroll
      if (!isNonEmptyString(displayName) || !isNonEmptyString(handle) || !isNonEmptyString(teamId)) {
        throw new Error('Username, handle or teamId not found');
      }

      await this.core.enrollE2EI({
        discoveryUrl: this.config.discoveryUrl,
        displayName,
        handle,
        teamId,
        certificateTtl: this.certificateTtl,
        getAllConversations: async () => {
          if (isUndefined(this.core.service)) {
            return [];
          }
          const conversations = await this.core.service.conversation.getConversations();

          if (!isArray(conversations.found)) {
            return [];
          }

          return conversations.found
            .filter(conversation => {
              return isNonEmptyString(conversation.group_id);
            })
            .map(({group_id}) => {
              if (!isNonEmptyString(group_id)) {
                throw new Error('An MLS conversation is missing its group id');
              }

              return {group_id};
            });
        },
      });

      // Notify user about E2EI enrolment success
      // This setTimeout is needed because there was a timing with the success modal and the loading modal
      setTimeout(removeCurrentModal, 0);

      // clear the oidc service progress/data and successful enrolment
      await this.cleanUp(false);
      this.emit('deviceStatusUpdated', {status: 'valid'});

      if (isCertificateRenewal) {
        await this.startTimers();
      }

      await this.showSuccessMessage(isCertificateRenewal);
    } catch (error: unknown) {
      this.logger.error('E2EI enrollment failed', {error});

      setTimeout(removeCurrentModal, 0);
      await this.showErrorMessage(snoozable);
    }
  }

  private showLoadingMessage(isCertificateRenewal = false): void {
    const {modalOptions, modalType} = getModalOptions(
      {
        type: ModalType.LOADING,
        hideClose: true,
        extraParams: {
          isRenewal: isCertificateRenewal,
        },
      },
      translate,
    );
    PrimaryModal.show(modalType, modalOptions, undefined, translate);
  }

  private async showSuccessMessage(isCertificateRenewal = false): Promise<void> {
    return new Promise<void>(resolve => {
      const {modalOptions, modalType} = getModalOptions(
        {
          type: ModalType.SUCCESS,
          hideClose: false,
          extraParams: {
            isRenewal: isCertificateRenewal,
          },
          primaryActionFn: resolve,
          secondaryActionFn: () => {
            amplify.publish(WebAppEvents.PREFERENCES.MANAGE_DEVICES);
            resolve();
          },
        },
        translate,
      );
      PrimaryModal.show(modalType, modalOptions, undefined, translate);
    });
  }

  private async showErrorMessage(snoozable: boolean): Promise<void> {
    // Remove the url parameters of the failed enrolment
    removeUrlParameters();
    // Clear the oidc service progress
    await this.oidcService?.clearProgress();
    // Clear the e2e identity progress
    await this.coreE2EIService.clearAllProgress();

    return new Promise<void>(resolve => {
      const {modalOptions, modalType} = getModalOptions(
        {
          type: ModalType.ERROR,
          hideClose: true,
          hideSecondary: !snoozable,
          primaryActionFn: async () => {
            await this.enroll({snoozable});
            resolve();
          },
          secondaryActionFn: async () => {
            const {nextReminderDelay, remainingGracePeriodDelay} = await this.startTimers();
            if (nextReminderDelay > 0) {
              this.showSnoozeConfirmationModal(remainingGracePeriodDelay);
            }
            resolve();
          },
          extraParams: {
            isGracePeriodOver: !snoozable,
          },
        },
        translate,
      );

      PrimaryModal.show(modalType, modalOptions, undefined, translate);
    });
  }

  private async startEnrollment(
    modalType: ModalType.ENROLL | ModalType.CERTIFICATE_RENEWAL,
    snoozable: boolean,
    onUserAction?: () => void,
  ): Promise<void> {
    return new Promise<void>(resolve => {
      const {modalOptions, modalType: determinedModalType} = getModalOptions(
        {
          hideSecondary: !snoozable,
          primaryActionFn: async () => {
            onUserAction?.();
            await this.enroll({snoozable});
            resolve();
          },
          secondaryActionFn: async () => {
            onUserAction?.();
            const {nextReminderDelay, remainingGracePeriodDelay} = await this.startTimers();
            if (nextReminderDelay > 0) {
              this.showSnoozeConfirmationModal(remainingGracePeriodDelay);
            }
            resolve();
          },
          extraParams: {
            isGracePeriodOver: !snoozable,
          },
          type: modalType,
          hideClose: true,
        },
        translate,
      );
      PrimaryModal.show(determinedModalType, modalOptions, undefined, translate);
    });
  }

  private showSnoozeConfirmationModal(delay: number): void {
    // Show the modal with the provided modal type
    const {modalOptions, modalType: determinedModalType} = getModalOptions(
      {
        type: ModalType.SNOOZE_REMINDER,
        hideClose: true,
        extraParams: {
          delayTime: formatDelayTime(delay, translate),
        },
      },
      translate,
    );
    PrimaryModal.show(determinedModalType, modalOptions, undefined, translate);
  }
}
