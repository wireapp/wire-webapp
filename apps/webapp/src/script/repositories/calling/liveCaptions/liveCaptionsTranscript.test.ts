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
import {describe, expect, it} from 'vitest';

import type {RecognitionEvent} from './liveCaptionsMessages';
import {addRecognizedSpeech, getCaptionText, type LiveCaption, removeExpiredCaptions} from './liveCaptionsTranscript';

const toWords = (text: string): {text: string}[] => {
  return text.split(' ').map(word => {
    return {text: word};
  });
};
const commit = (text: string): RecognitionEvent => {
  return {type: 'commit', words: toWords(text)};
};
const partial = (open: string, tail: string): RecognitionEvent => {
  return {type: 'partial', open: toWords(open), tail: toWords(tail)};
};
const speak = (
  captions: readonly LiveCaption[],
  sessionId: string,
  now: number,
  ...events: RecognitionEvent[]
): readonly LiveCaption[] => {
  return addRecognizedSpeech(captions, {sessionId, speakerName: `Speaker ${sessionId}`, events, now});
};

describe('liveCaptionsTranscript', () => {
  it('replaces pending words until they are committed', () => {
    const first = speak([], 'a', 0, partial('Good', 'mourning'));
    expect(first.map(getCaptionText)).toEqual(['Good mourning']);

    const second = speak(first, 'a', 1, commit('Good morning.'), partial('How', 'are'));
    expect(second.map(getCaptionText)).toEqual(['Good morning. How are']);
    expect(second[0].speakerName).toBe('Speaker a');
  });

  it('keeps a sentence that is committed without changes when the next one starts', () => {
    let captions = speak([], 'a', 0, partial('First', 'sentence.'));
    captions = speak(captions, 'a', 1, commit('First sentence.'));
    captions = speak(captions, 'a', 2, partial('Second', 'one'));

    expect(captions.map(getCaptionText)).toEqual(['First sentence. Second one']);
  });

  it('ignores events without text', () => {
    const captions: readonly LiveCaption[] = [];
    expect(speak(captions, 'a', 0, {type: 'eou'}, {type: 'partial', open: [], tail: []})).toBe(captions);
  });

  it('drops the least recently updated speaker when a third one speaks', () => {
    let captions = speak([], 'a', 0, commit('One'));
    captions = speak(captions, 'b', 1, commit('Two'));
    captions = speak(captions, 'a', 2, commit('again'));
    captions = speak(captions, 'c', 3, commit('Three'));

    expect(captions.map(getCaptionText)).toEqual(['One again', 'Three']);
  });

  it('removes captions that have not changed for a while', () => {
    const captions = speak(speak([], 'a', 0, commit('Old')), 'b', 5000, commit('New'));

    expect(removeExpiredCaptions(captions, 7999)).toBe(captions);
    expect(removeExpiredCaptions(captions, 8000).map(getCaptionText)).toEqual(['New']);
  });
});
