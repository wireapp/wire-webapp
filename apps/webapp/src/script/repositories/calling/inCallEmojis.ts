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

/** Upper bound of the distinct reactions of an in-call emoji message */
const maxInCallEmojiKinds = 5;
/** Upper bound of the count of one reaction */
const maxInCallEmojiCount = 5;
/** Upper bound of the length of one reaction */
const maxInCallEmojiLength = 16;

/**
 * Keeps the readable part of the reactions of an in-call emoji message, which comes from other users: at most a few
 * short reactions, each shown a few times. Unreadable entries are dropped.
 */
export const sanitizeInCallEmojis = (emojis: unknown): Record<string, number> => {
  if (typeof emojis !== 'object' || emojis === null || Array.isArray(emojis)) {
    return {};
  }
  const entries = Object.entries(emojis)
    .filter((entry): entry is [string, number] => {
      const [key, count] = entry;
      return (
        key.length > 0 && key.length <= maxInCallEmojiLength && typeof count === 'number' && Number.isFinite(count)
      );
    })
    .slice(0, maxInCallEmojiKinds)
    .map(([key, count]): [string, number] => {
      return [key, Math.min(maxInCallEmojiCount, Math.max(1, Math.floor(count)))];
    });
  return Object.fromEntries(entries);
};
