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

import {
  fn as fnForTest,
  restoreAllMocks,
  spyOn as spyOnForTest,
  type Mock,
  type MockedFunction,
  type MockInstance,
} from '@vitest/spy';

import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import type {Clock} from '@enormora/clock/clock';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {isUndefined} from '@sindresorhus/is';
import {DefaultConversationRoleName} from '../../apiClient/conversation/conversationRole';
import {CONVERSATION_EVENT} from '../../apiClient/event/conversationEvent';
import {Calling, GenericMessage} from '@wireapp/protocol-messaging';
import type {CallConfigData} from '../../apiClient/account/callConfigData';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {amplify} from 'amplify';
import type axios from 'axios';
import 'jsdom-worker';
import ko, {Subscription} from 'knockout';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';

import {
  CALL_TYPE,
  CONV_TYPE,
  ERROR,
  getAvsInstance,
  LOG_LEVEL,
  QUALITY,
  REASON,
  STATE as CALL_STATE,
  VIDEO_STATE,
  Wcall,
  type WcallAudioCbrChangeHandler,
} from '@wireapp/avs';
import {Runtime} from '../../commons/util/runtime';
import {WebAppEvents} from '../../webAppEvents';

import {PrimaryModal} from '../../components/modals/primaryModal';
import {Conversation} from '../entity/conversation';
import {CryptographyMapper} from '../cryptography/cryptographyMapper';
import {User} from '../entity/user/user';
import {CallingEvent} from '../event/callingEvent';
import {CALL, CONVERSATION as CLIENT_CONVERSATION} from '../event/client';
import {EventRepository} from '../event/eventRepository';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {MediaType} from '../media/mediaType';
import {UserRepository} from '../user/userRepository';
import type {ServerTimeHandler} from '../../time/serverTimeHandler';
import {TestFactory} from '../../../../test/helper/testFactory';
import {captureAmplifySubscriptionsForTest} from '../../../../test/helper/captureAmplifySubscriptionsForTest';
import {createUuid} from '../../util/uuid';

import {Call} from './call';
import {CallingRepository, MediaStreamQuery, setupDetachedWindowExternalLinksClick} from './callingRepository';
import {CallingViewMode, CallState, MuteState} from './callState';
import {type NetworkQuality, UNKNOWN_NETWORK_QUALITY} from './calling.schema';
import {NETWORK_QUALITY_INTERVAL_STORAGE_KEY, type NetworkQualityInterval} from './networkQualityInterval';
import {NETWORK_STATS_HISTORY_WINDOW_MS} from './networkStatsHistory';
import assert from 'node:assert';

import {parseSerializedCallingMessage} from './callingMessage.schema';
import {CALL_MESSAGE_TYPE} from './enum/callMessageType';
import {LEAVE_CALL_REASON} from './enum/leaveCallReason';
import {Participant} from './participant';
import {useActiveWindowState} from '../../hooks/useActiveWindow';

import {buildMediaDevicesHandler, createConversation, createSelfParticipant} from '../../auth/util/test/testUtil';
import {Core} from '../../service/coreSingleton';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';
import {Warnings} from '../../viewModel/warningsContainer';
import {z} from 'zod';
import {translateForTest} from '../../util/test/translateForTest';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../commons/util/testUtils';
import {MessageRepository} from '../conversation/messageRepository';
import {MediaStreamHandler} from '../media/mediaStreamHandler';
import {MediaDevicesHandler} from '../media/mediaDevicesHandler';
import {BackgroundEffectsHandler, ReleasableMediaStream} from '../media/backgroundEffectsHandler';
import {APIClient} from '../../service/apiClientSingleton';
import {ConversationState} from '../conversation/conversationState';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {BackgroundEffectSelection} from '../media/videoBackgroundEffects';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {NoAudioInputError} from '../../error/noAudioInputError';
import {EventName} from '../tracking/eventName';
import {Segmentation} from '../tracking/segmentation';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'useRealTimers' | 'advanceTimersByTime'>;
type CallingRepositoryTestResourceHooks = {
  readonly afterAll: (callback: () => void) => void;
  readonly afterEach: (callback: () => void) => void;
  readonly beforeEach: (callback: () => void) => void;
};

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

registerCallCanvasContextForTest({afterEach, beforeEach});

const mediaTracksCreatedForTest = new Set<MediaStreamTrack>();
const mediaStreamsCreatedForTest = new Set<MediaStream>();
const originalMediaStreamConstructor = window.MediaStream;
const mediaStreamConstructorForTest = new Proxy(originalMediaStreamConstructor, {
  construct(mediaStreamConstructor, constructorArguments) {
    const mediaStream = Reflect.construct(mediaStreamConstructor, constructorArguments) as MediaStream;
    mediaStreamsCreatedForTest.add(mediaStream);

    return mediaStream;
  },
});
const intervalHandlesCreatedForTest = new Set<ReturnType<typeof setInterval>>();
const callingRepositorySubscriptionDisposersForTest = new Set<() => void>();
const callingRepositorySubscriptionDisposersForSuite = new Set<() => void>();
let isCallingRepositoryTestActive = false;
let setIntervalSpy: MockInstance | undefined;

function registerCallingRepositoryTestResourceCleanup(options: CallingRepositoryTestResourceHooks): void {
  const {afterAll, afterEach, beforeEach} = options;

  beforeEach(() => {
    isCallingRepositoryTestActive = true;
    window.MediaStream = mediaStreamConstructorForTest;
    const originalSetInterval = globalThis.setInterval;
    setIntervalSpy = spyOnForTest(globalThis, 'setInterval').mockImplementation((...invocationArguments) => {
      const intervalHandle = Reflect.apply(originalSetInterval, globalThis, invocationArguments) as ReturnType<
        typeof setInterval
      >;
      intervalHandlesCreatedForTest.add(intervalHandle);

      return intervalHandle;
    });
  });

  afterEach(() => {
    disposeCallingRepositorySubscriptionsForTest(callingRepositorySubscriptionDisposersForTest);
    isCallingRepositoryTestActive = false;

    for (const mediaStream of mediaStreamsCreatedForTest) {
      for (const mediaTrack of mediaStream.getTracks()) {
        mediaStream.removeTrack(mediaTrack);
        mediaTrack.stop();
      }
    }
    mediaStreamsCreatedForTest.clear();

    mediaTracksCreatedForTest.forEach(mediaTrack => {
      mediaTrack.stop();
    });
    mediaTracksCreatedForTest.clear();

    intervalHandlesCreatedForTest.forEach(intervalHandle => {
      clearInterval(intervalHandle);
    });
    intervalHandlesCreatedForTest.clear();
    setIntervalSpy?.mockRestore();
    setIntervalSpy = undefined;
    window.MediaStream = originalMediaStreamConstructor;
  });

  afterAll(() => {
    disposeCallingRepositorySubscriptionsForTest(callingRepositorySubscriptionDisposersForSuite);
  });
}

registerCallingRepositoryTestResourceCleanup({afterAll, afterEach, beforeEach});

function captureCallingRepositorySubscriptionsForTest(
  createCallingRepository: () => CallingRepository,
): CallingRepository {
  const capturedSubscriptions = captureAmplifySubscriptionsForTest(createCallingRepository);
  const subscriptionDisposers = isCallingRepositoryTestActive
    ? callingRepositorySubscriptionDisposersForTest
    : callingRepositorySubscriptionDisposersForSuite;
  subscriptionDisposers.add(capturedSubscriptions.dispose);

  return capturedSubscriptions.value;
}

function disposeCallingRepositorySubscriptionsForTest(subscriptionDisposers: Set<() => void>): void {
  subscriptionDisposers.forEach(disposeSubscriptions => {
    disposeSubscriptions();
  });
  subscriptionDisposers.clear();
}

function createAudioTrackForCallingRepositoryTest(): MediaStreamTrack {
  const audioTrack = new window.RTCAudioSource().createTrack();
  mediaTracksCreatedForTest.add(audioTrack);

  return audioTrack;
}

function createVideoTrackForCallingRepositoryTest(): MediaStreamTrack {
  const videoTrack = new window.RTCVideoSource().createTrack();
  mediaTracksCreatedForTest.add(videoTrack);

  return videoTrack;
}

const initializeBrowserAvs = (): Promise<Wcall> => {
  const nodeVersion = Object.getOwnPropertyDescriptor(process.versions, 'node');
  if (!nodeVersion) {
    return getAvsInstance();
  }

  // jsdom exposes Node's version, which the browser AVS build checks during startup.
  // AVS is only working in browser and worker environment.
  Object.defineProperty(process.versions, 'node', {...nodeVersion, value: undefined});
  try {
    return getAvsInstance();
  } finally {
    Object.defineProperty(process.versions, 'node', nodeVersion);
  }
};

type AudioFlowStat = {
  bytesReceived?: number;
  bytesSent?: number;
  id?: string;
  kind?: string;
  mediaType?: string;
};
type SubscribeToEpochUpdates = NonNullable<NonNullable<Core['service']>['subconversation']>['subscribeToEpochUpdates'];
type MockedSubscribeToEpochUpdates = MockedFunction<NonNullable<SubscribeToEpochUpdates>> | undefined;
type CallingRepositoryTestSetup = {
  callState: CallState;
  conversationState: ConversationState;
  repository: CallingRepository;
};
type AudioStatsResult = {bytesFlowing: number; id: string | undefined};

function createCallingRepositoryForTest({
  backgroundEffectsHandler = {} as BackgroundEffectsHandler,
  callState = new CallState(),
  conversationState = {} as ConversationState,
  eventRepository = {injectEvent: fnForTest()} as Pick<EventRepository, 'injectEvent'>,
  mediaDevicesHandler = buildMediaDevicesHandler(),
  mediaStreamHandler = {} as MediaStreamHandler,
  messageRepository = {} as MessageRepository,
  serverTimeHandler = {
    toServerTimestamp: fnForTest().mockImplementation(() => {
      return Date.now();
    }),
  } as Pick<ServerTimeHandler, 'toServerTimestamp'>,
  translate = translateWithPrefixForTest,
  userRepository = {} as UserRepository,
  apiClient = {} as APIClient,
  fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest(),
  sftHttpClient,
  clock,
}: {
  backgroundEffectsHandler?: BackgroundEffectsHandler;
  callState?: CallState;
  conversationState?: ConversationState;
  eventRepository?: Pick<EventRepository, 'injectEvent'>;
  mediaDevicesHandler?: MediaDevicesHandler;
  mediaStreamHandler?: MediaStreamHandler;
  messageRepository?: MessageRepository;
  serverTimeHandler?: Pick<ServerTimeHandler, 'toServerTimestamp'>;
  translate?: typeof translateWithPrefixForTest;
  userRepository?: UserRepository;
  apiClient?: APIClient;
  fireAndForgetInvoker?: FireAndForgetInvoker;
  sftHttpClient?: Pick<typeof axios, 'post'>;
  clock?: Clock;
} = {}): CallingRepositoryTestSetup {
  return {
    callState,
    conversationState,
    repository: captureCallingRepositorySubscriptionsForTest(() => {
      return new CallingRepository(
        messageRepository as unknown as MessageRepository,
        eventRepository as EventRepository,
        userRepository,
        mediaStreamHandler,
        mediaDevicesHandler,
        serverTimeHandler as ServerTimeHandler,
        backgroundEffectsHandler,
        translate,
        fireAndForgetInvoker,
        apiClient,
        conversationState,
        callState,
        undefined,
        undefined,
        sftHttpClient,
        clock,
      );
    }),
  };
}

const translateWithPrefixForTest: Translate = translationKey => {
  return `translated:${translationKey}`;
};

function getSubconversationServiceForTest(): NonNullable<NonNullable<Core['service']>['subconversation']> {
  const service = requireValueForTest(container.resolve(Core).service);

  return requireValueForTest(service.subconversation);
}

type SftCallingFixture = {
  readonly repository: CallingRepository;
  readonly backendConfig: CallConfigData;
  readonly avsUser: number;
  readonly requestContext: number;
  readonly postSftRequest: MockedFunction<typeof axios.post>;
  readonly fetchConfig: MockInstance<CallingRepository['fetchConfig']>;
  readonly configUpdate: MockedFunction<Wcall['configUpdate']>;
  readonly sftResponse: MockedFunction<Wcall['sftResp']>;
  readonly requestConfig: () => Promise<void>;
  readonly sendRequest: (requestedUrl: string) => Promise<void>;
};

function createCallingRepositoryWithoutEventSubscriptions(
  sftHttpClient: Pick<typeof axios, 'post'>,
): CallingRepository {
  const eventSubscriptionSpy = spyOnForTest(CallingRepository.prototype, 'subscribeToEvents').mockImplementation(noop);
  try {
    return createCallingRepositoryForTest({sftHttpClient}).repository;
  } finally {
    eventSubscriptionSpy.mockRestore();
  }
}

function createSftCallingFixture(): SftCallingFixture {
  const backendConfig: CallConfigData = {
    ice_servers: [],
    ttl: 3600,
    sft_servers: [{urls: ['https://initial.example.com']}],
    sft_servers_all: [{urls: ['https://joinable.example.com:8443']}],
    is_federating: true,
  };
  const avsUser = 1;
  const requestContext = 42;
  const requestBody = '{"type":"CONF_CONN"}';
  const postSftRequest = fnForTest<typeof axios.post>() as MockedFunction<typeof axios.post>;
  postSftRequest.mockResolvedValue({status: 200, data: {type: 'CONF_CONN'}});
  const configUpdate: MockedFunction<Wcall['configUpdate']> = fnForTest();
  const sftResponse: MockedFunction<Wcall['sftResp']> = fnForTest();
  const sftAvs: Pick<Wcall, 'configUpdate' | 'sftResp'> = {configUpdate, sftResp: sftResponse};
  const repository = createCallingRepositoryWithoutEventSubscriptions({post: postSftRequest});
  repository['wCall'] = sftAvs as Wcall;
  repository['wUser'] = avsUser;
  const fetchConfig = spyOnForTest(repository, 'fetchConfig').mockResolvedValue(backendConfig);

  function requestConfig(): Promise<void> {
    return new Promise(resolve => {
      configUpdate.mockImplementation(() => {
        resolve();
      });
      repository['requestConfig']();
    });
  }

  function sendRequest(requestedUrl: string): Promise<void> {
    return new Promise(resolve => {
      sftResponse.mockImplementation(() => {
        resolve();
      });
      const callbackResult = repository['sendSFTRequest'](
        requestContext,
        requestedUrl,
        requestBody,
        requestBody.length,
        0,
      );

      expect(callbackResult).toBe(0);
    });
  }

  return {
    repository,
    backendConfig,
    avsUser,
    requestContext,
    postSftRequest,
    fetchConfig,
    configUpdate,
    sftResponse,
    requestConfig,
    sendRequest,
  };
}

describe('AVS connection test', () => {
  it('forwards the progress callback and propagates AVS connection test failures', async () => {
    const repository = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
    const error = new Error('Connection setup timed out');
    const runConnectionTest: MockedFunction<Wcall['runConnectionTest']> = fnForTest();
    runConnectionTest.mockRejectedValue(error);
    repository['wCall'] = {runConnectionTest} as unknown as Wcall;
    repository['wUser'] = 1;
    repository['selfUser'] = new User(createUuid(), '', translateForTest);
    repository['selfClientId'] = createUuid();
    const onProgress = fnForTest();

    await expect(repository.startConnectionTest(onProgress)).rejects.toBe(error);
    expect(runConnectionTest).toHaveBeenCalledWith(1, onProgress);
    await expect(repository.startConnectionTest(onProgress)).rejects.toBe(error);
  });
});

describe('incoming backend call subscription', () => {
  afterEach(() => {
    restoreAllMocks();
  });

  it('reports rejected call events from the Amplify listener', async () => {
    const taskError = new Error('Incoming call event failed');
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const subscribeSpy = spyOnForTest(amplify, 'subscribe');
    const {repository} = createCallingRepositoryForTest({fireAndForgetInvoker});
    const eventSubscriptions = subscribeSpy.mock.calls.filter(([topic]) => {
      return topic === WebAppEvents.CALL.EVENT_FROM_BACKEND;
    });
    const eventSubscription = eventSubscriptions.at(0);

    if (isUndefined(eventSubscription)) {
      throw new Error('The backend call event listener was not registered');
    }

    const onCallEventSpy = spyOnForTest(repository, 'onCallEvent').mockRejectedValue(taskError);
    const eventListener = eventSubscription[1] as (event: CallingEvent, source: string) => void;
    eventListener({} as CallingEvent, EventRepository.SOURCE.WEB_SOCKET);

    expect(onCallEventSpy).toHaveBeenCalledTimes(1);
    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [taskError]);

    disposeCallingRepositorySubscriptionsForTest(callingRepositorySubscriptionDisposersForTest);
    amplify.publish(WebAppEvents.CALL.EVENT_FROM_BACKEND, {} as CallingEvent, EventRepository.SOURCE.WEB_SOCKET);

    expect(onCallEventSpy).toHaveBeenCalledTimes(1);
  });
});

describe('AVS network quality registration', () => {
  beforeEach(() => {
    localStorage.removeItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY);
  });
  afterEach(() => {
    localStorage.removeItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY);
  });
  it('timestamps received statistics with the injected clock and expires them on that same clock', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_000_000_000n});
    const {repository} = createCallingRepositoryForTest({clock});
    const self = new Participant(new User('self', 'example.com', translateForTest), 'self-client', clock);
    const peer = new Participant(new User('peer', 'example.com', translateForTest), 'peer-client', clock);
    const conversation = new Conversation(
      'conversation',
      'example.com',
      CONVERSATION_PROTOCOL.PROTEUS,
      translateForTest,
    );
    const call = new Call(
      self.user.qualifiedId,
      conversation,
      CONV_TYPE.CONFERENCE,
      self,
      CALL_TYPE.NORMAL,
      buildMediaDevicesHandler(),
    );
    call.participants.push(peer);
    spyOnForTest(repository, 'findCall').mockReturnValue(call);
    const audio = {bitrate: 32000, jitter: 5, loss: 0};
    repository['updateCallQuality'](
      'conversation@example.com',
      'peer@example.com',
      'peer-client',
      JSON.stringify({
        quality: QUALITY.NORMAL,
        rtt: 80,
        peer: 'Server',
        tx: {audio, video: {...audio, bitrate: 0, width: 0, height: 0, fps: 0}},
        rx: {
          audio: [{...audio, trackId: 'audio-track', userId: 'peer@example.com', clientId: 'peer-client'}],
          video: [],
        },
      }),
    );
    expect(self.networkStats()?.receivedAt).toBe(clock.currentUnixEpochMilliseconds);
    expect(peer.networkStats()?.receivedAt).toBe(clock.currentUnixEpochMilliseconds);
    expect(peer.networkStatsHistory()[0].receivedAt).toBe(clock.currentUnixEpochMilliseconds);
    clock.advanceByMilliseconds(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(self.networkStats()).toBeUndefined();
    expect(peer.networkStats()).toBeUndefined();
    expect(peer.networkStatsHistory()).toEqual([]);
    self.clearNetworkStats();
    peer.clearNetworkStats();
  });
  it('defaults to ten seconds and re-registers the same callback for every interval including Off', () => {
    const repository = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
    const setNetworkQualityHandler =
      fnForTest<
        (
          ...invocationArguments: Parameters<Wcall['setNetworkQualityHandler']>
        ) => ReturnType<Wcall['setNetworkQualityHandler']>
      >().mockReturnValue(0);
    const api = {
      create:
        fnForTest<
          (...invocationArguments: Parameters<Wcall['create']>) => ReturnType<Wcall['create']>
        >().mockReturnValue(7),
      setNetworkQualityHandler,
      setMuteHandler:
        fnForTest<
          (...invocationArguments: Parameters<Wcall['setMuteHandler']>) => ReturnType<Wcall['setMuteHandler']>
        >(),
      setStateHandler:
        fnForTest<
          (...invocationArguments: Parameters<Wcall['setStateHandler']>) => ReturnType<Wcall['setStateHandler']>
        >(),
      setParticipantChangedHandler:
        fnForTest<
          (
            ...invocationArguments: Parameters<Wcall['setParticipantChangedHandler']>
          ) => ReturnType<Wcall['setParticipantChangedHandler']>
        >(),
      setReqClientsHandler:
        fnForTest<
          (
            ...invocationArguments: Parameters<Wcall['setReqClientsHandler']>
          ) => ReturnType<Wcall['setReqClientsHandler']>
        >(),
      setReqNewEpochHandler:
        fnForTest<
          (
            ...invocationArguments: Parameters<Wcall['setReqNewEpochHandler']>
          ) => ReturnType<Wcall['setReqNewEpochHandler']>
        >(),
      setActiveSpeakerHandler:
        fnForTest<
          (
            ...invocationArguments: Parameters<Wcall['setActiveSpeakerHandler']>
          ) => ReturnType<Wcall['setActiveSpeakerHandler']>
        >(),
      processNotifications:
        fnForTest<
          (
            ...invocationArguments: Parameters<Wcall['processNotifications']>
          ) => ReturnType<Wcall['processNotifications']>
        >(),
    };
    const handler =
      fnForTest<
        (
          ...invocationArguments: Parameters<(typeof repository)['updateCallQuality']>
        ) => ReturnType<(typeof repository)['updateCallQuality']>
      >();
    Object.defineProperty(repository, 'updateCallQuality', {value: handler});
    // Only the AVS registration methods are exercised here; the full WASM API is intentionally not instantiated.
    const registrationApi = api as unknown as Wcall;
    repository['wUser'] = repository['createWUser'](registrationApi, 'self', 'client');
    repository['wCall'] = registrationApi;
    expect(setNetworkQualityHandler).toHaveBeenCalledTimes(1);
    expect(setNetworkQualityHandler).toHaveBeenCalledWith(7, expect.any(Function), 10, 0);
    const callback = setNetworkQualityHandler.mock.calls[0][1];
    callback('conversation', 'user', 'client', '{invalid}', 0);
    expect(handler).toHaveBeenCalledWith('conversation', 'user', 'client', '{invalid}');
    const changedIntervals: NetworkQualityInterval[] = [1, 5, 20, 0, 10];
    for (const interval of changedIntervals) {
      repository.setNetworkQualityIntervalSeconds(interval);
      expect(setNetworkQualityHandler).toHaveBeenLastCalledWith(7, callback, interval, 0);
      expect(repository.networkQualityIntervalSeconds()).toBe(interval);
      expect(localStorage.getItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY)).toBe(String(interval));
      handler.mockClear();
      callback('conversation', 'user', 'client', '{invalid}', 0);
      expect(handler).toHaveBeenCalledTimes(interval === 0 ? 0 : 1);
    }
    expect(setNetworkQualityHandler).toHaveBeenCalledTimes(6);
    repository.setNetworkQualityIntervalSeconds(10);
    expect(setNetworkQualityHandler).toHaveBeenCalledTimes(6);
    setNetworkQualityHandler.mockReturnValue(22);
    expect(() => {
      repository.setNetworkQualityIntervalSeconds(1);
    }).toThrow('Could not change');
    expect(repository.networkQualityIntervalSeconds()).toBe(10);
    expect(localStorage.getItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY)).toBe('10');
    setNetworkQualityHandler.mockReturnValue(0);
    repository.setNetworkQualityIntervalSeconds(0);
    const restartedRepository = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
    expect(restartedRepository.networkQualityIntervalSeconds()).toBe(0);
    restartedRepository['createWUser'](registrationApi, 'self', 'client');
    expect(setNetworkQualityHandler).toHaveBeenLastCalledWith(7, expect.any(Function), 0, 0);
  });
});

describe('CallingRepository AVS logging', () => {
  afterEach(() => {
    restoreAllMocks();
  });

  it.each([
    {level: LOG_LEVEL.DEBUG, loggerMethod: 'debug', callLogLevel: 'DEBUG'},
    {level: LOG_LEVEL.INFO, loggerMethod: 'info', callLogLevel: 'INFO '},
    {level: LOG_LEVEL.WARN, loggerMethod: 'warn', callLogLevel: 'WARN '},
    {level: LOG_LEVEL.ERROR, loggerMethod: 'error', callLogLevel: 'ERROR'},
  ] as const)('forwards $loggerMethod messages without attributes and preserves callLog formatting', options => {
    const {level, loggerMethod, callLogLevel} = options;
    const repository = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
    const loggerSpies = {
      debug: spyOnForTest(repository['avsLogger'], 'debug').mockImplementation(noop),
      info: spyOnForTest(repository['avsLogger'], 'info').mockImplementation(noop),
      warn: spyOnForTest(repository['avsLogger'], 'warn').mockImplementation(noop),
      error: spyOnForTest(repository['avsLogger'], 'error').mockImplementation(noop),
    };

    expect(repository.getCallLog()).toBeUndefined();

    repository['avsLogHandler'](level, ' \nAVS diagnostic\t ', undefined);

    const actualLoggerCalls = {
      debug: loggerSpies.debug.mock.calls,
      info: loggerSpies.info.mock.calls,
      warn: loggerSpies.warn.mock.calls,
      error: loggerSpies.error.mock.calls,
    };
    const expectedLoggerCalls = {debug: [], info: [], warn: [], error: [], [loggerMethod]: [['AVS diagnostic']]};
    const expectedCallLogPattern = new RegExp(
      `^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z \\[${callLogLevel}\\] AVS diagnostic$`,
      'u',
    );

    expect(actualLoggerCalls).toEqual(expectedLoggerCalls);
    expect(repository.getCallLog()).toEqual([expect.stringMatching(expectedCallLogPattern)]);
  });

  it.each([
    {error: new Error('Socket closed'), label: '[Error: Socket closed]'},
    {error: {reason: 'Socket closed'}, label: '{"reason": "Socket closed"}'},
    {error: 'Socket closed', label: '"Socket closed"'},
    {error: 0, label: '0'},
    {error: false, label: 'false'},
    {error: null, label: 'null'},
  ])('preserves the error attribute and message-only callLog entry for $label', ({error}) => {
    const repository = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
    const errorLogSpy = spyOnForTest(repository['avsLogger'], 'error').mockImplementation(noop);

    repository['avsLogHandler'](LOG_LEVEL.ERROR, ' \nFailed AVS operation\t ', error);

    expect(errorLogSpy).toHaveBeenCalledWith('Failed AVS operation', {error});
    expect(errorLogSpy.mock.calls[0]?.[1]?.error).toBe(error);
    expect(repository.getCallLog()).toEqual([
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \[ERROR\] Failed AVS operation$/u),
    ]);
  });

  it('appends repeated AVS messages to the existing callLog in order', () => {
    const repository = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
    spyOnForTest(repository['avsLogger'], 'info').mockImplementation(noop);
    spyOnForTest(repository['avsLogger'], 'warn').mockImplementation(noop);

    repository['avsLogHandler'](LOG_LEVEL.INFO, 'First message', undefined);
    const initialCallLog = repository.getCallLog();
    repository['avsLogHandler'](LOG_LEVEL.WARN, 'Second message', new Error('Socket closed'));

    const actualCallLog = repository.getCallLog();

    expect(actualCallLog).toBe(initialCallLog);
    expect(actualCallLog).toEqual([
      expect.stringMatching(/ \[INFO \] First message$/u),
      expect.stringMatching(/ \[WARN \] Second message$/u),
    ]);
  });
});

describe('CallingRepository', () => {
  beforeAll(initializeBrowserAvs);

  let testFactory: TestFactory;
  let callingRepository: CallingRepository;
  let wCall: Wcall;
  let wUser: number;
  const selfUser = new User(createUuid(), '', translateForTest);
  selfUser.isMe = true;
  const clientId = createUuid();

  beforeEach(() => {
    testFactory = new TestFactory(
      createCoreTestFixture({
        backendFeatures: {isFederated: false},
        service: {
          subconversation: {
            joinConferenceSubconversation: fnForTest(),
            leaveConferenceSubconversation: fnForTest(),
            subscribeToEpochUpdates: fnForTest(),
          },
        },
      }),
    );
    return testFactory.exposeCallingActors().then(injectedCallingRepository => {
      callingRepository = injectedCallingRepository;
      return callingRepository.initAvs(selfUser, clientId).then(avsApi => {
        wCall = avsApi.wCall;
        wUser = avsApi.wUser;
      });
    });
  });

  afterEach(() => {
    callingRepository['callState'].calls().forEach(call => {
      const participants = new Set([call.getSelfParticipant(), ...call.participants()]);
      participants.forEach(participant => {
        participant.clearNetworkStats();
      });
    });
    callingRepository['callState'].calls([]);
    callingRepository['conversationState'].conversations([]);
    callingRepository.destroy();
    restoreAllMocks();
    testFactory.dispose();
    container.clearInstances();
  });

  afterAll(() => {
    return wCall && wCall.destroy(wUser);
  });

  describe('SFT request destinations', () => {
    it('rejects an untrusted callback before POST and returns the existing AVS failure response', async () => {
      const {repository, requestConfig, sendRequest, postSftRequest, sftResponse, avsUser, requestContext} =
        createSftCallingFixture();
      await requestConfig();
      const rejectedUrl = 'https://169.254.169.254/attacker-controlled';
      await sendRequest(rejectedUrl);
      const actualCallLog = repository.getCallLog();

      expect(postSftRequest).not.toHaveBeenCalled();
      expect(sftResponse).toHaveBeenCalledWith(avsUser, 1000, '', 0, requestContext);
      expect(actualCallLog).toEqual([
        expect.stringContaining('Request to sft server failed with error: SFT request destination is not allowed'),
      ]);
      expect(JSON.stringify(actualCallLog)).not.toContain(rejectedUrl);
    });

    it('fails closed before the first successful config', async () => {
      const {sendRequest, postSftRequest, sftResponse, avsUser, requestContext} = createSftCallingFixture();
      await sendRequest('https://initial.example.com/sft/conversation-id');

      expect(postSftRequest).not.toHaveBeenCalled();
      expect(sftResponse).toHaveBeenCalledWith(avsUser, 1000, '', 0, requestContext);
    });

    it.each(['https://initial.example.com', 'https://joinable.example.com:8443'])(
      'posts callbacks from the effective configuration: %s',
      async configuredUrl => {
        const {requestConfig, sendRequest, postSftRequest, sftResponse, avsUser, requestContext} =
          createSftCallingFixture();
        await requestConfig();
        const requestedUrl = `${configuredUrl}/sft/conversation-id`;
        await sendRequest(requestedUrl);
        const responseBody = JSON.stringify({type: 'CONF_CONN'});

        expect(postSftRequest).toHaveBeenCalledWith(requestedUrl, '{"type":"CONF_CONN"}');
        expect(sftResponse).toHaveBeenCalledWith(avsUser, 200, responseBody, responseBody.length, requestContext);
      },
    );

    it('replaces previous origins on a successful config refresh', async () => {
      const {requestConfig, sendRequest, postSftRequest, fetchConfig, backendConfig} = createSftCallingFixture();
      await requestConfig();
      fetchConfig.mockResolvedValue({
        ...backendConfig,
        sft_servers: [{urls: ['https://replacement.example.com']}],
        sft_servers_all: [],
      });
      await requestConfig();
      await sendRequest('https://initial.example.com/sft/conversation-id');
      await sendRequest('https://joinable.example.com:8443/sft/conversation-id');

      expect(postSftRequest).not.toHaveBeenCalled();

      await sendRequest('https://replacement.example.com/sft/conversation-id');

      expect(postSftRequest).toHaveBeenCalledTimes(1);
    });

    it('keeps the last successful SFT origins when a config refresh fails', async () => {
      const {
        requestConfig,
        sendRequest,
        postSftRequest,
        fetchConfig,
        configUpdate,
        sftResponse,
        avsUser,
        requestContext,
      } = createSftCallingFixture();
      const requestedUrl = 'https://initial.example.com/sft/conversation-id';
      const requestBody = '{"type":"CONF_CONN"}';
      const responseBody = JSON.stringify({type: 'CONF_CONN'});
      await requestConfig();
      await sendRequest(requestedUrl);

      expect(postSftRequest).toHaveBeenCalledTimes(1);
      expect(postSftRequest).toHaveBeenLastCalledWith(requestedUrl, requestBody);
      expect(sftResponse).toHaveBeenLastCalledWith(avsUser, 200, responseBody, responseBody.length, requestContext);

      fetchConfig.mockRejectedValue(new Error('Config unavailable'));
      await requestConfig();

      expect(configUpdate).toHaveBeenLastCalledWith(avsUser, 1, '');

      await sendRequest(requestedUrl);

      expect(postSftRequest).toHaveBeenCalledTimes(2);
      expect(postSftRequest).toHaveBeenLastCalledWith(requestedUrl, requestBody);
      expect(sftResponse).toHaveBeenLastCalledWith(avsUser, 200, responseBody, responseBody.length, requestContext);
    });

    it('trusts the Staging override instead of the original backend SFT lists without mutating the response', async () => {
      const {repository, requestConfig, sendRequest, postSftRequest, configUpdate, backendConfig, avsUser} =
        createSftCallingFixture();
      repository['isOnAvsStagingSft'] = true;
      await requestConfig();
      const stagingSftServers = [{urls: ['https://sft.calling-staging-v01.zinfra.io']}];
      const stagingSftServerAll = [
        {
          urls: ['https://sft.calling-staging-v01.zinfra.io/sfts/sftd-0'],
        },
        {
          urls: ['https://sft.calling-staging-v01.zinfra.io/sfts/sftd-1'],
        },
      ];

      expect(configUpdate).toHaveBeenLastCalledWith(
        avsUser,
        0,
        JSON.stringify({...backendConfig, sft_servers: stagingSftServers, sft_servers_all: stagingSftServerAll}),
      );
      expect(backendConfig.sft_servers).toEqual([{urls: ['https://initial.example.com']}]);
      expect(backendConfig.sft_servers_all).toEqual([{urls: ['https://joinable.example.com:8443']}]);

      await sendRequest('https://initial.example.com/sft/conversation-id');
      await sendRequest('https://joinable.example.com:8443/sft/conversation-id');

      expect(postSftRequest).not.toHaveBeenCalled();

      await sendRequest('https://sft.calling-staging-v01.zinfra.io/sfts/conversation-id');

      expect(postSftRequest).toHaveBeenCalledTimes(1);
    });

    it('updates trust before AVS can issue a callback from configUpdate', async () => {
      const {repository, configUpdate, sftResponse, postSftRequest, avsUser, requestContext} =
        createSftCallingFixture();
      await new Promise<void>(resolve => {
        sftResponse.mockImplementation(() => {
          resolve();
        });
        configUpdate.mockImplementation(() => {
          repository['sendSFTRequest'](
            requestContext,
            'https://joinable.example.com:8443/sft/conversation-id',
            '{"type":"CONF_CONN"}',
            '{"type":"CONF_CONN"}'.length,
            0,
          );
        });
        repository['requestConfig']();
      });

      expect(postSftRequest).toHaveBeenCalledTimes(1);
      expect(sftResponse).toHaveBeenCalledWith(avsUser, 200, expect.any(String), expect.any(Number), requestContext);
    });
  });

  describe('onCallEvent', () => {
    it.each([
      {avsResult: 0, expectedWarnings: 0},
      {avsResult: ERROR.UNKNOWN_PROTOCOL, expectedWarnings: 1},
    ])('forwards version 4.0 to AVS returning $avsResult', async ({avsResult, expectedWarnings}) => {
      const conversation = createConversation();
      callingRepository['conversationState'].conversations.push(conversation);
      const recvMsg = spyOnForTest(wCall, 'recvMsg').mockReturnValue(avsResult);
      const warnOutdatedClient = spyOnForTest(
        callingRepository as unknown as {warnOutdatedClient: (conversationId: QualifiedId) => void},
        'warnOutdatedClient',
      ).mockImplementation(noop);
      const content = {
        type: CALL_MESSAGE_TYPE.CONF_START as const,
        version: '4.0',
        resp: false,
        sessid: 'session',
        secret: 'c2VjcmV0',
        seqno: '0',
        sft_url: 'https://sft.example',
        timestamp: '1',
        future: {codecs: ['example']},
      };
      const parsed = parseSerializedCallingMessage(JSON.stringify(content));
      assert(parsed.isOk);
      const event: CallingEvent = {
        content: parsed.value,
        conversation: conversation.id,
        qualified_conversation: conversation.qualifiedId,
        from: 'sender',
        sender: 'client',
        time: '2026-01-01T00:00:00.000Z',
        type: CALL.E_CALL,
      };

      await callingRepository.onCallEvent(event, EventRepository.SOURCE.WEB_SOCKET);

      expect(recvMsg).toHaveBeenCalledTimes(1);
      expect(JSON.parse(recvMsg.mock.calls[0][1])).toEqual(content);
      expect(warnOutdatedClient).toHaveBeenCalledTimes(expectedWarnings);
    });

    it.each([
      ['oversized string', JSON.stringify({type: 'SETUP', version: '4.0', sdp: 'a'.repeat(65_537)})],
      ['deep nesting', '{"type":"CONFSTART","version":"4.0","future":' + '['.repeat(17) + '0' + ']'.repeat(17) + '}'],
    ])('discards an unfamiliar-version %s before AVS', async (_name, content) => {
      const conversation = createConversation();
      callingRepository['conversationState'].conversations.push(conversation);
      const recvMsg = spyOnForTest(wCall, 'recvMsg').mockReturnValue(0);
      const mapper = new CryptographyMapper(container.resolve(Core));
      const mapped = await mapper.mapGenericMessage(
        new GenericMessage({messageId: createUuid(), calling: new Calling({content})}),
        {
          conversation: conversation.id,
          qualified_conversation: conversation.qualifiedId,
          from: 'sender',
          time: '2026-01-01T00:00:00.000Z',
          type: CONVERSATION_EVENT.OTR_MESSAGE_ADD,
          data: {sender: 'client', recipient: 'self-client', text: ''},
        },
      );
      if (mapped && mapped.type === CALL.E_CALL) {
        await callingRepository.onCallEvent(
          {
            content: mapped.content,
            conversation: mapped.conversation,
            qualified_conversation: conversation.qualifiedId,
            from: mapped.from,
            sender: 'client',
            time: mapped.time,
            type: CALL.E_CALL,
          },
          EventRepository.SOURCE.WEB_SOCKET,
        );
      }

      expect(mapped).toBeUndefined();
      expect(recvMsg).not.toHaveBeenCalled();
    });

    it('forwards validated CONFCHECK messages to AVS', async () => {
      const conversation = createConversation();
      callingRepository['conversationState'].conversations.push(conversation);
      const recvMsg = spyOnForTest(wCall, 'recvMsg').mockReturnValue(0);
      const content = {
        type: CALL_MESSAGE_TYPE.CONF_CHECK,
        version: '3.0',
        resp: true,
        sessid: 'session',
        secret: 'c2VjcmV0',
        seqno: '0',
        sft_url: 'https://sft.example',
        timestamp: '1',
      };
      const parsed = parseSerializedCallingMessage(JSON.stringify(content));
      assert(parsed.isOk);

      await callingRepository.onCallEvent(
        {
          content: parsed.value,
          conversation: conversation.id,
          qualified_conversation: conversation.qualifiedId,
          from: 'sender',
          sender: 'client',
          time: '2026-01-01T00:00:00.000Z',
          type: CALL.E_CALL,
        },
        EventRepository.SOURCE.WEB_SOCKET,
      );

      expect(recvMsg).toHaveBeenCalledTimes(1);
      expect(JSON.parse(recvMsg.mock.calls[0][1])).toEqual(content);
    });

    it('does mute itself when remote muted message arrives', async () => {
      const conversation = createConversation();
      const selfParticipant = createSelfParticipant();
      const senderUserId = {domain: 'senderdomain', id: 'senderid'};
      const selfUserId = requireValueForTest(callingRepository['selfUser']).qualifiedId;
      const selfClientId = requireValueForTest(callingRepository['selfClientId']);
      const call = new Call(
        selfUserId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      call.state(CALL_STATE.MEDIA_ESTAB);

      conversation.roles({[senderUserId.id]: DefaultConversationRoleName.WIRE_ADMIN});

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);
      spyOnForTest(callingRepository, 'muteCall');
      spyOnForTest(wCall, 'recvMsg');

      const event: CallingEvent = {
        content: {
          emojis: {},
          isHandUp: false,
          type: CALL_MESSAGE_TYPE.REMOTE_MUTE,
          version: '',
          data: {targets: {[selfUserId.domain]: {[selfUserId.id]: [selfClientId]}}},
        },
        conversation: conversation.id,
        from: senderUserId.id,
        qualified_from: senderUserId,
        sender: 'test',
        time: new Date().toISOString(),
        type: CALL.E_CALL,
        qualified_conversation: conversation.qualifiedId,
      };

      await callingRepository.onCallEvent(event, EventRepository.SOURCE.WEB_SOCKET);
      expect(callingRepository.muteCall).toHaveBeenCalledWith(call, true, MuteState.REMOTE_MUTED);
      expect(wCall.recvMsg).toHaveBeenCalled();
    });

    it('should not mute itself when remote muted message arrives but the event sender is not an admin', async () => {
      const conversation = createConversation();
      const selfParticipant = createSelfParticipant();
      const senderUserId = {domain: 'senderdomain', id: 'senderid'};
      const selfUserId = requireValueForTest(callingRepository['selfUser']).qualifiedId;
      const selfClientId = requireValueForTest(callingRepository['selfClientId']);
      const call = new Call(
        selfUserId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      call.state(CALL_STATE.MEDIA_ESTAB);

      conversation.roles({[senderUserId.id]: DefaultConversationRoleName.WIRE_MEMBER});

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);
      spyOnForTest(callingRepository, 'muteCall');
      spyOnForTest(wCall, 'recvMsg');

      const event: CallingEvent = {
        content: {
          emojis: {},
          isHandUp: false,
          type: CALL_MESSAGE_TYPE.REMOTE_MUTE,
          version: '',
          data: {targets: {[selfUserId.domain]: {[selfUserId.id]: [selfClientId]}}},
        },
        conversation: conversation.id,
        from: senderUserId.id,
        qualified_from: senderUserId,
        sender: 'test',
        time: new Date().toISOString(),
        type: CALL.E_CALL,
        qualified_conversation: conversation.qualifiedId,
      };

      await callingRepository.onCallEvent(event, EventRepository.SOURCE.WEB_SOCKET);
      expect(callingRepository.muteCall).not.toHaveBeenCalled();
      expect(wCall.recvMsg).not.toHaveBeenCalled();
    });

    it('should not mute itself when remote muted message arrives but client was not included in targets list', async () => {
      const conversation = createConversation();
      const selfParticipant = createSelfParticipant();
      const senderUserId = {domain: 'senderdomain', id: 'senderid'};
      const selfUserId = requireValueForTest(callingRepository['selfUser']).qualifiedId;

      const call = new Call(
        selfUserId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      call.state(CALL_STATE.MEDIA_ESTAB);

      conversation.roles({[senderUserId.id]: DefaultConversationRoleName.WIRE_ADMIN});

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);
      spyOnForTest(callingRepository, 'muteCall');
      spyOnForTest(wCall, 'recvMsg');

      const someOtherClientId = 'some-other-client';

      const event: CallingEvent = {
        content: {
          emojis: {},
          isHandUp: false,
          type: CALL_MESSAGE_TYPE.REMOTE_MUTE,
          version: '',
          data: {targets: {[selfUserId.domain]: {[selfUserId.id]: [someOtherClientId]}}},
        },
        conversation: conversation.id,
        from: senderUserId.id,
        qualified_from: senderUserId,
        sender: 'test',
        time: new Date().toISOString(),
        type: CALL.E_CALL,
        qualified_conversation: conversation.qualifiedId,
      };

      await callingRepository.onCallEvent(event, EventRepository.SOURCE.WEB_SOCKET);
      expect(callingRepository.muteCall).not.toHaveBeenCalled();
      expect(wCall.recvMsg).not.toHaveBeenCalled();
    });
  });

  it.each([1, 256, 257, 500])('sends valid moderator-mute batches for %s same-domain users', count => {
    const conversation = createConversation();
    callingRepository['conversationState'].conversations.push(conversation);
    const sendCallingMessage = spyOnForTest(
      callingRepository['messageRepository'],
      'sendCallingMessage',
    ).mockResolvedValue({} as Awaited<ReturnType<MessageRepository['sendCallingMessage']>>);
    const participants = Array.from({length: count}, (_, index) => {
      return new Participant(new User(`user-${index}`, 'example.com', translateForTest), `client-${index}`);
    });

    callingRepository.sendModeratorMute(conversation.qualifiedId, participants);

    expect(sendCallingMessage).toHaveBeenCalledTimes(Math.ceil(count / 256));
    const receivedUsers: string[] = [];
    for (const [targetConversation, serialized, options] of sendCallingMessage.mock.calls) {
      assert(typeof serialized === 'string');
      const parsed = parseSerializedCallingMessage(serialized);
      assert(parsed.isOk);
      assert(parsed.value.type === CALL_MESSAGE_TYPE.REMOTE_MUTE);
      const targets = parsed.value.data.targets;
      expect(targetConversation).toBe(conversation);
      expect(options).toEqual({nativePush: true, recipients: targets});
      const users = Object.keys(targets['example.com']);
      expect(users.length).toBeLessThanOrEqual(256);
      for (const user of users) {
        expect(targets['example.com'][user]).toEqual([`client-${user.slice('user-'.length)}`]);
      }
      receivedUsers.push(...users);
    }
    expect(receivedUsers).toEqual(
      participants.map(participant => {
        return participant.user.id;
      }),
    );
  });

  it('preserves version 3.0 in outgoing AVS messages', async () => {
    const conversation = createConversation();
    callingRepository['conversationState'].conversations.push(conversation);
    const sendCallingMessage = spyOnForTest(
      callingRepository['messageRepository'],
      'sendCallingMessage',
    ).mockResolvedValue({} as Awaited<ReturnType<MessageRepository['sendCallingMessage']>>);
    const payload = JSON.stringify({resp: false, sessid: 'session', type: CALL_MESSAGE_TYPE.CANCEL, version: '3.0'});

    await callingRepository['sendCallingMessage'](conversation.qualifiedId, payload);

    expect(sendCallingMessage).toHaveBeenCalledWith(conversation, payload, undefined);
    expect(JSON.parse(sendCallingMessage.mock.calls[0][1] as string).version).toBe('3.0');
  });

  describe('startCall', () => {
    let acquireCallMediaSpy: MockInstance<(...invocationArguments: unknown[]) => Promise<MediaStream>>;
    beforeEach(() => {
      const subscribeToEpochUpdates = getSubconversationServiceForTest()
        .subscribeToEpochUpdates as MockedSubscribeToEpochUpdates;
      if (!isUndefined(subscribeToEpochUpdates)) {
        subscribeToEpochUpdates.mockClear();
      }
      acquireCallMediaSpy = spyOnForTest(callingRepository as any, 'acquireCallMedia').mockResolvedValue(
        new MediaStream(),
      );
    });

    it.each([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS])(
      'starts a ONEONONE call for proteus or MLS 1:1 conversation',
      async protocol => {
        const conversation = createConversation(CONVERSATION_TYPE.ONE_TO_ONE, protocol);
        const callType = CALL_TYPE.NORMAL;
        const NO_MEETING = 0;
        spyOnForTest(wCall, 'start');
        await callingRepository.startCall(conversation);
        expect(wCall.start).toHaveBeenCalledWith(wUser, conversation.id, callType, CONV_TYPE.ONEONONE, 0, NO_MEETING);
      },
    );

    it('starts a conference call in a group conversation for proteus', async () => {
      spyOnForTest(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.PROTEUS);
      const callType = CALL_TYPE.NORMAL;
      const NO_MEETING = 0;
      spyOnForTest(wCall, 'start');
      await callingRepository.startCall(conversation);
      expect(wCall.start).toHaveBeenCalledWith(wUser, conversation.id, callType, CONV_TYPE.CONFERENCE, 0, NO_MEETING);
    });

    it('starts a MLS conference call in a group conversation for MLS', async () => {
      spyOnForTest(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
      const callType = CALL_TYPE.NORMAL;
      const NO_MEETING = 0;
      spyOnForTest(wCall, 'start');
      await callingRepository.startCall(conversation);
      expect(wCall.start).toHaveBeenCalledWith(
        wUser,
        conversation.id,
        callType,
        CONV_TYPE.CONFERENCE_MLS,
        0,
        NO_MEETING,
      );
    });

    it('starts a MLS conference call with meeting flag in a meeting conversation', async () => {
      spyOnForTest(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
      conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
      const callType = CALL_TYPE.NORMAL;
      const MEETING_FLAG = 1;
      spyOnForTest(wCall, 'start');
      await callingRepository.startCall(conversation);
      expect(wCall.start).toHaveBeenCalledWith(
        wUser,
        conversation.id,
        callType,
        CONV_TYPE.CONFERENCE_MLS,
        0,
        MEETING_FLAG,
      );
    });

    it('unmutes before starting an ordinary call', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.ONE_TO_ONE, CONVERSATION_PROTOCOL.PROTEUS);
      const setMute = spyOnForTest(wCall, 'setMute');

      await callingRepository.startCall(conversation);

      expect(setMute).toHaveBeenCalledWith(wUser, 0);
    });

    it.each([
      {cameraEnabled: true, microphoneEnabled: true, callType: CALL_TYPE.VIDEO, mute: 0},
      {cameraEnabled: true, microphoneEnabled: false, callType: CALL_TYPE.VIDEO, mute: 1},
      {cameraEnabled: false, microphoneEnabled: true, callType: CALL_TYPE.NORMAL, mute: 0},
      {cameraEnabled: false, microphoneEnabled: false, callType: CALL_TYPE.NORMAL, mute: 1},
    ])(
      'starts a meeting call with camera $cameraEnabled and microphone $microphoneEnabled',
      async ({cameraEnabled, microphoneEnabled, callType, mute}) => {
        spyOnForTest(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);
        const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
        conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
        const setMute = spyOnForTest(wCall, 'setMute');
        spyOnForTest(wCall, 'start');

        const call = await callingRepository.startCall(conversation, {cameraEnabled, microphoneEnabled});

        expect(setMute).toHaveBeenCalledWith(wUser, mute);
        expect(call?.muteState()).toBe(microphoneEnabled ? MuteState.NOT_MUTED : MuteState.SELF_MUTED);
        expect(wCall.start).toHaveBeenCalledWith(wUser, conversation.id, callType, CONV_TYPE.CONFERENCE_MLS, 0, 1);
      },
    );

    it('subscribes to epoch updates after initiating a mls conference call', async () => {
      const conversationId = {domain: 'example.com', id: 'conversation1'};

      const groupId = 'groupId';
      const mlsConversation = createConversation(
        CONVERSATION_TYPE.REGULAR,
        CONVERSATION_PROTOCOL.MLS,
        conversationId,
        groupId,
      );

      await callingRepository.startCall(mlsConversation);

      expect(container.resolve(Core).service?.subconversation.subscribeToEpochUpdates).toHaveBeenCalledWith(
        conversationId,
        groupId,
        expect.any(Function),
        expect.any(Function),
      );
    });

    it('does not start AVS when the call ends while its MLS join is pending', async () => {
      spyOnForTest(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
      const subconversationService = getSubconversationServiceForTest();
      const unsubscribe = fnForTest();
      const {promise: subscribed, resolve: notifySubscribed} = Promise.withResolvers<void>();
      const {promise: subscription, resolve: resolveSubscription} = Promise.withResolvers<() => void>();
      spyOnForTest(subconversationService, 'subscribeToEpochUpdates').mockImplementationOnce(() => {
        notifySubscribed();
        return subscription;
      });
      const startAvs = spyOnForTest(wCall, 'start');

      const start = callingRepository.startCall(conversation);
      await subscribed;
      const pendingCall = callingRepository.findCall(conversation.qualifiedId);
      expect(pendingCall).toBeDefined();
      if (pendingCall === undefined) {
        throw new Error('Expected pending call');
      }
      const releaseMedia = spyOnForTest(pendingCall.getSelfParticipant(), 'releaseMediaStream');
      callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
      resolveSubscription(unsubscribe);
      await start;

      expect(subconversationService.leaveConferenceSubconversation).toHaveBeenCalledWith(conversation.qualifiedId);
      expect(callingRepository.findCall(conversation.qualifiedId)).toBeUndefined();
      expect(releaseMedia).toHaveBeenCalledWith(true);
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(startAvs).not.toHaveBeenCalled();
    });

    it('does not subscribe to epoch updates after initiating a call in 1:1 mls conversation', async () => {
      const conversationId = {domain: 'example.com', id: 'conversation1'};

      const groupId = 'groupId';
      const mlsConversation = createConversation(
        CONVERSATION_TYPE.ONE_TO_ONE,
        CONVERSATION_PROTOCOL.MLS,
        conversationId,
        groupId,
      );

      await callingRepository.startCall(mlsConversation);

      expect(container.resolve(Core).service?.subconversation.subscribeToEpochUpdates).not.toHaveBeenCalled();
    });

    it('does not start a call when microphone acquisition fails', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.ONE_TO_ONE, CONVERSATION_PROTOCOL.PROTEUS);

      acquireCallMediaSpy.mockRejectedValueOnce(new NoAudioInputError(new Error('Microphone unavailable')));

      const startSpy = spyOnForTest(wCall, 'start');

      await callingRepository.startCall(conversation);

      expect(startSpy).not.toHaveBeenCalled();
    });

    it('does not start a call and releases media when camera acquisition fails', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.ONE_TO_ONE, CONVERSATION_PROTOCOL.PROTEUS);

      acquireCallMediaSpy.mockRejectedValueOnce(new Error('Camera unavailable'));

      const startSpy = spyOnForTest(wCall, 'start');
      const removeCallSpy = spyOnForTest(callingRepository as any, 'removeCall');

      await expect(
        callingRepository.startCall(conversation, {cameraEnabled: true, microphoneEnabled: true}),
      ).rejects.toThrow('Failed to acquire camera for call');

      expect(startSpy).not.toHaveBeenCalled();
      expect(removeCallSpy).toHaveBeenCalled();
      expect(callingRepository.findCall(conversation.qualifiedId)).toBeUndefined();
    });

    it('starts an audio call when video calling is disabled', async () => {
      spyOnForTest(Runtime, 'isSupportingConferenceCalling').mockReturnValue(true);
      spyOnForTest(callingRepository['teamState'], 'isVideoCallingEnabled').mockReturnValue(false);
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
      conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
      spyOnForTest(wCall, 'start');

      await callingRepository.startCall(conversation, {cameraEnabled: true, microphoneEnabled: true});

      expect(acquireCallMediaSpy).toHaveBeenCalledWith(expect.anything(), {audio: true, camera: false});
      expect(wCall.start).toHaveBeenCalledWith(
        wUser,
        conversation.id,
        CALL_TYPE.NORMAL,
        CONV_TYPE.CONFERENCE_MLS,
        0,
        1,
      );
    });

    it('does not start a call and shows microphone error when microphone acquisition fails', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.ONE_TO_ONE, CONVERSATION_PROTOCOL.PROTEUS);

      acquireCallMediaSpy.mockRejectedValueOnce(new NoAudioInputError(new Error('Microphone unavailable')));

      const startSpy = spyOnForTest(wCall, 'start');
      const audioModalSpy = spyOnForTest(callingRepository as any, 'showNoAudioInputModal').mockImplementation(() => {
        return undefined;
      });
      const cameraModalSpy = spyOnForTest(callingRepository as any, 'showNoCameraModal').mockImplementation(() => {
        return undefined;
      });

      await callingRepository.startCall(conversation);

      expect(startSpy).not.toHaveBeenCalled();
      expect(audioModalSpy).toHaveBeenCalled();
      expect(cameraModalSpy).not.toHaveBeenCalled();
    });
  });

  describe('answerCall', () => {
    beforeEach(() => {
      const subscribeToEpochUpdates = getSubconversationServiceForTest()
        .subscribeToEpochUpdates as MockedSubscribeToEpochUpdates;
      if (!isUndefined(subscribeToEpochUpdates)) {
        subscribeToEpochUpdates.mockClear();
      }
    });

    it('rejoins a retained group call after leaving while it is still ongoing', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.PROTEUS);
      const call = new Call(
        {domain: 'example.com', id: 'caller'},
        conversation,
        CONV_TYPE.CONFERENCE,
        createSelfParticipant(),
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      call.state(CALL_STATE.INCOMING);
      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);
      spyOnForTest(callingRepository, 'pushClients').mockResolvedValue(true);
      const answerAvs = spyOnForTest(wCall, 'answer');
      const sendCallingEvent = spyOnForTest(callingRepository as any, 'sendCallingEvent');

      await callingRepository.answerCall(call);
      expect(answerAvs).toHaveBeenCalledTimes(1);

      callingRepository['updateCallState'](conversation.id, CALL_STATE.MEDIA_ESTAB);
      callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
      expect(call.endedAt()).toBeGreaterThan(0);
      await callingRepository['callClosed'](REASON.STILL_ONGOING, conversation.id);
      sendCallingEvent.mockClear();
      callingRepository['updateCallState'](conversation.id, CALL_STATE.INCOMING);
      expect(callingRepository.findCall(conversation.qualifiedId)).toBe(call);

      await callingRepository.answerCall(call);

      expect(answerAvs).toHaveBeenCalledTimes(2);
      expect(call.endedAt()).toBe(0);
      expect(call.startedAt()).toBeUndefined();
      expect(callingRepository.findCall(conversation.qualifiedId)).toBe(call);

      callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
      await callingRepository['callClosed'](REASON.STILL_ONGOING, conversation.id);
      const endedCallEvents = sendCallingEvent.mock.calls.filter(([eventName]) => {
        return eventName === EventName.CALLING.ENDED_CALL;
      });
      expect(endedCallEvents).toHaveLength(1);
      expect(endedCallEvents[0]).toEqual([
        EventName.CALLING.ENDED_CALL,
        call,
        expect.objectContaining({[Segmentation.CALL.DURATION]: 0}),
      ]);
    });

    it('rejoins a retained MLS group call with a fresh epoch subscription', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
      const call = new Call(
        {domain: 'example.com', id: 'caller'},
        conversation,
        CONV_TYPE.CONFERENCE_MLS,
        createSelfParticipant(),
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      call.state(CALL_STATE.INCOMING);
      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);
      spyOnForTest(callingRepository, 'pushClients').mockResolvedValue(true);
      const unsubscribeFirst = fnForTest();
      const unsubscribeSecond = fnForTest();
      const subscribe = spyOnForTest(getSubconversationServiceForTest(), 'subscribeToEpochUpdates');
      subscribe.mockResolvedValueOnce(unsubscribeFirst).mockResolvedValueOnce(unsubscribeSecond);
      const answerAvs = spyOnForTest(wCall, 'answer');

      await callingRepository.answerCall(call);
      callingRepository['updateCallState'](conversation.id, CALL_STATE.MEDIA_ESTAB);
      callingRepository.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
      await callingRepository['callClosed'](REASON.STILL_ONGOING, conversation.id);
      callingRepository['updateCallState'](conversation.id, CALL_STATE.INCOMING);
      expect(callingRepository.findCall(conversation.qualifiedId)).toBe(call);

      await callingRepository.answerCall(call);

      expect(subscribe).toHaveBeenCalledTimes(2);
      expect(unsubscribeFirst).toHaveBeenCalledTimes(1);
      expect(unsubscribeSecond).not.toHaveBeenCalled();
      expect(answerAvs).toHaveBeenCalledTimes(2);
      expect(callingRepository.findCall(conversation.qualifiedId)).toBe(call);
    });

    it('does not revive an ended incoming call without the still-ongoing reason', async () => {
      const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.PROTEUS);
      const call = new Call(
        {domain: 'example.com', id: 'caller'},
        conversation,
        CONV_TYPE.CONFERENCE,
        createSelfParticipant(),
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      call.state(CALL_STATE.INCOMING);
      call.endedAt(Date.now());
      callingRepository['callState'].calls([call]);
      const answerAvs = spyOnForTest(wCall, 'answer');

      await callingRepository.answerCall(call);

      expect(answerAvs).not.toHaveBeenCalled();
      expect(callingRepository.findCall(conversation.qualifiedId)).toBeUndefined();
    });

    it('subscribes to epoch updates after answering a mls conference call', async () => {
      const conversationId = {domain: 'example.com', id: 'conversation2'};
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};

      const groupId = 'groupId';
      const mlsConversation = createConversation(
        CONVERSATION_TYPE.REGULAR,
        CONVERSATION_PROTOCOL.MLS,
        conversationId,
        groupId,
      );

      const incomingCall = new Call(
        userId,
        mlsConversation,
        CONV_TYPE.CONFERENCE_MLS,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      spyOnForTest(callingRepository, 'pushClients').mockResolvedValueOnce(true);
      callingRepository['conversationState'].conversations.push(mlsConversation);
      callingRepository['callState'].calls([incomingCall]);

      await callingRepository.answerCall(incomingCall);

      expect(container.resolve(Core).service?.subconversation.subscribeToEpochUpdates).toHaveBeenCalledWith(
        conversationId,
        groupId,
        expect.any(Function),
        expect.any(Function),
      );
    });

    it('does not subscribe to epoch updates after answering a call in mls 1:1 conversation', async () => {
      const conversationId = {domain: 'example.com', id: 'conversation2'};
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};

      const groupId = 'groupId';
      const mlsConversation = createConversation(
        CONVERSATION_TYPE.ONE_TO_ONE,
        CONVERSATION_PROTOCOL.MLS,
        conversationId,
        groupId,
      );

      const incomingCall = new Call(
        userId,
        mlsConversation,
        CONV_TYPE.ONEONONE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      spyOnForTest(callingRepository, 'pushClients').mockResolvedValueOnce(true);
      callingRepository['conversationState'].conversations.push(mlsConversation);
      callingRepository['callState'].calls([incomingCall]);

      await callingRepository.answerCall(incomingCall);

      expect(container.resolve(Core).service?.subconversation.subscribeToEpochUpdates).not.toHaveBeenCalled();
    });

    it('does not answer an incoming call when microphone acquisition fails', async () => {
      const conversation = createConversation();
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};

      const incomingCall = new Call(
        userId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      incomingCall.state(CALL_STATE.INCOMING);

      spyOnForTest(callingRepository, 'pushClients').mockResolvedValueOnce(true);

      spyOnForTest(callingRepository as any, 'acquireCallMedia').mockRejectedValue(
        new NoAudioInputError(new Error('Microphone unavailable')),
      );

      const answerSpy = spyOnForTest(wCall, 'answer');

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([incomingCall]);

      await callingRepository.answerCall(incomingCall);

      expect(answerSpy).not.toHaveBeenCalled();
    });

    it('answers an incoming video call when camera acquisition fails', async () => {
      const conversation = createConversation();
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};

      const incomingCall = new Call(
        userId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.VIDEO,
        buildMediaDevicesHandler(),
      );

      incomingCall.state(CALL_STATE.INCOMING);

      spyOnForTest(callingRepository, 'pushClients').mockResolvedValueOnce(true);

      spyOnForTest(callingRepository as any, 'acquireCallMedia').mockRejectedValue(new Error('Camera unavailable'));

      const answerSpy = spyOnForTest(wCall, 'answer');

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([incomingCall]);

      await callingRepository.answerCall(incomingCall);

      expect(answerSpy).toHaveBeenCalled();
    });

    it('shows the microphone error when answering fails because microphone acquisition fails', async () => {
      const conversation = createConversation();
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};

      const incomingCall = new Call(
        userId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      incomingCall.state(CALL_STATE.INCOMING);

      spyOnForTest(callingRepository, 'pushClients').mockResolvedValueOnce(true);

      spyOnForTest(callingRepository as any, 'acquireCallMedia').mockRejectedValue(
        new NoAudioInputError(new Error('Microphone unavailable')),
      );

      const audioModalSpy = spyOnForTest(callingRepository as any, 'showNoAudioInputModal').mockImplementation(() => {
        return undefined;
      });

      const cameraModalSpy = spyOnForTest(callingRepository as any, 'showNoCameraModal').mockImplementation(() => {
        return undefined;
      });

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([incomingCall]);

      await callingRepository.answerCall(incomingCall);

      expect(audioModalSpy).toHaveBeenCalled();
      expect(cameraModalSpy).not.toHaveBeenCalled();
    });

    it.each([
      {cameraEnabled: true, microphoneEnabled: true, callType: CALL_TYPE.VIDEO, mute: 0},
      {cameraEnabled: true, microphoneEnabled: false, callType: CALL_TYPE.VIDEO, mute: 1},
      {cameraEnabled: false, microphoneEnabled: true, callType: CALL_TYPE.NORMAL, mute: 0},
      {cameraEnabled: false, microphoneEnabled: false, callType: CALL_TYPE.NORMAL, mute: 1},
    ])(
      'answers a meeting call with camera $cameraEnabled and microphone $microphoneEnabled',
      async ({cameraEnabled, microphoneEnabled, callType, mute}) => {
        const conversation = createConversation(CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.MLS);
        conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
        const incomingCall = new Call(
          {domain: '', id: ''},
          conversation,
          CONV_TYPE.CONFERENCE_MLS,
          createSelfParticipant(),
          CALL_TYPE.VIDEO,
          buildMediaDevicesHandler(),
          true,
        );
        incomingCall.state(CALL_STATE.INCOMING);
        incomingCall.muteState(microphoneEnabled ? MuteState.SELF_MUTED : MuteState.NOT_MUTED);

        spyOnForTest(callingRepository, 'pushClients').mockResolvedValueOnce(true);
        const setMute = spyOnForTest(wCall, 'setMute');
        const answer = spyOnForTest(wCall, 'answer');
        callingRepository['conversationState'].conversations.push(conversation);
        callingRepository['callState'].calls([incomingCall]);

        await callingRepository.answerCall(incomingCall, undefined, {cameraEnabled, microphoneEnabled});

        expect(setMute).toHaveBeenCalledWith(wUser, mute);
        expect(incomingCall.muteState()).toBe(microphoneEnabled ? MuteState.NOT_MUTED : MuteState.SELF_MUTED);
        expect(answer).toHaveBeenCalledWith(
          wUser,
          conversation.id,
          callType,
          callingRepository['callState'].cbrEncoding(),
        );
      },
    );
  });

  describe('showNoAudioInputModal', () => {
    it('uses the injected translate function', () => {
      const translate = fnForTest(translateWithPrefixForTest);
      const {repository: isolatedCallingRepository} = createCallingRepositoryForTest({translate});

      const showModal = spyOnForTest(PrimaryModal, 'show').mockImplementation(() => {
        return undefined as never;
      });

      isolatedCallingRepository['showNoAudioInputModal']();

      expect(showModal).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          primaryAction: expect.objectContaining({text: 'translated:modalAcknowledgeAction'}),
          secondaryAction: expect.objectContaining({text: 'translated:modalNoAudioInputAction'}),
          text: expect.objectContaining({
            closeBtnLabel: 'translated:modalNoAudioCloseBtn',
            message: 'translated:modalNoAudioInputMessage',
            title: 'translated:modalNoAudioInputTitle',
          }),
        }),
        undefined,
        translate,
      );
    });
  });

  describe('showNoCameraModal', () => {
    afterEach(() => {
      useActiveWindowState.getState().setActiveWindow(window);
    });

    it('renders in the main window when the main window is focused', () => {
      const translate = fnForTest(translateWithPrefixForTest);
      const {repository: isolatedCallingRepository} = createCallingRepositoryForTest({translate});
      const showModal = spyOnForTest(PrimaryModal, 'show').mockImplementation(() => {
        return undefined as never;
      });
      const detachedDocument = document.implementation.createHTMLDocument('detached');
      isolatedCallingRepository['callState'].viewMode(CallingViewMode.DETACHED_WINDOW);
      isolatedCallingRepository['callState'].detachedWindow({document: detachedDocument} as Window);
      useActiveWindowState.getState().setActiveWindow(window);

      isolatedCallingRepository['showNoCameraModal']();

      expect(showModal).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          container: undefined,
        }),
        undefined,
        translate,
      );

      showModal.mockRestore();
    });

    it('renders in the detached window when the detached window is focused', () => {
      const translate = fnForTest(translateWithPrefixForTest);
      const {repository: isolatedCallingRepository} = createCallingRepositoryForTest({translate});
      const showModal = spyOnForTest(PrimaryModal, 'show').mockImplementation(() => {
        return undefined as never;
      });
      const detachedDocument = document.implementation.createHTMLDocument('detached');
      const detachedWindow = {document: detachedDocument} as Window;
      isolatedCallingRepository['callState'].viewMode(CallingViewMode.DETACHED_WINDOW);
      isolatedCallingRepository['callState'].detachedWindow(detachedWindow);
      useActiveWindowState.getState().setActiveWindow(detachedWindow);

      isolatedCallingRepository['showNoCameraModal']();

      expect(showModal).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          container: detachedDocument.body,
        }),
        undefined,
        translate,
      );

      showModal.mockRestore();
    });
  });

  describe('joinedCall', () => {
    it('only exposes the current active call', () => {
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};
      const incomingCall = new Call(
        userId,
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      incomingCall.state(CALL_STATE.INCOMING);

      const activeCall = new Call(
        userId,
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      activeCall.state(CALL_STATE.MEDIA_ESTAB);

      const declinedCall = new Call(
        userId,
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      declinedCall.state(CALL_STATE.INCOMING);
      declinedCall.reason(REASON.STILL_ONGOING);

      callingRepository['callState'].calls([incomingCall, activeCall, declinedCall]);

      expect(callingRepository['callState'].joinedCall()).toBe(activeCall);
    });
  });

  describe('calls answered on another device', () => {
    const createCallContext = (
      conversationType: CONV_TYPE,
      protocol = CONVERSATION_PROTOCOL.PROTEUS,
      isOneToOne = conversationType === CONV_TYPE.ONEONONE,
    ): {
      call: Call;
      callState: CallState;
      eventRepository: {injectEvent: Mock};
      repository: CallingRepository;
      conversation: Conversation;
    } => {
      const conversation = createConversation(
        isOneToOne ? CONVERSATION_TYPE.ONE_TO_ONE : CONVERSATION_TYPE.REGULAR,
        protocol,
      );
      const eventRepository = {injectEvent: fnForTest()};
      const {repository, callState} = createCallingRepositoryForTest({
        conversationState: {
          findConversation: fnForTest().mockReturnValue(conversation),
        } as unknown as ConversationState,
        eventRepository,
      });
      const selfUser = new User(createUuid(), '', translateForTest);
      selfUser.isMe = true;
      repository['selfUser'] = selfUser;
      repository['selfClientId'] = createUuid();
      Object.defineProperty(repository, 'sendCallingEvent', {value: noop});
      Object.defineProperty(repository, 'leaveMLSConference', {value: fnForTest().mockResolvedValue(undefined)});
      const createCall = (): Call => {
        return new Call(
          {id: createUuid(), domain: ''},
          conversation,
          conversationType,
          createSelfParticipant(),
          CALL_TYPE.NORMAL,
          buildMediaDevicesHandler(),
        );
      };
      const call = createCall();
      call.state(CALL_STATE.INCOMING);
      callState.calls([call]);
      return {call, callState, eventRepository, repository, conversation};
    };

    it.each([
      [CONV_TYPE.CONFERENCE, CONVERSATION_PROTOCOL.PROTEUS],
      [CONV_TYPE.CONFERENCE_MLS, CONVERSATION_PROTOCOL.MLS],
    ])('does not emit a missed-call event for conference type %s', async (conversationType, protocol) => {
      const {call, callState, eventRepository, repository, conversation} = createCallContext(
        conversationType,
        protocol,
      );

      await repository['callClosed'](REASON.ANSWERED_ELSEWHERE, conversation.id);
      expect(call.reason()).toBe(REASON.STILL_ONGOING);
      expect(call.wasAnsweredElsewhere).toBe(true);

      repository['updateCallState'](conversation.id, CALL_STATE.INCOMING);
      expect(callState.joinableCalls()).toContain(call);
      await repository['callClosed'](REASON.NORMAL, conversation.id);

      expect(callState.calls()).not.toContain(call);
      expect(eventRepository.injectEvent).not.toHaveBeenCalled();
    });

    it('keeps the ordinary still-ongoing conference end event', async () => {
      const {call, eventRepository, repository, conversation} = createCallContext(CONV_TYPE.CONFERENCE);

      await repository['callClosed'](REASON.STILL_ONGOING, conversation.id);
      await repository['callClosed'](REASON.NORMAL, conversation.id);

      expect(call.reason()).toBe(REASON.STILL_ONGOING);
      expect(eventRepository.injectEvent).toHaveBeenCalledWith(
        expect.objectContaining({data: expect.objectContaining({reason: REASON.NORMAL})}),
        expect.anything(),
      );
    });

    it('does not emit a missed-call event for one-to-one calls using a conference engine', async () => {
      const {call, eventRepository, repository, conversation} = createCallContext(
        CONV_TYPE.CONFERENCE,
        CONVERSATION_PROTOCOL.PROTEUS,
        true,
      );

      await repository['callClosed'](REASON.ANSWERED_ELSEWHERE, conversation.id);
      expect(call.reason()).toBe(REASON.ANSWERED_ELSEWHERE);
      await repository['callClosed'](REASON.NORMAL, conversation.id);

      expect(eventRepository.injectEvent).not.toHaveBeenCalled();
    });

    it.each([REASON.TIMEOUT, REASON.ERROR, REASON.LOST_MEDIA])(
      'does not emit a missed-call event when an answered-elsewhere call ends with reason %s',
      async reason => {
        const {eventRepository, repository, conversation} = createCallContext(CONV_TYPE.CONFERENCE);

        await repository['callClosed'](REASON.ANSWERED_ELSEWHERE, conversation.id);
        await repository['callClosed'](reason, conversation.id);

        expect(eventRepository.injectEvent).not.toHaveBeenCalled();
      },
    );

    it('does not add a missed-call event when everyone leaves the conference', async () => {
      const {eventRepository, repository, conversation} = createCallContext(CONV_TYPE.CONFERENCE);

      await repository['callClosed'](REASON.ANSWERED_ELSEWHERE, conversation.id);
      await repository['callClosed'](REASON.EVERYONE_LEFT, conversation.id);

      const events = eventRepository.injectEvent.mock.calls.map(([event]) => {
        return event;
      });
      expect(events).toContainEqual(expect.objectContaining({type: CLIENT_CONVERSATION.CALL_TIME_OUT}));
      expect(events).not.toContainEqual(expect.objectContaining({type: CLIENT_CONVERSATION.VOICE_CHANNEL_DEACTIVATE}));
    });

    it('does not suppress the next call in the same conversation', async () => {
      const {call, callState, eventRepository, repository, conversation} = createCallContext(CONV_TYPE.CONFERENCE);
      const deactivationEvents = (): unknown[] => {
        return eventRepository.injectEvent.mock.calls
          .map(([event]) => {
            return event;
          })
          .filter(event => {
            return event.type === CLIENT_CONVERSATION.VOICE_CHANNEL_DEACTIVATE;
          });
      };

      await repository['callClosed'](REASON.ANSWERED_ELSEWHERE, conversation.id);
      await repository['callClosed'](REASON.NORMAL, conversation.id);
      expect(callState.calls()).not.toContain(call);
      expect(deactivationEvents()).toHaveLength(0);

      repository['incomingCall'](
        conversation.id,
        Math.floor(Date.now() / 1000),
        createUuid(),
        createUuid(),
        0,
        0,
        CONV_TYPE.CONFERENCE,
      );
      const [nextCall] = callState.calls();
      expect(nextCall).toBeInstanceOf(Call);
      expect(nextCall).not.toBe(call);
      expect(nextCall.wasAnsweredElsewhere).toBe(false);

      await repository['callClosed'](REASON.NORMAL, conversation.id);

      expect(deactivationEvents()).toEqual([expect.objectContaining({data: expect.objectContaining({duration: 0})})]);
    });

    it('clears the answered-elsewhere state when this device joins the call', async () => {
      const {eventRepository, repository, conversation} = createCallContext(CONV_TYPE.CONFERENCE);

      await repository['callClosed'](REASON.ANSWERED_ELSEWHERE, conversation.id);
      repository['updateCallState'](conversation.id, CALL_STATE.ANSWERED);
      expect(repository['callState'].calls()[0].wasAnsweredElsewhere).toBe(false);
      await repository['callClosed'](REASON.NORMAL, conversation.id);

      expect(eventRepository.injectEvent).toHaveBeenCalledTimes(1);
    });
  });

  describe('getCallMediaStream', () => {
    it('returns cached mediastream for self user if set', async () => {
      const selfParticipant = createSelfParticipant();
      const userId = {domain: '', id: ''};
      const call = new Call(
        userId,
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      const audioTrack = createAudioTrackForCallingRepositoryTest();
      const selfMediaStream = new MediaStream([audioTrack]);
      spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream');

      selfParticipant.audioStream(selfMediaStream);

      spyOnForTest(callingRepository, 'findCall').mockReturnValue(call);

      const queries = [1, 2, 3, 4].map(() => {
        return callingRepository['getCallMediaStream']('', true, false, false);
      });

      const mediaStreams = await Promise.all(queries);

      mediaStreams.forEach(mediaStream => {
        expect(mediaStream.getAudioTracks()[0]).toBe(audioTrack);
      });

      // Never call the MediaStreamHandler handler in case of request medias from cache
      expect(callingRepository['mediaStreamHandler'].requestMediaStream).toHaveBeenCalledTimes(0);
      audioTrack.stop();
    });

    it('asks only once for mediastream when queried multiple times', () => {
      const selfParticipant = createSelfParticipant();
      const call = new Call(
        {domain: '', id: ''},
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      const audioTrack = createAudioTrackForCallingRepositoryTest();
      const selfMediaStream = new MediaStream([audioTrack]);
      spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream').mockReturnValue(
        Promise.resolve(selfMediaStream),
      );
      spyOnForTest(callingRepository, 'findCall').mockReturnValue(call);

      const queries = [1, 2, 3, 4].map(() => {
        return callingRepository['getCallMediaStream']('', true, false, false).then(mediaStream => {
          expect(mediaStream.getAudioTracks()[0]).toBe(audioTrack);
        });
      });
      return Promise.all(queries).then(() => {
        expect(callingRepository['mediaStreamHandler'].requestMediaStream).toHaveBeenCalledTimes(1);
        audioTrack.stop();
      });
    });

    it('requests only audio when camera is already cached', async () => {
      const selfParticipant = createSelfParticipant();
      const call = new Call(
        {domain: '', id: ''},
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      const videoTrack = createVideoTrackForCallingRepositoryTest();
      selfParticipant.videoStream(new MediaStream([videoTrack]));

      const audioTrack = createAudioTrackForCallingRepositoryTest();
      const requestedStream = new MediaStream([audioTrack]);

      spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream').mockResolvedValue(requestedStream);

      spyOnForTest(callingRepository, 'findCall').mockReturnValue(call);

      const mediaStream = await callingRepository['getCallMediaStream']('', true, true, false);

      expect(callingRepository['mediaStreamHandler'].requestMediaStream).toHaveBeenCalledWith(true, false, false, true);

      expect(mediaStream.getAudioTracks()[0]).toBe(audioTrack);
      expect(mediaStream.getVideoTracks()[0]).toBe(videoTrack);

      audioTrack.stop();
      videoTrack.stop();
    });

    it('requests only camera when audio is already cached', async () => {
      const selfParticipant = createSelfParticipant();
      const call = new Call(
        {domain: '', id: ''},
        createConversation(),
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      const audioTrack = createAudioTrackForCallingRepositoryTest();
      selfParticipant.audioStream(new MediaStream([audioTrack]));

      const videoTrack = createVideoTrackForCallingRepositoryTest();
      const requestedStream = new MediaStream([videoTrack]);

      spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream').mockResolvedValue(requestedStream);

      spyOnForTest(callingRepository, 'findCall').mockReturnValue(call);

      // We only want to test acquisition here, not BGE itself.
      spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant').mockImplementation(
        async (stream: MediaStream) => {
          selfParticipant.updateMediaStream(stream, true);
          return stream;
        },
      );

      const mediaStream = await callingRepository['getCallMediaStream']('', true, true, false);

      expect(callingRepository['mediaStreamHandler'].requestMediaStream).toHaveBeenCalledWith(false, true, false, true);

      expect(mediaStream.getAudioTracks()[0]).toBe(audioTrack);
      expect(mediaStream.getVideoTracks()[0]).toBe(videoTrack);

      audioTrack.stop();
      videoTrack.stop();
    });
  });

  describe('updateCallQuality', () => {
    const conversationId = 'conversation-id';
    const userId = 'user-id';
    const remoteClientId = 'client-id';

    const qualityInfo = (quality: NetworkQuality): string => {
      return JSON.stringify({
        quality,
        rtt: 80,
        loss: {tx: 1, rx: 2},
        jitter: {
          audio: {tx: 3, rx: 4},
          video: {tx: 5, rx: 6},
        },
        connection: {
          candidate: 'Relay',
          protocol: 'UDP',
        },
        peer: 'User',
      });
    };

    beforeEach(() => {
      const conversation = createConversation();
      conversation.id = conversationId;

      const selfParticipant = createSelfParticipant();

      const user = new User(userId, '', translateForTest);

      const remoteParticipant = new Participant(user, remoteClientId);

      const call = new Call(
        requireValueForTest(callingRepository['selfUser']).qualifiedId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );

      call.participants.push(remoteParticipant);

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);

      spyOnForTest(Warnings, 'showWarning');
      spyOnForTest(Warnings, 'hideWarning');
    });

    it('keeps unknown network quality as a no-op', () => {
      spyOnForTest(callingRepository['logger'], 'warn');
      spyOnForTest(callingRepository, 'findCall');

      expect(() => {
        callingRepository['updateCallQuality'](
          conversationId,
          userId,
          remoteClientId,
          qualityInfo(UNKNOWN_NETWORK_QUALITY),
        );
      }).not.toThrow();

      expect(callingRepository['logger'].warn).not.toHaveBeenCalled();
      expect(Warnings.showWarning).not.toHaveBeenCalled();
      expect(Warnings.hideWarning).not.toHaveBeenCalled();
      expect(callingRepository.findCall).not.toHaveBeenCalled();
    });

    // skipping test for now. Once we have correct stats about network
    // quality then we will enable the feature and tests again.
    it.skip('shows poor call quality warning when parsed quality is medium', () => {
      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, qualityInfo(QUALITY.MEDIUM));

      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });

    it.skip('shows poor call quality warning when parsed quality is poor', () => {
      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, qualityInfo(QUALITY.POOR));

      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });

    it.skip('shows poor call quality warning when parsed quality is network problem', () => {
      callingRepository['updateCallQuality'](
        conversationId,
        userId,
        remoteClientId,
        qualityInfo(QUALITY.NETWORK_PROBLEM),
      );

      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });

    it.skip('shows poor call quality warning when parsed quality is reconnecting', () => {
      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, qualityInfo(QUALITY.RECONNECTING));

      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });

    it('hides poor call quality warning when parsed quality becomes normal', () => {
      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, qualityInfo(QUALITY.POOR));

      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, qualityInfo(QUALITY.NORMAL));

      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });

    it('logs warning when JSON parsing fails', () => {
      spyOnForTest(callingRepository['logger'], 'warn');
      const invalidJsonString = '{invalid-json';

      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, invalidJsonString);

      expect(callingRepository['logger'].warn).toHaveBeenCalledWith('Invalid network quality info JSON', {
        error: expect.any(Error),
      });
    });

    it('updates the call participants from the new AVS metrics without losing existing quality handling', () => {
      const call = requireValueForTest(callingRepository['callState'].calls()[0]);
      const audio = {bitrate: 32000, jitter: 5, loss: 0.5};
      const video = {...audio, bitrate: 1080000, width: 1280, height: 720, fps: 30};
      callingRepository['updateCallQuality'](
        conversationId,
        userId,
        remoteClientId,
        JSON.stringify({
          ...JSON.parse(qualityInfo(QUALITY.NORMAL)),
          tx: {audio, video},
          rx: {audio: [{...audio, trackId: 'remote-audio', userId, clientId: remoteClientId}], video: []},
        }),
      );
      expect(call.getSelfParticipant().networkStats()?.video[0].bitrate).toBe(1080000);
      const peer = requireValueForTest(
        call.participants().find(participant => {
          return participant.clientId === remoteClientId;
        }),
      );
      expect(peer.networkStats()?.audio[0].loss).toBe(0.5);
      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });

    it('logs warning when network quality info schema validation fails', () => {
      spyOnForTest(callingRepository['logger'], 'warn');

      const invalidQualityInfo = JSON.stringify({
        quality: 'invalid-quality',
      });

      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, invalidQualityInfo);

      expect(callingRepository['logger'].warn).toHaveBeenCalledWith('Invalid network quality info schema', {
        error: expect.any(z.ZodError),
      });

      expect(Warnings.showWarning).not.toHaveBeenCalled();
      expect(Warnings.hideWarning).not.toHaveBeenCalled();
    });

    // skipping test for now. Once we have correct stats about network
    // quality then we will enable the feature and tests again.
    it.skip('handles partially missing fields in qualityInfo JSON', () => {
      const json = JSON.stringify({
        quality: QUALITY.POOR,
        // missing jitter, connection, peer etc.
      });

      callingRepository['updateCallQuality'](conversationId, userId, remoteClientId, json);

      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CALL_QUALITY_POOR);
    });
  });

  describe('updateActiveSpeakers', () => {
    it('ignores falsy parsed active speakers', () => {
      const call = new Call(
        requireValueForTest(callingRepository['selfUser']).qualifiedId,
        createConversation(),
        CONV_TYPE.CONFERENCE,
        createSelfParticipant(),
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      const setActiveSpeakers = spyOnForTest(call, 'setActiveSpeakers');
      spyOnForTest(callingRepository, 'findCall').mockReturnValue(call);

      expect(() => {
        callingRepository['updateActiveSpeakers'](0, 'conversation-id', 'null');
      }).not.toThrow();
      expect(setActiveSpeakers).not.toHaveBeenCalled();
    });
  });

  describe('stopMediaSource', () => {
    it('releases media streams', () => {
      const selfParticipant = createSelfParticipant();
      spyOnForTest(selfParticipant, 'releaseAudioStream');
      spyOnForTest(selfParticipant, 'releaseVideoStream');

      const call = new Call(
        {domain: '', id: ''},
        createConversation(),
        0,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
      spyOnForTest(callingRepository['callState'], 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return call;
        }),
      );
      callingRepository.stopMediaSource(MediaType.AUDIO);

      expect(selfParticipant.releaseAudioStream).toHaveBeenCalledTimes(1);
      expect(selfParticipant.releaseVideoStream).not.toHaveBeenCalled();

      callingRepository.stopMediaSource(MediaType.VIDEO);

      expect(selfParticipant.releaseAudioStream).toHaveBeenCalledTimes(1);
      expect(selfParticipant.releaseVideoStream).toHaveBeenCalledTimes(1);
    });
  });

  describe('camera', () => {
    let selfParticipant: Participant;
    let conv: Conversation;
    let call: Call;
    beforeEach(() => {
      selfParticipant = createSelfParticipant();
      conv = createConversation();
      call = new Call(
        {domain: '', id: ''},
        conv,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        buildMediaDevicesHandler(),
      );
    });

    describe('on incoming call', () => {
      it('toggle on', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        spyOnForTest(selfParticipant, 'releaseVideoStream');
        spyOnForTest(wCall, 'setVideoSendState');
        call.state(CALL_STATE.INCOMING);
        callingRepository.toggleCamera(call);
        expect(selfParticipant.releaseVideoStream).toHaveBeenCalledTimes(0);
        expect(wCall.setVideoSendState).toHaveBeenCalledWith(wUser, conv.id, VIDEO_STATE.STARTED);
      });

      it('toggle off', async () => {
        selfParticipant.videoState(VIDEO_STATE.STARTED);
        spyOnForTest(selfParticipant, 'releaseVideoStream');
        spyOnForTest(wCall, 'setVideoSendState');
        call.state(CALL_STATE.INCOMING);
        callingRepository.toggleCamera(call);

        expect(selfParticipant.releaseVideoStream).toHaveBeenCalledTimes(1);
        expect(wCall.setVideoSendState).toHaveBeenCalledWith(wUser, conv.id, VIDEO_STATE.STOPPED);
      });
    });

    describe('on running call', () => {
      it('toggle on', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        spyOnForTest(selfParticipant, 'releaseVideoStream');
        spyOnForTest(wCall, 'setVideoSendState');
        call.state(CALL_STATE.MEDIA_ESTAB);
        callingRepository.toggleCamera(call);
        expect(selfParticipant.releaseVideoStream).toHaveBeenCalledTimes(0);
        expect(wCall.setVideoSendState).toHaveBeenCalledWith(wUser, conv.id, VIDEO_STATE.STARTED);
      });

      it('toggle off', async () => {
        selfParticipant.videoState(VIDEO_STATE.STARTED);
        spyOnForTest(selfParticipant, 'releaseVideoStream');
        spyOnForTest(wCall, 'setVideoSendState');
        call.state(CALL_STATE.MEDIA_ESTAB);
        callingRepository.toggleCamera(call);

        expect(selfParticipant.releaseVideoStream).toHaveBeenCalledTimes(1);
        expect(wCall.setVideoSendState).toHaveBeenCalledWith(wUser, conv.id, VIDEO_STATE.STOPPED);
      });

      // This is an edge case. You can toggleCamera on when you have screen share enabled!
      it('toggle on when screen shared', async () => {
        selfParticipant.videoState(VIDEO_STATE.SCREENSHARE);
        spyOnForTest(selfParticipant, 'releaseVideoStream');
        spyOnForTest(wCall, 'setVideoSendState');
        call.state(CALL_STATE.MEDIA_ESTAB);
        callingRepository.toggleCamera(call);
        // Screen sharing should be stopped first
        expect(selfParticipant.releaseVideoStream).toHaveBeenCalledTimes(1);
        expect(wCall.setVideoSendState).toHaveBeenCalledWith(wUser, conv.id, VIDEO_STATE.STARTED);
      });
    });

    describe('refreshVideoInput', () => {
      it('uses the active group or conference call context when refreshing video input', async () => {
        const mediaStream = new MediaStream();
        call.state(CALL_STATE.MEDIA_ESTAB);
        spyOnForTest(callingRepository['callState'], 'joinedCall')
          .mockReturnValueOnce(call)
          .mockReturnValueOnce(undefined);
        spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream').mockReturnValue(
          Promise.resolve(mediaStream),
        );
        spyOnForTest(callingRepository, 'stopMediaSource').mockReturnValue(true);
        spyOnForTest(callingRepository, 'changeMediaSource').mockReturnValue(mediaStream);

        await callingRepository.refreshVideoInput();

        expect(callingRepository['mediaStreamHandler'].requestMediaStream).toHaveBeenCalledWith(
          false,
          true,
          false,
          true,
        );
      });

      it('keeps the non-group default when refreshing video input without an active call', async () => {
        const mediaStream = new MediaStream();
        callingRepository['callState'].calls([]);
        spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream').mockReturnValue(
          Promise.resolve(mediaStream),
        );
        spyOnForTest(callingRepository, 'stopMediaSource').mockReturnValue(false);
        spyOnForTest(callingRepository, 'changeMediaSource').mockReturnValue(undefined);

        await callingRepository.refreshVideoInput();

        expect(callingRepository['mediaStreamHandler'].requestMediaStream).toHaveBeenCalledWith(
          false,
          true,
          false,
          false,
        );
      });
    });

    describe.skip('on not supported call state', () => {
      it('ANSWERED, toggle will be failing', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        call.state(CALL_STATE.ANSWERED);
        expect(() => {
          return callingRepository.toggleCamera(call);
        }).toThrow('invalid call state in `toggleCamera`');
      });
      it('NONE, toggle will be failing', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        call.state(CALL_STATE.NONE);
        expect(() => {
          return callingRepository.toggleCamera(call);
        }).toThrow('invalid call state in `toggleCamera`');
      });
      it('UNKNOWN, toggle will be failing', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        call.state(CALL_STATE.UNKNOWN);
        expect(() => {
          return callingRepository.toggleCamera(call);
        }).toThrow('invalid call state in `toggleCamera`');
      });
      it('OUTGOING, toggle will be failing', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        call.state(CALL_STATE.OUTGOING);
        expect(() => {
          return callingRepository.toggleCamera(call);
        }).toThrow('invalid call state in `toggleCamera`');
      });
      it('TERM_LOCAL, toggle will be failing', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        call.state(CALL_STATE.TERM_LOCAL);
        expect(() => {
          return callingRepository.toggleCamera(call);
        }).toThrow('invalid call state in `toggleCamera`');
      });
      it('TERM_REMOTE, toggle will be failing', async () => {
        selfParticipant.videoState(VIDEO_STATE.STOPPED);
        call.state(CALL_STATE.TERM_REMOTE);
        expect(() => {
          return callingRepository.toggleCamera(call);
        }).toThrow('invalid call state in `toggleCamera`');
      });
    });
  });
});

describe('CallingRepository ISO', () => {
  beforeAll(initializeBrowserAvs);

  describe('incoming call', () => {
    let callingRepositoryForTest: CallingRepository | undefined;

    afterEach(() => {
      callingRepositoryForTest?.destroy();
      callingRepositoryForTest = undefined;
    });

    it('creates and stores a new call when an incoming call arrives', async () => {
      const selfUser = new User(createUuid(), '', translateForTest);
      selfUser.isMe = true;

      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      const {repository: callingRepo} = createCallingRepositoryForTest({
        conversationState: {
          findConversation: fnForTest().mockImplementation(() => {
            return conversation;
          }),
          participating_user_ets: fnForTest(),
        } as unknown as ConversationState,
      });
      callingRepositoryForTest = callingRepo;

      await callingRepo.initAvs(selfUser, createUuid());

      // @TODO: This type is wrong here! We have to check if its a general issie with the API
      const event: CallingEvent = {
        content: {
          props: {
            audiocbr: 'false',
            videosend: 'false',
          },
          resp: false,
          sdp:
            'v=0\r\n' +
            'o=- 3219012230 175353000 IN IP4 192.168.121.208\r\n' +
            's=-\r\n' +
            'c=IN IP4 192.168.121.208\r\n' +
            't=0 0\r\n' +
            'a=tool:avs 4.9.9 (arm/linux)\r\n' +
            'a=ice-options:trickle\r\n' +
            'a=x-OFFER\r\n' +
            'a=group:BUNDLE audio video data\r\n' +
            'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' +
            'b=AS:50\r\n' +
            'a=rtpmap:111 opus/48000/2\r\n' +
            'a=fmtp:111 stereo=0;sprop-stereo=0;useinbandfec=1\r\n' +
            'a=rtcp:9\r\n' +
            'a=sendrecv\r\n' +
            'a=mid:audio\r\n' +
            'a=ssrc:2640746628 cname:p5CtZYSnfvxMinp\r\n' +
            'a=rtcp-mux\r\n' +
            'a=ice-ufrag:cnLOdLEowwh6PnM\r\n' +
            'a=ice-pwd:li7K4QBbAX9RUKrTDNSBUcIRCIxEDHP\r\n' +
            'a=fingerprint:sha-256 69:75:F9:77:B2:00:5B:3F:E6:90:FB:FF:BA:39:82:AC:34:C8:08:4E:BF:69:5D:44:C2:FD:4E:E8:A0:7A:A9:12\r\n' +
            'a=x-KASEv1:q15D6p9nxIR37JjnOiXVyPqIXUZF9uASOlJ9Itye9B8=\r\n' +
            'a=setup:actpass\r\n' +
            'a=candidate:c0a879d0 1 UDP 2114126591 192.168.121.208 40416 typ host\r\n' +
            'a=candidate:3e60942d 1 UDP 1677722623 62.96.148.44 41175 typ srflx raddr 192.168.121.208 rport 9\r\n' +
            'a=candidate:12c37439 1 UDP 1023 18.195.116.58 36555 typ relay raddr 62.96.148.44 rport 41175\r\n' +
            'a=end-of-candidates\r\n' +
            'm=video 9 UDP/TLS/RTP/SAVPF 100 96\r\n' +
            'b=AS:800\r\n' +
            'a=rtpmap:100 VP8/90000\r\n' +
            'a=rtcp-fb:100 ccm fir\r\n' +
            'a=rtcp-fb:100 nack\r\n' +
            'a=rtcp-fb:100 nack pli\r\n' +
            'a=rtcp-fb:100 goog-remb\r\n' +
            'a=extmap:1 http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time\r\n' +
            'a=extmap:2 urn:3gpp:video-orientation\r\n' +
            'a=rtpmap:96 rtx/90000\r\n' +
            'a=fmtp:96 apt=100\r\n' +
            'a=rtcp:9\r\n' +
            'a=sendrecv\r\n' +
            'a=mid:video\r\n' +
            'a=rtcp-mux\r\n' +
            'a=ice-ufrag:cnLOdLEowwh6PnM\r\n' +
            'a=ice-pwd:li7K4QBbAX9RUKrTDNSBUcIRCIxEDHP\r\n' +
            'a=fingerprint:sha-256 69:75:F9:77:B2:00:5B:3F:E6:90:FB:FF:BA:39:82:AC:34:C8:08:4E:BF:69:5D:44:C2:FD:4E:E8:A0:7A:A9:12\r\n' +
            'a=setup:actpass\r\n' +
            'a=ssrc-group:FID 4068473288 2807269560\r\n' +
            'a=ssrc:4068473288 cname:p5CtZYSnfvxMinp\r\n' +
            'a=ssrc:4068473288 msid:U7GC2rpv2vK5m163DdYPHfZG7TwekvApvrB 3ff0fc9b-c15f-9bee-eed8-94b42625795e\r\n' +
            'a=ssrc:4068473288 mslabel:U7GC2rpv2vK5m163DdYPHfZG7TwekvApvrB\r\n' +
            'a=ssrc:4068473288 label:3ff0fc9b-c15f-9bee-eed8-94b42625795e\r\n' +
            'a=ssrc:2807269560 cname:p5CtZYSnfvxMinp\r\n' +
            'a=ssrc:2807269560 msid:U7GC2rpv2vK5m163DdYPHfZG7TwekvApvrB 3ff0fc9b-c15f-9bee-eed8-94b42625795e\r\n' +
            'a=ssrc:2807269560 mslabel:U7GC2rpv2vK5m163DdYPHfZG7TwekvApvrB\r\n' +
            'a=ssrc:2807269560 label:3ff0fc9b-c15f-9bee-eed8-94b42625795e\r\n' +
            'm=application 9 DTLS/SCTP 5000\r\n' +
            'a=sendrecv\r\n' +
            'a=mid:data\r\n' +
            'a=ice-ufrag:cnLOdLEowwh6PnM\r\n' +
            'a=ice-pwd:li7K4QBbAX9RUKrTDNSBUcIRCIxEDHP\r\n' +
            'a=fingerprint:sha-256 69:75:F9:77:B2:00:5B:3F:E6:90:FB:FF:BA:39:82:AC:34:C8:08:4E:BF:69:5D:44:C2:FD:4E:E8:A0:7A:A9:12\r\n' +
            'a=setup:actpass\r\n' +
            'a=sctpmap:5000 webrtc-datachannel 16\r\n' +
            '',
          sessid: 'jEcO',
          type: CALL_MESSAGE_TYPE.SETUP,
          version: '3.0',
        },
        conversation: conversation.id,
        from: 'fdbbf5e8-b1e8-474f-b63c-f007df2b4338',
        id: '89fb35d3-01c4-45f3-9a5b-7fbde558b6b2',
        sender: 'dddb4f5068e8c98b',
        time: new Date().toISOString(),
        type: CALL.E_CALL,
      } as any;

      expect(callingRepo['callState'].calls().length).toBe(0);

      callingRepo.onIncomingCall(() => {
        expect(callingRepo['callState'].calls().length).toBe(1);

        return Promise.resolve();
      });
      await callingRepo.onCallEvent(event, '');
    });

    type IncomingCallContext = {
      callingRepo: CallingRepository;
      conversation: Conversation;
      incomingCallCallback: Mock;
      avsUser: number;
      rejectSpy: MockInstance;
      sendIncomingSetup: (setupReceivedAt: number) => Promise<void>;
      setCurrentTimestamp: (timestamp: number) => void;
      triggerIncomingh: (shouldRing: 0 | 1) => void;
    };

    const setupIncomingCallContext = async (): Promise<IncomingCallContext> => {
      let currentTimestamp = 1_700_000_000_000;
      const selfUser = new User(createUuid(), '', translateForTest);
      selfUser.isMe = true;
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const incomingCallCallback = fnForTest();
      const {repository: callingRepo} = createCallingRepositoryForTest({
        conversationState: {
          findConversation: fnForTest().mockImplementation(() => {
            return conversation;
          }),
          participating_user_ets: fnForTest(),
        } as unknown as ConversationState,
        serverTimeHandler: {
          toServerTimestamp: fnForTest().mockImplementation(() => {
            return currentTimestamp;
          }),
        },
      });
      callingRepositoryForTest = callingRepo;

      const avs = await callingRepo.initAvs(selfUser, createUuid());
      const rejectSpy = spyOnForTest(avs.wCall, 'reject').mockClear();
      callingRepo.setReady();
      callingRepo.onIncomingCall(incomingCallCallback);

      return {
        callingRepo,
        conversation,
        incomingCallCallback,
        avsUser: avs.wUser,
        rejectSpy,
        sendIncomingSetup: async (setupReceivedAt: number) => {
          await callingRepo.onCallEvent(
            {
              content: {resp: false, sessid: 'test-session', sdp: '', type: CALL_MESSAGE_TYPE.SETUP, version: '3.0'},
              conversation: conversation.id,
              from: createUuid(),
              sender: createUuid(),
              time: new Date(setupReceivedAt).toISOString(),
              type: CALL.E_CALL,
            },
            EventRepository.SOURCE.WEB_SOCKET,
          );
        },
        setCurrentTimestamp: (timestamp: number) => {
          currentTimestamp = timestamp;
        },
        triggerIncomingh: (shouldRing: 0 | 1) => {
          callingRepo['incomingCall'](
            conversation.id,
            Math.floor(currentTimestamp / 1000),
            selfUser.id,
            createUuid(),
            0,
            shouldRing,
            CONV_TYPE.ONEONONE,
          );
        },
      };
    };

    it('does not ring when AVS asks after an incoming SETUP that is older than the call event lifetime', async () => {
      const setupReceivedAt = 1_700_000_000_000;
      const {
        callingRepo,
        conversation,
        incomingCallCallback,
        avsUser,
        rejectSpy,
        sendIncomingSetup,
        setCurrentTimestamp,
        triggerIncomingh,
      } = await setupIncomingCallContext();

      await sendIncomingSetup(setupReceivedAt);
      setCurrentTimestamp(setupReceivedAt + EventRepository.CONFIG.E_CALL_EVENT_LIFETIME + 1);
      triggerIncomingh(1);

      expect(incomingCallCallback).not.toHaveBeenCalled();
      expect(callingRepo['callState'].calls()).toHaveLength(0);
      expect(rejectSpy).toHaveBeenCalledWith(avsUser, conversation.id);
    });

    it('rings when the incoming SETUP is still within the call event lifetime', async () => {
      const setupReceivedAt = 1_700_000_000_000;
      const {callingRepo, incomingCallCallback, rejectSpy, sendIncomingSetup, setCurrentTimestamp, triggerIncomingh} =
        await setupIncomingCallContext();

      await sendIncomingSetup(setupReceivedAt);
      setCurrentTimestamp(setupReceivedAt + EventRepository.CONFIG.E_CALL_EVENT_LIFETIME);
      triggerIncomingh(1);

      expect(incomingCallCallback).toHaveBeenCalledTimes(1);
      expect(callingRepo['callState'].calls()).toHaveLength(1);
      expect(rejectSpy).not.toHaveBeenCalled();
    });

    it('rings when AVS asks to ring and no incoming SETUP was recorded', async () => {
      const {callingRepo, incomingCallCallback, rejectSpy, triggerIncomingh} = await setupIncomingCallContext();

      triggerIncomingh(1);

      expect(incomingCallCallback).toHaveBeenCalledTimes(1);
      expect(callingRepo['callState'].calls()).toHaveLength(1);
      expect(rejectSpy).not.toHaveBeenCalled();
    });

    it('does not reject a non-ringing incoming call after a stale SETUP', async () => {
      const setupReceivedAt = 1_700_000_000_000;
      const {callingRepo, incomingCallCallback, rejectSpy, sendIncomingSetup, setCurrentTimestamp, triggerIncomingh} =
        await setupIncomingCallContext();

      await sendIncomingSetup(setupReceivedAt);
      setCurrentTimestamp(setupReceivedAt + EventRepository.CONFIG.E_CALL_EVENT_LIFETIME + 1);
      triggerIncomingh(0);

      expect(incomingCallCallback).toHaveBeenCalledTimes(1);
      expect(callingRepo['callState'].calls()).toHaveLength(1);
      expect(callingRepo['callState'].calls()[0].reason()).toBe(REASON.STILL_ONGOING);
      expect(rejectSpy).not.toHaveBeenCalled();
    });

    it('rings after a newer SETUP replaces an expired invite', async () => {
      const firstSetupReceivedAt = 1_700_000_000_000;
      const secondSetupReceivedAt = firstSetupReceivedAt + EventRepository.CONFIG.E_CALL_EVENT_LIFETIME + 1;
      const {callingRepo, incomingCallCallback, rejectSpy, sendIncomingSetup, setCurrentTimestamp, triggerIncomingh} =
        await setupIncomingCallContext();

      await sendIncomingSetup(firstSetupReceivedAt);
      setCurrentTimestamp(secondSetupReceivedAt);
      await sendIncomingSetup(secondSetupReceivedAt);
      triggerIncomingh(1);

      expect(incomingCallCallback).toHaveBeenCalledTimes(1);
      expect(callingRepo['callState'].calls()).toHaveLength(1);
      expect(rejectSpy).not.toHaveBeenCalled();
    });
  });
});

describe.skip('E2E audio call', () => {
  beforeAll(initializeBrowserAvs);

  const client = createCallingRepositoryWithoutEventSubscriptions({post: fnForTest()});
  type E2ECallingRepositorySpies = {
    checkConcurrentJoinedCall: () => Promise<boolean>;
    getCallMediaStream: (...args: unknown[]) => Promise<MediaStream>;
    getMediaStream: (...args: unknown[]) => Promise<MediaStream>;
    incomingCallCallback: (call: Call) => void;
    sendMessage: (...args: unknown[]) => void;
    updateParticipantStream: (...args: unknown[]) => void;
  };

  type MockedCallingRepository = Omit<CallingRepository, keyof E2ECallingRepositorySpies> & E2ECallingRepositorySpies;

  const mockedClient = client as unknown as MockedCallingRepository;
  const user = new User('user-1', '', translateForTest);
  let remoteWuser: number;
  let wCall: Wcall;

  beforeAll(() => {
    spyOnForTest(client, 'fetchConfig').mockResolvedValue({ice_servers: [], ttl: 3600});
    spyOnForTest(mockedClient, 'getCallMediaStream').mockResolvedValue(
      new MediaStream([createAudioTrackForCallingRepositoryTest()]),
    );
    spyOnForTest(mockedClient, 'getMediaStream').mockReturnValue(
      Promise.resolve(new MediaStream([createAudioTrackForCallingRepositoryTest()])),
    );
    spyOnForTest(client, 'onCallEvent');
    spyOnForTest(mockedClient, 'updateParticipantStream');
    spyOnForTest(mockedClient, 'incomingCallCallback').mockImplementation(call => {
      client.answerCall(call, CALL_TYPE.NORMAL);
    });
    spyOnForTest(mockedClient, 'checkConcurrentJoinedCall').mockReturnValue(Promise.resolve(true));
    spyOnForTest(mockedClient, 'sendMessage').mockImplementation(
      (context, convId: string, userId: string, clientid: string, destUserId, destDeviceId, payload: string) => {
        wCall.recvMsg(
          remoteWuser,
          payload,
          payload.length,
          Date.now(),
          Date.now(),
          convId,
          userId,
          clientid,
          CONV_TYPE.CONFERENCE,
          0, // no meeting
        );
      },
    );
    return client.initAvs(user, 'device').then(({wCall: wCallInstance}) => {
      remoteWuser = createAutoAnsweringWuser(wCallInstance, client);
      wCall = wCallInstance;
    });
  });

  let joinedCallSub: Subscription;
  let activeCallsSub: Subscription;
  let callClosed: Promise<void>;
  let callConnected: Promise<void>;
  let resolveCallClosed: () => void = noop;
  let resolveCallConnected: () => void = noop;
  let rejectCallConnected: (reason: unknown) => void = () => {
    return;
  };
  let audioFlowingInterval: ReturnType<typeof setInterval> | undefined;
  let hasObservedActiveCall = false;

  function clearAudioFlowingIntervalForTest(): void {
    if (isUndefined(audioFlowingInterval)) {
      return;
    }

    clearInterval(audioFlowingInterval);
    audioFlowingInterval = undefined;
  }

  beforeEach(() => {
    callClosed = new Promise(resolve => {
      resolveCallClosed = resolve;
    });
    hasObservedActiveCall = false;
    callConnected = new Promise((resolve, reject) => {
      resolveCallConnected = resolve;
      rejectCallConnected = reject;
    });

    joinedCallSub = client['callState'].joinedCall.subscribe(call => {
      if (isUndefined(call)) {
        return;
      }

      audioFlowingInterval = setInterval(async () => {
        try {
          const stats = client.getStats(call.conversation.qualifiedId);
          if (isUndefined(stats)) {
            return;
          }

          const audioStats = extractAudioStats(await stats);
          if (audioStats.length === 0) {
            return;
          }

          resolveCallConnected();
          clearAudioFlowingIntervalForTest();
        } catch (error: unknown) {
          rejectCallConnected(error);
          clearAudioFlowingIntervalForTest();
        }
      }, 30);
    });
    activeCallsSub = client['callState'].calls.subscribe(calls => {
      if (calls.length > 0) {
        hasObservedActiveCall = true;
        return;
      }

      if (hasObservedActiveCall) {
        resolveCallClosed();
      }
    });
  });

  afterEach(() => {
    clearAudioFlowingIntervalForTest();

    joinedCallSub.dispose();
    activeCallsSub.dispose();
  });

  it('calls and connect with the remote user', async () => {
    const conversation = createConversation();
    await client.startCall(conversation);
    await callConnected;

    expect(client['sendMessage']).toHaveBeenCalledTimes(1);
    expect(client.onCallEvent).toHaveBeenCalledTimes(1);

    const stats = client.getStats(conversation.qualifiedId);
    if (isUndefined(stats)) {
      throw new Error('Call statistics were unavailable after audio started flowing');
    }

    const audioStats = extractAudioStats(await stats);
    expect(audioStats.length).toBeGreaterThan(0);
    audioStats.forEach(stats => {
      expect(stats.bytesFlowing).toBeGreaterThan(0);
    });

    expect(client['callState'].joinedCall()).toBeDefined();
    await client.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
    await callClosed;
  });

  it('answers an incoming call and connect with the remote peer', async () => {
    const conversationId = createConversation().qualifiedId;
    const NO_MEETING = 0;
    wCall.start(remoteWuser, conversationId.id, CALL_TYPE.NORMAL, CONV_TYPE.ONEONONE, 0, NO_MEETING);
    await callConnected;

    expect(client.onCallEvent).toHaveBeenCalled();
    expect(client['incomingCallCallback']).toHaveBeenCalled();

    const stats = client.getStats(conversationId);
    if (isUndefined(stats)) {
      throw new Error('Call statistics were unavailable after audio started flowing');
    }

    const audioStats = extractAudioStats(await stats);
    expect(audioStats.length).toBeGreaterThan(0);
    audioStats.forEach(stats => {
      expect(stats.bytesFlowing).toBeGreaterThan(0);
    });

    await client.leaveCall(conversationId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
    await callClosed;
  });
});

describe('NotificationHandlingState', () => {
  beforeAll(initializeBrowserAvs);

  let client: CallingRepository;
  const user = new User('user-1', '', translateForTest);
  let wCall: Wcall;
  let wUserNumber: number;
  let autoAnsweringUserForTest: number | undefined;
  //
  beforeEach(() => {
    client = createCallingRepositoryForTest({
      eventRepository: {injectEvent: noop} as unknown as EventRepository,
      mediaDevicesHandler: {
        setOnMediaDevicesRefreshHandler: noop,
      } as unknown as MediaDevicesHandler,
    }).repository;

    return client.initAvs(user, 'device').then(({wCall: wCallInstance, wUser}) => {
      autoAnsweringUserForTest = createAutoAnsweringWuser(wCallInstance, client);
      wCall = wCallInstance;
      wUserNumber = wUser;
    });
  });

  afterEach(() => {
    if (!isUndefined(autoAnsweringUserForTest)) {
      wCall.destroy(autoAnsweringUserForTest);
      autoAnsweringUserForTest = undefined;
    }
    client.destroy();
    restoreAllMocks();
  });

  it('handle STREAM state notification', () => {
    spyOnForTest(wCall, 'processNotifications');

    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, NOTIFICATION_HANDLING_STATE.STREAM);

    expect(wCall.processNotifications).toHaveBeenCalledWith(wUserNumber, 1);
  });

  it('handle RECOVERY state notification', () => {
    spyOnForTest(wCall, 'processNotifications');

    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, NOTIFICATION_HANDLING_STATE.RECOVERY);

    expect(wCall.processNotifications).toHaveBeenCalledWith(wUserNumber, 1);
  });

  it('handle WEB_SOCKET state notification', () => {
    spyOnForTest(wCall, 'processNotifications');

    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, NOTIFICATION_HANDLING_STATE.WEB_SOCKET);

    expect(wCall.processNotifications).toHaveBeenCalledWith(wUserNumber, 0);
  });
});

describe('init AVS state', () => {
  beforeAll(initializeBrowserAvs);

  let client: CallingRepository;
  const user = new User('user-1', '', translateForTest);
  let wCall: Wcall | undefined;
  let autoAnsweringUserForTest: number | undefined;
  beforeEach(() => {
    testTimerApi.useFakeTimers();
    spyOnForTest(Date, 'now');
    client = createCallingRepositoryForTest({
      eventRepository: {injectEvent: noop} as unknown as EventRepository,
      mediaDevicesHandler: {
        setOnMediaDevicesRefreshHandler: noop,
      } as unknown as MediaDevicesHandler,
    }).repository;
  });

  afterEach(() => {
    if (!isUndefined(autoAnsweringUserForTest) && !isUndefined(wCall)) {
      wCall.destroy(autoAnsweringUserForTest);
      autoAnsweringUserForTest = undefined;
    }
    client.destroy();
    wCall = undefined;
    testTimerApi.useRealTimers();
    restoreAllMocks();
  });

  it('start polling', async () => {
    const nowMock = spyOnForTest(Date, 'now');
    nowMock.mockReturnValue(0);
    const {wCall: wCallInstance} = await client.initAvs(user, 'device');
    wCall = wCallInstance;
    autoAnsweringUserForTest = createAutoAnsweringWuser(wCallInstance, client);
    spyOnForTest(wCallInstance, 'setBackground');
    spyOnForTest(wCallInstance, 'poll');
    nowMock.mockReturnValue(500);
    testTimerApi.advanceTimersByTime(500);

    expect(wCallInstance.poll).toHaveBeenCalledTimes(1);
    expect(wCallInstance.setBackground).not.toHaveBeenCalled();
  });

  it('set info that app was in background to AVS', async () => {
    const nowMock = spyOnForTest(Date, 'now');
    nowMock.mockReturnValue(0);
    const {wCall: wCallInstance} = await client.initAvs(user, 'device');
    wCall = wCallInstance;
    autoAnsweringUserForTest = createAutoAnsweringWuser(wCallInstance, client);
    spyOnForTest(wCallInstance, 'setBackground');
    spyOnForTest(wCallInstance, 'poll');
    nowMock.mockReturnValue(3001);
    testTimerApi.advanceTimersByTime(500);

    expect(wCallInstance.poll).toHaveBeenCalledTimes(1);
    expect(wCallInstance.setBackground).toHaveBeenCalledTimes(1);
  });

  it('set info that app was in background to AVS fails', async () => {
    const nowMock = spyOnForTest(Date, 'now');
    nowMock.mockReturnValue(0);
    const {wCall: wCallInstance} = await client.initAvs(user, 'device');
    wCall = wCallInstance;
    autoAnsweringUserForTest = createAutoAnsweringWuser(wCallInstance, client);
    spyOnForTest(wCallInstance, 'setBackground').mockImplementation(() => {
      throw new Error('AVS set background fails');
    });
    spyOnForTest(wCallInstance, 'poll');
    nowMock.mockReturnValue(3001);
    testTimerApi.advanceTimersByTime(500);

    expect(wCallInstance.poll).toHaveBeenCalledTimes(1);
    expect(wCallInstance.setBackground).toHaveBeenCalledTimes(1);
    expect(wCallInstance.setBackground).toThrow('AVS set background fails');
  });
});

const createLinkInsideDetachedWindow = (detachedWindow: Window, target = '_blank'): HTMLAnchorElement => {
  detachedWindow.document.body.innerHTML = `<a href="https://wire.com" target="${target}">Wire</a>`;

  return requireValueForTest(detachedWindow.document.querySelector('a'));
};

describe('setupDetachedWindowExternalLinksClick', () => {
  let detachedWindow: Window;
  let openerWindow: Window;

  beforeEach(() => {
    spyOnForTest(Runtime, 'isDesktopApp').mockReturnValue(true);

    detachedWindow = {
      document: document.implementation.createHTMLDocument('detached-window'),
    } as Window;

    openerWindow = {
      open: fnForTest(),
    } as unknown as Window;
  });

  afterEach(() => {
    restoreAllMocks();
  });

  it('opens _blank links in the opener window', () => {
    const link = createLinkInsideDetachedWindow(detachedWindow, '_blank');

    const cleanup = setupDetachedWindowExternalLinksClick(detachedWindow, openerWindow);

    link.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));

    expect(openerWindow.open).toHaveBeenCalledWith('https://wire.com/');
    cleanup();
  });

  it('does not handle non _blank links', () => {
    const link = createLinkInsideDetachedWindow(detachedWindow, '_self');

    const cleanup = setupDetachedWindowExternalLinksClick(detachedWindow, openerWindow);

    link.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));

    expect(openerWindow.open).not.toHaveBeenCalled();
    cleanup();
  });

  it('does not handle links outside the desktop app', () => {
    spyOnForTest(Runtime, 'isDesktopApp').mockReturnValue(false);

    const link = createLinkInsideDetachedWindow(detachedWindow, '_blank');

    const cleanup = setupDetachedWindowExternalLinksClick(detachedWindow, openerWindow);

    link.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));

    expect(openerWindow.open).not.toHaveBeenCalled();
    cleanup();
  });

  it('removes the click listener on cleanup', () => {
    const link = createLinkInsideDetachedWindow(detachedWindow, '_blank');

    const cleanup = setupDetachedWindowExternalLinksClick(detachedWindow, openerWindow);
    cleanup();

    link.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));

    expect(openerWindow.open).not.toHaveBeenCalled();
  });
});

describe('central acquire call media flow', () => {
  type CallingRepositoryTestApi = {
    acquireCallMedia(call: Call, query: MediaStreamQuery): Promise<MediaStream>;
  };

  let activeCall: Call;
  let callState: CallState;
  let mediaStreamHandler: MediaStreamHandler;
  let mediaDeviceandler: MediaDevicesHandler;
  let backgroundEffectsHandler: BackgroundEffectsHandler;
  let callingRepository: CallingRepository;
  let selfParticipant: Participant;

  beforeEach(() => {
    mediaStreamHandler = Object.assign(Object.create(MediaStreamHandler.prototype) as MediaStreamHandler, {
      requestMediaStream: fnForTest(),
    });

    mediaDeviceandler = Object.assign(Object.create(MediaDevicesHandler.prototype) as MediaDevicesHandler, {
      initializeMediaDevices: fnForTest(),
    });

    backgroundEffectsHandler = Object.assign(
      Object.create(BackgroundEffectsHandler.prototype) as BackgroundEffectsHandler,
      {
        isBackgroundEffectEnabled: fnForTest(() => {
          return true;
        }),
        applyBackgroundEffect: fnForTest(),
        setPreferredBackgroundEffect: fnForTest(),
      },
    );

    selfParticipant = Object.assign(Object.create(Participant.prototype) as Participant, {
      hasActiveVideo: fnForTest(() => {
        return true;
      }),
      sharesScreen: fnForTest(() => {
        return false;
      }),

      audioStream: ko.observable<MediaStream | undefined>(undefined),
      videoStream: ko.observable<MediaStream | undefined>(undefined),
      processedVideoStream: ko.observable<{stream: MediaStream; release: () => void} | undefined>(undefined),

      releaseProcessedVideoStream: fnForTest(),
      getMediaStream: fnForTest(),
      updateMediaStream: fnForTest(),
      videoState: fnForTest(() => {
        return VIDEO_STATE.STARTED;
      }),
      releaseVideoStream: fnForTest(),
    });

    activeCall = Object.assign(Object.create(Call.prototype) as Call, {
      participants: ko.observableArray<Participant>([]),
      getSelfParticipant: fnForTest(() => {
        return selfParticipant;
      }),
      isGroupOrConference: false,
      state: ko.observable(CALL_STATE.MEDIA_ESTAB),
    });

    callState = new CallState();

    callingRepository = captureCallingRepositorySubscriptionsForTest(() => {
      return new CallingRepository(
        {} as any,
        {} as any,
        {} as any,
        mediaStreamHandler,
        mediaDeviceandler,
        {} as any,
        backgroundEffectsHandler,
        {} as any,
        createExecutingFireAndForgetInvokerForTest(),
        {} as any,
        {} as any,
        callState,
      );
    });

    callingRepository['changeMediaSource'] = fnForTest();
    callingRepository['stopMediaSource'] = fnForTest();
    callingRepository['parseQualifiedId'] = fnForTest((): QualifiedId => {
      return {domain: '', id: 'parsed-conv-id'};
    });

    spyOnForTest(callingRepository, 'findCall').mockReturnValue(activeCall);
  });

  afterEach(() => {
    restoreAllMocks();
  });

  it('acquires audio media and updates the self participant', async () => {
    const repositoryTestApi = callingRepository as unknown as CallingRepositoryTestApi;
    const audioTrack = createAudioTrackForCallingRepositoryTest();
    const stream = new MediaStream([audioTrack]);
    spyOnForTest(mediaStreamHandler, 'requestMediaStream').mockResolvedValue(stream);

    const result = await repositoryTestApi.acquireCallMedia(activeCall, {
      audio: true,
    });

    expect(mediaStreamHandler.requestMediaStream).toHaveBeenCalledWith(
      true,
      false,
      false,
      activeCall.isGroupOrConference,
    );

    expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(stream, true);

    expect(result).toBe(selfParticipant.getMediaStream());
    audioTrack.stop();
  });

  it('applies the current background effect when camera media is requested', async () => {
    const repositoryTestApi = callingRepository as unknown as CallingRepositoryTestApi;
    const videoTrack = createVideoTrackForCallingRepositoryTest();
    const stream = new MediaStream([videoTrack]);
    spyOnForTest(mediaStreamHandler, 'requestMediaStream').mockResolvedValue(stream);

    const applyBackgroundEffectSpy = spyOnForTest(
      repositoryTestApi as unknown as {
        applyCurrentBackgroundEffectOnSelfParticipant(stream: MediaStream): Promise<MediaStream | void>;
      },
      'applyCurrentBackgroundEffectOnSelfParticipant',
    ).mockResolvedValue(stream);

    await repositoryTestApi.acquireCallMedia(activeCall, {
      camera: true,
    });

    expect(applyBackgroundEffectSpy).toHaveBeenCalledWith(stream, false, activeCall);
    videoTrack.stop();
  });

  it('does not apply background effects for audio-only media', async () => {
    const repositoryTestApi = callingRepository as unknown as CallingRepositoryTestApi;
    const audioTrack = createAudioTrackForCallingRepositoryTest();
    const stream = new MediaStream([audioTrack]);
    spyOnForTest(mediaStreamHandler, 'requestMediaStream').mockResolvedValue(stream);

    const applyBackgroundEffectSpy = spyOnForTest(
      repositoryTestApi as any,
      'applyCurrentBackgroundEffectOnSelfParticipant',
    );

    await repositoryTestApi.acquireCallMedia(activeCall, {
      audio: true,
    });

    expect(applyBackgroundEffectSpy).not.toHaveBeenCalled();

    expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(stream, true);
    audioTrack.stop();
  });

  it('stops acquired tracks when the call ended while acquiring media', async () => {
    const repositoryTestApi = callingRepository as unknown as CallingRepositoryTestApi;
    const track = {
      stop: fnForTest(),
    } as unknown as MediaStreamTrack;

    const stream = {
      getTracks: () => {
        return [track];
      },
      getVideoTracks: () => {
        return [];
      },
      getAudioTracks: () => {
        return [];
      },
    } as unknown as MediaStream;

    spyOnForTest(mediaStreamHandler, 'requestMediaStream').mockResolvedValue(stream);

    activeCall.state(CALL_STATE.NONE);

    await repositoryTestApi.acquireCallMedia(activeCall, {
      audio: true,
    });

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(selfParticipant.updateMediaStream).not.toHaveBeenCalled();
  });

  it('stops acquired media when the call ends during acquisition', async () => {
    const repositoryTestApi = callingRepository as unknown as CallingRepositoryTestApi;
    const selfParticipant = createSelfParticipant();
    activeCall.state(CALL_STATE.MEDIA_ESTAB);

    const audioTrack = {
      stop: fnForTest(),
    } as unknown as MediaStreamTrack;

    const mediaStream = {
      getTracks: () => {
        return [audioTrack];
      },
      getVideoTracks: () => {
        return [];
      },
      getAudioTracks: () => {
        return [audioTrack];
      },
    } as unknown as MediaStream;

    let resolveMediaStream: (stream: MediaStream) => void = () => {
      return null;
    };

    spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream').mockReturnValue(
      new Promise(resolve => {
        resolveMediaStream = resolve;
      }),
    );

    const stopSpy = spyOnForTest(audioTrack, 'stop');
    const updateMediaStreamSpy = spyOnForTest(selfParticipant, 'updateMediaStream');

    const acquisition = repositoryTestApi.acquireCallMedia(activeCall, {
      audio: true,
    });

    // Call ends while getUserMedia/requestMediaStream is still pending.
    activeCall.state(CALL_STATE.NONE);

    resolveMediaStream(mediaStream);

    await acquisition;

    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(updateMediaStreamSpy).not.toHaveBeenCalled();
  });

  it('shares media acquisition between concurrent requests', async () => {
    activeCall.state(CALL_STATE.INCOMING);

    const audioTrack = createAudioTrackForCallingRepositoryTest();
    const mediaStream = new MediaStream([audioTrack]);

    selfParticipant.updateMediaStream = fnForTest((stream: MediaStream) => {
      if (stream.getAudioTracks().length > 0) {
        selfParticipant.audioStream(new MediaStream(stream.getAudioTracks()));
      }

      return selfParticipant.getMediaStream();
    });

    selfParticipant.getMediaStream = fnForTest(() => {
      const audioTracks = selfParticipant.audioStream()?.getAudioTracks() ?? [];
      return new MediaStream(audioTracks);
    });

    let resolveMediaStream: (stream: MediaStream) => void = () => {
      return null;
    };

    const requestMediaStreamSpy = spyOnForTest(
      callingRepository['mediaStreamHandler'],
      'requestMediaStream',
    ).mockImplementation(() => {
      return new Promise<MediaStream>(resolve => {
        resolveMediaStream = resolve;
      });
    });

    spyOnForTest(callingRepository['mediaDevicesHandler'], 'initializeMediaDevices').mockResolvedValue(undefined);

    // Start two acquisitions before the first one has finished.
    const firstRequest = callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
    });

    const secondRequest = callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
    });

    // Only the first request should actually acquire media.
    expect(requestMediaStreamSpy).toHaveBeenCalledTimes(1);

    resolveMediaStream(mediaStream);

    const [firstStream, secondStream] = await Promise.all([firstRequest, secondRequest]);

    // The second request must reuse the media acquired by the first request.
    expect(requestMediaStreamSpy).toHaveBeenCalledTimes(1);
    expect(selfParticipant.updateMediaStream).toHaveBeenCalledTimes(1);

    expect(selfParticipant.audioStream()?.getAudioTracks()[0]).toBe(audioTrack);
    expect(firstStream.getAudioTracks()[0]).toBe(audioTrack);
    expect(secondStream.getAudioTracks()[0]).toBe(audioTrack);

    audioTrack.stop();
  });

  it('requests only camera when audio is already available', async () => {
    activeCall.state(CALL_STATE.INCOMING);
    spyOnForTest(backgroundEffectsHandler, 'isBackgroundEffectEnabled').mockReturnValue(false);

    const audioTrack = createAudioTrackForCallingRepositoryTest();
    selfParticipant.audioStream(new MediaStream([audioTrack]));

    const videoTrack = createVideoTrackForCallingRepositoryTest();

    selfParticipant.updateMediaStream = fnForTest((stream: MediaStream) => {
      if (stream.getAudioTracks().length > 0) {
        selfParticipant.audioStream(new MediaStream(stream.getAudioTracks()));
      }

      if (stream.getVideoTracks().length > 0) {
        selfParticipant.videoStream(new MediaStream(stream.getVideoTracks()));
      }

      return selfParticipant.getMediaStream();
    });

    selfParticipant.getMediaStream = fnForTest(() => {
      const audioTracks = selfParticipant.audioStream()?.getAudioTracks() ?? [];
      const videoTracks = selfParticipant.videoStream()?.getVideoTracks() ?? [];

      return new MediaStream([...audioTracks, ...videoTracks]);
    });

    const requestMediaStreamSpy = spyOnForTest(
      callingRepository['mediaStreamHandler'],
      'requestMediaStream',
    ).mockResolvedValue(new MediaStream([videoTrack]));

    spyOnForTest(callingRepository['mediaDevicesHandler'], 'initializeMediaDevices').mockResolvedValue(undefined);

    await callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
      camera: true,
    });

    expect(requestMediaStreamSpy).toHaveBeenCalledTimes(1);

    const [audio, camera] = requestMediaStreamSpy.mock.calls[0];

    expect(audio).toBe(false);
    expect(camera).toBe(true);

    audioTrack.stop();
    videoTrack.stop();
  });

  it('requests only audio when camera is already available', async () => {
    activeCall.state(CALL_STATE.INCOMING);

    // acquireCallMedia only needs an existing stream to consider camera cached.
    selfParticipant.videoStream(new MediaStream());

    const audioTrack = createAudioTrackForCallingRepositoryTest();
    const acquiredStream = new MediaStream([audioTrack]);

    const getMediaStreamSpy = spyOnForTest(callingRepository as any, 'getMediaStream').mockResolvedValue(
      acquiredStream,
    );

    selfParticipant.updateMediaStream = fnForTest((stream: MediaStream) => {
      if (stream.getAudioTracks().length > 0) {
        selfParticipant.audioStream(new MediaStream(stream.getAudioTracks()));
      }

      return selfParticipant.getMediaStream();
    });

    selfParticipant.getMediaStream = fnForTest(() => {
      const audioTracks = selfParticipant.audioStream()?.getAudioTracks() ?? [];
      const videoTracks = selfParticipant.videoStream()?.getVideoTracks() ?? [];

      return new MediaStream([...audioTracks, ...videoTracks]);
    });

    await callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
      camera: true,
    });

    expect(getMediaStreamSpy).toHaveBeenCalledTimes(1);
    expect(getMediaStreamSpy).toHaveBeenCalledWith(
      {
        audio: true,
      },
      activeCall.isGroupOrConference,
    );

    audioTrack.stop();
  });

  it('requests only missing media after waiting for an ongoing acquisition', async () => {
    activeCall.state(CALL_STATE.INCOMING);
    spyOnForTest(backgroundEffectsHandler, 'isBackgroundEffectEnabled').mockReturnValue(false);

    const audioTrack = createAudioTrackForCallingRepositoryTest();

    const videoTrack = createVideoTrackForCallingRepositoryTest();

    selfParticipant.updateMediaStream = fnForTest((stream: MediaStream) => {
      if (stream.getAudioTracks().length > 0) {
        selfParticipant.audioStream(new MediaStream(stream.getAudioTracks()));
      }

      if (stream.getVideoTracks().length > 0) {
        selfParticipant.videoStream(new MediaStream(stream.getVideoTracks()));
      }

      return selfParticipant.getMediaStream();
    });

    selfParticipant.getMediaStream = fnForTest(() => {
      const audioTracks = selfParticipant.audioStream()?.getAudioTracks() ?? [];
      const videoTracks = selfParticipant.videoStream()?.getVideoTracks() ?? [];

      return new MediaStream([...audioTracks, ...videoTracks]);
    });

    let resolveAudioRequest: (stream: MediaStream) => void = () => {
      return null;
    };

    const requestMediaStreamSpy = spyOnForTest(callingRepository['mediaStreamHandler'], 'requestMediaStream')
      .mockImplementationOnce(() => {
        return new Promise<MediaStream>(resolve => {
          resolveAudioRequest = resolve;
        });
      })
      .mockResolvedValueOnce(new MediaStream([videoTrack]));

    spyOnForTest(callingRepository['mediaDevicesHandler'], 'initializeMediaDevices').mockResolvedValue(undefined);

    const audioRequest = callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
    });

    const cameraRequest = callingRepository['acquireCallMedia'](activeCall, {
      camera: true,
    });

    // Camera request must wait for the ongoing audio acquisition.
    expect(requestMediaStreamSpy).toHaveBeenCalledTimes(1);

    resolveAudioRequest(new MediaStream([audioTrack]));

    await Promise.all([audioRequest, cameraRequest]);

    expect(requestMediaStreamSpy).toHaveBeenCalledTimes(2);

    const [audio, camera] = requestMediaStreamSpy.mock.calls[1];

    expect(audio).toBe(false);
    expect(camera).toBe(true);

    expect(selfParticipant.audioStream()?.getAudioTracks()[0]).toBe(audioTrack);

    audioTrack.stop();
    videoTrack.stop();
  });

  it('stops acquired tracks when the call ends during media acquisition', async () => {
    activeCall.state(CALL_STATE.INCOMING);

    const audioTrack = {
      stop: fnForTest(),
    } as unknown as MediaStreamTrack;

    const acquiredStream = {
      getTracks: () => {
        return [audioTrack];
      },
      getVideoTracks: () => {
        return [];
      },
      getAudioTracks: () => {
        return [audioTrack];
      },
    } as unknown as MediaStream;

    const stopSpy = spyOnForTest(audioTrack, 'stop');

    let resolveMediaStream: (stream: MediaStream) => void = () => {
      return null;
    };

    spyOnForTest(callingRepository as any, 'getMediaStream').mockImplementation(() => {
      return new Promise<MediaStream>(resolve => {
        resolveMediaStream = resolve;
      });
    });

    const request = callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
    });

    // The call ends while media acquisition is pending.
    activeCall.state(CALL_STATE.NONE);

    resolveMediaStream(acquiredStream);

    const result = await request;

    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(selfParticipant.updateMediaStream).not.toHaveBeenCalled();
    expect(selfParticipant.audioStream()).toBeUndefined();

    expect(result).toBe(acquiredStream);
  });

  it('preserves NoAudioInputError when acquiring audio and camera fails because of audio', async () => {
    const audioError = new NoAudioInputError(new Error('Microphone unavailable'));

    spyOnForTest(callingRepository as any, 'getMediaStream').mockRejectedValue(audioError);

    await expect(
      callingRepository['acquireCallMedia'](activeCall, {
        audio: true,
        camera: true,
      }),
    ).rejects.toBeInstanceOf(NoAudioInputError);
  });

  it('acquires audio and camera separately when both are missing', async () => {
    const audioStream = new MediaStream();
    const cameraStream = new MediaStream();

    const getMediaStreamSpy = spyOnForTest(callingRepository as any, 'getMediaStream')
      .mockResolvedValueOnce(audioStream)
      .mockResolvedValueOnce(cameraStream);

    spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant').mockResolvedValue(
      undefined,
    );

    selfParticipant.audioStream(undefined);
    selfParticipant.videoStream(undefined);

    await callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
      camera: true,
    });

    expect(getMediaStreamSpy).toHaveBeenCalledTimes(2);

    expect(getMediaStreamSpy).toHaveBeenNthCalledWith(1, {audio: true}, activeCall.isGroupOrConference);

    expect(getMediaStreamSpy).toHaveBeenNthCalledWith(2, {camera: true}, activeCall.isGroupOrConference);
  });

  it('keeps the camera stream when joining before the call is connected', async () => {
    activeCall.state(CALL_STATE.OUTGOING);
    spyOnForTest(backgroundEffectsHandler, 'isBackgroundEffectEnabled').mockReturnValue(false);

    const audioTrack = createAudioTrackForCallingRepositoryTest();
    const videoTrack = createVideoTrackForCallingRepositoryTest();
    const audioStream = new MediaStream([audioTrack]);
    const cameraStream = new MediaStream([videoTrack]);

    spyOnForTest(callingRepository as any, 'getMediaStream')
      .mockResolvedValueOnce(audioStream)
      .mockResolvedValueOnce(cameraStream);

    selfParticipant.updateMediaStream = fnForTest((stream: MediaStream) => {
      if (stream.getAudioTracks().length > 0) {
        selfParticipant.audioStream(new MediaStream(stream.getAudioTracks()));
      }
      if (stream.getVideoTracks().length > 0) {
        selfParticipant.videoStream(new MediaStream(stream.getVideoTracks()));
      }
      return new MediaStream();
    });

    await callingRepository['acquireCallMedia'](activeCall, {
      audio: true,
      camera: true,
    });

    expect(selfParticipant.audioStream()?.getAudioTracks()[0]).toBe(audioTrack);
    expect(selfParticipant.videoStream()?.getVideoTracks()[0]).toBe(videoTrack);

    audioTrack.stop();
    videoTrack.stop();
  });

  it('keeps acquired audio when camera acquisition fails', async () => {
    const audioStream = new MediaStream();
    const cameraError = new Error('Camera unavailable');

    const getMediaStreamSpy = spyOnForTest(callingRepository as any, 'getMediaStream')
      .mockResolvedValueOnce(audioStream)
      .mockRejectedValueOnce(cameraError);

    selfParticipant.audioStream(undefined);
    selfParticipant.videoStream(undefined);

    await expect(
      callingRepository['acquireCallMedia'](activeCall, {
        audio: true,
        camera: true,
      }),
    ).rejects.toBe(cameraError);

    expect(getMediaStreamSpy).toHaveBeenNthCalledWith(1, {audio: true}, activeCall.isGroupOrConference);

    expect(getMediaStreamSpy).toHaveBeenNthCalledWith(2, {camera: true}, activeCall.isGroupOrConference);

    expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(audioStream, true);
  });
});

describe('set background effect', () => {
  let activeCall: Call;
  let callState: CallState;
  let mediaStreamHandler: MediaStreamHandler;
  let backgroundEffectsHandler: BackgroundEffectsHandler;
  let callingRepository: CallingRepository;
  let selfParticipant: Participant;

  const createMediaStream = (
    id: string,
    {
      hasVideo = true,
      hasAudio = false,
    }: {
      hasVideo?: boolean;
      hasAudio?: boolean;
    } = {},
  ): MediaStream => {
    const videoTrack = {
      id: `${id}-video`,
      kind: 'video',
      readyState: 'live',
      stop: fnForTest(),
    } as unknown as MediaStreamTrack;

    const audioTrack = {
      id: `${id}-audio`,
      kind: 'audio',
      readyState: 'live',
      stop: fnForTest(),
    } as unknown as MediaStreamTrack;

    const videoTracks = hasVideo ? [videoTrack] : [];
    const audioTracks = hasAudio ? [audioTrack] : [];
    const tracks = [...videoTracks, ...audioTracks];

    return {
      id,
      getVideoTracks: fnForTest(() => {
        return videoTracks;
      }),
      getAudioTracks: fnForTest(() => {
        return audioTracks;
      }),
      getTracks: fnForTest(() => {
        return tracks;
      }),
    } as unknown as MediaStream;
  };

  beforeEach(() => {
    mediaStreamHandler = Object.assign(Object.create(MediaStreamHandler.prototype) as MediaStreamHandler, {
      requestMediaStream: fnForTest(),
    });

    backgroundEffectsHandler = Object.assign(
      Object.create(BackgroundEffectsHandler.prototype) as BackgroundEffectsHandler,
      {
        isBackgroundEffectEnabled: fnForTest(() => {
          return true;
        }),
        applyBackgroundEffect: fnForTest(),
        setPreferredBackgroundEffect: fnForTest(),
      },
    );

    selfParticipant = Object.assign(Object.create(Participant.prototype) as Participant, {
      hasActiveVideo: fnForTest(() => {
        return true;
      }),
      sharesScreen: fnForTest(() => {
        return false;
      }),
      audioStream: fnForTest(() => {
        return undefined;
      }),
      videoStream: fnForTest(() => {
        return undefined;
      }),
      processedVideoStream: fnForTest(() => {
        return undefined;
      }),
      releaseProcessedVideoStream: fnForTest(),
      getMediaStream: fnForTest(),
      updateMediaStream: fnForTest(),
      videoState: fnForTest(() => {
        return VIDEO_STATE.STARTED;
      }),
      releaseVideoStream: fnForTest(),
    });

    activeCall = Object.assign(Object.create(Call.prototype) as Call, {
      participants: ko.observableArray<Participant>([]),
      getSelfParticipant: fnForTest(() => {
        return selfParticipant;
      }),
      isGroupOrConference: false,
      state: ko.observable(CALL_STATE.MEDIA_ESTAB),
    });

    callState = new CallState();

    callingRepository = captureCallingRepositorySubscriptionsForTest(() => {
      return new CallingRepository(
        {} as any,
        {} as any,
        {} as any,
        mediaStreamHandler,
        {} as any,
        {} as any,
        backgroundEffectsHandler,
        {} as any,
        createExecutingFireAndForgetInvokerForTest(),
        {} as any,
        {} as any,
        callState,
      );
    });

    callingRepository['changeMediaSource'] = fnForTest();
    callingRepository['stopMediaSource'] = fnForTest();
    callingRepository['parseQualifiedId'] = fnForTest((): QualifiedId => {
      return {domain: '', id: 'parsed-conv-id'};
    });

    spyOnForTest(callingRepository, 'findCall').mockReturnValue(activeCall);
  });

  afterEach(() => {
    restoreAllMocks();
  });

  describe('on refreshVideoInput', () => {
    it('applies BGE before assigning the new camera stream', async () => {
      const originalStream = createMediaStream('originalStream');
      const processedStream = createMediaStream('processedStream');
      const processedMedia = new ReleasableMediaStream(processedStream);

      spyOnForTest(mediaStreamHandler, 'requestMediaStream').mockResolvedValue(originalStream);
      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: processedMedia,
      });

      await callingRepository.refreshVideoInput();

      expect(mediaStreamHandler.requestMediaStream).toHaveBeenCalledWith(false, true, false, false);

      expect(backgroundEffectsHandler.applyBackgroundEffect).toHaveBeenCalledWith(originalStream);
      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(originalStream, true);
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(processedMedia);

      expect(callingRepository['changeMediaSource']).toHaveBeenCalledWith(
        processedStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );

      expect(callingRepository['changeMediaSource']).not.toHaveBeenCalledWith(
        originalStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );

      expect(callingRepository['stopMediaSource']).toHaveBeenCalled();
    });
  });

  describe('on getCallMediaStream', () => {
    it('applies BGE to a newly requested camera stream', async () => {
      const originalStream = createMediaStream('originalStream');
      const participantStream = createMediaStream('participantStream');

      spyOnForTest(selfParticipant, 'getMediaStream').mockReturnValue(participantStream);
      callingRepository['getMediaStream'] = fnForTest(() => {
        return Promise.resolve(originalStream);
      });

      const applySpy = spyOnForTest(
        callingRepository as any,
        'applyCurrentBackgroundEffectOnSelfParticipant',
      ).mockResolvedValue(undefined);

      const result = await (callingRepository as any).getCallMediaStream('conv-id', false, true, false);

      expect(result).toBe(participantStream);

      expect((callingRepository as any).getMediaStream).toHaveBeenCalledWith({camera: true}, false);

      expect(applySpy).toHaveBeenCalledWith(originalStream, false, activeCall);
      expect(selfParticipant.updateMediaStream).not.toHaveBeenCalled();
    });

    it('applies BGE before switching AVS to the new camera stream', async () => {
      const previousOriginalStream = createMediaStream('previousOriginalStream');
      const originalStream = createMediaStream('originalStream');
      const processedStream = createMediaStream('processedStream');
      const processedMedia = new ReleasableMediaStream(processedStream);

      spyOnForTest(mediaStreamHandler, 'requestMediaStream').mockResolvedValue(originalStream);
      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(previousOriginalStream);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: processedMedia,
      });

      await callingRepository.refreshVideoInput();

      expect(backgroundEffectsHandler.applyBackgroundEffect).toHaveBeenCalledWith(originalStream);

      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(originalStream, true);
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(processedMedia);

      expect(callingRepository['changeMediaSource']).toHaveBeenCalledWith(
        processedStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );
    });

    it('does not apply BGE when only an audio stream is requested', async () => {
      const audioStream = createMediaStream('audioStream', {
        hasVideo: false,
        hasAudio: true,
      });

      const participantStream = createMediaStream('participantStream');

      spyOnForTest(selfParticipant, 'getMediaStream').mockReturnValue(participantStream);
      spyOnForTest(callingRepository as any, 'getMediaStream').mockResolvedValue(audioStream);

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const result = await (callingRepository as any).getCallMediaStream('conv-id', true, false, false);

      expect(result).toBe(participantStream);

      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(audioStream, true);
      expect(applySpy).not.toHaveBeenCalled();
    });
  });

  describe('on warmupMediaStreams', () => {
    describe('on warmupMediaStreams', () => {
      it('applies BGE to the camera stream before updating the participant', async () => {
        const audioStream = createMediaStream('audioStream');
        const cameraStream = createMediaStream('cameraStream');

        const getMediaStreamSpy = spyOnForTest(callingRepository as any, 'getMediaStream')
          .mockResolvedValueOnce(audioStream)
          .mockResolvedValueOnce(cameraStream);

        const applySpy = spyOnForTest(
          callingRepository as any,
          'applyCurrentBackgroundEffectOnSelfParticipant',
        ).mockResolvedValue(cameraStream);

        const result = await (callingRepository as any).warmupMediaStreams(activeCall, true, true);

        expect(result).toBe(true);

        expect(getMediaStreamSpy).toHaveBeenNthCalledWith(1, {audio: true}, false);
        expect(getMediaStreamSpy).toHaveBeenNthCalledWith(2, {camera: true}, false);

        expect(applySpy).toHaveBeenCalledWith(cameraStream, false, activeCall);

        expect(selfParticipant.videoState).toHaveBeenCalledWith(VIDEO_STATE.STARTED);
      });
    });

    it('updates the participant directly when BGE is disabled', async () => {
      const originalStream = createMediaStream('originalStream');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(backgroundEffectsHandler, 'isBackgroundEffectEnabled').mockReturnValue(false);
      spyOnForTest(callingRepository as any, 'getMediaStream').mockResolvedValue(originalStream);

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const result = await (callingRepository as any).warmupMediaStreams(activeCall, true, true);

      expect(result).toBe(true);

      expect(applySpy).toHaveBeenCalledWith(originalStream, false, activeCall);

      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(originalStream, true);

      expect(backgroundEffectsHandler.applyBackgroundEffect).not.toHaveBeenCalled();

      expect(selfParticipant.videoState).toHaveBeenCalledWith(VIDEO_STATE.STARTED);
    });

    it('updates the participant directly for audio-only warmup', async () => {
      const audioStream = createMediaStream('audioStream', {hasVideo: false, hasAudio: true});

      spyOnForTest(callingRepository as any, 'getMediaStream').mockResolvedValue(audioStream);

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const result = await (callingRepository as any).warmupMediaStreams(activeCall, true, false);

      expect(result).toBe(true);
      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(audioStream, true);
      expect(applySpy).not.toHaveBeenCalled();
      expect(selfParticipant.videoState).not.toHaveBeenCalledWith(VIDEO_STATE.STARTED);
    });

    it('stops the requested stream when the call is already closed', async () => {
      const originalStream = createMediaStream('originalStream');
      const [videoTrack] = originalStream.getVideoTracks();

      spyOnForTest(activeCall, 'state').mockReturnValue(CALL_STATE.NONE);
      spyOnForTest(callingRepository as any, 'getMediaStream').mockResolvedValue(originalStream);

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const result = await (callingRepository as any).warmupMediaStreams(activeCall, false, true);

      expect(result).toBe(true);
      expect(videoTrack.stop).toHaveBeenCalledTimes(1);
      expect(applySpy).not.toHaveBeenCalled();
      expect(selfParticipant.updateMediaStream).not.toHaveBeenCalled();
    });

    it('returns false when requesting the stream fails', async () => {
      spyOnForTest(callingRepository as any, 'getMediaStream').mockRejectedValue(new Error('camera failed'));

      const result = await (callingRepository as any).warmupMediaStreams(activeCall, false, true);

      expect(result).toBe(false);
      expect(selfParticipant.updateMediaStream).not.toHaveBeenCalled();
    });
  });

  describe('on switchVideoBackgroundEffect', () => {
    it('stores the selected effect and reapplies it to the original stream', async () => {
      const originalStream = createMediaStream('originalStream');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(originalStream);

      const applySpy = spyOnForTest(
        callingRepository as any,
        'applyCurrentBackgroundEffectOnSelfParticipant',
      ).mockResolvedValue(originalStream);

      const effect: BackgroundEffectSelection = {type: 'blur', level: 'low'};

      await callingRepository.switchVideoBackgroundEffect(effect);

      expect(backgroundEffectsHandler.setPreferredBackgroundEffect).toHaveBeenCalledWith(effect, undefined);

      expect(applySpy).toHaveBeenCalledWith(originalStream, true);
    });

    it('only stores the selected effect when there is no active call', async () => {
      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return undefined;
        }),
      );

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const effect: BackgroundEffectSelection = {type: 'blur', level: 'low'};

      await callingRepository.switchVideoBackgroundEffect(effect);

      expect(backgroundEffectsHandler.setPreferredBackgroundEffect).toHaveBeenCalledWith(effect, undefined);

      expect(applySpy).not.toHaveBeenCalled();
    });

    it('does not apply the effect when the participant has no original video stream', async () => {
      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(undefined);

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const effect: BackgroundEffectSelection = {type: 'blur', level: 'low'};

      await callingRepository.switchVideoBackgroundEffect(effect);

      expect(backgroundEffectsHandler.setPreferredBackgroundEffect).toHaveBeenCalledWith(effect, undefined);

      expect(applySpy).not.toHaveBeenCalled();
    });

    it('does not apply the effect while screen sharing', async () => {
      const originalStream = createMediaStream('originalStream');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(originalStream);
      spyOnForTest(selfParticipant, 'sharesScreen').mockReturnValue(true);

      const applySpy = spyOnForTest(callingRepository as any, 'applyCurrentBackgroundEffectOnSelfParticipant');

      const effect: BackgroundEffectSelection = {type: 'blur', level: 'low'};

      await callingRepository.switchVideoBackgroundEffect(effect);

      expect(backgroundEffectsHandler.setPreferredBackgroundEffect).toHaveBeenCalledWith(effect, undefined);

      expect(applySpy).not.toHaveBeenCalled();
    });
  });

  describe('on apply to participant stream', () => {
    it('does not apply background effects without an active call', async () => {
      const inputStream = createMediaStream('inputStream');

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, true);

      expect(backgroundEffectsHandler.applyBackgroundEffect).not.toHaveBeenCalled();
      expect(selfParticipant.processedVideoStream).not.toHaveBeenCalled();
      expect(callingRepository['changeMediaSource']).not.toHaveBeenCalled();
      expect(result).toBeUndefined();
    });

    it('does not apply background effects while screen sharing', async () => {
      const inputStream = createMediaStream('inputStream');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'sharesScreen').mockReturnValue(true);

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, true);

      expect(backgroundEffectsHandler.applyBackgroundEffect).not.toHaveBeenCalled();
      expect(selfParticipant.processedVideoStream).not.toHaveBeenCalled();
      expect(callingRepository['changeMediaSource']).not.toHaveBeenCalled();
      expect(result).toBeUndefined();
    });

    it('assigns the processed stream and changes the AVS source', async () => {
      const inputStream = createMediaStream('inputStream');
      const processedStream = createMediaStream('processedStream');
      const processedMedia = new ReleasableMediaStream(processedStream);

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(undefined);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: processedMedia,
      });

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, true);

      expect(backgroundEffectsHandler.applyBackgroundEffect).toHaveBeenCalledWith(inputStream);

      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(inputStream, true);
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(processedMedia);

      expect(callingRepository['changeMediaSource']).toHaveBeenCalledWith(
        processedStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );

      expect(result).toBe(processedStream);
    });

    it('does not assign the original stream again when it is already stored', async () => {
      const inputStream = createMediaStream('inputStream');
      const processedStream = createMediaStream('processedStream');
      const processedMedia = new ReleasableMediaStream(processedStream);

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(inputStream);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: processedMedia,
      });

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, true);

      expect(selfParticipant.updateMediaStream).not.toHaveBeenCalled();
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(processedMedia);

      expect(callingRepository['changeMediaSource']).toHaveBeenCalledWith(
        processedStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );

      expect(result).toBe(processedStream);
    });

    it('falls back to the original stream when applying BGE fails', async () => {
      const inputStream = createMediaStream('inputStream');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(undefined);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: false,
        media: undefined,
      } as any);

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, true);

      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(inputStream, true);
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(undefined);

      expect(callingRepository['changeMediaSource']).toHaveBeenCalledWith(
        inputStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );

      expect(result).toBe(inputStream);
    });

    it('uses the original stream directly when BGE is disabled', async () => {
      const inputStream = createMediaStream('inputStream');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(undefined);
      spyOnForTest(backgroundEffectsHandler, 'isBackgroundEffectEnabled').mockReturnValue(false);

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, true);

      expect(backgroundEffectsHandler.applyBackgroundEffect).not.toHaveBeenCalled();
      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(inputStream, true);
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(undefined);

      expect(callingRepository['changeMediaSource']).toHaveBeenCalledWith(
        inputStream,
        MediaType.VIDEO,
        false,
        activeCall,
      );

      expect(result).toBe(inputStream);
    });

    it('releases the previous processed stream after assigning the new stream', async () => {
      const inputStream = createMediaStream('inputStream');
      const previousProcessedStream = createMediaStream('previousProcessedStream');
      const nextProcessedStream = createMediaStream('nextProcessedStream');

      const previousMedia = new ReleasableMediaStream(previousProcessedStream);
      const nextMedia = new ReleasableMediaStream(nextProcessedStream);

      const releaseSpy = spyOnForTest(previousMedia, 'release');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(inputStream);
      spyOnForTest(selfParticipant, 'processedVideoStream').mockReturnValue(previousMedia);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: nextMedia,
      });

      await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, false);

      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(nextMedia);
      expect(releaseSpy).toHaveBeenCalledTimes(1);
      expect(callingRepository['changeMediaSource']).not.toHaveBeenCalled();
    });

    it('does not release the processed media when the handler returns the same instance', async () => {
      const inputStream = createMediaStream('inputStream');
      const processedStream = createMediaStream('processedStream');
      const processedMedia = new ReleasableMediaStream(processedStream);

      const releaseSpy = spyOnForTest(processedMedia, 'release');

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(inputStream);
      spyOnForTest(selfParticipant, 'processedVideoStream').mockReturnValue(processedMedia);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: processedMedia,
      });

      await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream, false);

      expect(releaseSpy).not.toHaveBeenCalled();
    });

    it('does not change AVS when changeAvsSendingMediaSource is false', async () => {
      const inputStream = createMediaStream('inputStream');
      const processedStream = createMediaStream('processedStream');
      const processedMedia = new ReleasableMediaStream(processedStream);

      spyOnForTest(callState, 'joinedCall').mockImplementation(
        ko.pureComputed<Call | undefined>(() => {
          return activeCall;
        }),
      );
      spyOnForTest(selfParticipant, 'videoStream').mockReturnValue(undefined);

      spyOnForTest(backgroundEffectsHandler, 'applyBackgroundEffect').mockResolvedValue({
        applied: true,
        media: processedMedia,
      });

      const result = await callingRepository['applyCurrentBackgroundEffectOnSelfParticipant'](inputStream);

      expect(selfParticipant.updateMediaStream).toHaveBeenCalledWith(inputStream, true);
      expect(selfParticipant.processedVideoStream).toHaveBeenCalledWith(processedMedia);
      expect(callingRepository['changeMediaSource']).not.toHaveBeenCalled();
      expect(result).toBe(processedStream);
    });
  });
});

function extractAudioStats(stats: {stats: RTCStatsReport}[]): AudioStatsResult[] {
  const audioStats: AudioStatsResult[] = [];
  stats.forEach(userStats => {
    userStats.stats.forEach(data => {
      const audioStat = data as AudioFlowStat;
      if (audioStat.kind === 'audio' || audioStat.mediaType === 'audio') {
        const bytesFlowing = audioStat.bytesReceived || audioStat.bytesSent;
        if (bytesFlowing !== undefined && bytesFlowing > 0) {
          audioStats.push({bytesFlowing, id: audioStat.id});
        }
      }
    });
  });
  return audioStats;
}

function createAutoAnsweringWuser(wCall: Wcall, remoteCallingRepository: CallingRepository): number {
  const selfUserId = createUuid();
  const selfClientId = createUuid();
  const sendMsg = (
    _context: number,
    conversationId: string,
    userId: string,
    clientId: string,
    targets: string | null,
    _unused: string | null,
    payload: string,
  ): number => {
    const event: CallingEvent = {
      content: JSON.parse(payload) as CallingEvent['content'],
      conversation: conversationId,
      from: userId,
      sender: clientId,
      time: new Date().toISOString(),
      type: CALL.E_CALL,
    };
    remoteCallingRepository.onCallEvent(event, EventRepository.SOURCE.WEB_SOCKET);
    return 0;
  };

  const incoming = (conversationId: string): number => {
    return wCall.answer(wUser, conversationId, CALL_TYPE.NORMAL, 0);
  };

  const requestConfig = (): number => {
    setTimeout(() => {
      wCall.configUpdate(wUser, 0, JSON.stringify({ice_servers: []}));
    });
    return 0;
  };

  const wUser = wCall.create(
    selfUserId,
    selfClientId,
    noop, // `readyh`,
    sendMsg, // `sendh`,
    () => {
      return 0;
    }, // `sfth`
    incoming, // `incomingh`,
    noop, // `missedh`,
    noop, // `answerh`,
    noop, // `estabh`,
    noop, // `closeh`,
    noop, // `metricsh`,
    requestConfig, // `cfg_reqh`,
    noop as WcallAudioCbrChangeHandler, // `acbrh`,
    noop, // `vstateh`,
    0,
  );
  return wUser;
}
