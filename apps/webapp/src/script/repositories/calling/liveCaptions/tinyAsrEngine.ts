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

import {type RecognitionEvent, RecognitionEventsSchema} from './liveCaptionsMessages';

type Pointer = number;

type TinyAsrExports = {
  readonly memory: WebAssembly.Memory;
  readonly tinyasr_alloc: (size: number) => Pointer;
  readonly tinyasr_dealloc: (pointer: Pointer, size: number) => void;
  readonly tinyasr_clock: () => Pointer;
  readonly tinyasr_load: (
    model: Pointer,
    modelSize: number,
    voiceDetector: Pointer,
    voiceDetectorSize: number,
    error: Pointer,
    errorSize: number,
  ) => Pointer;
  readonly tinyasr_session_new: (
    models: Pointer,
    language: Pointer,
    clock: Pointer,
    beamWidth: number,
    lowCpu: number,
    error: Pointer,
    errorSize: number,
  ) => Pointer;
  readonly tinyasr_session_push: (session: Pointer, samples: Pointer, sampleCount: number) => Pointer;
  readonly tinyasr_session_finish: (session: Pointer) => Pointer;
  readonly tinyasr_session_free: (session: Pointer) => void;
};

type TinyAsrBinaries = {
  readonly wasm: BufferSource;
  readonly voiceDetector: Uint8Array;
  readonly model: Uint8Array;
};

export type TinyAsrEngine = {
  readonly recognize: (sessionId: string, samples: Float32Array) => readonly RecognitionEvent[];
  readonly finish: (sessionId: string) => readonly RecognitionEvent[];
};

const greedyBeamWidth = 1;
const lowCpuMode = 1;
const errorBufferSize = 512;
const millisecondsPerSecond = 1000;

export const createTinyAsrEngine = async (binaries: TinyAsrBinaries, languageCode: string): Promise<TinyAsrEngine> => {
  const {instance} = await WebAssembly.instantiate(binaries.wasm, {
    env: {
      now: () => {
        return performance.now() / millisecondsPerSecond;
      },
    },
  });
  const engine = instance.exports as unknown as TinyAsrExports;
  const sessions = new Map<string, Pointer>();

  const readString = (pointer: Pointer): string => {
    const memory = new Uint8Array(engine.memory.buffer);
    return new TextDecoder().decode(memory.subarray(pointer, memory.indexOf(0, pointer)));
  };

  const withBytes = <Result>(bytes: Uint8Array, consume: (pointer: Pointer) => Result): Result => {
    const pointer = engine.tinyasr_alloc(bytes.byteLength);
    if (pointer === 0) {
      throw new Error('Speech recognition engine is out of memory');
    }
    new Uint8Array(engine.memory.buffer).set(bytes, pointer);
    try {
      return consume(pointer);
    } finally {
      engine.tinyasr_dealloc(pointer, bytes.byteLength);
    }
  };

  const createOrThrow = (create: (error: Pointer) => Pointer): Pointer => {
    return withBytes(new Uint8Array(errorBufferSize), error => {
      const created = create(error);
      if (created === 0) {
        throw new Error(`Speech recognition engine: ${readString(error)}`);
      }
      return created;
    });
  };

  const parseEvents = (pointer: Pointer): readonly RecognitionEvent[] => {
    try {
      return RecognitionEventsSchema.parse(JSON.parse(readString(pointer)));
    } catch {
      // The original error may quote recognized speech, which must not reach the logs.
      throw new Error('Speech recognition engine returned invalid events');
    }
  };

  const models = withBytes(binaries.model, model => {
    return withBytes(binaries.voiceDetector, voiceDetector => {
      return createOrThrow(error => {
        return engine.tinyasr_load(
          model,
          binaries.model.byteLength,
          voiceDetector,
          binaries.voiceDetector.byteLength,
          error,
          errorBufferSize,
        );
      });
    });
  });

  const createSession = (): Pointer => {
    return withBytes(new TextEncoder().encode(`${languageCode}\0`), language => {
      return createOrThrow(error => {
        return engine.tinyasr_session_new(
          models,
          language,
          engine.tinyasr_clock(),
          greedyBeamWidth,
          lowCpuMode,
          error,
          errorBufferSize,
        );
      });
    });
  };

  return {
    recognize: (sessionId, samples) => {
      const session = sessions.get(sessionId) ?? createSession();
      sessions.set(sessionId, session);
      const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
      return withBytes(bytes, pointer => {
        return parseEvents(engine.tinyasr_session_push(session, pointer, samples.length));
      });
    },
    finish: sessionId => {
      const session = sessions.get(sessionId);
      if (session === undefined) {
        return [];
      }
      sessions.delete(sessionId);
      try {
        return parseEvents(engine.tinyasr_session_finish(session));
      } finally {
        engine.tinyasr_session_free(session);
      }
    },
  };
};
