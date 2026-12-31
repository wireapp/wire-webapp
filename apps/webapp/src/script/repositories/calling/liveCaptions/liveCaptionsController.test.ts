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
import '../../../util/test/mock/wireEnvMock';

import ko from 'knockout';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {type CaptionedCall, createLiveCaptionsController, type LiveCaptionsController} from './liveCaptionsController';
import {liveCaptionsLanguages} from './liveCaptionsLanguage';
import type {LiveCaptionsWorkerResponse} from './liveCaptionsMessages';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import type {RemoteAudio} from '../remoteAudio';

type FakeWorker = {
  readonly worker: Worker;
  readonly postMessage: Mock;
  readonly terminate: Mock;
  readonly respond: (response: LiveCaptionsWorkerResponse) => void;
};

const createFakeWorker = (): FakeWorker => {
  const postMessage = vi.fn();
  const terminate = vi.fn();
  const worker = Object.assign(new EventTarget(), {postMessage, terminate}) as unknown as Worker;
  return {
    worker,
    postMessage,
    terminate,
    respond: response => {
      worker.dispatchEvent(new MessageEvent('message', {data: response}));
    },
  };
};

type TestSetup = {
  readonly audioContext: {readonly close: Mock};
  readonly call: CaptionedCall;
  readonly controller: LiveCaptionsController;
  readonly detachView: () => void;
  readonly remoteAudios: ko.Observable<readonly RemoteAudio[]>;
  readonly startAndLoad: () => Promise<FakeWorker>;
  readonly workers: readonly FakeWorker[];
};

const createdCaptures: {port: {onmessage: ((event: {data: Float32Array}) => void) | null; postMessage: Mock}}[] = [];

const aliceAudio: RemoteAudio = {
  id: 'track',
  stream: {} as MediaStream,
  source: {userId: {domain: '', id: 'alice'}, clientId: 'client'},
};

const setup = (): TestSetup => {
  const workers: FakeWorker[] = [];
  const audioContext = {
    audioWorklet: {addModule: vi.fn().mockResolvedValue(undefined)},
    close: vi.fn().mockResolvedValue(undefined),
    createMediaStreamSource: vi.fn(() => {
      return {connect: vi.fn(), disconnect: vi.fn()};
    }),
    resume: vi.fn().mockResolvedValue(undefined),
  };
  const remoteAudios = ko.observable<readonly RemoteAudio[]>([aliceAudio]);
  const call: CaptionedCall = {
    remoteAudios,
    getParticipant: ({id}) => {
      return {
        user: {
          name: () => {
            return id;
          },
        },
      };
    },
  };
  const controller = createLiveCaptionsController({
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker.worker;
    },
    createAudioContext: () => {
      return audioContext as unknown as AudioContext;
    },
  });
  const detachView = controller.attachView();
  const startAndLoad = async (): Promise<FakeWorker> => {
    controller.toggle(call);
    await vi.waitFor(() => {
      expect(workers.at(-1)?.postMessage).toHaveBeenCalled();
    });
    const worker = workers[workers.length - 1];
    worker.respond({type: 'ready'});
    return worker;
  };
  return {audioContext, call, controller, detachView, remoteAudios, startAndLoad, workers};
};

const getMessages = (worker: FakeWorker, type: string): {sessionId: string; languageCode?: string}[] => {
  return worker.postMessage.mock.calls
    .map(([message]) => {
      return message;
    })
    .filter(message => {
      return message.type === type;
    });
};

describe('liveCaptionsController', () => {
  beforeEach(() => {
    createdCaptures.length = 0;
    vi.stubGlobal(
      'AudioWorkletNode',
      vi.fn(function createCapture() {
        const capture = {port: {onmessage: null, postMessage: vi.fn()}};
        createdCaptures.push(capture);
        return capture;
      }),
    );
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('labels recognized speech with the speaker of the audio track', async () => {
    const {controller, startAndLoad} = setup();
    const worker = await startAndLoad();
    expect(controller.store.getState().status).toBe('active');

    createdCaptures[0].port.onmessage?.({data: new Float32Array(1)});
    const [{sessionId}] = getMessages(worker, 'audio');
    worker.respond({
      type: 'recognized',
      sessionId,
      isSessionFinished: false,
      events: [{type: 'commit', words: [{text: 'Hello'}]}],
    });

    expect(controller.store.getState().captions).toMatchObject([{speakerName: 'alice', committedText: 'Hello'}]);
  });

  it('starts a new session when a track is reassigned to another speaker', async () => {
    const {remoteAudios, startAndLoad} = setup();
    const worker = await startAndLoad();

    remoteAudios([{...aliceAudio, source: {userId: {domain: '', id: 'bob'}, clientId: 'client'}}]);

    expect(getMessages(worker, 'finish')).toHaveLength(1);
    expect(createdCaptures[0].port.postMessage).toHaveBeenCalledWith('stop');
    expect(createdCaptures).toHaveLength(2);
  });

  it('stops listening while no view shows the captions', async () => {
    const {controller, detachView, startAndLoad} = setup();
    const worker = await startAndLoad();

    detachView();
    expect(getMessages(worker, 'finish')).toHaveLength(1);
    controller.attachView();
    expect(createdCaptures).toHaveLength(2);
  });

  it('fails without breaking the call when a remote stream cannot be captured', async () => {
    const {controller, remoteAudios, startAndLoad} = setup();
    await startAndLoad();
    vi.stubGlobal(
      'AudioWorkletNode',
      vi.fn(function failToCapture() {
        throw new Error('no audio track');
      }),
    );

    expect(() => {
      remoteAudios([aliceAudio, {...aliceAudio, id: 'other'}]);
    }).not.toThrow();
    expect(controller.store.getState().status).toBe('failed');
  });

  it('does not start captions when only the language changes', () => {
    const {call, controller, workers} = setup();
    controller.selectLanguage(call, liveCaptionsLanguages[2]);
    expect(controller.store.getState()).toMatchObject({status: 'off', language: {code: 'de'}});
    expect(workers).toHaveLength(0);
  });

  it('clears a failure when its call ends', async () => {
    const {call, controller, startAndLoad} = setup();
    (await startAndLoad()).respond({type: 'failed', message: 'no model'});
    controller.stopForCall(call);
    expect(controller.store.getState().status).toBe('off');
  });

  it('drops audio while the recognition is too far behind', async () => {
    const {startAndLoad} = setup();
    const worker = await startAndLoad();

    for (let index = 0; index < 60; index++) {
      createdCaptures[0].port.onmessage?.({data: new Float32Array(1)});
    }

    expect(getMessages(worker, 'audio')).toHaveLength(50);
  });

  it('restarts with the selected language and remembers it', async () => {
    const {call, controller, startAndLoad, workers} = setup();
    const firstWorker = await startAndLoad();
    const [, french] = liveCaptionsLanguages;

    controller.selectLanguage(call, french);

    expect(firstWorker.terminate).toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(getMessages(workers[1], 'load')).toMatchObject([{languageCode: 'fr'}]);
    });
    expect(setup().controller.store.getState().language).toBe(french);
  });

  it('releases everything when the call ends', async () => {
    const {audioContext, call, controller, remoteAudios, startAndLoad} = setup();
    const worker = await startAndLoad();

    controller.stopForCall({...call});
    expect(controller.store.getState().status).toBe('active');
    controller.stopForCall(call);

    expect(controller.store.getState()).toMatchObject({status: 'off', captions: []});
    expect(worker.terminate).toHaveBeenCalled();
    expect(audioContext.close).toHaveBeenCalled();
    expect(remoteAudios.getSubscriptionsCount()).toBe(0);
  });

  it('reports a failure and can be switched off again', async () => {
    const {call, controller, startAndLoad} = setup();
    const worker = await startAndLoad();

    worker.respond({type: 'failed', message: 'no model'});
    expect(controller.store.getState().status).toBe('failed');
    expect(worker.terminate).toHaveBeenCalled();

    controller.toggle(call);
    expect(controller.store.getState().status).toBe('off');
  });
});
