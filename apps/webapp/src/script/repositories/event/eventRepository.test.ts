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

import {isUndefined} from '@sindresorhus/is';
import {APIClient} from '../../apiClient/apiClient';
import {ClientClassification} from '../../apiClient/client/clientClassification';
import {ClientType} from '../../apiClient/client/clientType';
import {BackendEvent} from '../../apiClient/event/backendEvent';
import {CONVERSATION_EVENT, type ConversationOtrMessageAddEvent} from '../../apiClient/event/conversationEvent';
import {MEETING_EVENT} from '../../apiClient/event/meetingEvent';
import {USER_EVENT} from '../../apiClient/event/userEvent';
import {browserPlatform} from '../../apiClient/shims/browser/platform';
import {type OnConnect, WebSocketClient} from '../../apiClient/tcp/webSocketClient';
import {Account, ConnectionState} from '../../core';
import {DecryptionError} from '../../core/errors/decryptionError';
import {NotificationSource} from '../../core/notification';
import {WebAppEvents} from '../../webAppEvents';
import {amplify} from 'amplify';
import {asyncNoop} from 'noop-esm';
import {Runtime} from '../../commons/util/runtime';

import {ClientConversationEvent} from '../conversation/eventBuilder';
import {UserState} from '../user/userState';
import {Warnings} from '../../viewModel/warningsContainer';

import {ClientEvent} from './client';
import {EventRepository} from './eventRepository';
import {EventSource} from './eventSource';
import {NOTIFICATION_HANDLING_STATE} from './notificationHandlingState';

import {TestFactory} from '../../../../test/helper/testFactory';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {createExecutingFireAndForgetInvokerForTest} from '../../page/testSupport/rootContextTestSupport';

const testFactory = new TestFactory();

function getEventRepositoryForTest(): EventRepository {
  return requireValueForTest(testFactory.event_repository);
}

describe('EventRepository', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  beforeAll(() => {
    return testFactory.exposeClientActors();
  });

  beforeEach(() => {
    return testFactory.exposeEventActors();
  });

  describe('automatic Proteus repair', () => {
    const event: ConversationOtrMessageAddEvent = {
      type: CONVERSATION_EVENT.OTR_MESSAGE_ADD,
      conversation: 'conversation',
      from: 'sender',
      qualified_from: {id: 'sender', domain: 'remote'},
      time: '2026-12-04T12:00:00.000Z',
      data: {sender: 'client', recipient: 'self-client', text: ''},
    };

    it('schedules repair without waiting for it and preserves the undecryptable placeholder', async () => {
      const {promise, resolve} = Promise.withResolvers<void>();
      const scheduler = {scheduleRepairIfNeeded: jest.fn().mockReturnValue(promise)};
      const repository = new EventRepository(
        {} as any,
        {} as any,
        {} as any,
        createExecutingFireAndForgetInvokerForTest(),
        new UserState(),
        scheduler,
      );
      const decryptionError = new DecryptionError('broken session', 212);

      const mapped = await repository['mapEncryptedEvent'](event, {decryptionError}, EventSource.WEBSOCKET);

      try {
        expect(scheduler.scheduleRepairIfNeeded).toHaveBeenCalledWith(decryptionError, event.qualified_from, 'client');
        expect(mapped).toMatchObject({type: ClientEvent.CONVERSATION.UNABLE_TO_DECRYPT, error_code: 212});
      } finally {
        resolve();
      }
    });

    it('does not schedule Proteus repair for an MLS failure', async () => {
      const scheduler = {scheduleRepairIfNeeded: jest.fn().mockResolvedValue(undefined)};
      const repository = new EventRepository(
        {} as any,
        {} as any,
        {} as any,
        createExecutingFireAndForgetInvokerForTest(),
        new UserState(),
        scheduler,
      );
      await repository['mapEncryptedEvent'](
        {...event, type: CONVERSATION_EVENT.MLS_MESSAGE_ADD, data: '', senderClientId: 'client'},
        {decryptionError: new DecryptionError('MLS failure', 212)},
        EventSource.WEBSOCKET,
      );
      expect(scheduler.scheduleRepairIfNeeded).not.toHaveBeenCalled();
    });
  });

  describe('handleEvent', () => {
    beforeEach(() => {
      getEventRepositoryForTest().notificationHandlingState(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
      spyOn<any>(getEventRepositoryForTest(), 'distributeEvent');
    });

    it('should not save but distribute "user.*" events', () => {
      return getEventRepositoryForTest()
        ['handleEvent']({event: {type: USER_EVENT.UPDATE, user: {id: ''}}}, EventSource.NOTIFICATION_STREAM)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });

    it('should not save but distribute "call.*" events', () => {
      return getEventRepositoryForTest()
        ['handleEvent']({event: {type: ClientEvent.CALL.E_CALL} as any}, EventSource.NOTIFICATION_STREAM)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });

    it('should not save but distribute "conversation.create" events', () => {
      return getEventRepositoryForTest()
        ['handleEvent']({event: {type: CONVERSATION_EVENT.CREATE} as any}, EventSource.NOTIFICATION_STREAM)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });

    it('accepts "conversation.rename" events', () => {
      const event = {
        conversation: '64dcb45f-bf8d-4eac-a263-649a60d69305',
        data: {name: 'Renamed'},
        from: '532af01e-1e24-4366-aacf-33b67d4ee376',
        id: '7.800122000b2f7cca',
        time: '2016-08-09T11:57:37.498Z',
        type: 'conversation.rename',
      } as BackendEvent;

      return getEventRepositoryForTest()
        ['handleEvent']({event}, EventSource.NOTIFICATION_STREAM)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });

    it('accepts "conversation.member-join" events', () => {
      const event = {
        conversation: '64dcb45f-bf8d-4eac-a263-649a60d69305',
        data: {user_ids: ['e47bfafa-03dc-43ed-aadb-ad6c4d9f3d86']},
        from: '532af01e-1e24-4366-aacf-33b67d4ee376',
        id: '8.800122000b2f7d20',
        time: '2016-08-09T12:01:14.688Z',
        type: 'conversation.member-join',
      } as BackendEvent;

      return getEventRepositoryForTest()
        ['handleEvent']({event}, EventSource.NOTIFICATION_STREAM)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });

    it('accepts "conversation.member-leave" events', () => {
      const event = {
        conversation: '64dcb45f-bf8d-4eac-a263-649a60d69305',
        data: {user_ids: ['e47bfafa-03dc-43ed-aadb-ad6c4d9f3d86'], qualified_user_ids: []},
        from: '532af01e-1e24-4366-aacf-33b67d4ee376',
        id: '9.800122000b3d69bc',
        time: '2016-08-09T12:01:56.363Z',
        type: 'conversation.member-leave',
      } as BackendEvent;

      return getEventRepositoryForTest()
        ['handleEvent']({event}, EventSource.NOTIFICATION_STREAM)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });

    it('accepts "conversation.voice-channel-deactivate" (missed call) events', async () => {
      const fakeProp: any = undefined;
      const eventRepo = new EventRepository(
        {} as any,
        fakeProp,
        fakeProp,
        createExecutingFireAndForgetInvokerForTest(),
      );
      eventRepo.notificationHandlingState(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
      jest.spyOn<any, any>(eventRepo, 'distributeEvent').mockReturnValue(undefined);

      const event = {
        conversation: '64dcb45f-bf8d-4eac-a263-649a60d69305',
        data: {reason: 'missed', duration: 0},
        from: '0410795a-58dc-40d8-b216-cbc2360be21a',
        id: '16.800122000b3d4ade',
        time: '2016-08-09T12:09:28.294Z',
        type: 'conversation.voice-channel-deactivate',
      } as any;

      await eventRepo['handleEvent']({event}, EventSource.NOTIFICATION_STREAM);

      expect(eventRepo['distributeEvent']).toHaveBeenCalled();
    });

    it('accepts plain decryption error events', () => {
      const event = {
        conversation: '7f0939c8-dbd9-48f5-839e-b0ebcfffec8c',
        error: 'Offset is outside the bounds of the DataView (17cd13b4b2a3a98)',
        error_code: '1778 (17cd13b4b2a3a98)',
        from: '532af01e-1e24-4366-aacf-33b67d4ee376',
        id: 'f518d6ff-19d3-48a0-b0c1-cc71c6e81136',
        time: '2016-08-09T12:58:49.485Z',
        type: 'conversation.unable-to-decrypt',
      } as ClientConversationEvent;

      return getEventRepositoryForTest()
        .injectEvent(event)
        .then(() => {
          expect(getEventRepositoryForTest()['distributeEvent']).toHaveBeenCalled();
        });
    });
  });

  describe('updateConnectivityStatus', () => {
    let eventRepository: EventRepository;

    beforeEach(() => {
      // Create a minimal EventRepository instance for testing
      const mockEventService: any = {};
      const mockNotificationService: any = {};
      const mockServerTimeHandler: any = {};
      const mockUserState: any = {};

      eventRepository = new EventRepository(
        mockEventService,
        mockNotificationService,
        mockServerTimeHandler,
        createExecutingFireAndForgetInvokerForTest(),
        mockUserState,
      );

      // Spy on Warnings methods
      jest.spyOn(Warnings, 'showWarning').mockReturnValue(undefined);
      jest.spyOn(Warnings, 'hideWarning').mockReturnValue(undefined);

      // Spy on amplify publish
      jest.spyOn(amplify, 'publish').mockReturnValue(true);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should handle ConnectionState.CONNECTING', () => {
      eventRepository['updateConnectivityStatus'](ConnectionState.CONNECTING);

      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.NO_INTERNET);
      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CONNECTIVITY_RECONNECT);
      // Note: CONNECTING does not change notificationHandlingState
    });

    it('should handle ConnectionState.PROCESSING_NOTIFICATIONS', () => {
      eventRepository['updateConnectivityStatus'](ConnectionState.PROCESSING_NOTIFICATIONS);

      expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.STREAM);
      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.NO_INTERNET);
      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.CONNECTIVITY_RECONNECT);
      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.CONNECTIVITY_RECOVERY);
    });

    it('should handle ConnectionState.CLOSED', () => {
      eventRepository['updateConnectivityStatus'](ConnectionState.CLOSED);

      expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.CLOSED);
      expect(Warnings.showWarning).toHaveBeenCalledWith(Warnings.TYPE.NO_INTERNET);
    });

    it('should handle ConnectionState.LIVE', () => {
      eventRepository['updateConnectivityStatus'](ConnectionState.LIVE);

      expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
      expect(amplify.publish).toHaveBeenCalledWith(WebAppEvents.CONNECTION.ONLINE);
      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.NO_INTERNET);
      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.CONNECTIVITY_RECONNECT);
      expect(Warnings.hideWarning).toHaveBeenCalledWith(Warnings.TYPE.CONNECTIVITY_RECOVERY);
    });

    it('returns to stream handling while reconnecting from LIVE', () => {
      eventRepository['updateConnectivityStatus'](ConnectionState.LIVE);
      eventRepository['updateConnectivityStatus'](ConnectionState.CONNECTING);

      expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.STREAM);
    });
  });

  describe('CONFIG', () => {
    it('should have HEARTBEAT_INTERVAL configured', () => {
      expect(EventRepository.CONFIG.HEARTBEAT_INTERVAL).toBeDefined();
      expect(EventRepository.CONFIG.HEARTBEAT_INTERVAL).toBe(30000); // 30 seconds in milliseconds
    });

    it('should have existing configurations', () => {
      expect(EventRepository.CONFIG.E_CALL_EVENT_LIFETIME).toBeDefined();
      expect(EventRepository.CONFIG.IGNORED_ERRORS).toBeDefined();
      expect(EventRepository.CONFIG.NOTIFICATION_BATCHES).toBeDefined();
    });
  });

  describe('distributeEvent', () => {
    let eventRepository: EventRepository;

    beforeEach(() => {
      eventRepository = new EventRepository(
        {} as any,
        {} as any,
        {} as any,
        createExecutingFireAndForgetInvokerForTest(),
        {} as any,
      );
      eventRepository.setEventProcessors([]);
      jest.spyOn(amplify, 'publish').mockReturnValue(true);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    const meetingId = {id: 'meeting-id', domain: 'example.com'};
    const meetingLifecycleEventBase = {
      time: '2026-07-21T12:00:00.000Z',
      qualified_id: meetingId,
      conversation: 'conversation-id',
      qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
      from: 'user-id',
      qualified_from: {id: 'user-id', domain: 'example.com'},
      via: 'user',
    };

    const meetingLifecycleCases = [
      [MEETING_EVENT.CREATE, WebAppEvents.MEETING.CREATED],
      [MEETING_EVENT.UPDATE, WebAppEvents.MEETING.UPDATED],
      [MEETING_EVENT.DELETE, WebAppEvents.MEETING.DELETED],
      [MEETING_EVENT.MEMBER_ADD, WebAppEvents.MEETING.MEMBER_ADDED],
    ] as const;

    it.each(meetingLifecycleCases)(
      'publishes %s as normalized WebApp event with qualified meeting and actor IDs',
      async (eventType, webAppEvent) => {
        const event = {
          ...meetingLifecycleEventBase,
          type: eventType,
        };

        await eventRepository['distributeEvent'](event as any, EventSource.WEBSOCKET);

        expect(amplify.publish).toHaveBeenCalledWith(webAppEvent, meetingId, meetingLifecycleEventBase.qualified_from);
        expect(amplify.publish).not.toHaveBeenCalledWith(eventType, expect.anything());
        expect(amplify.publish).not.toHaveBeenCalledWith(
          WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND,
          expect.anything(),
          expect.anything(),
        );
      },
    );

    const malformedQualifiedIdCases = [
      ['missing qualified_id', {qualified_id: undefined}],
      ['non-string id', {qualified_id: {id: 123, domain: 'example.com'}}],
      ['non-string domain', {qualified_id: {id: 'meeting-id', domain: 456}}],
    ] as const;

    it.each(
      meetingLifecycleCases.flatMap(([eventType, webAppEvent]) => {
        return malformedQualifiedIdCases.map(([description, eventOverrides]) => {
          return {
            description,
            eventOverrides,
            eventType,
            webAppEvent,
          };
        });
      }),
    )(
      'does not publish normalized event when $eventType has $description',
      async ({eventType, webAppEvent, eventOverrides}) => {
        const event = {
          ...meetingLifecycleEventBase,
          ...eventOverrides,
          type: eventType,
        };

        await eventRepository['distributeEvent'](event as any, EventSource.WEBSOCKET);

        expect(amplify.publish).not.toHaveBeenCalledWith(webAppEvent, expect.anything());
      },
    );

    it('publishes unknown meeting events with the raw backend event type', async () => {
      const event = {
        type: 'meeting.unknown',
        time: '2026-07-21T12:00:00.000Z',
        payload: 'keep-me',
      };

      await eventRepository['distributeEvent'](event as any, EventSource.WEBSOCKET);

      expect(amplify.publish).toHaveBeenCalledWith('meeting.unknown', event);
      expect(amplify.publish).not.toHaveBeenCalledWith(WebAppEvents.MEETING.CREATED, expect.anything());
      expect(amplify.publish).not.toHaveBeenCalledWith(WebAppEvents.MEETING.UPDATED, expect.anything());
      expect(amplify.publish).not.toHaveBeenCalledWith(WebAppEvents.MEETING.DELETED, expect.anything());
      expect(amplify.publish).not.toHaveBeenCalledWith(WebAppEvents.MEETING.MEMBER_ADDED, expect.anything());
    });
  });

  describe('connectWebSocket', () => {
    let eventRepository: EventRepository;
    let mockAccount: any;
    let mockEventService: any;
    let mockNotificationService: any;
    let mockServerTimeHandler: any;

    beforeEach(() => {
      mockEventService = {};
      mockNotificationService = {
        getServerTime: jest.fn().mockResolvedValue('2024-01-01T00:00:00.000Z'),
      };
      mockServerTimeHandler = {
        computeTimeOffset: jest.fn(),
      };

      eventRepository = new EventRepository(
        mockEventService,
        mockNotificationService,
        mockServerTimeHandler,
        createExecutingFireAndForgetInvokerForTest(),
        {} as any,
      );

      mockAccount = {
        listen: jest.fn().mockResolvedValue(jest.fn()),
        isWebsocketHealthy: jest.fn().mockResolvedValue(true),
      };

      // Mock window event listeners
      jest.spyOn(window, 'addEventListener');
      jest.spyOn(window, 'removeEventListener');
      jest.spyOn(window, 'setInterval').mockReturnValue(123 as any);
      jest.spyOn(window, 'clearInterval');

      // Mock document event listeners
      jest.spyOn(document, 'addEventListener');
      jest.spyOn(document, 'removeEventListener');

      // Mock Warnings
      jest.spyOn(Warnings, 'showWarning').mockReturnValue(undefined);
      jest.spyOn(Warnings, 'hideWarning').mockReturnValue(undefined);
    });

    afterEach(() => {
      eventRepository.disconnectWebSocket();
      jest.restoreAllMocks();
    });

    it('should setup online and offline event listeners', async () => {
      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      expect(window.addEventListener).toHaveBeenCalledWith('online', expect.any(Function));
      expect(window.addEventListener).toHaveBeenCalledWith('offline', expect.any(Function));
    });

    it('should setup heartbeat interval', async () => {
      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      expect(window.setInterval).toHaveBeenCalledWith(expect.any(Function), 30000);
    });

    it('should setup visibilitychange listener in browser', async () => {
      jest.spyOn(Runtime, 'isElectron').mockReturnValue(false);

      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      expect(document.addEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    });

    it('should reconnect when visible and websocket is open but unhealthy', async () => {
      jest.spyOn(Runtime, 'isElectron').mockReturnValue(false);
      jest.spyOn(eventRepository, 'notificationHandlingState').mockReturnValue(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
      mockAccount.isWebsocketHealthy.mockResolvedValueOnce(false);

      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      const visibilityHandler = (document.addEventListener as jest.Mock).mock.calls.find(([eventName]) => {
        return eventName === 'visibilitychange';
      })?.[1] as (() => void) | undefined;

      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });

      expect(visibilityHandler).toBeDefined();
      visibilityHandler?.();
      // Use setTimeout-based flush to resolve the full async chain:
      // tick 1: isWebsocketHealthy resolves → tick 2: connect() calls account.listen
      await new Promise<void>(resolve => {
        return setTimeout(resolve, 0);
      });

      expect(mockAccount.isWebsocketHealthy).toHaveBeenCalled();
      // Initial connect + reconnect after unhealthy check = 2 calls
      expect(mockAccount.listen).toHaveBeenCalledTimes(2);
    });

    it('should not reconnect when visible and websocket is open and healthy', async () => {
      jest.spyOn(Runtime, 'isElectron').mockReturnValue(false);
      jest.spyOn(eventRepository, 'notificationHandlingState').mockReturnValue(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
      mockAccount.isWebsocketHealthy.mockResolvedValueOnce(true);

      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      const visibilityHandler = (document.addEventListener as jest.Mock).mock.calls.find(([eventName]) => {
        return eventName === 'visibilitychange';
      })?.[1] as (() => void) | undefined;

      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });

      expect(visibilityHandler).toBeDefined();
      visibilityHandler?.();
      await Promise.resolve();

      expect(mockAccount.isWebsocketHealthy).toHaveBeenCalled();
      expect(mockAccount.listen).toHaveBeenCalledTimes(1);
    });

    it('should call account.listen with correct parameters', async () => {
      const progressCallback = jest.fn();

      await eventRepository.connectWebSocket(mockAccount, true, progressCallback, false);

      expect(mockAccount.listen).toHaveBeenCalledWith({
        connectionCycle: {signal: expect.any(AbortSignal), connectCycleId: 1},
        useLegacy: true,
        onConnectionStateChanged: expect.any(Function),
        onEvent: expect.any(Function),
        onMissedNotifications: expect.any(Function),
        onNotificationStreamProgress: progressCallback,
        dryRun: false,
      });
    });

    it('should handle connection errors gracefully', async () => {
      mockAccount.listen.mockRejectedValueOnce(new Error('Connection failed'));

      await expect(eventRepository.connectWebSocket(mockAccount, false, jest.fn())).resolves.not.toThrow();
    });

    it('cancels an initializing reconnect on offline and ignores its late state changes', async () => {
      type ListenOptions = NonNullable<Parameters<Account['listen']>[0]>;
      function getCycleSignal(options: ListenOptions): AbortSignal {
        const connectionCycle = options.connectionCycle;
        if (connectionCycle === undefined) {
          throw new Error('Expected the WebSocket connection to have a cancellation signal');
        }

        return connectionCycle.signal;
      }

      const pendingReconnect = Promise.withResolvers<() => void>();
      const nextCycleStarted = Promise.withResolvers<ListenOptions>();
      mockAccount.listen
        .mockImplementationOnce((options: ListenOptions) => {
          options.onConnectionStateChanged?.(ConnectionState.LIVE);

          return Promise.resolve(jest.fn());
        })
        .mockReturnValueOnce(pendingReconnect.promise)
        .mockImplementationOnce((options: ListenOptions) => {
          options.onConnectionStateChanged?.(ConnectionState.LIVE);
          nextCycleStarted.resolve(options);

          return Promise.resolve(jest.fn());
        });
      await eventRepository.connectWebSocket(mockAccount, true, jest.fn());
      const initialCycle: ListenOptions = mockAccount.listen.mock.calls.at(0)?.[0];

      window.dispatchEvent(new Event('online'));
      const pendingCycle: ListenOptions = mockAccount.listen.mock.calls.at(1)?.[0];
      expect(getCycleSignal(initialCycle).reason).toBe('superseded');
      window.dispatchEvent(new Event('offline'));
      expect(getCycleSignal(pendingCycle).reason).toBe('offline');
      expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.CLOSED);

      window.dispatchEvent(new Event('online'));
      const activeCycle = await nextCycleStarted.promise;
      pendingCycle.onConnectionStateChanged?.(ConnectionState.CLOSED);
      pendingReconnect.resolve(jest.fn());
      await pendingReconnect.promise;

      expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
      expect(getCycleSignal(activeCycle).aborted).toBe(false);
      eventRepository.disconnectWebSocket();
      expect(getCycleSignal(activeCycle).reason).toBe('disconnect');
    });

    it('recovers notifications after a healthy transport loses its application consumer', async () => {
      jest.spyOn(Runtime, 'isElectron').mockReturnValue(true);
      using apiClient = new APIClient({
        platform: browserPlatform,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      });
      const account = new Account(apiClient, {
        coreCryptoConfig: {enabled: false, wasmFilePath: ''},
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        nbPrekeys: 100,
      });
      account['currentClient'] = {
        id: 'test-client',
        class: ClientClassification.DESKTOP,
        type: ClientType.TEMPORARY,
        time: '2026-01-01T00:00:00.000Z',
        capabilities: [],
        cookie: 'test-client',
        mls_public_keys: {},
      };
      const missedEvent: BackendEvent = {
        type: USER_EVENT.DELETE,
        id: 'missed',
        qualified_id: {id: 'missed', domain: 'example.com'},
      };
      const missedNotification = {id: 'missed-notification', payload: [missedEvent]};
      type ProcessNotificationStream = NonNullable<
        Account['service']
      >['notification']['legacyProcessNotificationStream'];
      account.service = {
        client: {putClientCapabilities: asyncNoop},
        conversation: {runDeferredEpochRecovery: asyncNoop},
        notification: {
          legacyProcessNotificationStream: jest
            .fn<ReturnType<ProcessNotificationStream>, Parameters<ProcessNotificationStream>>()
            .mockResolvedValueOnce({total: 0, error: 0, success: 0})
            .mockImplementationOnce(async handleNotification => {
              await handleNotification(missedNotification, NotificationSource.NOTIFICATION_STREAM, {done: 1, total: 1});

              return {total: 1, error: 0, success: 1};
            }),
          async *handleNotification(notification: typeof missedNotification) {
            for (const event of notification.payload) {
              yield {event};
            }
          },
        },
      } as unknown as NonNullable<Account['service']>;

      const websocket = apiClient.transport.ws;
      jest.spyOn(websocket, 'checkHealth').mockResolvedValue(true);
      const replacementRequested = Promise.withResolvers<OnConnect>();
      const connect = jest.spyOn(apiClient, 'connect').mockReturnValueOnce(websocket);
      connect.mockImplementationOnce(onOpen => {
        replacementRequested.resolve(requireValueForTest(onOpen));

        return websocket;
      });
      const consumeEvent = jest
        .spyOn(eventRepository as unknown as {handleEvent: EventRepository['handleEvent']}, 'handleEvent')
        .mockResolvedValue(undefined);
      const firstSocket = new AbortController();
      await eventRepository.connectWebSocket(account, true, jest.fn());
      try {
        const initialOpen = requireValueForTest(connect.mock.calls.at(0)?.[0]);
        await initialOpen(firstSocket, {
          attemptId: 1,
          wrapperGeneration: 1,
          reconnectAttemptCount: 1,
          reconnectSequenceRetryCount: 0,
        });
        await account['notificationProcessingQueue'].queue.onIdle();
        expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);

        const oldStateListeners = websocket.listeners(WebSocketClient.TOPIC.ON_STATE_CHANGE);
        websocket.removeAllListeners(WebSocketClient.TOPIC.ON_MESSAGE);
        websocket['onMessage'](JSON.stringify(missedNotification));
        expect(consumeEvent).not.toHaveBeenCalled();
        await expect(websocket.checkHealth()).resolves.toBe(true);
        await expect(account.isWebsocketHealthy()).resolves.toBe(false);

        window.dispatchEvent(new Event('focus'));
        const replacementOpen = await replacementRequested.promise;
        expect(firstSocket.signal.aborted).toBe(true);
        expect(eventRepository.notificationHandlingState()).not.toBe(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
        expect(websocket.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(1);
        const currentStateListeners = websocket.listeners(WebSocketClient.TOPIC.ON_STATE_CHANGE);
        expect(currentStateListeners).toHaveLength(1);
        expect(currentStateListeners).not.toEqual(oldStateListeners);

        await replacementOpen(new AbortController(), {
          attemptId: 2,
          wrapperGeneration: 2,
          reconnectAttemptCount: 1,
          reconnectSequenceRetryCount: 0,
        });
        await account['notificationProcessingQueue'].queue.onIdle();
        expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);

        const liveEvent = {...missedEvent, id: 'live', qualified_id: {id: 'live', domain: 'example.com'}};
        websocket['onMessage'](JSON.stringify({id: 'live-notification', payload: [liveEvent]}));
        await account['notificationProcessingQueue'].queue.onIdle();
        expect(consumeEvent.mock.calls).toEqual([
          [{event: missedEvent}, NotificationSource.NOTIFICATION_STREAM],
          [{event: liveEvent}, NotificationSource.WEBSOCKET],
        ]);
      } finally {
        eventRepository.disconnectWebSocket();
      }
    });

    it('should compute time offset on initialization', async () => {
      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      expect(mockNotificationService.getServerTime).toHaveBeenCalled();
      expect(mockServerTimeHandler.computeTimeOffset).toHaveBeenCalled();
    });

    it('should handle server time fetch error', async () => {
      const timeError = {response: {time: '2024-01-01T00:00:00.000Z'}};
      mockNotificationService.getServerTime.mockRejectedValueOnce(timeError);

      await eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      expect(mockServerTimeHandler.computeTimeOffset).toHaveBeenCalledWith('2024-01-01T00:00:00.000Z');
    });

    it('should not reconnect when already connecting', async () => {
      let connectResolve: any;
      const connectPromise = new Promise(resolve => {
        connectResolve = resolve;
      });

      mockAccount.listen.mockReturnValueOnce(connectPromise);

      const connectionPromise = eventRepository.connectWebSocket(mockAccount, false, jest.fn());

      // Try to trigger reconnection while connection is in progress
      // The connect function should skip if already connecting
      await new Promise(resolve => {
        return setTimeout(resolve, 10);
      });

      connectResolve(jest.fn());
      await connectionPromise;

      // Should only be called once despite potential multiple triggers
      expect(mockAccount.listen).toHaveBeenCalledTimes(1);
    });

    describe('WebSocket reconnection logic', () => {
      // Flushes all pending microtasks and macrotasks so async closures settle
      const flushPromises = (): Promise<void> => {
        return new Promise<void>(resolve => {
          return setTimeout(resolve, 0);
        });
      };

      const getVisibilityHandler = (): (() => void) => {
        return (document.addEventListener as jest.Mock).mock.calls.find(([name]: [string]) => {
          return name === 'visibilitychange';
        })?.[1] as () => void;
      };

      const triggerVisibility = (): void => {
        Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
        getVisibilityHandler()();
      };

      // Calls connectWebSocket, captures the onConnectionStateChanged callback,
      // transitions to LIVE, and clears mock call counts ready for assertions.
      const setup = async (): Promise<(state: ConnectionState) => void> => {
        let stateCallback: ((state: ConnectionState) => void) | undefined;
        mockAccount.listen.mockImplementation(({onConnectionStateChanged}: any) => {
          stateCallback = onConnectionStateChanged;
          return Promise.resolve(jest.fn());
        });
        jest.spyOn(Runtime, 'isElectron').mockReturnValue(false);
        await eventRepository.connectWebSocket(mockAccount, false, jest.fn());
        if (isUndefined(stateCallback)) {
          throw new Error('The connection state callback was not created');
        }
        const connectionStateCallback = stateCallback;
        connectionStateCallback(ConnectionState.LIVE);
        mockAccount.listen.mockClear();
        mockAccount.isWebsocketHealthy.mockClear();

        return connectionStateCallback;
      };

      describe('reconnect decision by socket state (CLOSED vs CONNECTING/OPEN)', () => {
        it('reconnects directly when CLOSED, skipping health check', async () => {
          const setState = await setup();
          setState(ConnectionState.CLOSED);

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).not.toHaveBeenCalled();
          expect(mockAccount.listen).toHaveBeenCalledTimes(1);
        });

        it('skips entirely when CONNECTING', async () => {
          const setState = await setup();
          setState(ConnectionState.CONNECTING);

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).not.toHaveBeenCalled();
          expect(mockAccount.listen).not.toHaveBeenCalled();
        });

        it('skips entirely when PROCESSING_NOTIFICATIONS', async () => {
          const setState = await setup();
          setState(ConnectionState.PROCESSING_NOTIFICATIONS);

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).not.toHaveBeenCalled();
          expect(mockAccount.listen).not.toHaveBeenCalled();
        });

        it('performs health check when LIVE (socket open)', async () => {
          await setup(); // already LIVE; isWebsocketHealthy defaults to true

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).toHaveBeenCalledTimes(1);
          expect(mockAccount.listen).not.toHaveBeenCalled();
        });
      });

      describe('unhealthy check => reconnect', () => {
        it('reconnects when health check returns unhealthy', async () => {
          await setup();
          mockAccount.isWebsocketHealthy.mockResolvedValue(false);

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).toHaveBeenCalledTimes(1);
          expect(mockAccount.listen).toHaveBeenCalledTimes(1);
        });

        it('ignores a probe result from before an automatic reconnect', async () => {
          const setState = await setup();
          const pendingHealthCheck = Promise.withResolvers<boolean>();
          mockAccount.isWebsocketHealthy.mockReturnValueOnce(pendingHealthCheck.promise);
          triggerVisibility();

          setState(ConnectionState.CLOSED);
          setState(ConnectionState.LIVE);
          pendingHealthCheck.resolve(false);
          await pendingHealthCheck.promise;

          expect(mockAccount.listen).not.toHaveBeenCalled();
          expect(eventRepository.notificationHandlingState()).toBe(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
        });

        it('reconnects when health check throws', async () => {
          await setup();
          mockAccount.isWebsocketHealthy.mockRejectedValue(new Error('Health check timeout'));

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.listen).toHaveBeenCalledTimes(1);
        });
      });

      describe('healthy check => no reconnect', () => {
        it('does not reconnect when health check returns healthy', async () => {
          await setup();
          mockAccount.isWebsocketHealthy.mockResolvedValue(true);

          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).toHaveBeenCalledTimes(1);
          expect(mockAccount.listen).not.toHaveBeenCalled();
        });
      });

      describe('no reconnect storm on concurrent focus/visibility/heartbeat triggers', () => {
        it('drops concurrent health checks when healthCheckInProgress', async () => {
          await setup();
          const {promise: healthCheckPromise, resolve: resolveHealth} = Promise.withResolvers<boolean>();
          mockAccount.isWebsocketHealthy.mockReturnValue(healthCheckPromise);

          // Fire three visibility events before the first health check resolves
          triggerVisibility();
          triggerVisibility();
          triggerVisibility();

          resolveHealth(false);
          await flushPromises();

          // Only one health check despite three concurrent triggers
          expect(mockAccount.isWebsocketHealthy).toHaveBeenCalledTimes(1);
          expect(mockAccount.listen).toHaveBeenCalledTimes(1);
        });

        it('drops health check when connectionInProgress is true', async () => {
          await setup();
          const {promise: connectionPromise, resolve: resolveConnect} = Promise.withResolvers<jest.Mock>();
          // Make the next listen call hang so connectionInProgress stays true
          mockAccount.listen.mockReturnValueOnce(connectionPromise);

          // online → handleOnline → connect() sets connectionInProgress = true synchronously
          const onlineHandler = (window.addEventListener as jest.Mock).mock.calls.find(([name]: [string]) => {
            return name === 'online';
          })?.[1] as () => void;
          onlineHandler();

          // connectionInProgress is now true; visibility trigger should be skipped
          triggerVisibility();
          await flushPromises();

          expect(mockAccount.isWebsocketHealthy).not.toHaveBeenCalled();

          resolveConnect(jest.fn()); // cleanup
        });

        it('deduplicates concurrent visibility and heartbeat triggers', async () => {
          let heartbeatCallback: (() => void) | undefined;
          // Capture the heartbeat callback before connectWebSocket registers it
          (window.setInterval as jest.Mock).mockImplementationOnce((cb: TimerHandler) => {
            heartbeatCallback = cb as () => void;
            return 999 as any;
          });

          const setState = await setup();
          setState(ConnectionState.LIVE);
          mockAccount.listen.mockClear();
          mockAccount.isWebsocketHealthy.mockClear();

          const {promise: healthCheckPromise, resolve: resolveHealth} = Promise.withResolvers<boolean>();
          mockAccount.isWebsocketHealthy.mockReturnValue(healthCheckPromise);

          // Fire all three concurrently: visibility, heartbeat, visibility again
          triggerVisibility();
          heartbeatCallback?.();
          triggerVisibility();

          resolveHealth(false);
          await flushPromises();

          // Despite 3 triggers, health check runs once and reconnect fires once
          expect(mockAccount.isWebsocketHealthy).toHaveBeenCalledTimes(1);
          expect(mockAccount.listen).toHaveBeenCalledTimes(1);
        });
      });
    });
  });

  describe('handleIncomingEvent', () => {
    let eventRepository: EventRepository;

    beforeEach(() => {
      const mockEventService: any = {};
      const mockNotificationService: any = {};
      const mockServerTimeHandler: any = {};

      eventRepository = new EventRepository(
        mockEventService,
        mockNotificationService,
        mockServerTimeHandler,
        createExecutingFireAndForgetInvokerForTest(),
        {} as any,
      );
      jest.spyOn<any, any>(eventRepository, 'handleEvent').mockResolvedValue(undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should handle events sequentially through the queue', async () => {
      const event1 = {event: {type: 'test.event1'}} as any;
      const event2 = {event: {type: 'test.event2'}} as any;

      await eventRepository['handleIncomingEvent'](event1, 'NOTIFICATION_STREAM' as any);
      await eventRepository['handleIncomingEvent'](event2, 'NOTIFICATION_STREAM' as any);

      expect(eventRepository['handleEvent']).toHaveBeenCalledTimes(2);
    });

    it('should throw errors from non-stream sources', async () => {
      const mockError = new Error('Test error');
      jest.spyOn<any, any>(eventRepository, 'handleEvent').mockRejectedValueOnce(mockError);

      const event = {event: {type: 'test.event'}} as any;

      await expect(eventRepository['handleIncomingEvent'](event, 'WEBSOCKET' as any)).rejects.toThrow(mockError);
    });
  });

  describe('importEvents', () => {
    let eventRepository: EventRepository;

    beforeEach(() => {
      const mockEventService: any = {};
      const mockNotificationService: any = {};
      const mockServerTimeHandler: any = {};

      eventRepository = new EventRepository(
        mockEventService,
        mockNotificationService,
        mockServerTimeHandler,
        createExecutingFireAndForgetInvokerForTest(),
        {} as any,
      );
      jest.spyOn<any, any>(eventRepository, 'handleIncomingEvent').mockResolvedValue(undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should import multiple events sequentially', async () => {
      const events = [
        {event: {type: 'test.event1'}} as any,
        {event: {type: 'test.event2'}} as any,
        {event: {type: 'test.event3'}} as any,
      ];

      await eventRepository.importEvents(events as any);

      expect(eventRepository['handleIncomingEvent']).toHaveBeenCalledTimes(3);
    });
  });
});
