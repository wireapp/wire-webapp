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
import {readFileSync} from 'node:fs';
import path from 'node:path';

import {describe, expect, it} from 'vitest';

type Processor = {
  readonly port: {onmessage?: () => void};
  readonly process: (inputs: Float32Array[][]) => boolean;
};

const processorPath = path.resolve(import.meta.dirname, '../../../../../assets/liveCaptions/audioCaptureProcessor.js');
const blockSize = 128;

const createProcessor = (sampleRate: number): {messages: Float32Array[]; processor: Processor} => {
  const messages: Float32Array[] = [];
  const port = {
    postMessage: (samples: Float32Array) => {
      messages.push(samples);
    },
  };
  const loadProcessor = new Function(
    'AudioWorkletProcessor',
    'sampleRate',
    'registerProcessor',
    readFileSync(processorPath, 'utf8'),
  );
  let processor: Processor | undefined;
  loadProcessor(
    function AudioWorkletProcessor(this: {port: typeof port}) {
      this.port = port;
    },
    sampleRate,
    (_name: string, ProcessorConstructor: new () => Processor) => {
      processor = new ProcessorConstructor();
    },
  );
  if (processor === undefined) {
    throw new Error('The processor was not registered');
  }
  return {messages, processor};
};

const play = (processor: Processor, sampleRate: number, seconds: number, amplitude: number): void => {
  const blockCount = Math.round((sampleRate * seconds) / blockSize);
  for (let block = 0; block < blockCount; block++) {
    const samples = Float32Array.from({length: blockSize}, (_, index) => {
      return amplitude * Math.sin((2 * Math.PI * 200 * (block * blockSize + index)) / sampleRate);
    });
    processor.process([[samples]]);
  }
};

describe('audioCaptureProcessor', () => {
  it.each([16000, 44100, 48000])('resamples %i Hz to a continuous 16 kHz signal', sampleRate => {
    const {messages, processor} = createProcessor(sampleRate);
    play(processor, sampleRate, 2, 0.5);

    const output = messages.flatMap(message => {
      return [...message];
    });
    expect(output.length).toBeGreaterThanOrEqual(30400);
    expect(output.length).toBeLessThanOrEqual(32000);
    const largestStep = Math.max(
      ...output.slice(1).map((sample, index) => {
        return Math.abs(sample - output[index]);
      }),
    );
    expect(largestStep).toBeLessThan(0.045);
  });

  it('stops sending after three seconds of silence and resumes with the audio before the speech', () => {
    const {messages, processor} = createProcessor(48000);
    play(processor, 48000, 5, 0);
    expect(messages).toHaveLength(0);

    play(processor, 48000, 1, 0.5);
    const spokenCount = messages.length;
    expect(spokenCount).toBeGreaterThanOrEqual(10);

    play(processor, 48000, 6, 0);
    expect(messages.length - spokenCount).toBeLessThanOrEqual(31);
  });

  it('ends once it is stopped', () => {
    const {processor} = createProcessor(48000);
    const input = [[new Float32Array(blockSize)]];
    expect(processor.process(input)).toBe(true);
    processor.port.onmessage?.();
    expect(processor.process(input)).toBe(false);
  });
});
