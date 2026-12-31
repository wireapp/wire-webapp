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

import type {RecognitionEvent} from './liveCaptionsMessages';

export type LiveCaption = {
  readonly sessionId: string;
  readonly speakerName: string | undefined;
  readonly committedText: string;
  readonly pendingText: string;
  readonly updatedAt: number;
};

type RecognizedSpeech = {
  readonly sessionId: string;
  readonly speakerName: string | undefined;
  readonly events: readonly RecognitionEvent[];
  readonly now: number;
};

export const maximumVisibleCaptions = 2;
const captionLifetimeInMilliseconds = 8000;
const maximumCommittedLength = 400;

const joinWords = (words: readonly {readonly text: string}[]): string => {
  return words
    .map(({text}) => {
      return text;
    })
    .join(' ')
    .trim();
};

const joinTexts = (...texts: readonly string[]): string => {
  return texts.filter(Boolean).join(' ');
};

export const getCaptionText = ({committedText, pendingText}: LiveCaption): string => {
  return joinTexts(committedText, pendingText);
};

const applyEvent = (caption: LiveCaption, event: RecognitionEvent): LiveCaption => {
  switch (event.type) {
    case 'commit':
      return {
        ...caption,
        committedText: joinTexts(caption.committedText, joinWords(event.words)).slice(-maximumCommittedLength),
        pendingText: '',
      };
    case 'partial':
      return {...caption, pendingText: joinWords([...event.open, ...event.tail])};
    case 'replace':
    case 'eou':
      return caption;
  }
};

const keepMostRecent = (captions: readonly LiveCaption[]): readonly LiveCaption[] => {
  const visible = captions
    .toSorted((first, second) => {
      return second.updatedAt - first.updatedAt;
    })
    .slice(0, maximumVisibleCaptions);
  return captions.filter(caption => {
    return visible.includes(caption);
  });
};

export const addRecognizedSpeech = (
  captions: readonly LiveCaption[],
  {sessionId, speakerName, events, now}: RecognizedSpeech,
): readonly LiveCaption[] => {
  const existing = captions.find(caption => {
    return caption.sessionId === sessionId;
  });
  const previous = existing ?? {sessionId, speakerName, committedText: '', pendingText: '', updatedAt: now};
  const next = events.reduce(applyEvent, previous);
  if (next.committedText === previous.committedText && next.pendingText === previous.pendingText) {
    return captions;
  }

  const hasNewText = getCaptionText(next) !== getCaptionText(previous);
  const updated = {...next, speakerName, updatedAt: hasNewText ? now : previous.updatedAt};
  if (existing === undefined) {
    return keepMostRecent([...captions, updated]);
  }
  return captions.map(caption => {
    return caption === existing ? updated : caption;
  });
};

export const removeExpiredCaptions = (captions: readonly LiveCaption[], now: number): readonly LiveCaption[] => {
  const remaining = captions.filter(caption => {
    return now - caption.updatedAt < captionLifetimeInMilliseconds;
  });
  return remaining.length === captions.length ? captions : remaining;
};
