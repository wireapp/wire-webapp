/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {nodePlatform} from '../shims/node/platform';

import {isNullOrUndefined, isString, isUndefined} from '@sindresorhus/is';
import {once} from 'events';
import type {CloseEvent, ErrorEvent} from 'partysocket/ws';
import {Maybe} from 'true-myth';
import {noop} from 'noop-esm';
import {WebSocketServer} from 'ws';

import {
  CloseEventCode,
  PingMessage,
  ReconnectingWebsocket,
  ReconnectingWebsocketWallClock,
  WEBSOCKET_STATE,
} from './reconnectingWebsocket';

type TimeoutRegistration = {
  readonly execute: () => void;
  readonly executionTimestampInMilliseconds: number;
};

type DeterministicTimeoutWallClock = ReconnectingWebsocketWallClock & {
  readonly advanceByMilliseconds: (delayInMilliseconds: number) => void;
};

type MockReconnectingWebsocketWrapper = {
  binaryType: BinaryType;
  close: Mock;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onopen: ((event: Event) => void) | null;
  readyState: WEBSOCKET_STATE;
  reconnect: Mock;
  send: Mock;
};

type MockReconnectingWebsocketFactory = () => MockReconnectingWebsocketWrapper;

function getSocketForTest(reconnectingWebsocket: ReconnectingWebsocket): NonNullable<ReconnectingWebsocket['socket']> {
  const socket = reconnectingWebsocket['socket'];
  if (isNullOrUndefined(socket)) {
    throw new Error('Expected websocket socket to be initialized');
  }

  return socket;
}

function createMockReconnectingWebsocketWrapper(readyState: WEBSOCKET_STATE): MockReconnectingWebsocketWrapper {
  const socket: MockReconnectingWebsocketWrapper = {
    binaryType: 'blob',
    close: vi.fn(() => {
      socket.readyState = WEBSOCKET_STATE.CLOSED;
    }),
    onclose: null,
    onerror: null,
    onmessage: null,
    onopen: null,
    readyState,
    reconnect: vi.fn(),
    send: vi.fn(),
  };

  return socket;
}

function expectSocketHandlersToBeBound(socket: MockReconnectingWebsocketWrapper): void {
  expect(socket.onclose).toEqual(expect.any(Function));
  expect(socket.onerror).toEqual(expect.any(Function));
  expect(socket.onmessage).toEqual(expect.any(Function));
  expect(socket.onopen).toEqual(expect.any(Function));
}

function createDeterministicTimeoutWallClock(
  initialCurrentTimestampInMilliseconds: number,
): DeterministicTimeoutWallClock {
  let currentTimestampInMilliseconds = initialCurrentTimestampInMilliseconds;
  let nextTimeoutIdentifier = 0;
  const timeoutRegistrations = new Map<number, TimeoutRegistration>();

  function runDueTimeoutRegistrations(): void {
    const dueTimeoutRegistrations = Array.from(timeoutRegistrations.entries())
      .filter(([, timeoutRegistration]) => {
        return timeoutRegistration.executionTimestampInMilliseconds <= currentTimestampInMilliseconds;
      })
      .toSorted((firstTimeoutEntry, secondTimeoutEntry) => {
        const [firstTimeoutIdentifier, firstTimeoutRegistration] = firstTimeoutEntry;
        const [secondTimeoutIdentifier, secondTimeoutRegistration] = secondTimeoutEntry;

        if (
          firstTimeoutRegistration.executionTimestampInMilliseconds !==
          secondTimeoutRegistration.executionTimestampInMilliseconds
        ) {
          return (
            firstTimeoutRegistration.executionTimestampInMilliseconds -
            secondTimeoutRegistration.executionTimestampInMilliseconds
          );
        }

        return firstTimeoutIdentifier - secondTimeoutIdentifier;
      });

    dueTimeoutRegistrations.forEach(([timeoutIdentifier, timeoutRegistration]) => {
      timeoutRegistrations.delete(timeoutIdentifier);
      timeoutRegistration.execute();
    });
  }

  return {
    advanceByMilliseconds(delayInMilliseconds: number): void {
      currentTimestampInMilliseconds += delayInMilliseconds;
      runDueTimeoutRegistrations();
    },

    clearInterval(intervalIdentifier: ReturnType<typeof globalThis.setInterval>): void {
      globalThis.clearInterval(intervalIdentifier);
    },

    clearTimeout(timeoutIdentifier): void {
      timeoutRegistrations.delete(timeoutIdentifier as unknown as number);
    },

    get currentTimestampInMilliseconds() {
      return currentTimestampInMilliseconds;
    },

    setInterval(callback: () => void, delayInMilliseconds: number): ReturnType<typeof globalThis.setInterval> {
      return globalThis.setInterval(callback, delayInMilliseconds);
    },

    setTimeout(callback: () => void, delayInMilliseconds: number): ReturnType<typeof globalThis.setTimeout> {
      const timeoutIdentifier = nextTimeoutIdentifier;
      nextTimeoutIdentifier += 1;

      timeoutRegistrations.set(timeoutIdentifier, {
        execute: callback,
        executionTimestampInMilliseconds: currentTimestampInMilliseconds + delayInMilliseconds,
      });

      return timeoutIdentifier as unknown as ReturnType<typeof globalThis.setTimeout>;
    },
  };
}

async function startEchoServer(): Promise<WebSocketServer> {
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  server.on('connection', ws => {
    ws.on('message', message => {
      server.clients.forEach(client => {
        if (message.toString() === 'terminate') {
          client.close();
          return;
        }
        const payload = {
          fromServer: `Echo: ${message}`,
        };

        const options = {
          binary: true,
          mask: false,
        };

        client.send(JSON.stringify(payload), options);
      });
    });
  });

  server.on('error', error => {
    return console.error(`Echo WebSocket server error: "${error.message}"`);
  });
  await once(server, 'listening');
  return server;
}

describe('ReconnectingWebsocket', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  type ReconnectingWebsocketTestOptions = NonNullable<ConstructorParameters<typeof ReconnectingWebsocket>[1]>;

  let server: WebSocketServer | undefined;
  let currentTimestampInMilliseconds = 1_000_000;
  const activeConnections: ReconnectingWebsocket[] = [];
  const testWallClock: ReconnectingWebsocketWallClock = {
    clearInterval(intervalIdentifier): void {
      globalThis.clearInterval(intervalIdentifier);
    },
    clearTimeout(timeoutIdentifier): void {
      globalThis.clearTimeout(timeoutIdentifier);
    },

    get currentTimestampInMilliseconds() {
      return currentTimestampInMilliseconds;
    },

    setInterval(callback, delayInMilliseconds): ReturnType<typeof globalThis.setInterval> {
      return globalThis.setInterval(callback, delayInMilliseconds);
    },
    setTimeout(callback, delayInMilliseconds): ReturnType<typeof globalThis.setTimeout> {
      return globalThis.setTimeout(callback, delayInMilliseconds);
    },
  };
  const defaultReconnectingWebsocketTestOptions: ReconnectingWebsocketTestOptions = {
    platform: nodePlatform.websocket,
    backFromSleepHandler: Maybe.nothing(),
    pingInterval: Maybe.nothing<number>(),
    wallClock: testWallClock,
    websocketFactory: Maybe.nothing(),
  };

  const getServerAddress = (): Promise<string> => {
    if (!isUndefined(server)) {
      const address = server.address();
      if (isNullOrUndefined(address) === true || isString(address) === true) {
        throw new Error('Server address is unavailable');
      }
      return Promise.resolve(`ws://127.0.0.1:${address.port}`);
    }
    throw new Error('Server is undefined');
  };

  function createRWS(
    onReconnect: () => Promise<string>,
    options: ReconnectingWebsocketTestOptions = defaultReconnectingWebsocketTestOptions,
  ): ReconnectingWebsocket {
    const rws = new ReconnectingWebsocket(onReconnect, options);
    activeConnections.push(rws);
    return rws;
  }

  beforeEach(async () => {
    currentTimestampInMilliseconds = 1_000_000;
    server = await startEchoServer();
  });

  afterEach(async () => {
    // Cleanup all active connections
    activeConnections.forEach(rws => {
      try {
        rws.disconnect();
      } catch {
        // Ignore errors during cleanup
      }
    });
    activeConnections.length = 0;

    if (!isUndefined(server)) {
      const websocketServer = server;
      await new Promise<void>(resolve => {
        websocketServer.close(() => {
          server = undefined;
          resolve();
        });
      });
    }
  });

  it('calls "onReconnect", "onOpen" and "onClose"', async () => {
    const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
    const onReconnect = vi.fn().mockReturnValue(getServerAddress());
    const RWS = createRWS(onReconnect);
    RWS.setOnOpen(() => {
      expect(onReconnect).toHaveBeenCalledTimes(1);
      RWS.disconnect();
    });
    RWS.setOnClose(event => {
      expect(event.wasClean).toBe(true);
      completeTest();
    });
    RWS.connect();

    await testCompletion;
  });

  it.each([
    {socketState: WEBSOCKET_STATE.OPEN, socketStateName: 'OPEN'},
    {socketState: WEBSOCKET_STATE.CONNECTING, socketStateName: 'CONNECTING'},
    {socketState: WEBSOCKET_STATE.CLOSING, socketStateName: 'CLOSING'},
  ])('reconnects the existing $socketStateName socket in place when connect is called again', ({socketState}) => {
    const onReconnect = vi.fn().mockReturnValue(getServerAddress());
    const socket = createMockReconnectingWebsocketWrapper(socketState);
    const websocketFactory: Mock<MockReconnectingWebsocketFactory> = vi.fn<MockReconnectingWebsocketFactory>(() => {
      return socket;
    });
    const RWS = createRWS(onReconnect, {
      ...defaultReconnectingWebsocketTestOptions,
      websocketFactory: Maybe.just(websocketFactory),
    });

    RWS.connect();
    RWS.connect();

    expect(websocketFactory).toHaveBeenCalledTimes(1);
    expect(socket.reconnect).toHaveBeenCalledTimes(1);
    expect(socket.reconnect).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE);
    expect(socket.close).not.toHaveBeenCalled();
    expect(RWS['socket']).toBe(socket);

    RWS.disconnect();
  });

  it('creates a fresh wrapper when connect is called on an existing closed socket', () => {
    const onReconnect = vi.fn().mockReturnValue(getServerAddress());
    const closedSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CLOSED);
    const nextSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
    const sockets = [closedSocket, nextSocket];
    const websocketFactory: Mock<MockReconnectingWebsocketFactory> = vi.fn<MockReconnectingWebsocketFactory>(() => {
      const socket: MockReconnectingWebsocketWrapper | undefined = sockets[websocketFactory.mock.calls.length - 1];

      if (!socket) {
        throw new Error('Unexpected websocketFactory call');
      }

      return socket;
    });
    const RWS = createRWS(onReconnect, {
      ...defaultReconnectingWebsocketTestOptions,
      websocketFactory: Maybe.just(websocketFactory),
    });

    RWS.connect();
    expect(RWS['socket']).toBe(closedSocket);

    RWS.connect();

    expect(closedSocket.reconnect).not.toHaveBeenCalled();
    expect(websocketFactory).toHaveBeenCalledTimes(2);
    expect(RWS['socket']).toBe(nextSocket);
    expectSocketHandlersToBeBound(nextSocket);

    RWS.disconnect();
  });

  it('creates a fresh wrapper when reconnecting after disconnect left the existing socket closed', () => {
    const onReconnect = vi.fn().mockReturnValue(getServerAddress());
    const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.OPEN);
    const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
    const sockets = [firstSocket, secondSocket];
    const websocketFactory: Mock<MockReconnectingWebsocketFactory> = vi.fn<MockReconnectingWebsocketFactory>(() => {
      const socket: MockReconnectingWebsocketWrapper | undefined = sockets[websocketFactory.mock.calls.length - 1];

      if (!socket) {
        throw new Error('Unexpected websocketFactory call');
      }

      return socket;
    });
    const RWS = createRWS(onReconnect, {
      ...defaultReconnectingWebsocketTestOptions,
      websocketFactory: Maybe.just(websocketFactory),
    });

    RWS.connect();
    RWS.disconnect();

    expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Closed by client');
    expect(firstSocket.readyState).toBe(WEBSOCKET_STATE.CLOSED);

    RWS.connect();

    expect(firstSocket.reconnect).not.toHaveBeenCalled();
    expect(websocketFactory).toHaveBeenCalledTimes(2);
    expect(RWS['socket']).toBe(secondSocket);
    expectSocketHandlersToBeBound(secondSocket);

    RWS.disconnect();
  });

  describe('connecting watchdog', () => {
    const connectingTimeoutInMilliseconds = 20_000;

    function createSocketFactory(
      ...sockets: MockReconnectingWebsocketWrapper[]
    ): Mock<MockReconnectingWebsocketFactory> {
      const websocketFactory = vi.fn<MockReconnectingWebsocketFactory>();

      sockets.forEach(socket => {
        websocketFactory.mockReturnValueOnce(socket);
      });

      return websocketFactory;
    }

    it('replaces the socket wrapper when it stays CONNECTING past the watchdog timeout', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      await RWS['internalOnReconnect']();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds - 1);

      expect(websocketFactory).toHaveBeenCalledTimes(1);
      expect(RWS['socket']).toBe(firstSocket);
      expect(firstSocket.close).not.toHaveBeenCalled();

      deterministicWallClock.advanceByMilliseconds(1);

      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Connecting timeout');
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
      expectSocketHandlersToBeBound(secondSocket);
    });

    it('does not start the connecting watchdog while waiting for the reconnect URL', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      let resolveReconnectUrl: (websocketUrl: string) => void = noop;
      const reconnectUrlPromise = new Promise<string>(resolve => {
        resolveReconnectUrl = resolve;
      });
      const RWS = createRWS(
        vi.fn(() => {
          return reconnectUrlPromise;
        }),
        {
          ...defaultReconnectingWebsocketTestOptions,
          wallClock: deterministicWallClock,
          websocketFactory: Maybe.just(websocketFactory),
        },
      );

      RWS.connect();
      const reconnectPromise = RWS['internalOnReconnect']();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(firstSocket.close).not.toHaveBeenCalled();
      expect(websocketFactory).toHaveBeenCalledTimes(1);
      expect(RWS['socket']).toBe(firstSocket);
      expect(RWS['connectingTimeoutId']).toBeUndefined();

      resolveReconnectUrl('ws://example.invalid');
      await expect(reconnectPromise).resolves.toBe('ws://example.invalid');

      expect(RWS['connectingTimeoutId']).toBeDefined();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Connecting timeout');
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
    });

    it('does not arm a watchdog from a reconnect flow whose socket was replaced while waiting for the reconnect URL', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const thirdSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket, thirdSocket);
      let resolveReconnectUrl: (websocketUrl: string) => void = noop;
      const reconnectUrlPromise = new Promise<string>(resolve => {
        resolveReconnectUrl = resolve;
      });
      const RWS = createRWS(
        vi.fn(() => {
          return reconnectUrlPromise;
        }),
        {
          ...defaultReconnectingWebsocketTestOptions,
          wallClock: deterministicWallClock,
          websocketFactory: Maybe.just(websocketFactory),
        },
      );

      RWS.connect();
      const reconnectPromise = RWS['internalOnReconnect']();

      RWS['replaceSocketWrapper'](firstSocket, 'Manual replacement');

      expect(RWS['socket']).toBe(secondSocket);
      expect(RWS['connectingTimeoutId']).toBeUndefined();

      resolveReconnectUrl('ws://example.invalid');
      await expect(reconnectPromise).resolves.toBe('ws://example.invalid');

      expect(RWS['connectingTimeoutId']).toBeUndefined();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(secondSocket.close).not.toHaveBeenCalled();
      expect(RWS['socket']).toBe(secondSocket);
      expect(RWS['socket']).not.toBe(thirdSocket);
    });

    it('restarts the watchdog from internalOnReconnect after close stopped it', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();

      await RWS['internalOnReconnect']();

      expect(RWS['connectingTimeoutId']).toBeDefined();

      firstSocket.onclose?.({code: CloseEventCode.NORMAL_CLOSURE, reason: 'closed', wasClean: true} as CloseEvent);

      expect(RWS['connectingTimeoutId']).toBeUndefined();

      firstSocket.readyState = WEBSOCKET_STATE.CONNECTING;
      await RWS['internalOnReconnect']();

      expect(RWS['connectingTimeoutId']).toBeDefined();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Connecting timeout');
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
    });

    it('does not throw when internalOnReconnect runs before a socket is assigned', async () => {
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'));

      await expect(RWS['internalOnReconnect']()).resolves.toBe('ws://example.invalid');
    });

    it('does not start the watchdog after internalOnReconnect resolves if the socket is already OPEN', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.OPEN);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      firstSocket.onopen?.({type: 'open'} as Event);

      expect(RWS['connectingTimeoutId']).toBeUndefined();

      await RWS['internalOnReconnect']();

      expect(RWS['connectingTimeoutId']).toBeUndefined();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(firstSocket.close).not.toHaveBeenCalled();
      expect(websocketFactory).toHaveBeenCalledTimes(1);
      expect(RWS['socket']).toBe(firstSocket);
      expect(RWS['connectingTimeoutId']).toBeUndefined();
    });

    it('starts the watchdog when reconnecting in place', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.OPEN);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      firstSocket.reconnect.mockImplementation(() => {
        firstSocket.readyState = WEBSOCKET_STATE.CONNECTING;
      });
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      firstSocket.onopen?.({type: 'open'} as Event);

      expect(RWS['connectingTimeoutId']).toBeUndefined();

      RWS.connect();

      expect(firstSocket.reconnect).toHaveBeenCalledTimes(1);
      await RWS['internalOnReconnect']();
      expect(RWS['connectingTimeoutId']).toBeDefined();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Connecting timeout');
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
    });

    it('does not let repeated internalOnReconnect watchdog timers replace a newer socket wrapper', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      let shouldClearTimeout = true;
      const wallClockWithOptionalClear: DeterministicTimeoutWallClock = {
        advanceByMilliseconds: deterministicWallClock.advanceByMilliseconds,
        clearInterval: deterministicWallClock.clearInterval,
        clearTimeout(timeoutIdentifier): void {
          if (shouldClearTimeout) {
            deterministicWallClock.clearTimeout(timeoutIdentifier);
          }
        },
        get currentTimestampInMilliseconds() {
          return deterministicWallClock.currentTimestampInMilliseconds;
        },
        setInterval: deterministicWallClock.setInterval,
        setTimeout: deterministicWallClock.setTimeout,
      };
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: wallClockWithOptionalClear,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      firstSocket.onclose?.({code: CloseEventCode.NORMAL_CLOSURE, reason: 'closed', wasClean: true} as CloseEvent);
      firstSocket.readyState = WEBSOCKET_STATE.CONNECTING;
      shouldClearTimeout = false;

      await RWS['internalOnReconnect']();
      await RWS['internalOnReconnect']();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds / 2);
      RWS['replaceSocketWrapper'](firstSocket, 'Manual replacement');

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds / 2);

      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Manual replacement');
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
    });

    it('clears the watchdog when a socket opens after internalOnReconnect', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      await RWS['internalOnReconnect']();
      firstSocket.readyState = WEBSOCKET_STATE.OPEN;
      firstSocket.onopen?.({type: 'open'} as Event);

      expect(RWS['connectingTimeoutId']).toBeUndefined();

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(websocketFactory).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).not.toHaveBeenCalled();
      expect(RWS['socket']).toBe(firstSocket);
    });

    it('does not replace the socket wrapper if it opens before the watchdog timeout', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const socket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(socket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      await RWS['internalOnReconnect']();
      socket.readyState = WEBSOCKET_STATE.OPEN;
      socket.onopen?.({type: 'open'} as Event);

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(websocketFactory).toHaveBeenCalledTimes(1);
      expect(socket.close).not.toHaveBeenCalled();
      expect(RWS['socket']).toBe(socket);
    });

    it('does not let a stale watchdog replace a newer socket wrapper', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const staleTimeoutWallClock: DeterministicTimeoutWallClock = {
        ...deterministicWallClock,
        clearTimeout: vi.fn(),
      };
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: staleTimeoutWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      await RWS['internalOnReconnect']();
      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds / 2);
      RWS['replaceSocketWrapper'](firstSocket, 'Manual replacement');

      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds / 2);

      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(firstSocket.close).toHaveBeenCalledWith(CloseEventCode.NORMAL_CLOSURE, 'Manual replacement');
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
    });

    it('clears the connecting watchdog on disconnect', () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn(), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });

      RWS.connect();
      RWS.disconnect();
      deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);

      expect(websocketFactory).toHaveBeenCalledTimes(1);
      expect(RWS['socket']).toBe(firstSocket);
    });

    it('creates a fresh socket wrapper when closing the stale CONNECTING wrapper fails', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const firstSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const secondSocket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      const websocketFactory = createSocketFactory(firstSocket, secondSocket);
      const RWS = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
        websocketFactory: Maybe.just(websocketFactory),
      });
      firstSocket.close.mockImplementation(() => {
        throw new Error('close failed');
      });

      RWS.connect();
      await RWS['internalOnReconnect']();

      expect(() => {
        return deterministicWallClock.advanceByMilliseconds(connectingTimeoutInMilliseconds);
      }).not.toThrow();
      expect(firstSocket.close).toHaveBeenCalledTimes(1);
      expect(websocketFactory).toHaveBeenCalledTimes(2);
      expect(RWS['socket']).toBe(secondSocket);
    });
  });

  /**
   * Note that on a real interruption of the connection the ReconnectingWebsocket will not call "onClose" and "onOpen" again
   * but it will call "onReconnect" again. So this test checks at least the second call of "onReconnect".
   */
  it('reconnects', async () => {
    const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
    let reconnectCalls = 0;
    const onReconnect = vi.fn().mockReturnValue(getServerAddress());
    const RWS = createRWS(onReconnect);

    RWS.connect();

    RWS.setOnOpen(() => {
      reconnectCalls++;
      expect(onReconnect).toHaveBeenCalledTimes(reconnectCalls);
      if (reconnectCalls === 1) {
        getSocketForTest(RWS).reconnect();
      } else {
        RWS.disconnect();
      }
    });

    RWS.setOnClose(event => {
      expect(event.wasClean).toBe(true);
      if (reconnectCalls > 1) {
        completeTest();
      }
    });

    await testCompletion;
  }, 2000);

  describe('checkHealth', () => {
    it('returns false when socket does not exist', async () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      const result = await RWS.checkHealth();

      expect(result).toBe(false);
      RWS.disconnect();
    });

    it('returns false when socket is in CLOSED state', async () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      // Inject a mock socket in CLOSED state (distinct from CONNECTING/CLOSING which return true)
      RWS['socket'] = {
        readyState: WEBSOCKET_STATE.CLOSED,
        close: vi.fn(),
        send: vi.fn(),
        reconnect: vi.fn(),
        onmessage: undefined,
        onerror: undefined,
        onopen: undefined,
        onclose: undefined,
      } as any;

      const result = await RWS.checkHealth();

      expect(result).toBe(false);
    });

    it('returns true and skips ping when socket is CONNECTING (transitioning guard)', async () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const sendSpy = vi.spyOn(RWS, 'send');

      // Inject a mock socket in CONNECTING state
      RWS['socket'] = {
        readyState: WEBSOCKET_STATE.CONNECTING,
        close: vi.fn(),
        send: vi.fn(),
        reconnect: vi.fn(),
        onmessage: undefined,
        onerror: undefined,
        onopen: undefined,
        onclose: undefined,
      } as any;

      const result = await RWS.checkHealth();

      expect(result).toBe(true);
      expect(sendSpy).not.toHaveBeenCalled();
    });

    it('returns true and skips ping when socket is CLOSING (transitioning guard)', async () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const sendSpy = vi.spyOn(RWS, 'send');

      // Inject a mock socket in CLOSING state
      RWS['socket'] = {
        readyState: WEBSOCKET_STATE.CLOSING,
        close: vi.fn(),
        send: vi.fn(),
        reconnect: vi.fn(),
        onmessage: undefined,
        onerror: undefined,
        onopen: undefined,
        onclose: undefined,
      } as any;

      const result = await RWS.checkHealth();

      expect(result).toBe(true);
      expect(sendSpy).not.toHaveBeenCalled();
    });

    it('returns true when pong is received before timeout', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        // Mock the socket to respond with pong
        const originalSend = RWS.send.bind(RWS);
        RWS.send = vi.fn((message: string | Uint8Array) => {
          originalSend(message);
          if (message === PingMessage.PING) {
            // Simulate pong response
            setTimeout(() => {
              RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);
            }, 100);
          }
        });

        const result = await RWS.checkHealth(1000);

        expect(result).toBe(true);
        expect(RWS.send).toHaveBeenCalledWith(PingMessage.PING);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 5000);

    it('returns false when pong is not received before timeout', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        // Mock the socket to never respond with pong
        RWS.send = vi.fn();

        const result = await RWS.checkHealth(100);

        expect(result).toBe(false);
        expect(RWS.send).toHaveBeenCalledWith(PingMessage.PING);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 5000);

    it('uses default timeout of 10 seconds when not specified', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const deterministicWallClock = createDeterministicTimeoutWallClock(currentTimestampInMilliseconds);
      const RWS = createRWS(onReconnect, {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: deterministicWallClock,
      });

      RWS.setOnOpen(async () => {
        RWS.send = vi.fn();

        const resultPromise = RWS.checkHealth();

        let hasResolvedBeforeDefaultTimeout = false;
        resultPromise.then(() => {
          hasResolvedBeforeDefaultTimeout = true;
        });

        deterministicWallClock.advanceByMilliseconds(9_999);
        await Promise.resolve();

        expect(hasResolvedBeforeDefaultTimeout).toBe(false);

        deterministicWallClock.advanceByMilliseconds(1);
        const result = await resultPromise;

        expect(result).toBe(false);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 15000);

    it('handles multiple concurrent health checks', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        const originalSend = RWS.send.bind(RWS);
        RWS.send = vi.fn((message: string | Uint8Array) => {
          originalSend(message);
          if (message === PingMessage.PING) {
            // Simulate pong response after 200ms
            setTimeout(() => {
              RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);
            }, 200);
          }
        });

        // Start multiple health checks concurrently
        const check1 = RWS.checkHealth(1000);
        const check2 = RWS.checkHealth(1000);
        const check3 = RWS.checkHealth(1000);

        const [result1, result2, result3] = await Promise.all([check1, check2, check3]);

        expect(result1).toBe(true);
        expect(result2).toBe(true);
        expect(result3).toBe(true);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 5000);

    it('clears timeout when pong is received', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const clearHealthCheckTimeout = vi.fn(globalThis.clearTimeout.bind(globalThis));
      const RWS = createRWS(onReconnect, {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: {
          ...testWallClock,
          clearTimeout: clearHealthCheckTimeout,
        },
      });

      RWS.setOnOpen(async () => {
        const originalSend = RWS.send.bind(RWS);

        RWS.send = vi.fn((message: string | Uint8Array) => {
          originalSend(message);
          if (message === PingMessage.PING) {
            setTimeout(() => {
              RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);
            }, 100);
          }
        });

        await RWS.checkHealth(1000);

        // clearTimeout should have been called when pong was received
        expect(clearHealthCheckTimeout).toHaveBeenCalled();

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 5000);

    it('removes health check callback from pendingHealthChecks on timeout', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        RWS.send = vi.fn();

        // Start a health check that will timeout
        await RWS.checkHealth(100);

        // The pending health check should be removed after timeout
        expect(RWS['pendingHealthChecks'].size).toBe(0);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 5000);

    it('resolves all pending health checks as false when socket closes', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        // Mock send to prevent actual ping
        RWS.send = vi.fn();

        // Start a health check with long timeout
        const healthCheckPromise = RWS.checkHealth(10000);

        // Close the socket before the health check resolves
        setTimeout(() => {
          RWS.disconnect();
        }, 100);

        const result = await healthCheckPromise;

        // Should resolve as false when socket closes
        expect(result).toBe(false);

        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 5000);

    it('considers connection healthy when messages are actively being processed', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        const sendSpy = vi.spyOn(RWS, 'send');

        // Simulate recent message activity (within 5 seconds)
        RWS['lastMessageTimestamp'] = currentTimestampInMilliseconds - 1_000;

        const result = await RWS.checkHealth(1000);

        expect(result).toBe(true);
        // Should NOT send a ping when messages are actively being processed
        expect(sendSpy).not.toHaveBeenCalled();

        sendSpy.mockRestore();
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('sends ping when connection is idle (no messages for 5+ seconds)', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        const sendSpy = vi.spyOn(RWS, 'send');

        // Simulate idle connection (no messages for 6 seconds)
        RWS['lastMessageTimestamp'] = currentTimestampInMilliseconds - 6_000;

        const checkPromise = RWS.checkHealth(1000);

        // Should send a ping when idle
        expect(sendSpy).toHaveBeenCalledWith(PingMessage.PING);

        // Simulate pong response
        setTimeout(() => {
          RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);
        }, 100);

        const result = await checkPromise;
        expect(result).toBe(true);

        sendSpy.mockRestore();
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('updates lastMessageTimestamp when non-PONG messages are received', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const testMessage = JSON.stringify({test: 'data'});

      RWS.setOnOpen(() => {
        const initialTimestamp = RWS['lastMessageTimestamp'];
        expect(initialTimestamp).toBe(0);

        // Simulate receiving a message
        RWS['internalOnMessage']({data: Buffer.from(testMessage)} as MessageEvent);

        const updatedTimestamp = RWS['lastMessageTimestamp'];
        expect(updatedTimestamp).toBeGreaterThan(initialTimestamp);
        expect(updatedTimestamp).toBe(currentTimestampInMilliseconds);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('does not update lastMessageTimestamp for PONG messages', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(() => {
        RWS['lastMessageTimestamp'] = 12345; // Set a specific timestamp

        // Receive a PONG message
        RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);

        // Timestamp should not be updated for PONG
        expect(RWS['lastMessageTimestamp']).toBe(12345);

        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('prevents false negatives during high message volume', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        const sendSpy = vi.spyOn(RWS, 'send');

        // Simulate high message activity - messages received very recently
        RWS['lastMessageTimestamp'] = currentTimestampInMilliseconds - 500;

        // Even with a very short timeout, should still return true due to recent activity
        const result = await RWS.checkHealth(100); // Very short timeout

        expect(result).toBe(true);
        expect(sendSpy).not.toHaveBeenCalled(); // No ping sent

        sendSpy.mockRestore();
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('returns false for idle connection when pong not received', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(async () => {
        const sendSpy = vi.spyOn(RWS, 'send');

        // Simulate idle connection
        RWS['lastMessageTimestamp'] = currentTimestampInMilliseconds - 10_000;

        // Don't mock pong response - should timeout
        const result = await RWS.checkHealth(200);

        expect(result).toBe(false);
        expect(sendSpy).toHaveBeenCalledWith(PingMessage.PING);

        sendSpy.mockRestore();
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('handles mixed scenarios - recent activity then idle', async () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.connect();

      return new Promise<void>((resolve, reject) => {
        RWS.setOnOpen(async () => {
          try {
            const sendSpy = vi.spyOn(RWS, 'send');

            // Test 1: Recent activity - should be healthy without ping
            RWS['lastMessageTimestamp'] = currentTimestampInMilliseconds - 1_000;
            let result = await RWS.checkHealth(1000);
            expect(result).toBe(true);
            expect(sendSpy).not.toHaveBeenCalled();
            sendSpy.mockClear();

            // Test 2: Idle - should send ping
            RWS['lastMessageTimestamp'] = currentTimestampInMilliseconds - 6_000;
            const checkPromise = RWS.checkHealth(1000);
            expect(sendSpy).toHaveBeenCalledWith(PingMessage.PING);

            // Simulate pong
            setTimeout(() => {
              RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);
            }, 100);

            result = await checkPromise;
            expect(result).toBe(true);

            sendSpy.mockRestore();
            RWS.disconnect();
            resolve();
          } catch (error: unknown) {
            reject(error);
          }
        });
      });
    });
  });

  describe('constructor', () => {
    it('accepts custom pingInterval option', () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const customInterval = 10000;
      const RWS = createRWS(onReconnect, {
        platform: nodePlatform.websocket,
        backFromSleepHandler: Maybe.nothing(),
        pingInterval: Maybe.just(customInterval),
        wallClock: testWallClock,
        websocketFactory: Maybe.nothing(),
      });

      expect(RWS['PING_INTERVAL']).toBe(customInterval);
      RWS.disconnect();
    });

    it('uses default pingInterval when not provided', () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      expect(RWS['PING_INTERVAL']).toBe(20000);
      RWS.disconnect();
    });
  });

  describe('getState', () => {
    it('returns CLOSED when socket does not exist', () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      expect(RWS.getState()).toBe(WEBSOCKET_STATE.CLOSED);
      RWS.disconnect();
    });

    it('returns socket readyState when socket exists', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(() => {
        expect(RWS.getState()).toBe(WEBSOCKET_STATE.OPEN);
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });
  });

  describe('message handling', () => {
    it('calls onMessage callback with non-PONG messages', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const testMessage = JSON.stringify({test: 'data'});

      RWS.setOnOpen(() => {
        RWS.send(testMessage);
      });

      RWS.setOnMessage(data => {
        const parsed = JSON.parse(data);
        expect(parsed.fromServer).toBe(`Echo: ${testMessage}`);
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('does not call onMessage for PONG messages', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const onMessageSpy = vi.fn();

      RWS.setOnOpen(() => {
        RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);

        setTimeout(() => {
          expect(onMessageSpy).not.toHaveBeenCalled();
          RWS.disconnect();
          completeTest();
        }, 100);
      });

      RWS.setOnMessage(onMessageSpy);
      RWS.connect();

      await testCompletion;
    });
  });

  describe('error handling', () => {
    it('calls onError callback when error occurs', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const testError = new Event('error') as ErrorEvent;

      RWS.setOnError(error => {
        expect(error).toBe(testError);
        RWS.disconnect();
        completeTest();
      });

      RWS.setOnOpen(() => {
        RWS['internalOnError'](testError);
      });

      RWS.connect();

      await testCompletion;
    });
  });

  describe('disablePinging', () => {
    it('stops active pinging', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(() => {
        const hadPinger = !!RWS['pingerId'];
        expect(hadPinger).toBe(true);

        RWS.disablePinging();

        expect(RWS['isPingingEnabled']).toBe(false);
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('prevents pinging on reconnect', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.disablePinging();

      RWS.setOnOpen(() => {
        expect(RWS['pingerId']).toBeUndefined();
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });
  });

  describe('disconnect', () => {
    it('does not restart pinging when a queued reconnect callback runs after disconnect', async () => {
      const scheduleInterval = vi.fn(testWallClock.setInterval);
      const websocket = createRWS(vi.fn().mockResolvedValue('ws://example.invalid'), {
        ...defaultReconnectingWebsocketTestOptions,
        wallClock: {...testWallClock, setInterval: scheduleInterval},
        websocketFactory: Maybe.just(() => {
          return createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
        }),
      });

      websocket.connect();
      websocket.disconnect();
      await websocket['internalOnReconnect']();

      expect(scheduleInterval).not.toHaveBeenCalled();
    });

    it('does not schedule a watchdog when a reconnect URL resolves after disconnect', async () => {
      const deterministicWallClock = createDeterministicTimeoutWallClock(0);
      const scheduleTimeout = vi.fn(deterministicWallClock.setTimeout);
      const {promise: reconnectUrl, resolve: resolveReconnectUrl} = Promise.withResolvers<string>();
      const socket = createMockReconnectingWebsocketWrapper(WEBSOCKET_STATE.CONNECTING);
      // A closing transport may still report CONNECTING while its URL is being resolved.
      socket.close.mockImplementation(noop);
      const websocket = createRWS(
        () => {
          return reconnectUrl;
        },
        {
          ...defaultReconnectingWebsocketTestOptions,
          wallClock: {...deterministicWallClock, setTimeout: scheduleTimeout},
          websocketFactory: Maybe.just(() => {
            return socket;
          }),
        },
      );

      websocket.connect();
      const reconnect = websocket['internalOnReconnect']();
      websocket.disconnect();
      resolveReconnectUrl('ws://example.invalid');
      await reconnect;

      expect(scheduleTimeout).not.toHaveBeenCalled();
    });

    it('disconnects with custom reason', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const customReason = 'Test disconnect';

      RWS.setOnOpen(() => {
        RWS.disconnect(customReason);
      });

      RWS.setOnClose(event => {
        expect(event.reason).toBe(customReason);
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('cleans up resources even when socket does not exist', () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const cleanupSpy = vi.spyOn(RWS as any, 'cleanup');

      RWS.disconnect();

      expect(cleanupSpy).toHaveBeenCalled();
    });
  });

  describe('send', () => {
    it('sends message when socket exists', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);
      const testMessage = 'test';

      RWS.setOnOpen(() => {
        const sendSpy = vi.spyOn(getSocketForTest(RWS), 'send');
        RWS.send(testMessage);

        expect(sendSpy).toHaveBeenCalledWith(testMessage);
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });

    it('does not throw when socket does not exist', () => {
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      expect(() => {
        return RWS.send('test');
      }).not.toThrow();
      RWS.disconnect();
    });
  });

  describe('ping mechanism', () => {
    it('sends ping automatically at intervals', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect, {
        platform: nodePlatform.websocket,
        backFromSleepHandler: Maybe.nothing(),
        pingInterval: Maybe.just(200),
        wallClock: testWallClock,
        websocketFactory: Maybe.nothing(),
      });

      RWS.setOnOpen(() => {
        const sendSpy = vi.spyOn(RWS, 'send');

        setTimeout(() => {
          expect(sendSpy).toHaveBeenCalledWith(PingMessage.PING);
          RWS.disconnect();
          completeTest();
        }, 300);
      });

      RWS.connect();

      await testCompletion;
    }, 2000);

    it('triggers reconnect after unanswered ping timeout', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect, {
        platform: nodePlatform.websocket,
        backFromSleepHandler: Maybe.nothing(),
        pingInterval: Maybe.just(100),
        wallClock: testWallClock,
        websocketFactory: Maybe.nothing(),
      });

      RWS.setOnOpen(() => {
        const reconnectSpy = vi.spyOn(getSocketForTest(RWS), 'reconnect');
        RWS['hasUnansweredPing'] = true;
        setTimeout(() => {
          RWS['sendPing']();
          expect(reconnectSpy).toHaveBeenCalledTimes(1);
          RWS.disconnect();
        }, 50);
      });

      RWS.setOnClose(() => {
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    }, 2000);

    it('resets hasUnansweredPing flag when pong received', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(() => {
        RWS['hasUnansweredPing'] = true;

        RWS['internalOnMessage']({data: Buffer.from(PingMessage.PONG)} as MessageEvent);

        expect(RWS['hasUnansweredPing']).toBe(false);
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });
  });

  describe('internalOnOpen', () => {
    it('sets binaryType to arraybuffer', async () => {
      const {promise: testCompletion, resolve: completeTest} = Promise.withResolvers<void>();
      const onReconnect = vi.fn().mockReturnValue(getServerAddress());
      const RWS = createRWS(onReconnect);

      RWS.setOnOpen(() => {
        expect(getSocketForTest(RWS).binaryType).toBe('arraybuffer');
        RWS.disconnect();
        completeTest();
      });

      RWS.connect();

      await testCompletion;
    });
  });
});
