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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';

import type {CallPerson} from './callPeople';
import {
  createKeyUpdateQueue,
  KEY_UPDATE_HOLD_IN_MILLISECONDS,
  KEY_UPDATE_MAX_IN_A_ROW_IN_MILLISECONDS,
  KEY_UPDATE_QUIET_IN_MILLISECONDS,
  KeyUpdateMessage,
} from './keyUpdateQueue';
import {describe, expect, it} from 'vitest';

const person = (name: string): CallPerson => {
  return {key: `${name}@wire.test`, name};
};

const setUp = (): {
  clock: ReturnType<typeof createDeterministicClock>;
  queue: ReturnType<typeof createKeyUpdateQueue>;
  messages: Array<KeyUpdateMessage | undefined>;
  current: () => KeyUpdateMessage | undefined;
} => {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
  const messages: Array<KeyUpdateMessage | undefined> = [];
  const queue = createKeyUpdateQueue({
    clock,
    onMessageChange: message => {
      messages.push(message);
    },
  });
  const current = (): KeyUpdateMessage | undefined => {
    return messages[messages.length - 1];
  };

  return {clock, queue, messages, current};
};

describe('createKeyUpdateQueue', () => {
  it('shows one join for 4 s', () => {
    const {clock, queue, current} = setUp();

    queue.push({joined: [person('Alice')], left: []});

    expect(current()).toEqual({type: 'joined', name: 'Alice'});

    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS - 1);
    expect(current()).toEqual({type: 'joined', name: 'Alice'});

    clock.advanceByMilliseconds(1);
    expect(current()).toBe(undefined);
  });

  it('shows a second change after the first, then a summary of the rest after 30 s of quiet', () => {
    const {clock, queue, current} = setUp();

    queue.push({joined: [person('Alice')], left: []});
    queue.push({joined: [person('Bob')], left: []});
    queue.push({joined: [person('Carol'), person('Dan')], left: [person('Eve')]});

    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    expect(current()).toEqual({type: 'joined', name: 'Bob'});

    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    expect(current()).toBe(undefined);

    clock.advanceByMilliseconds(KEY_UPDATE_QUIET_IN_MILLISECONDS);
    expect(current()).toEqual({type: 'summary', joinedCount: 2, leftCount: 1});
  });

  it('shows nothing when a person drops and rejoins before the leave is shown', () => {
    const {queue, current} = setUp();

    queue.push({joined: [person('Alice')], left: []});
    queue.push({joined: [], left: [person('Bob')]});
    queue.push({joined: [person('Bob')], left: []});

    expect(current()).toEqual({type: 'joined', name: 'Alice'});
  });

  it('shows the join again when the person comes back after their leave has shown', () => {
    const {clock, queue, messages} = setUp();

    queue.push({joined: [], left: [person('Bob')]});
    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    clock.advanceByMilliseconds(20_000);
    queue.push({joined: [person('Bob')], left: []});

    expect(messages).toEqual([{type: 'left', name: 'Bob'}, undefined, {type: 'joined', name: 'Bob'}]);
  });

  it('drops a leave counted during the quiet period when the person comes back', () => {
    const {clock, queue, current} = setUp();

    queue.push({joined: [person('Alice')], left: []});
    queue.push({joined: [person('Bob')], left: []});
    queue.push({joined: [person('Carol')], left: []});
    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);

    queue.push({joined: [], left: [person('Dan')]});
    queue.push({joined: [person('Dan')], left: []});
    clock.advanceByMilliseconds(KEY_UPDATE_QUIET_IN_MILLISECONDS);

    expect(current()).toEqual({type: 'joined', name: 'Carol'});
  });

  it('starts the quiet period for a third change just after consecutive holds', () => {
    const {clock, queue, messages} = setUp();

    queue.push({joined: [person('Alice')], left: []});
    clock.advanceByMilliseconds(4500);
    queue.push({joined: [person('Bob')], left: []});
    clock.advanceByMilliseconds(4500);
    queue.push({joined: [person('Carol')], left: []});

    expect(messages).toEqual([{type: 'joined', name: 'Alice'}, undefined, {type: 'joined', name: 'Bob'}, undefined]);

    clock.advanceByMilliseconds(KEY_UPDATE_QUIET_IN_MILLISECONDS);
    expect(messages.at(-1)).toEqual({type: 'joined', name: 'Carol'});
  });

  it('resets the consecutive update limit after a full cool-down', () => {
    const {clock, queue, current} = setUp();

    queue.push({joined: [person('Alice')], left: []});
    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    queue.push({joined: [person('Bob')], left: []});
    clock.advanceByMilliseconds(KEY_UPDATE_HOLD_IN_MILLISECONDS);
    queue.push({joined: [person('Carol')], left: []});

    expect(current()).toEqual({type: 'joined', name: 'Carol'});
  });

  it('keeps a burst of 100 joins over 120 s to about 20 s on screen, never more than 8 s in a row', () => {
    const {clock, queue, current} = setUp();
    const stepInMilliseconds = 100;
    let shownInMilliseconds = 0;
    let shownInARowInMilliseconds = 0;
    let longestInARowInMilliseconds = 0;

    for (let elapsed = 0; elapsed < 120_000; elapsed += stepInMilliseconds) {
      if (elapsed % 1200 === 0) {
        queue.push({joined: [person(`Person ${elapsed / 1200}`)], left: []});
      }

      if (current() === undefined) {
        shownInARowInMilliseconds = 0;
      } else {
        shownInMilliseconds += stepInMilliseconds;
        shownInARowInMilliseconds += stepInMilliseconds;
        longestInARowInMilliseconds = Math.max(longestInARowInMilliseconds, shownInARowInMilliseconds);
      }

      clock.advanceByMilliseconds(stepInMilliseconds);
    }

    expect(shownInMilliseconds).toBeLessThanOrEqual(24_000);
    expect(shownInMilliseconds).toBeGreaterThanOrEqual(16_000);
    expect(longestInARowInMilliseconds).toBeLessThanOrEqual(KEY_UPDATE_MAX_IN_A_ROW_IN_MILLISECONDS);
  });
});
