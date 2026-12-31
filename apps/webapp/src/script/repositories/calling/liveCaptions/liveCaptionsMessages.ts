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

import {z} from 'zod';

const RecognizedWordsSchema = z.array(z.object({text: z.string()}));

export const RecognitionEventsSchema = z.array(
  z.discriminatedUnion('type', [
    z.object({type: z.literal('commit'), words: RecognizedWordsSchema}),
    z.object({type: z.literal('partial'), open: RecognizedWordsSchema, tail: RecognizedWordsSchema}),
    z.object({type: z.literal('replace')}),
    z.object({type: z.literal('eou')}),
  ]),
);

export type RecognitionEvent = z.infer<typeof RecognitionEventsSchema>[number];

export type LiveCaptionsWorkerRequest =
  | {
      readonly type: 'load';
      readonly wasmUrl: string;
      readonly relaxedSimdWasmUrl: string;
      readonly voiceDetectorUrl: string;
      readonly modelUrl: string;
      readonly languageCode: string;
    }
  | {readonly type: 'audio'; readonly sessionId: string; readonly samples: Float32Array<ArrayBuffer>}
  | {readonly type: 'finish'; readonly sessionId: string};

export type LiveCaptionsWorkerResponse =
  | {readonly type: 'ready'}
  | {
      readonly type: 'recognized';
      readonly sessionId: string;
      readonly isSessionFinished: boolean;
      readonly events: readonly RecognitionEvent[];
    }
  | {readonly type: 'failed'; readonly message: string};
