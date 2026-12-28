/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

const workerUrl = '/worker/cells-download/worker.js';
const filename = 'bulk-download.zip';
const handoffTimeoutMs = 10_000;
const transferIdleTimeoutMs = 120_000;
const attachmentNavigationSettleMs = 50;

interface ArchiveSource {
  readonly signal: AbortSignal;
  readonly openArchive: () => Promise<ReadableStream<Uint8Array>>;
}

function waitForActivation(worker: ServiceWorker, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown): void => {
      worker.removeEventListener('statechange', checkState);
      signal.removeEventListener('abort', onAbort);
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    };
    const onAbort = (): void => {
      return finish(signal.reason);
    };
    const checkState = (): void => {
      if (signal.aborted) {
        onAbort();
      } else if (worker.state === 'activated') {
        finish();
      } else if (worker.state === 'redundant') {
        finish(new Error('Cells download worker could not activate'));
      }
    };
    worker.addEventListener('statechange', checkState);
    signal.addEventListener('abort', onAbort, {once: true});
    checkState();
  });
}

function launchDownload(url: string): void {
  if (!navigator.userAgent.includes('Firefox/')) {
    window.location.assign(url);
    return;
  }

  // Firefox handles the worker's attachment through a download link, not location.assign.
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}

export async function streamArchiveToBrowser(source: ArchiveSource): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Cells download requires service worker support');
  }

  const setupSignal = AbortSignal.any([source.signal, AbortSignal.timeout(handoffTimeoutMs)]);
  const id = crypto.randomUUID();
  const url = `/worker/cells-download/download/${id}`;
  const fallback = await fetch(url, {method: 'HEAD', cache: 'no-store', redirect: 'error', signal: setupSignal});
  const noContent = 204;
  if (fallback.status !== noContent || fallback.headers.get('X-Wire-Cells-Download') !== '1') {
    throw new Error('The download URL cannot safely be opened');
  }

  const registration = await navigator.serviceWorker.register(workerUrl);
  const worker = registration.active ?? registration.installing ?? registration.waiting;
  if (worker === null) {
    throw new Error('Cells download worker is unavailable');
  }
  await waitForActivation(worker, setupSignal);

  const channel = new MessageChannel();
  try {
    worker.postMessage({id}, [channel.port2]);
  } catch (error) {
    channel.port1.close();
    channel.port2.close();
    throw error;
  }
  await streamArchiveOverPort({
    ...source,
    async openArchive() {
      // WebKit can cancel the first source fetch while the attachment navigation is settling.
      await new Promise<void>(resolve => {
        setTimeout(resolve, attachmentNavigationSettleMs);
      });
      source.signal.throwIfAborted();
      return source.openArchive();
    },
    port: channel.port1,
    launch: () => {
      return launchDownload(url);
    },
  });
}

export async function streamArchiveOverPort({
  signal,
  openArchive,
  port,
  launch,
}: ArchiveSource & {readonly port: MessagePort; readonly launch: () => void}): Promise<void> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let closed = false;
  let phase: 'setup' | 'claim' | 'pull' | 'reading' | 'eof' = 'setup';
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const armTimeout = (duration = handoffTimeoutMs): void => {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          return reject(new Error('Cells download worker did not respond'));
        }, duration);
      };
      const sendChunk = async (): Promise<void> => {
        if (reader === undefined) {
          const archive = await openArchive();
          if (closed || signal.aborted) {
            await archive.cancel(signal.reason);
            return;
          }
          reader = archive.getReader();
        }
        const chunk = await reader.read();
        if (closed || signal.aborted) {
          return;
        }
        if (chunk.done) {
          reader.releaseLock();
          reader = undefined;
          phase = 'eof';
          armTimeout();
          port.postMessage({type: 'eof'});
          return;
        }

        // The byte view may share its backing buffer with an upstream stream.
        const bytes = new Uint8Array(chunk.value);
        phase = 'pull';
        armTimeout(transferIdleTimeoutMs);
        port.postMessage({type: 'chunk', bytes}, [bytes.buffer]);
      };

      onAbort = () => {
        return reject(signal.reason);
      };
      signal.addEventListener('abort', onAbort, {once: true});
      armTimeout();
      port.onmessage = ({data}: MessageEvent<unknown>) => {
        if (data === 'ready' && phase === 'setup') {
          phase = 'claim';
          armTimeout();
          try {
            launch();
          } catch (error) {
            reject(error);
          }
        } else if (data === 'pull' && (phase === 'claim' || phase === 'pull')) {
          phase = 'reading';
          armTimeout(transferIdleTimeoutMs);
          sendChunk().catch(reject);
        } else if (data === 'end' && phase === 'eof') {
          resolve();
        } else {
          reject(new Error('The browser stopped consuming the Cells archive'));
        }
      };
      port.onmessageerror = () => {
        return reject(new Error('Could not read the Cells download message'));
      };
    });
  } catch (error) {
    port.postMessage('cancel');
    throw error;
  } finally {
    closed = true;
    clearTimeout(timeout);
    if (onAbort !== undefined) {
      signal.removeEventListener('abort', onAbort);
    }
    port.close();
    if (reader !== undefined) {
      await reader.cancel(signal.reason).catch(() => {
        return undefined;
      });
      reader.releaseLock();
    }
  }
}
