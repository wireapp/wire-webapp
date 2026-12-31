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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import type {Observable, Subscription} from 'knockout';
import {createStore, type StoreApi} from 'zustand/vanilla';

import {findLiveCaptionsLanguage, type LiveCaptionsLanguage, liveCaptionsLanguages} from './liveCaptionsLanguage';
import type {LiveCaptionsWorkerRequest, LiveCaptionsWorkerResponse} from './liveCaptionsMessages';
import {addRecognizedSpeech, type LiveCaption, removeExpiredCaptions} from './liveCaptionsTranscript';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {getStorage} from '../../../util/localStorage';
import {getLogger} from '../../../util/logger';
import type {RemoteAudio, RemoteAudioSource} from '../remoteAudio';

export type CaptionedCall = {
  readonly remoteAudios: Observable<readonly RemoteAudio[]>;
  readonly getParticipant: (
    userId: QualifiedId,
    clientId: string,
  ) => {readonly user: {readonly name: () => string}} | undefined;
};

export type LiveCaptionsStatus = 'off' | 'loading' | 'active' | 'failed';

export type LiveCaptionsState = {
  readonly status: LiveCaptionsStatus;
  readonly language: LiveCaptionsLanguage;
  readonly captions: readonly LiveCaption[];
};

export type LiveCaptionsController = {
  readonly store: StoreApi<LiveCaptionsState>;
  readonly toggle: (call: CaptionedCall) => void;
  readonly selectLanguage: (call: CaptionedCall, language: LiveCaptionsLanguage) => void;
  readonly stopForCall: (call: CaptionedCall) => void;
  readonly attachView: () => () => void;
};

type LiveCaptionsDependencies = {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly createWorker?: () => Worker;
  readonly createAudioContext?: () => AudioContext;
};

type AudioTap = {
  readonly remoteAudio: RemoteAudio;
  readonly sessionId: string;
  readonly disconnect: () => void;
};

type LiveCaptionsRun = {
  readonly call: CaptionedCall;
  readonly worker: Worker;
  readonly audioContext: AudioContext;
  readonly taps: Map<string, AudioTap>;
  readonly sources: Map<string, RemoteAudioSource | undefined>;
  audioSubscription?: Subscription;
  expiryTimer?: number;
  pendingResponses: number;
};

const assetsPath = '/assets/liveCaptions';
const languageStorageKey = 'LIVE_CAPTIONS_LANGUAGE';
const expiryIntervalInMilliseconds = 1000;
const maximumPendingResponses = 50;

const languageCodeLength = 2;

const readStoredLanguageCode = (): string | null | undefined => {
  try {
    return getStorage()?.getItem(languageStorageKey);
  } catch {
    return undefined;
  }
};

const saveLanguageCode = (code: string): void => {
  try {
    getStorage()?.setItem(languageStorageKey, code);
  } catch {
    // Persistence is optional.
  }
};

const getPreferredLanguage = (): LiveCaptionsLanguage => {
  return (
    findLiveCaptionsLanguage(readStoredLanguageCode()) ??
    findLiveCaptionsLanguage(window.navigator.language.slice(0, languageCodeLength)) ??
    liveCaptionsLanguages[0]
  );
};

export const createLiveCaptionsController = ({
  fireAndForgetInvoker,
  createWorker = () => {
    return new Worker(new URL('./liveCaptionsWorker', import.meta.url));
  },
  createAudioContext = () => {
    return new AudioContext();
  },
}: LiveCaptionsDependencies): LiveCaptionsController => {
  const logger = getLogger('LiveCaptionsController');
  const store = createStore<LiveCaptionsState>(() => {
    return {status: 'off', language: getPreferredLanguage(), captions: []};
  });
  let currentRun: LiveCaptionsRun | undefined;
  let captionedCall: CaptionedCall | undefined;
  let sessionCount = 0;
  let viewCount = 0;

  const updateCaptions = (update: (captions: readonly LiveCaption[]) => readonly LiveCaption[]): void => {
    store.setState(state => {
      const captions = update(state.captions);
      return captions === state.captions ? state : {captions};
    });
  };

  const releaseRun = (): void => {
    const run = currentRun;
    if (run === undefined) {
      return;
    }
    currentRun = undefined;
    run.audioSubscription?.dispose();
    window.clearInterval(run.expiryTimer);
    run.taps.forEach(tap => {
      tap.disconnect();
    });
    run.worker.terminate();
    fireAndForgetInvoker.fireAndForget(async () => {
      await run.audioContext.close();
    });
  };

  const fail = (error: unknown): void => {
    logger.error('Live captions failed', {error});
    releaseRun();
    store.setState({status: 'failed', captions: []});
  };

  const post = (run: LiveCaptionsRun, request: LiveCaptionsWorkerRequest, transfer: Transferable[] = []): void => {
    run.worker.postMessage(request, transfer);
  };

  const getSpeakerName = (run: LiveCaptionsRun, sessionId: string): string | undefined => {
    const source = run.sources.get(sessionId);
    if (source === undefined) {
      return undefined;
    }
    return run.call.getParticipant(source.userId, source.clientId)?.user.name();
  };

  const createTap = (run: LiveCaptionsRun, remoteAudio: RemoteAudio): AudioTap => {
    sessionCount += 1;
    const sessionId = String(sessionCount);
    run.sources.set(sessionId, remoteAudio.source);

    const input = run.audioContext.createMediaStreamSource(remoteAudio.stream);
    const capture = new AudioWorkletNode(run.audioContext, 'audio-capture-processor', {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    capture.port.onmessage = ({data}: MessageEvent<Float32Array<ArrayBuffer>>) => {
      if (run.pendingResponses >= maximumPendingResponses) {
        return;
      }
      run.pendingResponses += 1;
      post(run, {type: 'audio', sessionId, samples: data}, [data.buffer]);
    };
    input.connect(capture);

    return {
      remoteAudio,
      sessionId,
      disconnect: () => {
        capture.port.onmessage = null;
        capture.port.postMessage('stop');
        input.disconnect();
      },
    };
  };

  const updateTaps = (run: LiveCaptionsRun): void => {
    const remoteAudios = viewCount > 0 ? run.call.remoteAudios() : [];
    run.taps.forEach((tap, audioId) => {
      if (!remoteAudios.includes(tap.remoteAudio)) {
        tap.disconnect();
        run.taps.delete(audioId);
        run.pendingResponses += 1;
        post(run, {type: 'finish', sessionId: tap.sessionId});
      }
    });

    remoteAudios.forEach(remoteAudio => {
      if (!run.taps.has(remoteAudio.id)) {
        run.taps.set(remoteAudio.id, createTap(run, remoteAudio));
      }
    });
  };

  const updateTapsOrFail = (run: LiveCaptionsRun): void => {
    try {
      updateTaps(run);
    } catch (error: unknown) {
      fail(error);
    }
  };

  const activate = (run: LiveCaptionsRun): void => {
    run.audioSubscription = run.call.remoteAudios.subscribe(() => {
      updateTapsOrFail(run);
    });
    run.expiryTimer = window.setInterval(() => {
      updateCaptions(captions => {
        return removeExpiredCaptions(captions, Date.now());
      });
    }, expiryIntervalInMilliseconds);
    store.setState({status: 'active'});
    updateTapsOrFail(run);
  };

  const handleWorkerResponse = (run: LiveCaptionsRun, response: LiveCaptionsWorkerResponse): void => {
    switch (response.type) {
      case 'ready':
        activate(run);
        break;
      case 'recognized':
        run.pendingResponses -= 1;
        updateCaptions(captions => {
          return addRecognizedSpeech(captions, {
            sessionId: response.sessionId,
            speakerName: getSpeakerName(run, response.sessionId),
            events: response.events,
            now: Date.now(),
          });
        });
        if (response.isSessionFinished) {
          run.sources.delete(response.sessionId);
        }
        break;
      case 'failed':
        fail(response.message);
        break;
    }
  };

  const createRun = (call: CaptionedCall): LiveCaptionsRun => {
    const audioContext = createAudioContext();
    const run: LiveCaptionsRun = {
      call,
      audioContext,
      worker: createWorker(),
      taps: new Map(),
      sources: new Map(),
      pendingResponses: 0,
    };
    run.worker.addEventListener('message', ({data}: MessageEvent<LiveCaptionsWorkerResponse>) => {
      if (currentRun === run) {
        handleWorkerResponse(run, data);
      }
    });
    run.worker.addEventListener('error', event => {
      if (currentRun === run) {
        fail(event.message);
      }
    });
    return run;
  };

  const loadRun = async (run: LiveCaptionsRun): Promise<void> => {
    await Promise.all([
      run.audioContext.audioWorklet.addModule(`${assetsPath}/audioCaptureProcessor.js`),
      run.audioContext.resume(),
    ]);
    if (currentRun !== run) {
      return;
    }
    const {language} = store.getState();
    post(run, {
      type: 'load',
      wasmUrl: `${assetsPath}/engine/tinyasr.wasm`,
      relaxedSimdWasmUrl: `${assetsPath}/engine/tinyasr-relaxed.wasm`,
      voiceDetectorUrl: `${assetsPath}/engine/silero_vad.onnx.gz`,
      modelUrl: `${assetsPath}/engine/${language.modelFileName}`,
      languageCode: language.code,
    });
  };

  const start = (call: CaptionedCall): void => {
    releaseRun();
    captionedCall = call;
    store.setState({status: 'loading', captions: []});
    fireAndForgetInvoker.fireAndForget(async () => {
      let run: LiveCaptionsRun | undefined;
      try {
        run = createRun(call);
        currentRun = run;
        await loadRun(run);
      } catch (error: unknown) {
        if (currentRun === run) {
          fail(error);
        }
      }
    });
  };

  const stop = (): void => {
    releaseRun();
    captionedCall = undefined;
    store.setState({status: 'off', captions: []});
  };

  const stopForCall = (call: CaptionedCall): void => {
    if (captionedCall === call) {
      stop();
    }
  };

  const toggle = (call: CaptionedCall): void => {
    if (store.getState().status === 'off') {
      start(call);
      return;
    }
    stop();
  };

  const selectLanguage = (call: CaptionedCall, language: LiveCaptionsLanguage): void => {
    const {status, language: previousLanguage} = store.getState();
    saveLanguageCode(language.code);
    store.setState({language});
    if (status === 'failed' || (status !== 'off' && language.code !== previousLanguage.code)) {
      start(call);
    }
  };

  const changeViewCount = (change: number): void => {
    viewCount += change;
    if (currentRun !== undefined && store.getState().status === 'active') {
      updateTapsOrFail(currentRun);
    }
  };

  const attachView = (): (() => void) => {
    changeViewCount(1);
    return () => {
      changeViewCount(-1);
    };
  };

  return {store, toggle, selectLanguage, stopForCall, attachView};
};
