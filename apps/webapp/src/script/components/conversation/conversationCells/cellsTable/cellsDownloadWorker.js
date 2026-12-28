/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 */

const scope = new URL(self.registration.scope);
const downloadPrefix = new URL('download/', scope).href;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/u;
const claimTimeoutMs = 10_000;
const chunkTimeoutMs = 120_000;
const pending = new Map();

self.addEventListener('message', event => {
  const {id} = event.data ?? {};
  const [port] = event.ports;
  if (
    !port ||
    event.origin !== scope.origin ||
    event.source?.type !== 'window' ||
    typeof id !== 'string' ||
    !uuid.test(id) ||
    pending.has(id)
  ) {
    port?.postMessage('error');
    port?.close();
    return;
  }

  event.waitUntil(
    new Promise(resolve => {
      const finish = () => {
        clearTimeout(expiry);
        pending.delete(id);
        resolve();
      };
      const abandon = () => {
        finish();
        port.postMessage('error');
        port.close();
      };
      const expiry = setTimeout(abandon, claimTimeoutMs);
      port.onmessage = abandon;
      pending.set(id, {port, claim: finish});
      port.postMessage('ready');
    }),
  );
});

self.addEventListener('fetch', event => {
  const {method, url} = event.request;
  if (method !== 'GET' || !url.startsWith(downloadPrefix)) {
    return;
  }

  // The page hands the URL to the browser, not to another Wire API. Claim each ID only once.
  const download = pending.get(url.slice(downloadPrefix.length));
  if (!download) {
    event.respondWith(new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}}));
    return;
  }

  download.claim();
  event.respondWith(createAttachment(download.port));
});

function createAttachment(port) {
  let completePull;
  let timeout;

  function finish(message) {
    clearTimeout(timeout);
    completePull?.();
    completePull = undefined;
    port.postMessage(message);
    port.close();
  }

  const body = new ReadableStream(
    {
      start(controller) {
        const fail = () => {
          controller.error(new Error('Cells download stream interrupted'));
          finish('error');
        };
        port.onmessageerror = fail;
        port.onmessage = ({data}) => {
          clearTimeout(timeout);
          if (completePull && data?.type === 'chunk' && data.bytes instanceof Uint8Array) {
            controller.enqueue(data.bytes);
            completePull();
            completePull = undefined;
            return;
          }
          if (completePull && data?.type === 'eof') {
            controller.close();
            finish('end');
            return;
          }
          fail();
        };
        timeout = setTimeout(fail, chunkTimeoutMs);
      },
      pull(controller) {
        return new Promise(resolve => {
          clearTimeout(timeout);
          completePull = resolve;
          timeout = setTimeout(() => {
            controller.error(new Error('Cells download source did not respond'));
            finish('error');
          }, chunkTimeoutMs);
          port.postMessage('pull');
        });
      },
      cancel() {
        finish('error');
      },
    },
    {highWaterMark: 0},
  );

  return new Response(body, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="bulk-download.zip"',
      'Content-Type': 'application/zip',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
