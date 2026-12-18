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

import {AuthAPI} from '@wireapp/api-client/lib/auth';
import {
  ClientAPI,
  ClientCapability,
  ClientClassification,
  ClientType,
  RegisteredClient,
} from '@wireapp/api-client/lib/client';
import {MINIMUM_API_VERSION} from '@wireapp/api-client/lib/Config';
import {ConversationAPI} from '@wireapp/api-client/lib/conversation';
import {BackendEvent, USER_EVENT} from '@wireapp/api-client/lib/event';
import {BackendError, BackendErrorLabel} from '@wireapp/api-client/lib/http';
import {NotificationAPI} from '@wireapp/api-client/lib/notification';
import {ConsumableEvent, ConsumableNotificationEvent} from '@wireapp/api-client/lib/notification/ConsumableNotification';
import {Self, SelfAPI} from '@wireapp/api-client/lib/self';
import {WebSocketClient} from '@wireapp/api-client/lib/tcp';
import {ReconnectingWebsocket, WEBSOCKET_STATE} from '@wireapp/api-client/lib/tcp/ReconnectingWebsocket';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {WS} from 'jest-websocket-mock';
import nock, {cleanAll} from 'nock';
import {v4 as uuidv4} from 'uuid';

import {APIClient} from '@wireapp/api-client';
import {AccentColor, ValidationUtil} from '@wireapp/commons';
import {GenericMessage, Text} from '@wireapp/protocol-messaging';

// Mock ConversationService to avoid requiring MLSService in constructor during tests
jest.mock('./conversation', () => {
  const actual = jest.requireActual('./conversation');
  class FakeConversationService {
    constructor(..._args: any[]) {}
    // Return unhandled so NotificationService falls back to generic handling in tests
    handleEvent = jest.fn(async () => ({status: 'unhandled' as const}));
  }
  return {
    ...actual,
    ConversationService: FakeConversationService,
  };
});

import {isTeamMembersFetchRequested} from './util/teamMembersFetchRequest';
import {Account, ConnectionState} from './Account';
import {HandledEventPayload, NotificationSource} from './notification';

const BASE_URL = 'mock-backend.wire.com';
const MOCK_BACKEND = {
  name: 'mock',
  rest: `https://${BASE_URL}`,
  ws: `wss://${BASE_URL}`,
};

const apiClients: APIClient[] = [];

type ControlledSocket = ReturnType<ReconnectingWebsocket['getReconnectingWebsocket']> & {
  readonly open: () => void;
  readonly beginClose: () => void;
  readonly receive: (notification: unknown) => void;
};

function createControlledSocket(): ControlledSocket {
  let state = WEBSOCKET_STATE.CONNECTING;
  const socket: ControlledSocket = {
    binaryType: 'blob',
    get readyState(): WEBSOCKET_STATE { return state; },
    close: jest.fn(() => { state = WEBSOCKET_STATE.CLOSED; }),
    reconnect: jest.fn(),
    send: jest.fn(),
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    open(): void {
      state = WEBSOCKET_STATE.OPEN;
      socket.onopen?.(new Event('open'));
    },
    beginClose(): void { state = WEBSOCKET_STATE.CLOSING; },
    receive(notification): void {
      socket.onmessage?.({data: JSON.stringify(notification)} as MessageEvent);
    },
  };

  return socket;
}

async function flushNotificationCallbacks(): Promise<void> {
  for (let turn = 0; turn < 30; turn += 1) {
    await Promise.resolve();
  }
}

type AccountOptionsForTest = Partial<NonNullable<ConstructorParameters<typeof Account>[1]>>;

async function createAccount(
  accountOptions: AccountOptionsForTest = {},
): Promise<{account: Account; apiClient: APIClient}> {
  const apiClient = new APIClient({urls: MOCK_BACKEND});
  apiClients.push(apiClient);
  const account = new Account(apiClient, {
    nbPrekeys: 100,
    coreCryptoConfig: {wasmFilePath: '', enabled: false},
    ...accountOptions,
  });
  await account['initServices']({
    clientType: ClientType.TEMPORARY,
    userId: '',
  });
  return {account, apiClient};
}

const waitFor = (assertion: () => void) => {
  const maxAttempts = 500;
  let attempts = 0;
  return new Promise<void>(resolve => {
    const attempt = () => {
      attempts++;
      try {
        assertion();
        resolve();
      } catch (e) {
        if (attempts > maxAttempts) {
          throw e;
        }
        setTimeout(attempt, 10);
      }
    };
    attempt();
  });
};

/* eslint-disable jest/no-conditional-expect */

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe('Account', () => {
  const CLIENT_ID = '4e37b32f57f6da55';

  afterAll(() => {
    apiClients.forEach(client => client.disconnect());
  });

  // Fix for node 16, crypto.subtle.decrypt has a type problem
  jest.spyOn(global.crypto.subtle, 'decrypt').mockResolvedValue(new Uint8Array(32));
  const accessTokenData = {
    access_token:
      'iJCRCjc8oROO-dkrkqCXOade997oa8Jhbz6awMUQPBQo80VenWqp_oNvfY6AnU5BxEsdDPOBfBP-uz_b0gAKBQ==.v=1.k=1.d=1498600993.t=a.l=.u=aaf9a833-ef30-4c22-86a0-9adc8a15b3b4.c=15037015562284012115',
    expires_in: 900,
    token_type: 'Bearer',
    user: 'aaf9a833-ef30-4c22-86a0-9adc8a15b3b4',
  };

  const markerId = '90da5591-0a26-45f8-bbb2-6c0fc4a2df19';

  const websocketServerAddress = `${MOCK_BACKEND.ws}/v${MINIMUM_API_VERSION}/events?access_token=${accessTokenData.access_token}&marker=${markerId}`;

  beforeEach(() => {
    nock(MOCK_BACKEND.rest).get(AuthAPI.URL.COOKIES).reply(HTTP_STATUS.OK, {}).persist();
    nock(MOCK_BACKEND.rest).get(`/v${MINIMUM_API_VERSION}${AuthAPI.URL.COOKIES}`).reply(HTTP_STATUS.OK, {}).persist();

    nock(MOCK_BACKEND.rest)
      .post(AuthAPI.URL.LOGIN, body => body.email && body.password)
      .query(() => true)
      .reply((_, body: any) => {
        if (body.password === 'wrong') {
          return [
            HTTP_STATUS.FORBIDDEN,
            JSON.stringify({
              code: HTTP_STATUS.FORBIDDEN,
              label: 'invalid-credentials',
              message: 'Authentication failed.',
            }),
          ];
        }
        return [HTTP_STATUS.OK, JSON.stringify(accessTokenData)];
      });

    nock(MOCK_BACKEND.rest).post(`${AuthAPI.URL.ACCESS}/${AuthAPI.URL.LOGOUT}`).reply(HTTP_STATUS.OK, undefined);

    nock(MOCK_BACKEND.rest).post(AuthAPI.URL.ACCESS).reply(HTTP_STATUS.OK, accessTokenData);

    nock(MOCK_BACKEND.rest).post(ClientAPI.URL.CLIENTS).reply(HTTP_STATUS.OK, {id: CLIENT_ID});

    nock(MOCK_BACKEND.rest)
      .post(
        new RegExp(
          `${ConversationAPI.URL.CONVERSATIONS}/.*/${ConversationAPI.URL.OTR}/${ConversationAPI.URL.MESSAGES}`,
        ),
      )
      .query({ignore_missing: false})
      .reply(HTTP_STATUS.OK)
      .persist();

    nock(MOCK_BACKEND.rest)
      .get(`${NotificationAPI.URL.NOTIFICATION}/${NotificationAPI.URL.LAST}`)
      .query({client: CLIENT_ID})
      .reply(HTTP_STATUS.OK, {});

    nock(MOCK_BACKEND.rest)
      .get(`/api-version`)
      .reply(HTTP_STATUS.OK, {
        supported: [MINIMUM_API_VERSION],
        federation: false,
        development: [MINIMUM_API_VERSION + 1],
        domain: 'zinfra.io',
      });

    nock(MOCK_BACKEND.rest)
      .get(NotificationAPI.URL.NOTIFICATION)
      .query({client: CLIENT_ID, size: 10000})
      .reply(HTTP_STATUS.OK, {has_more: false, notifications: []})
      .persist();

    nock(MOCK_BACKEND.rest)
      .get(ClientAPI.URL.CLIENTS)
      .reply(HTTP_STATUS.OK, [{id: CLIENT_ID}] as RegisteredClient[]);

    nock(MOCK_BACKEND.rest)
      .put(/\/clients\/[\w-]+$/, {
        capabilities: ['legalhold-implicit-consent', 'consumable-notifications'],
      })
      .reply(HTTP_STATUS.OK);

    nock(MOCK_BACKEND.rest)
      .put(/\/clients\/[\w-]+$/, {
        capabilities: ['legalhold-implicit-consent'],
      })
      .reply(HTTP_STATUS.OK);

    nock(MOCK_BACKEND.rest)
      .get(SelfAPI.URL.SELF)
      .reply(HTTP_STATUS.OK, {
        email: 'email@example.com',
        handle: 'exampleuser',
        locale: 'en',
        qualified_id: {
          domain: 'example.com',
          id: '024174ec-c098-4104-9424-3849804acb78',
        },
        accent_id: AccentColor.AccentColorID.BRIGHT_ORANGE,
        picture: [],
        name: 'Example User',
        id: '024174ec-c098-4104-9424-3849804acb78',
        assets: [],
      } as Self);
  });

  afterEach(() => {
    cleanAll();
  });

  const currentClient: RegisteredClient = {
    capabilities: [],
    id: CLIENT_ID,
    cookie: '',
    time: '',
    type: ClientType.TEMPORARY,
    class: ClientClassification.DESKTOP,
    mls_public_keys: {},
  };
  describe('"init"', () => {
    it('initializes the Protocol buffers', async () => {
      const account = new Account();
      if (account['apiClient']) {
        apiClients.push(account['apiClient']);
      }

      await account['initServices']({clientType: ClientType.TEMPORARY, userId: ''});

      expect(account.service!.conversation).toBeDefined();

      const message = GenericMessage.create({
        messageId: '2d7cb6d8-118f-11e8-b642-0ed5f89f718b',
        text: Text.create({content: 'Hello, World!'}),
      });

      expect(message.content).toBe('text');
    });
  });

  describe('"login"', () => {
    it('logs in with correct credentials', async () => {
      const apiClient = new APIClient({urls: MOCK_BACKEND});
      apiClients.push(apiClient);
      const account = new Account(apiClient);

      await account['initServices']({clientType: ClientType.TEMPORARY, userId: ''});
      const {clientType, userId} = await account.login({
        clientType: ClientType.TEMPORARY,
        email: 'hello@example.com',
        password: 'my-secret',
      });

      expect(ValidationUtil.isUUIDv4(userId)).toBe(true);
      expect(clientType).toBe(ClientType.TEMPORARY);
    });

    it('does not log in with incorrect credentials', async () => {
      const apiClient = new APIClient({urls: MOCK_BACKEND});
      apiClients.push(apiClient);
      const account = new Account(apiClient);
      let backendError;

      await account['initServices']({clientType: ClientType.TEMPORARY, userId: ''});

      try {
        await account.login({
          clientType: ClientType.TEMPORARY,
          email: 'hello@example.com',
          password: 'wrong',
        });
        throw new Error('Should not be logged in');
      } catch (error) {
        backendError = error as BackendError;
      } finally {
        const {code, label} = backendError as {code: number; label: string};
        expect(code).toBe(HTTP_STATUS.FORBIDDEN);
        expect(label).toBe(BackendErrorLabel.INVALID_CREDENTIALS);
      }
    });
  });

  describe('Websocket connection', () => {
    let dependencies: {account: Account; apiClient: APIClient};
    let server: WS;
    let synchronizeOnConnect = true;
    let accountOptions: AccountOptionsForTest = {};

    const mockNotifications = (size: number) => {
      const notifications = Array.from(new Array(size)).map(() => ({
        id: uuidv4(),
        payload: [{}] as BackendEvent[],
      }));
      jest.spyOn(dependencies.apiClient.api.notification, 'getAllNotifications').mockResolvedValue({notifications});
    };

    const callWhen = (desiredState: ConnectionState, callback: () => void, count: number = Infinity) => {
      let nbCalls = 0;
      return (state: ConnectionState) => {
        if (nbCalls >= count) {
          return;
        }
        if (state !== desiredState) {
          return;
        }
        nbCalls++;
        return callback();
      };
    };

    beforeAll(() => {
      // Forces the reconnecting websocket not to automatically reconnect (to avoid infinitely hanging tests)
      ReconnectingWebsocket['RECONNECTING_OPTIONS'].maxRetries = 0;
    });

    beforeEach(async () => {
      server = new WS(websocketServerAddress); // isolate per test
      synchronizeOnConnect = true;

      dependencies = await createAccount(accountOptions);
      dependencies.apiClient.transport.http.accessTokenStore.markerToken = markerId;
      server.on('connection', socket => {
        if (dependencies.apiClient.transport.ws['useLegacySocket'] === true || synchronizeOnConnect === false) {
          return;
        }
        socket.send(JSON.stringify({
          type: ConsumableEvent.SYNCHRONIZATION,
          data: {marker_id: dependencies.apiClient.transport.http.accessTokenStore.markerToken, delivery_tag: 1},
        }));
      });
      const {account} = dependencies;
      await account.login({
        clientType: ClientType.TEMPORARY,
        email: 'hello@example.com',
        password: 'my-secret',
      });
      account['currentClient'] = currentClient;
      jest
        .spyOn(dependencies.account.service!.notification, 'handleNotification')
        .mockImplementation(notif => notif.payload as any);
      jest
        .spyOn(dependencies.account.service!.notification['database'], 'getLastNotificationId')
        .mockResolvedValue('0');

      await account.useAPIVersion(MINIMUM_API_VERSION, MINIMUM_API_VERSION);

      jest
        .spyOn(dependencies.apiClient.transport.ws, 'buildWebSocketUrl')
        .mockResolvedValue(websocketServerAddress as never);
      jest.spyOn(dependencies.account, 'getNotificationEventTime').mockReturnValue('2025-10-01T00:00:00Z');
    });

    afterEach(() => {
      server.close(); // ensure server shutdown
      WS.clean();
    });

    describe('missed notifications', () => {
      const storage = new MemoryStorage();
      const reloadApplication = jest.fn();

      beforeAll(() => {
        accountOptions = {storage, reloadApplication};
      });

      afterAll(() => {
        accountOptions = {};
      });

      it('requests the team members to be fetched again before reloading', async () => {
        jest
          .spyOn(dependencies.account, 'getClientCapabilities')
          .mockReturnValue([ClientCapability.CONSUMABLE_NOTIFICATIONS]);
        mockNotifications(0);

        await new Promise<void>(async resolve => {
          await dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged: callWhen(ConnectionState.LIVE, async () => {
              await server.connected;
              server.send(JSON.stringify({type: ConsumableEvent.MISSED}));

              await waitFor(() => expect(reloadApplication).toHaveBeenCalledTimes(1));
              expect(isTeamMembersFetchRequested(storage)).toBe(true);
              resolve();
            }),
          });
        });
      });

      it('reloads even when the team members fetch request cannot be stored', async () => {
        storage.clear();
        reloadApplication.mockClear();
        const setItem = storage.setItem.bind(storage);
        jest.spyOn(storage, 'setItem').mockImplementation((key, value) => {
          if (key === 'SHOULD_FETCH_TEAM_MEMBERS') {
            throw new Error('QuotaExceededError');
          }
          setItem(key, value);
        });
        jest
          .spyOn(dependencies.account, 'getClientCapabilities')
          .mockReturnValue([ClientCapability.CONSUMABLE_NOTIFICATIONS]);
        mockNotifications(0);

        await new Promise<void>(async resolve => {
          await dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged: callWhen(ConnectionState.LIVE, async () => {
              await server.connected;
              server.send(JSON.stringify({type: ConsumableEvent.MISSED}));

              await waitFor(() => expect(reloadApplication).toHaveBeenCalledTimes(1));
              expect(isTeamMembersFetchRequested(storage)).toBe(false);
              resolve();
            }),
          });
        });
      });
    });

    describe('listen', () => {
      it('cancels legacy catch-up when replacing a closing wrapper before its close event', async () => {
        const {account, apiClient} = dependencies;
        const firstSocket = createControlledSocket();
        const replacementSocket = createControlledSocket();
        const transport = apiClient.transport.ws['socket'];
        jest.spyOn(transport as unknown as {getReconnectingWebsocket: () => ControlledSocket}, 'getReconnectingWebsocket')
          .mockReturnValueOnce(firstSocket).mockReturnValue(replacementSocket);
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockResolvedValue(undefined);
        const catchupSignals: Array<AbortSignal | undefined> = [];
        const finishCatchups: Array<() => void> = [];
        const deliverCatchups: Array<() => Promise<void>> = [];
        const deliverMissedNotifications: Array<() => void> = [];
        jest.spyOn(account.service!.notification, 'legacyProcessNotificationStream').mockImplementation(async (onNotification, onMissed, lifetime) => {
          catchupSignals.push(lifetime?.signal);
          deliverMissedNotifications.push(() => { onMissed('obsolete-notification'); });
          deliverCatchups.push(async () => {
            await onNotification({id: 'late-notification', payload: []}, NotificationSource.NOTIFICATION_STREAM);
          });
          await new Promise<void>(resolve => { finishCatchups.push(resolve); });

          return {total: 0, success: 0, error: 0};
        });
        const stateChanged = jest.fn();
        const missedNotifications = jest.fn();
        const unlock = jest.spyOn(apiClient.transport.ws, 'unlock');
        const disconnect = await account.listen({useLegacy: true, onConnectionStateChanged: stateChanged, onMissedNotifications: missedNotifications});
        firstSocket.open();
        firstSocket.beginClose();
        transport['handleBackFromSleep']();
        expect(catchupSignals[0]?.aborted).toBe(true);
        expect(stateChanged).toHaveBeenLastCalledWith(ConnectionState.CONNECTING, expect.any(Object));
        replacementSocket.open();
        const handleNotification = jest.spyOn(account.service!.notification, 'handleNotification');
        await deliverCatchups[0]?.();
        deliverMissedNotifications[0]?.();
        finishCatchups[0]?.();
        await flushNotificationCallbacks();
        expect(handleNotification).not.toHaveBeenCalled();
        expect(missedNotifications).not.toHaveBeenCalled();
        expect(unlock).not.toHaveBeenCalled();
        expect(stateChanged.mock.calls.some(call => { return call[0] === ConnectionState.LIVE; })).toBe(false);
        expect(catchupSignals[1]?.aborted).toBe(false);
        finishCatchups[1]?.();
        await flushNotificationCallbacks();
        expect(unlock).toHaveBeenCalledTimes(1);
        expect(stateChanged).toHaveBeenLastCalledWith(ConnectionState.LIVE, expect.any(Object));
        disconnect();
        expect(catchupSignals[1]?.aborted).toBe(true);
      });

      it.each([true, false])('rejects obsolete async processing and accepts the replacement marker when decryption yields=%s', async yieldsNotification => {
        const {account, apiClient} = dependencies;
        const firstSocket = createControlledSocket();
        const replacementSocket = createControlledSocket();
        const transport = apiClient.transport.ws['socket'];
        jest.spyOn(transport as unknown as {getReconnectingWebsocket: () => ControlledSocket}, 'getReconnectingWebsocket')
          .mockReturnValueOnce(firstSocket).mockReturnValue(replacementSocket);
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockResolvedValue(undefined);
        jest.spyOn(account, 'getClientCapabilities').mockReturnValue([ClientCapability.CONSUMABLE_NOTIFICATIONS]);
        let finishDecryption: () => void = () => {};
        const decryption = new Promise<void>(resolve => { finishDecryption = resolve; });
        const obsoleteEvent: BackendEvent = {
          type: USER_EVENT.DELETE,
          id: 'obsolete-user',
          qualified_id: {id: 'obsolete-user', domain: 'example.invalid'},
        };
        async function* decryptObsoleteNotification(): AsyncGenerator<HandledEventPayload> {
          await decryption;
          if (yieldsNotification === true) {
            yield {event: obsoleteEvent};
          }
        }
        const decryptNotification = jest.spyOn(account.service!.notification, 'handleNotification')
          .mockImplementation(decryptObsoleteNotification);
        const eventReceived = jest.fn();
        const stateChanged = jest.fn();
        const acknowledge = jest.spyOn(apiClient.transport.ws, 'acknowledgeNotification');
        const acknowledgeMarker = jest.spyOn(apiClient.transport.ws, 'acknowledgeConsumableNotificationSynchronization');
        const disconnect = await account.listen({useLegacy: false, onEvent: eventReceived, onConnectionStateChanged: stateChanged});
        firstSocket.open();
        firstSocket.receive({type: ConsumableEvent.EVENT, data: {delivery_tag: 1, event: {id: 'obsolete', payload: [obsoleteEvent]}}});
        firstSocket.receive({type: ConsumableEvent.SYNCHRONIZATION, data: {delivery_tag: 2, marker_id: markerId}});
        await flushNotificationCallbacks();
        expect(decryptNotification).toHaveBeenCalledTimes(1);
        firstSocket.beginClose();
        transport['handleBackFromSleep']();
        replacementSocket.open();
        apiClient.transport.http.accessTokenStore.markerToken = 'replacement-marker';
        const replacementMarker = {type: ConsumableEvent.SYNCHRONIZATION, data: {delivery_tag: 3, marker_id: 'replacement-marker'}};
        replacementSocket.receive(replacementMarker);
        finishDecryption();
        await flushNotificationCallbacks();
        expect(eventReceived).not.toHaveBeenCalled();
        expect(acknowledge).not.toHaveBeenCalled();
        expect(acknowledgeMarker).toHaveBeenCalledTimes(1);
        expect(acknowledgeMarker).toHaveBeenCalledWith(replacementMarker);
        expect(stateChanged).toHaveBeenLastCalledWith(ConnectionState.LIVE, expect.any(Object));
        disconnect();
      });

      it('preserves external subscriptions and cleans up each lifetime across repeated replacements', async () => {
        const {account, apiClient} = dependencies;
        const transport = apiClient.transport.ws['socket'];
        const sockets: ControlledSocket[] = [];
        jest.spyOn(transport as unknown as {getReconnectingWebsocket: () => ControlledSocket}, 'getReconnectingWebsocket')
          .mockImplementation(() => {
            const socket = createControlledSocket();
            sockets.push(socket);

            return socket;
          });
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockResolvedValue(undefined);
        jest.spyOn(account, 'getClientCapabilities').mockReturnValue([ClientCapability.CONSUMABLE_NOTIFICATIONS]);
        const retryReported = jest.fn();
        const cancelled = jest.fn();
        apiClient.transport.ws.on(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, retryReported);
        const initialMessageListeners = apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE);
        const disconnect = await account.listen({useLegacy: false});
        for (let replacement = 0; replacement < 3; replacement += 1) {
          const socket = sockets.at(-1);
          if (socket === undefined) { throw new Error('Expected active wrapper'); }
          socket.open();
          apiClient.transport.ws['abortHandler']?.signal.addEventListener('abort', cancelled);
          socket.beginClose();
          transport['handleBackFromSleep']();
          expect(socket.close).toHaveBeenCalledTimes(1);
          expect(apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(initialMessageListeners + 1);
        }
        expect(cancelled).toHaveBeenCalledTimes(3);
        disconnect();
        disconnect();
        expect(sockets.at(-1)?.close).toHaveBeenCalledTimes(1);
        expect(apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(initialMessageListeners);
        apiClient.transport.ws.emit(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, {retryCount: 1, retryDurationInMilliseconds: 60_000});
        expect(retryReported).toHaveBeenCalledTimes(1);
        apiClient.transport.ws.removeListener(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, retryReported);
      });

      it('keeps the active marker and reaches LIVE when authenticated attempts finish in reverse order', async () => {
        const {account, apiClient} = dependencies;
        const webSocket = apiClient.transport.ws;
        jest.spyOn(webSocket, 'buildWebSocketUrl').mockRestore();
        webSocket.useAsyncNotificationsSocket();
        jest.spyOn(apiClient.transport.http, 'hasValidAccessToken').mockReturnValue(true);
        let finishFirst: () => void = () => {};
        let finishSecond: () => void = () => {};
        const firstPreflight = new Promise<void>(resolve => { finishFirst = resolve; });
        const secondPreflight = new Promise<void>(resolve => { finishSecond = resolve; });
        const sendRequest = jest.spyOn(apiClient.transport.http, 'sendRequest')
          .mockImplementationOnce(async () => { await firstPreflight; return {data: {}} as never; })
          .mockImplementationOnce(async () => { await secondPreflight; return {data: {}} as never; });
        const transport = webSocket['socket'];
        const first = transport['internalOnReconnect']();
        const firstCancelled = expect(first).rejects.toMatchObject({name: 'AbortError'});
        await Promise.resolve();
        const second = transport['internalOnReconnect']();
        await Promise.resolve();
        expect(sendRequest).toHaveBeenCalledTimes(2);
        finishSecond();
        const activeUrl = new URL(await second);
        const activeMarker = activeUrl.searchParams.get('sync_marker');
        expect(activeMarker).toEqual(expect.any(String));
        finishFirst();
        await firstCancelled;
        await Promise.resolve();
        expect(apiClient.transport.http.accessTokenStore.markerToken).toBe(activeMarker);
        if (activeMarker === null) { throw new Error('Expected active synchronization marker'); }
        const stateChanged = jest.fn();
        await account['handleSynchronizationNotification']({
          notification: {type: ConsumableEvent.SYNCHRONIZATION, data: {marker_id: activeMarker, delivery_tag: 1}},
          onConnectionStateChanged: stateChanged,
        });
        expect(stateChanged).toHaveBeenCalledWith(ConnectionState.LIVE);
        webSocket.disconnect();
      });
      it('preserves external listeners across repeated capability failures and a successful connection', async () => {
        const {account, apiClient} = dependencies;
        const webSocket = apiClient.transport.ws;
        const capabilityUpdate = jest.spyOn(account.service!.client, 'putClientCapabilities');
        const connect = jest.spyOn(apiClient, 'connect').mockReturnValue(webSocket);
        const externalMessage = jest.fn();
        const externalRetry = jest.fn();
        webSocket.on(WebSocketClient.TOPIC.ON_MESSAGE, externalMessage);
        webSocket.on(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, externalRetry);
        const stateListenerCount = webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE);
        const logoutListenerCount = apiClient.listenerCount(APIClient.TOPIC.ON_LOGOUT);
        capabilityUpdate.mockRejectedValue(new Error('Capability update failed'));
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await expect(account.listen({useLegacy: true})).rejects.toThrow('Capability update failed');
          expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(1);
          expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE)).toBe(stateListenerCount);
          expect(apiClient.listenerCount(APIClient.TOPIC.ON_LOGOUT)).toBe(logoutListenerCount);
        }
        expect(connect).not.toHaveBeenCalled();
        capabilityUpdate.mockResolvedValue(undefined);
        const disconnect = await account.listen({useLegacy: true});
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(2);
        disconnect();
        webSocket.emit(WebSocketClient.TOPIC.ON_MESSAGE, {id: 'external', payload: []});
        webSocket.emit(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, {retryCount: 1, retryDurationInMilliseconds: 60_000});
        expect(externalMessage).toHaveBeenCalledTimes(1);
        expect(externalRetry).toHaveBeenCalledTimes(1);
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE)).toBe(stateListenerCount);
        expect(apiClient.listenerCount(APIClient.TOPIC.ON_LOGOUT)).toBe(logoutListenerCount);
      });

      it('reports an expired session and removes only its owned logout subscription', async () => {
        const {account, apiClient} = dependencies;
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockResolvedValue(undefined);
        jest.spyOn(apiClient, 'connect').mockReturnValue(apiClient.transport.ws);
        const externalLogout = jest.fn();
        const sessionExpired = jest.fn();
        apiClient.on(APIClient.TOPIC.ON_LOGOUT, externalLogout);
        const originalListenerCount = apiClient.listenerCount(APIClient.TOPIC.ON_LOGOUT);
        const disconnect = await account.listen({useLegacy: true, onSessionExpired: sessionExpired});
        apiClient.emit(APIClient.TOPIC.ON_LOGOUT);
        disconnect();
        expect(sessionExpired).toHaveBeenCalledTimes(1);
        expect(externalLogout).toHaveBeenCalledTimes(1);
        expect(apiClient.listenerCount(APIClient.TOPIC.ON_LOGOUT)).toBe(originalListenerCount);
        expect(apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(0);
        apiClient.removeListener(APIClient.TOPIC.ON_LOGOUT, externalLogout);
      });

      it('does not connect after capability setup is cancelled', async () => {
        const {account, apiClient} = dependencies;
        let finishUpdate: () => void = () => {};
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockReturnValue(new Promise(resolve => { finishUpdate = resolve; }));
        const connect = jest.spyOn(apiClient, 'connect');
        const stateChanged = jest.fn();
        const lifetime = new AbortController();
        const listening = account.listen({useLegacy: true, signal: lifetime.signal, onConnectionStateChanged: stateChanged});
        lifetime.abort();
        finishUpdate();
        await expect(listening).rejects.toThrow();
        expect(connect).not.toHaveBeenCalled();
        expect(stateChanged).not.toHaveBeenCalled();
        expect(apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(0);
      });

      it('cleans up if final legacy migration or transport setup fails', async () => {
        const {account, apiClient} = dependencies;
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockResolvedValue(undefined);
        jest.spyOn(account.service!.notification, 'legacyProcessNotificationStream').mockRejectedValue(new Error('Migration failed'));
        await expect(account.listen({useLegacy: false})).rejects.toThrow('Migration failed');
        expect(apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(0);
        jest.spyOn(apiClient, 'connect').mockImplementation(() => { throw new Error('Transport setup failed'); });
        await expect(account.listen({useLegacy: true})).rejects.toThrow('Transport setup failed');
        expect(apiClient.transport.ws.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(0);
      });

      it('does not report LIVE for the pre-socket legacy migration', async () => {
        const {account, apiClient} = dependencies;
        jest.spyOn(account.service!.client, 'putClientCapabilities').mockResolvedValue(undefined);
        jest.spyOn(account.service!.notification, 'legacyProcessNotificationStream').mockResolvedValue({total: 0, success: 0, error: 0});
        jest.spyOn(apiClient, 'connect').mockReturnValue(apiClient.transport.ws);
        const stateChanged = jest.fn();
        const disconnect = await account.listen({useLegacy: false, onConnectionStateChanged: stateChanged});
        expect(stateChanged).not.toHaveBeenCalledWith(ConnectionState.LIVE);
        disconnect();
      });

      it('ignores aborted legacy catch-up even when fetching succeeds', async () => {
        const {account, apiClient} = dependencies;
        const lifetime = new AbortController();
        jest.spyOn(account.service!.notification, 'legacyProcessNotificationStream').mockImplementation(async () => {
          lifetime.abort();
          return {total: 0, success: 0, error: 0};
        });
        const stateChanged = jest.fn();
        const unlock = jest.spyOn(apiClient.transport.ws, 'unlock');
        const processStream = account['createLegacyNotificationStreamProcessor']({
          handleLegacyNotification: async () => {},
          handleMissedNotifications: async () => {},
          onConnectionStateChanged: stateChanged,
        });
        await expect(processStream(lifetime)).rejects.toThrow();
        expect(stateChanged).not.toHaveBeenCalledWith(ConnectionState.LIVE);
        expect(unlock).not.toHaveBeenCalled();
      });
      it('acknowledges an async notification with an empty payload', async () => {
        const notification: ConsumableNotificationEvent = {
          type: ConsumableEvent.EVENT,
          data: {delivery_tag: 7, event: {id: 'empty-notification', payload: []}},
        };
        const acknowledge = jest.spyOn(dependencies.apiClient.transport.ws, 'acknowledgeNotification');
        const onNotificationStreamProgress = jest.fn();
        const handleEvent = jest.fn();
        // Exercise the real timestamp reader rather than this suite's general timestamp stub.
        jest.spyOn(dependencies.account, 'getNotificationEventTime').mockRestore();

        await dependencies.account['decryptAckEmitNotification']({
          notification,
          handleEvent,
          source: NotificationSource.WEBSOCKET,
          onNotificationStreamProgress,
        });

        expect(acknowledge).toHaveBeenCalledWith(notification);
        expect(handleEvent).not.toHaveBeenCalled();
        expect(onNotificationStreamProgress).not.toHaveBeenCalled();
      });

      it('passes an empty legacy notification to processing without reading an absent timestamp', async () => {
        const notificationService = dependencies.account.service?.notification;
        if (notificationService === undefined) {
          throw new Error('Expected initialized notification service');
        }
        const processNotification = jest.spyOn(notificationService, 'handleNotification');
        const onNotificationStreamProgress = jest.fn();
        const notification = {id: 'empty-notification', payload: []};
        jest.spyOn(dependencies.account, 'getNotificationEventTime').mockRestore();
        dependencies.account.resumeNotificationQueue();
        const handleNotification = dependencies.account['createLegacyNotificationHandler']({
          handleEvent: jest.fn(),
          onNotificationStreamProgress,
          getCurrentWebSocketConnectionContext: () => {return undefined;},
        });

        await handleNotification(notification, NotificationSource.NOTIFICATION_STREAM);
        await waitFor(() => {
          expect(processNotification).toHaveBeenCalledWith(notification, NotificationSource.NOTIFICATION_STREAM);
        });

        expect(onNotificationStreamProgress).not.toHaveBeenCalled();
      });

      it('removes only account listeners so retry reporting survives application reconnects', async () => {
        const webSocket = dependencies.apiClient.transport.ws;
        const clientService = dependencies.account.service?.client;
        if (clientService === undefined) {
          throw new Error('Expected initialized client service');
        }
        jest.spyOn(clientService, 'putClientCapabilities').mockResolvedValue(undefined);
        jest.spyOn(dependencies.apiClient, 'connect').mockReturnValue(webSocket);
        const retryListener = jest.fn();
        const externalStateListener = jest.fn();
        webSocket.on(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, retryListener);
        webSocket.on(WebSocketClient.TOPIC.ON_STATE_CHANGE, externalStateListener);
        const existingStateListeners = webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE);

        const disconnect = await dependencies.account.listen({useLegacy: true});
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE)).toBe(existingStateListeners + 1);
        disconnect();
        disconnect();
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE)).toBe(existingStateListeners);
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_MESSAGE)).toBe(0);

        const disconnectAgain = await dependencies.account.listen({useLegacy: true});
        webSocket.emit(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY, {retryCount: 9, retryDurationInMilliseconds: 65_000});
        disconnectAgain();

        expect(retryListener).toHaveBeenCalledTimes(1);
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_LONG_RUNNING_RETRY)).toBe(1);
        expect(webSocket.listenerCount(WebSocketClient.TOPIC.ON_STATE_CHANGE)).toBe(existingStateListeners);
      });

      it.each([true, false])('keeps synchronization marker contents private when matched=%s', async markerMatches => {
        const marker = 'private-synchronization-marker';
        dependencies.apiClient.transport.http.accessTokenStore.markerToken = markerMatches ? marker : 'other-marker';
        const information = jest.spyOn(dependencies.account['logger'], 'info');
        const acknowledge = jest.spyOn(dependencies.apiClient.transport.ws, 'acknowledgeConsumableNotificationSynchronization');
        const stateChanged = jest.fn();
        const notification = {
          type: ConsumableEvent.SYNCHRONIZATION,
          data: {marker_id: marker, delivery_tag: 7},
        } as const;

        await dependencies.account['handleSynchronizationNotification']({
          notification,
          onConnectionStateChanged: stateChanged,
          connectionContext: {attemptId: 12, wrapperGeneration: 4},
        });

        expect(acknowledge).toHaveBeenCalledWith(notification);
        expect(stateChanged).toHaveBeenCalledTimes(markerMatches ? 1 : 0);
        expect(information).toHaveBeenCalledWith(expect.stringContaining(`markerMatched=${markerMatches} attemptId=12 wrapperGeneration=4`));
        expect(JSON.stringify(information.mock.calls)).not.toMatch(/private-synchronization-marker|other-marker|delivery_tag/);
      });

      it('connects to websocket after the notification stream has been processed', async () => {
        jest
          .spyOn(dependencies.account, 'getClientCapabilities')
          .mockReturnValue([ClientCapability.LEGAL_HOLD_IMPLICIT_CONSENT]);

        return new Promise<void>(async resolve => {
          const nbNotifications = 10;
          const onNotificationStreamProgress = jest.fn();
          const onEvent = jest.fn().mockImplementation(() => {});
          mockNotifications(nbNotifications);
          await dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged: callWhen(ConnectionState.LIVE, async () => {
              expect(onNotificationStreamProgress).toHaveBeenCalledTimes(nbNotifications);
              expect(onEvent).toHaveBeenCalledTimes(nbNotifications);
              expect(onEvent).toHaveBeenCalledWith(expect.any(Object), NotificationSource.NOTIFICATION_STREAM);
              expect(onEvent).not.toHaveBeenCalledWith(expect.any(Object), NotificationSource.WEBSOCKET);
              onEvent.mockReset();
              await server.connected;
              jest
                .spyOn(dependencies.account.service!.notification as any, 'handleNotification')
                .mockReturnValue([{event: {testData: 1}}]);
              server.send(
                JSON.stringify({
                  type: ConsumableEvent.EVENT,
                  data: {
                    delivery_tag: 1000,
                    event: {id: uuidv4(), payload: []},
                  },
                }),
              );

              await waitFor(() => expect(onEvent).toHaveBeenCalledTimes(1));
              expect(onEvent).not.toHaveBeenCalledWith(expect.any(Object), NotificationSource.NOTIFICATION_STREAM);
              expect(onEvent).toHaveBeenCalledWith(expect.any(Object), NotificationSource.WEBSOCKET);
              resolve();
            }),
            onEvent: onEvent,
            onNotificationStreamProgress: onNotificationStreamProgress,
          });
        });
      });

      it('sends information to consumer of the connection state change in order', async () => {
        await new Promise<void>(async resolve => {
          mockNotifications(10);

          const onConnectionStateChanged = jest.fn().mockImplementation((state: ConnectionState) => {
            switch (state) {
              case ConnectionState.LIVE:
                break;
              case ConnectionState.CLOSED:
                // Expect all states to have been called in order
                expect(onConnectionStateChanged).toHaveBeenNthCalledWith(1, ConnectionState.PROCESSING_NOTIFICATIONS);
                expect(onConnectionStateChanged).toHaveBeenNthCalledWith(2, ConnectionState.CONNECTING);
                expect(onConnectionStateChanged).toHaveBeenNthCalledWith(3, ConnectionState.LIVE, expect.objectContaining({attemptId: 1, wrapperGeneration: 1}));
                resolve();
                break;
            }
          });

          const disconnect = await dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged,
          });

          await waitFor(() => expect(onConnectionStateChanged).toHaveBeenCalledWith(ConnectionState.LIVE, expect.objectContaining({attemptId: 1, wrapperGeneration: 1})));

          disconnect();
        });
      });

      it('warns consumer of the connection close', async () => {
        await new Promise<void>(async resolve => {
          mockNotifications(10);

          const onConnectionStateChanged = jest.fn().mockImplementation((state: ConnectionState) => {
            switch (state) {
              case ConnectionState.LIVE:
                break;
              case ConnectionState.CLOSED:
                // Expect all states to have been called in order
                expect(onConnectionStateChanged).toHaveBeenNthCalledWith(1, ConnectionState.PROCESSING_NOTIFICATIONS);
                expect(onConnectionStateChanged).toHaveBeenNthCalledWith(2, ConnectionState.CONNECTING);
                expect(onConnectionStateChanged).toHaveBeenNthCalledWith(3, ConnectionState.CLOSED);
                resolve();
                break;
            }
          });

          const disconnect = await dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged,
          });

          await waitFor(() =>
            expect(onConnectionStateChanged).toHaveBeenCalledWith(ConnectionState.PROCESSING_NOTIFICATIONS),
          );

          disconnect();
        });
      });

      it('processes notification stream upon connection', async () => {
        return new Promise<void>(async resolve => {
          const nbNotifications = 10;
          const onNotificationStreamProgress = jest.fn();
          const onEvent = jest.fn();
          mockNotifications(nbNotifications);
          await dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged: callWhen(ConnectionState.LIVE, () => {
              expect(onNotificationStreamProgress).toHaveBeenCalledTimes(nbNotifications);
              expect(onEvent).toHaveBeenCalledTimes(nbNotifications);
              expect(onEvent).toHaveBeenCalledWith(expect.any(Object), NotificationSource.NOTIFICATION_STREAM);
              resolve();
            }),
            onEvent: onEvent,
            onNotificationStreamProgress: onNotificationStreamProgress,
          });
        });
      });

      it('reports CLOSED without unlocking when legacy catch-up fails after WebSocket open', async () => {
        const notificationService = dependencies.account.service?.notification;
        if (notificationService === undefined) {
          throw new Error('Account notification service must be initialized');
        }

        jest
          .spyOn(notificationService, 'legacyProcessNotificationStream')
          .mockRejectedValue(new Error('private-notification access_token=secret-token Cookie: secret-cookie'));
        const lifecycleWarning = jest.spyOn(dependencies.account['logger'], 'warn');
        const unlock = jest.spyOn(dependencies.apiClient.transport.ws, 'unlock');
        const onConnectionStateChanged = jest.fn<void, [ConnectionState]>();
        const disconnect = await dependencies.account.listen({useLegacy: true, onConnectionStateChanged});

        try {
          await waitFor(() => {
            expect(onConnectionStateChanged).toHaveBeenCalledWith(ConnectionState.CLOSED, expect.objectContaining({attemptId: 1, wrapperGeneration: 1}));
          });
          expect(onConnectionStateChanged).toHaveBeenCalledWith(ConnectionState.PROCESSING_NOTIFICATIONS, expect.objectContaining({attemptId: 1, wrapperGeneration: 1}));
          expect(onConnectionStateChanged.mock.calls.some(call => {return call[0] === ConnectionState.LIVE;})).toBe(false);
          expect(lifecycleWarning).toHaveBeenCalledWith(expect.stringContaining('event=legacy-catchup-failure'));
          expect(lifecycleWarning).toHaveBeenCalledWith(expect.stringContaining('attemptId=1 wrapperGeneration=1'));
          expect(JSON.stringify(lifecycleWarning.mock.calls)).not.toMatch(/private-notification|secret-token|secret-cookie/);
          expect(unlock).not.toHaveBeenCalled();
        } finally {
          disconnect();
        }
      });

      it('does stop processing messages if websocket connection is aborted', async () => {
        synchronizeOnConnect = false;
        jest
          .spyOn(dependencies.account, 'getClientCapabilities')
          .mockReturnValue([ClientCapability.LEGAL_HOLD_IMPLICIT_CONSENT, ClientCapability.CONSUMABLE_NOTIFICATIONS]);
        const nbNotifications = 10;
        const onNotificationStreamProgress = jest.fn();

        const onEvent = jest
          .fn()
          .mockImplementationOnce(() => {})
          .mockImplementationOnce(() => {
            // abort websocket connection after the second notification is processeed
            server.close({reason: 'Aborted by test', code: 2000, wasClean: true});
          });

        return new Promise<void>(async resolve => {
          return dependencies.account.listen({
            useLegacy: false,
            onConnectionStateChanged: async state => {
              switch (state) {
                case ConnectionState.CONNECTING:
                  await server.connected;
                  for (let i = 0; i < nbNotifications; i++) {
                    server.send(
                      JSON.stringify({
                        type: ConsumableEvent.EVENT,
                        data: {
                          delivery_tag: 1000,
                          event: {id: uuidv4(), payload: [{domain: 'zinfra.io', type: 'federation.delete'}]},
                        },
                      }),
                    );
                  }
                  break;
                case ConnectionState.CLOSED:
                  expect(onNotificationStreamProgress).toHaveBeenCalledTimes(2);
                  expect(onEvent).toHaveBeenCalledTimes(2);
                  expect(onEvent).toHaveBeenCalledWith(
                    {domain: 'zinfra.io', type: 'federation.delete'},
                    NotificationSource.WEBSOCKET,
                  );
                  expect(dependencies.account.service!.notification.handleNotification).toHaveBeenCalledTimes(2);
                  resolve();
              }
            },
            onEvent: onEvent,
            onNotificationStreamProgress: onNotificationStreamProgress,
          });
        });
      });
    });
  });
});
