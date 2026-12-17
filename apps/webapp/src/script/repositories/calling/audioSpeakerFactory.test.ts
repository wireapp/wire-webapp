/** @vitest-environment jsdom */

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {AudioSpeakerFactory} from './audioSpeakerFactory';

type AudioSpeakerFactoryTestState = {
  baseElement: HTMLElement | null;
};

describe('AudioSpeakerFactory', () => {
  let mockBaseElement: HTMLElement;
  let mockStream: MediaStream;
  let playMock: Mock<() => Promise<void>>;
  let originalAudioDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    (AudioSpeakerFactory as unknown as AudioSpeakerFactoryTestState).baseElement = null;

    mockBaseElement = document.createElement('div');
    mockBaseElement.id = 'calling-audio-speaker-elements';
    document.body.appendChild(mockBaseElement);

    mockStream = {} as MediaStream;
    playMock = vi.fn(() => {
      return Promise.resolve();
    });
    originalAudioDescriptor = Object.getOwnPropertyDescriptor(window, 'Audio');
    Object.defineProperty(window, 'Audio', {
      configurable: true,
      value: vi.fn<typeof Audio>(function constructAudioSpeaker(): HTMLAudioElement {
        const audioElement = document.createElement('audio');
        Object.defineProperty(audioElement, 'play', {value: playMock, writable: true});

        return audioElement;
      } as unknown as typeof Audio),
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalAudioDescriptor === undefined) {
      Reflect.deleteProperty(window, 'Audio');
    } else {
      Object.defineProperty(window, 'Audio', originalAudioDescriptor);
    }
    (AudioSpeakerFactory as unknown as AudioSpeakerFactoryTestState).baseElement = null;
    document.body.innerHTML = '';
  });

  it('creates new audio element and appends it to base element', () => {
    const audioElement = AudioSpeakerFactory.createNewCallingAudioSpeaker(mockStream);

    expect(audioElement).toBeDefined();
    expect(audioElement.srcObject).toBe(mockStream);
    expect(playMock).toHaveBeenCalled();
    expect(mockBaseElement.children.length).toBe(1);
  });

  it('throws error if base element does not exist', () => {
    document.body.innerHTML = '';
    (AudioSpeakerFactory as unknown as AudioSpeakerFactoryTestState).baseElement = null;

    expect(() => {
      return AudioSpeakerFactory.createNewCallingAudioSpeaker(mockStream);
    }).toThrow('Audio element could not be crated!');
  });
});
