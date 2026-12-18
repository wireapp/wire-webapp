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

import '../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../test/vitest/reactActTestSetup';
import '../../../test/vitest/reactCleanupTestSetup';

import {waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, type MockInstance, vi} from 'vitest';
import {CredentialType} from '@wireapp/core-crypto';
import {LowPrecisionTaskScheduler} from '../core/util/lowPrecisionTaskScheduler/lowPrecisionTaskScheduler';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {noop} from 'noop-esm';
import {task} from 'true-myth';
import {container} from 'tsyringe';

import '../../../test/runnerFixtures/e2eIdentityEnrollment.mocks';

import {PrimaryModal} from '../components/modals/primaryModal';
import {usePrimaryModalState} from '../components/modals/primaryModal/primaryModalState';
import {PrimaryModalType} from '../components/modals/primaryModal/primaryModalTypes';
import {ConversationState} from '../repositories/conversation/conversationState';
import {Conversation} from '../repositories/entity/conversation';
import {User} from '../repositories/entity/user/user';
import {UserState} from '../repositories/user/userState';
import {Core} from '../service/coreSingleton';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../commons/util/testUtils';
import {createFireAndForgetInvokerForTest, requireValueForTest} from '../page/testSupport/rootContextTestSupport';
import * as supportsMls from '../browser/supportsMls';

import {E2EIHandler} from './e2eIdentityEnrollment';
import * as e2eIdentityVerification from './e2eIdentityVerification';
import {getEnrollmentStore} from './enrollment.store';
import {MLSStatuses} from './mlsStatus';
import {OIDCServiceStore} from './oidcService/oidcServiceStorage';
import type {WireIdentity} from './e2eIdentityVerification';
import {translateForTest} from '../util/test/translateForTest';
import {createCoreTestFixture} from '../util/test/createCoreTestFixture';
import {CONVERSATION_PROTOCOL} from '../apiClient/team/feature/featureList.types';

const generateWireIdentity = (
  selfClientId: string,
  credentialType: CredentialType = CredentialType.X509,
  status: MLSStatuses = MLSStatuses.NOT_ACTIVATED,
): WireIdentity => {
  return {
    x509Identity: {
      certificate: '',
      displayName: 'John Doe',
      domain: 'domain',
      handle: 'johndoe',
      notAfter: new Date(0),
      notBefore: new Date(0),
      serialNumber: '',
    },
    thumbprint: '',
    credentialType,
    status,
    clientId: selfClientId,
    deviceId: selfClientId,
    qualifiedUserId: {id: 'userId', domain: 'domain'},
  };
};

describe('E2EIHandler', () => {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_700_000_000_000_000n});
  const params = {
    discoveryUrl: 'http://example.com',
    fireAndForgetInvoker: createFireAndForgetInvokerForTest(),
    gracePeriodInSeconds: 30,
    clock,
  };
  const user = new User('userId', 'domain', translateForTest);
  user.name('John Doe');
  user.username('johndoe');
  user.teamId = 'team';

  const selfClientId = 'clientId';

  let coreMock: Core;
  let modalMock: MockInstance<typeof PrimaryModal.show>;
  let primaryModalStateBeforeTest: ReturnType<typeof usePrimaryModalState.getState>;
  let browserURLBeforeTest: string;
  let browserHistoryStateBeforeTest: unknown;
  let targetURLBeforeTest: string | null;
  function getE2EIServiceForTest(): NonNullable<NonNullable<typeof coreMock.service>['e2eIdentity']> {
    return requireValueForTest(requireValueForTest(coreMock.service).e2eIdentity);
  }
  const setWindowSearch = (search: string): void => {
    const searchPrefix = search ? `?${search}` : '';
    window.history.replaceState({}, '', `/${searchPrefix}`);
  };

  async function completeCurrentEnrollmentModalForTest(): Promise<void> {
    const modalOptions = modalMock.mock.lastCall?.[1];
    if (modalOptions === undefined) {
      throw new Error('Expected the enrollment modal to be shown');
    }

    const secondaryActions = modalOptions.secondaryAction;
    const snoozeAction = Array.isArray(secondaryActions) ? secondaryActions[0]?.action : secondaryActions?.action;
    if (snoozeAction !== undefined) {
      await snoozeAction();
      return;
    }

    const primaryAction = modalOptions.primaryAction?.action;
    if (primaryAction === undefined) {
      throw new Error('Expected the forced enrollment modal to have a primary action');
    }

    const enrollmentCompletion = Promise.resolve(primaryAction());
    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledTimes(3);
    });

    const successAction = modalMock.mock.lastCall?.[1].primaryAction?.action;
    if (successAction === undefined) {
      throw new Error('Expected the successful enrollment modal to have a primary action');
    }

    await successAction();
    await enrollmentCompletion;
  }

  beforeEach(() => {
    primaryModalStateBeforeTest = usePrimaryModalState.getState();
    browserURLBeforeTest = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    browserHistoryStateBeforeTest = window.history.state;
    targetURLBeforeTest = OIDCServiceStore.get.targetURL();
    window.history.replaceState(
      browserHistoryStateBeforeTest,
      '',
      `${window.location.pathname}${window.location.hash}`,
    );

    const enrollmentStore = getEnrollmentStore(user.qualifiedId, selfClientId);
    enrollmentStore.clear.deviceCreatedAt();
    enrollmentStore.clear.timer();
    OIDCServiceStore.clear.targetURL();

    coreMock = createCoreTestFixture({
      key: new Uint8Array(),
      clientId: selfClientId,
      backendFeatures: {domain: 'domain'},
      enrollE2EI: vi.fn(),
      service: {
        e2eIdentity: {
          initialize: vi.fn(),
          isEnrollmentInProgress: vi.fn(),
          isFreshMLSSelfClient: vi.fn().mockReturnValue(task.resolve(false)),
          clearAllProgress: vi.fn(),
          getDevicesIdentities: vi.fn(),
          getAllGroupUsersIdentities: vi.fn().mockResolvedValue(new Map()),
          isE2EIEnabled: vi.fn(),
        },
        conversation: {getMLSSelfConversation: vi.fn()},
      },
    });
    container.registerInstance(Core, coreMock);
    // Reset the singleton instance before each test
    E2EIHandler.resetInstance();
    // Clear all mocks before each test
    vi.clearAllMocks();

    vi.spyOn(LowPrecisionTaskScheduler, 'addTask').mockImplementation(noop);
    vi.spyOn(supportsMls, 'supportsMLS').mockReturnValue(true);
    vi.spyOn(container.resolve(UserState), 'self').mockReturnValue(user);
    modalMock = vi.spyOn(PrimaryModal, 'show');

    OIDCServiceStore.store.targetURL('http://example.com');
  });

  afterEach(() => {
    E2EIHandler.resetInstance();
    container.clearInstances();
    vi.restoreAllMocks();
    usePrimaryModalState.setState(primaryModalStateBeforeTest, true);

    const enrollmentStore = getEnrollmentStore(user.qualifiedId, selfClientId);
    enrollmentStore.clear.deviceCreatedAt();
    enrollmentStore.clear.timer();

    if (targetURLBeforeTest === null) {
      OIDCServiceStore.clear.targetURL();
    } else {
      OIDCServiceStore.store.targetURL(targetURLBeforeTest);
    }

    window.history.replaceState(browserHistoryStateBeforeTest, '', browserURLBeforeTest);
  });

  it('should create instance with valid params', async () => {
    const instance = E2EIHandler.getInstance();
    expect(instance).toBeInstanceOf(E2EIHandler);
  });

  it('should always return the same instance', async () => {
    const instance1 = E2EIHandler.getInstance();
    const instance2 = E2EIHandler.getInstance();
    expect(instance1).toBe(instance2);
  });

  it('should trigger an initial enrollement when device is a fresh new one', async () => {
    await E2EIHandler.getInstance().initialize(params);
    expect(coreMock.service?.e2eIdentity?.initialize).toHaveBeenCalled();
  });

  it('forwards the CRL proxy to the core E2EI service', async () => {
    const crlProxy = 'https://proxy.example.test/proxyCrl';

    await E2EIHandler.getInstance().initialize({...params, crlProxy});

    expect(getE2EIServiceForTest().initialize).toHaveBeenCalledWith('http://example.com', expect.any(Function), {
      crlProxy,
    });
  });

  it('does nothing if there is not enrollment in progress and device is alreaady enrolled', async () => {
    vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
    vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
    const enrollPromise = E2EIHandler.getInstance().initialize(params);

    expect(modalMock).not.toHaveBeenCalled();

    return enrollPromise;
  });

  it('stops initialization without enrollment or progress cleanup when freshness is unknown', async () => {
    const lookupError = new Error('Client lookup unavailable');
    const service = getE2EIServiceForTest();
    vi.spyOn(service, 'isFreshMLSSelfClient').mockReturnValue(task.reject(lookupError));
    vi.spyOn(service, 'isEnrollmentInProgress').mockResolvedValue(true);

    await expect(E2EIHandler.getInstance().initialize(params)).rejects.toBe(lookupError);
    expect(modalMock).not.toHaveBeenCalled();
    expect(coreMock.enrollE2EI).not.toHaveBeenCalled();
    expect(service.clearAllProgress).not.toHaveBeenCalled();
  });

  it('trigger an enrollment when instantiated with a fresh new MLS device', async () => {
    vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(true));
    const enrollPromise = E2EIHandler.getInstance().initialize(params);
    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.ACKNOWLEDGE,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.settingsChanged.headline.alt'})}),
        undefined,
        expect.any(Function),
      );
    });

    // Trigger the user clicking the get certificate button
    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.ACKNOWLEDGE,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.done.headline'})}),
        undefined,
        expect.any(Function),
      );
    });

    // Trigger the user clicking the OK button after successful enrollment
    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    return enrollPromise;
  });

  it('continues in progress enrollment', async () => {
    vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(true);

    // mock window search params (code, session_state, state)
    const searchParams = new URLSearchParams();
    searchParams.append('code', 'CODE');
    searchParams.append('session_state', 'SESSION_STATE');
    searchParams.append('state', 'STATE');

    setWindowSearch(searchParams.toString());

    const enrollPromise = E2EIHandler.getInstance().initialize(params);
    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.LOADING,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.inProgress.headline'})}),
        undefined,
        expect.any(Function),
      );
    });

    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.ACKNOWLEDGE,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.done.headline'})}),
        undefined,
        expect.any(Function),
      );
    });

    // Trigger the user clicking the OK button after successful enrollment
    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    return enrollPromise;
  });

  it('starts from scratch if returned to app without auth params', async () => {
    vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(true));
    vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(true);

    // mock window search params (code, session_state, state)
    setWindowSearch('');

    const enrollPromise = E2EIHandler.getInstance().initialize(params);

    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.ACKNOWLEDGE,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.settingsChanged.headline.alt'})}),
        undefined,
        expect.any(Function),
      );
    });

    // Trigger the user clicking the get certificate button
    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.ACKNOWLEDGE,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.done.headline'})}),
        undefined,
        expect.any(Function),
      );
    });

    // Trigger the user clicking the OK button after successful enrollment
    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    return enrollPromise;
  });

  it('shows the error modal without the snooze option after enrollment failed and the client is fresh', async () => {
    vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(true));
    vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(true);
    vi.spyOn(coreMock, 'enrollE2EI').mockRejectedValue(new Error('OIDC Error'));

    const handler = E2EIHandler.getInstance();

    // mock window search params (code, session_state, state)
    const searchParams = new URLSearchParams();
    searchParams.append('code', 'CODE');
    searchParams.append('session_state', 'SESSION_STATE');
    searchParams.append('state', 'STATE');

    setWindowSearch(searchParams.toString());

    const enrollPromise = handler.initialize(params);

    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.ACKNOWLEDGE,
        expect.objectContaining({text: expect.objectContaining({title: 'acme.error.headline'})}),
        undefined,
        expect.any(Function),
      );
      expect(modalMock).not.toHaveBeenCalledWith(
        PrimaryModalType.CONFIRM,
        expect.objectContaining({secondaryAction: expect.objectContaining({text: 'acme.error.button.secondary'})}),
        undefined,
        expect.any(Function),
      );
    });

    vi.spyOn(handler, 'enroll').mockImplementation(() => {
      return Promise.resolve();
    });

    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    return enrollPromise;
  });

  it('shows the error modal with the snooze option after enrollment failed and the client is an e2ei client already', async () => {
    vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
    vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(true);
    vi.spyOn(coreMock, 'enrollE2EI').mockRejectedValue(new Error('OIDC Error'));

    const handler = E2EIHandler.getInstance();

    // mock window search params (code, session_state, state)
    const searchParams = new URLSearchParams();
    searchParams.append('code', 'CODE');
    searchParams.append('session_state', 'SESSION_STATE');
    searchParams.append('state', 'STATE');

    setWindowSearch(searchParams.toString());

    const enrollPromise = handler.initialize(params);

    await waitFor(() => {
      expect(modalMock).toHaveBeenCalledWith(
        PrimaryModalType.CONFIRM,
        expect.objectContaining({
          text: expect.objectContaining({title: 'acme.error.headline'}),
          secondaryAction: expect.objectContaining({text: 'acme.error.button.secondary'}),
        }),
        undefined,
        expect.any(Function),
      );
    });

    vi.spyOn(handler, 'enroll').mockImplementation(() => {
      return Promise.resolve();
    });

    modalMock.mock.lastCall?.[1].primaryAction?.action?.();

    return enrollPromise;
  });

  it('registers a renew timer when device is enrolled', async () => {
    const conversationState = container.resolve(ConversationState);
    vi.spyOn(conversationState, 'getSelfMLSConversation').mockReturnValue(
      new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest) as any,
    );

    const enrollmentStore = getEnrollmentStore({id: 'userId', domain: 'domain'}, 'clientId');
    enrollmentStore.store.e2eiActivatedAt(clock.currentUnixEpochMilliseconds);

    vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
    vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
    vi.spyOn(
      requireValueForTest(requireValueForTest(coreMock.service).conversation),
      'getMLSSelfConversation',
    ).mockResolvedValue({group_id: 'groupId'} as any);

    const taskMock = vi.spyOn(LowPrecisionTaskScheduler, 'addTask');

    const instance = await E2EIHandler.getInstance().initialize(params);

    await instance.startTimers();

    expect(taskMock).toHaveBeenCalledWith(expect.objectContaining({key: 'enrollmentTimer'}));
  });

  describe('startTimers()', () => {
    it.each([0, NaN, -1, 1])(
      'preserves persisted activation timestamp truthiness for %p',
      async storedActivationMilliseconds => {
        vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
        vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
        vi.spyOn(e2eIdentityVerification, 'getActiveWireIdentity').mockResolvedValue(undefined);
        const instance = await E2EIHandler.getInstance().initialize(params);
        const enrollmentStore = getEnrollmentStore(user.qualifiedId, selfClientId);
        enrollmentStore.store.e2eiActivatedAt(storedActivationMilliseconds);

        await instance.startTimers();

        const expectedActivationMilliseconds = [0, NaN].includes(storedActivationMilliseconds)
          ? clock.currentUnixEpochMilliseconds
          : storedActivationMilliseconds;
        expect(enrollmentStore.get.e2eiActivatedAt()).toBe(expectedActivationMilliseconds);
      },
    );

    it.each([0, NaN, -1, 1])(
      'preserves persisted firing timestamp truthiness for %p',
      async storedFiringMilliseconds => {
        vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
        vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
        vi.spyOn(e2eIdentityVerification, 'getActiveWireIdentity').mockResolvedValue(undefined);
        const instance = await E2EIHandler.getInstance().initialize(params);
        const enrollmentStore = getEnrollmentStore(user.qualifiedId, selfClientId);
        enrollmentStore.store.e2eiActivatedAt(clock.currentUnixEpochMilliseconds);
        enrollmentStore.store.timer(storedFiringMilliseconds);

        const actualTimer = await instance.startTimers();

        const expectedReminderDelayMilliseconds = [0, NaN].includes(storedFiringMilliseconds)
          ? params.gracePeriodInSeconds * 1000
          : storedFiringMilliseconds - clock.currentUnixEpochMilliseconds;
        expect(actualTimer.nextReminderDelay).toBe(expectedReminderDelayMilliseconds);
      },
    );

    it('should reset the timer after user interaction with modal', async () => {
      vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
      vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
      vi.spyOn(e2eIdentityVerification, 'getActiveWireIdentity').mockResolvedValue(
        generateWireIdentity(selfClientId, CredentialType.Basic, MLSStatuses.VALID),
      );

      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
      const instance = await E2EIHandler.getInstance().initialize({...params, fireAndForgetInvoker});
      await instance.startTimers();

      const enrollmentStore = getEnrollmentStore(user.qualifiedId, selfClientId);

      const mockedFireDate = clock.currentUnixEpochMilliseconds + 1000;

      enrollmentStore.store.timer(mockedFireDate);
      vi.spyOn(enrollmentStore.clear, 'timer');

      expect(enrollmentStore.get.timer()).toEqual(mockedFireDate);

      const secondaryActions = modalMock.mock.calls[0][1].secondaryAction;
      const action = Array.isArray(secondaryActions) ? secondaryActions[0].action : secondaryActions?.action;
      await action?.();

      await waitFor(() => {
        expect(enrollmentStore.get.timer()).not.toEqual(mockedFireDate);
      });

      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);

      return instance;
    });

    describe('should start enrollment for existing devices', () => {
      it('with a basic credential type', async () => {
        vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
        vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
        vi.spyOn(e2eIdentityVerification, 'getActiveWireIdentity').mockResolvedValue(
          generateWireIdentity(selfClientId, CredentialType.Basic, MLSStatuses.VALID),
        );

        const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
        const instance = await E2EIHandler.getInstance().initialize({...params, fireAndForgetInvoker});

        const taskSchedulerMock = vi.spyOn(LowPrecisionTaskScheduler, 'addTask');
        const primaryModalMock = vi.spyOn(PrimaryModal, 'show');

        await instance.startTimers();

        expect(taskSchedulerMock).not.toHaveBeenCalled();
        expect(primaryModalMock).toHaveBeenCalled();

        await completeCurrentEnrollmentModalForTest();
        await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
      });

      it('without existing WireIdentity', async () => {
        vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
        vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
        vi.spyOn(e2eIdentityVerification, 'getActiveWireIdentity').mockResolvedValue(undefined);

        const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
        const instance = await E2EIHandler.getInstance().initialize({...params, fireAndForgetInvoker});

        const taskSchedulerMock = vi.spyOn(LowPrecisionTaskScheduler, 'addTask');
        const primaryModalMock = vi.spyOn(PrimaryModal, 'show');

        await instance.startTimers();

        expect(taskSchedulerMock).not.toHaveBeenCalled();
        expect(primaryModalMock).toHaveBeenCalled();

        await completeCurrentEnrollmentModalForTest();
        await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
      });

      it('with pristine WireIdentity', async () => {
        vi.spyOn(getE2EIServiceForTest(), 'isEnrollmentInProgress').mockResolvedValue(false);
        vi.spyOn(getE2EIServiceForTest(), 'isFreshMLSSelfClient').mockReturnValue(task.resolve(false));
        vi.spyOn(e2eIdentityVerification, 'getActiveWireIdentity').mockResolvedValue(
          generateWireIdentity(selfClientId, CredentialType.X509),
        );

        const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
        const instance = await E2EIHandler.getInstance().initialize({...params, fireAndForgetInvoker});

        const taskSchedulerMock = vi.spyOn(LowPrecisionTaskScheduler, 'addTask');
        const primaryModalMock = vi.spyOn(PrimaryModal, 'show');

        await instance.startTimers();

        expect(taskSchedulerMock).not.toHaveBeenCalled();
        expect(primaryModalMock).toHaveBeenCalled();

        await completeCurrentEnrollmentModalForTest();
        await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
      });
    });
  });
});
