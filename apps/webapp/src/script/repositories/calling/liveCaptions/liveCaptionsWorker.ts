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

import type {LiveCaptionsWorkerRequest, LiveCaptionsWorkerResponse} from './liveCaptionsMessages';
import {createTinyAsrEngine, type TinyAsrEngine} from './tinyAsrEngine';

import {toError} from '../../../util/toError';

let engine: TinyAsrEngine | undefined;

const respond = (response: LiveCaptionsWorkerResponse): void => {
  self.postMessage(response);
};

const fetchFile = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download of ${url} failed with status ${response.status}`);
  }
  return response;
};

const fetchCompressedFile = async (url: string): Promise<Uint8Array> => {
  const {body} = await fetchFile(url);
  if (body === null) {
    throw new Error(`Download of ${url} is empty`);
  }
  const decompressed = new Response(body.pipeThrough(new DecompressionStream('gzip')));
  return new Uint8Array(await decompressed.arrayBuffer());
};

const fetchFastestWasm = async (relaxedSimdWasmUrl: string, wasmUrl: string): Promise<ArrayBuffer> => {
  const relaxedSimdWasm = await (await fetchFile(relaxedSimdWasmUrl)).arrayBuffer();
  if (WebAssembly.validate(relaxedSimdWasm)) {
    return relaxedSimdWasm;
  }
  return (await fetchFile(wasmUrl)).arrayBuffer();
};

const handleRequest = async (request: LiveCaptionsWorkerRequest): Promise<void> => {
  switch (request.type) {
    case 'load': {
      const [wasm, voiceDetector, model] = await Promise.all([
        fetchFastestWasm(request.relaxedSimdWasmUrl, request.wasmUrl),
        fetchCompressedFile(request.voiceDetectorUrl),
        fetchCompressedFile(request.modelUrl),
      ]);
      engine = await createTinyAsrEngine({wasm, voiceDetector, model}, request.languageCode);
      respond({type: 'ready'});
      break;
    }
    case 'audio': {
      const events = engine?.recognize(request.sessionId, request.samples) ?? [];
      respond({type: 'recognized', sessionId: request.sessionId, isSessionFinished: false, events});
      break;
    }
    case 'finish': {
      const events = engine?.finish(request.sessionId) ?? [];
      respond({type: 'recognized', sessionId: request.sessionId, isSessionFinished: true, events});
      break;
    }
  }
};

self.addEventListener('message', async ({data}: MessageEvent<LiveCaptionsWorkerRequest>) => {
  try {
    await handleRequest(data);
  } catch (error: unknown) {
    respond({type: 'failed', message: toError(error).message});
  }
});
