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

import {once} from 'node:events';

import {isNullOrUndefined, isString} from '@sindresorhus/is';
import {WebSocketServer} from 'ws';

export type WebSocketServerFixture = {
  readonly connected: Promise<void>;
  readonly url: string;
  close(): Promise<void>;
  closeConnections(reason: string): void;
  send(message: string): void;
};

export async function createWebSocketServerFixture(): Promise<WebSocketServerFixture> {
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  const firstConnection = Promise.withResolvers<void>();
  const serverListening = Promise.withResolvers<void>();
  server.once('connection', () => {
    firstConnection.resolve();
  });
  server.once('listening', () => {
    serverListening.resolve();
  });
  server.once('error', error => {
    serverListening.reject(error);
  });

  await serverListening.promise;

  const address = server.address();
  if (isNullOrUndefined(address) || isString(address)) {
    throw new Error('Expected the WebSocket server to have a TCP address');
  }

  return {
    connected: firstConnection.promise,
    url: `ws://127.0.0.1:${address.port}`,
    async close(): Promise<void> {
      const serverClosed = once(server, 'close');
      server.clients.forEach(client => {
        client.terminate();
      });
      server.close();
      await serverClosed;
    },
    closeConnections(reason: string): void {
      server.clients.forEach(client => {
        client.close(1000, reason);
      });
    },
    send(message: string): void {
      server.clients.forEach(client => {
        client.send(message);
      });
    },
  };
}
