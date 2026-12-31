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
const TARGET_SAMPLE_RATE = 16000;
const SAMPLES_PER_MESSAGE = 1600;
const SILENCE_PEAK = 0.002;
// The engine needs trailing silence to complete a sentence.
const TRAILING_SILENT_MESSAGES = 30;

class AudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / TARGET_SAMPLE_RATE;
    this.position = 0;
    this.previousInput = 0;
    this.previousSmoothed = 0;
    this.output = new Float32Array(SAMPLES_PER_MESSAGE);
    this.outputLength = 0;
    this.silentMessages = TRAILING_SILENT_MESSAGES;
    this.heldBackMessage = undefined;
    this.isStopped = false;
    this.port.onmessage = () => {
      this.isStopped = true;
    };
  }

  smooth(input) {
    if (this.step < 2) {
      return input;
    }
    return input.map((sample, index) => {
      const before = index > 0 ? input[index - 1] : this.previousInput;
      const after = index + 1 < input.length ? input[index + 1] : sample;
      return (before + sample + after) / 3;
    });
  }

  append(sample) {
    this.output[this.outputLength++] = sample;
    if (this.outputLength === SAMPLES_PER_MESSAGE) {
      this.send(this.output);
      this.output = new Float32Array(SAMPLES_PER_MESSAGE);
      this.outputLength = 0;
    }
  }

  send(samples) {
    const isSilent = samples.every(sample => Math.abs(sample) < SILENCE_PEAK);
    this.silentMessages = isSilent ? this.silentMessages + 1 : 0;
    if (this.silentMessages > TRAILING_SILENT_MESSAGES) {
      this.heldBackMessage = samples;
      return;
    }
    if (this.heldBackMessage !== undefined) {
      this.port.postMessage(this.heldBackMessage, [this.heldBackMessage.buffer]);
      this.heldBackMessage = undefined;
    }
    this.port.postMessage(samples, [samples.buffer]);
  }

  process([[input]]) {
    if (this.isStopped) {
      return false;
    }
    if (input === undefined) {
      return true;
    }
    const smoothed = this.smooth(input);
    const lastIndex = input.length - 1;
    while (this.position < lastIndex) {
      const index = Math.floor(this.position);
      const from = index < 0 ? this.previousSmoothed : smoothed[index];
      this.append(from + (smoothed[index + 1] - from) * (this.position - index));
      this.position += this.step;
    }
    this.position -= input.length;
    this.previousInput = input[lastIndex];
    this.previousSmoothed = smoothed[lastIndex];
    return true;
  }
}

registerProcessor('audio-capture-processor', AudioCaptureProcessor);
