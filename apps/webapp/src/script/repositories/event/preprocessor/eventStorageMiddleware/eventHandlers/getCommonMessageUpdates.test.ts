/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

/** @vitest-environment jsdom */

import '../../../../../../../test/vitest/intersectionObserverTestSetup';

import 'core-js/full/reflect';

import '../../../../../util/test/mock/wireEnvMock';

import {isUndefined} from '@sindresorhus/is';
import {StatusType} from '../../../../../message/statusType';
import {createMessageAddEvent, toSavedEvent} from '../../../../../../../test/helper/eventGenerator';

import {getCommonMessageUpdates} from './getCommonMessageUpdates';
import {describe, expect, it} from 'vitest';

describe('getCommonMessageUpdates', () => {
  it.each([undefined, []])('preserves receipt presence semantics for %p', readReceipts => {
    const originalReceipts = [{time: '2026-09-30T10:00:00.000Z', userId: 'reader-id'}];
    const originalEvent = toSavedEvent(createMessageAddEvent({overrides: {read_receipts: originalReceipts}}));
    const editedEvent = createMessageAddEvent({overrides: {read_receipts: readReceipts}});

    const updatedEvent = getCommonMessageUpdates(originalEvent, editedEvent);

    expect(updatedEvent.read_receipts).toBe(isUndefined(readReceipts) ? originalReceipts : readReceipts);
  });

  it('keeps the written time of the original message, not the one of the edit', () => {
    const writtenTime = '2026-11-16T09:30:00.000Z';
    // Only stored events have a written time, but a received edit may carry one too
    const originalEvent = {...toSavedEvent(createMessageAddEvent()), written_time: writtenTime};
    const editedEvent = Object.assign(createMessageAddEvent(), {written_time: '2026-11-17T09:30:00.000Z'});

    expect(getCommonMessageUpdates(originalEvent, editedEvent)).toMatchObject({written_time: writtenTime});
  });

  /** @see https://wearezeta.atlassian.net/browse/SQCORE-732 */
  it('does not overwrite the seen status if a message gets edited', () => {
    const originalEvent = toSavedEvent(createMessageAddEvent({overrides: {status: StatusType.SEEN}}));

    const editedEvent = createMessageAddEvent({
      text: 'Edited Text Which Replaces The Original Text',
      overrides: {
        read_receipts: [
          {
            time: '2021-06-10T19:47:19.570Z',
            userId: 'b661e27f-24c6-4c52-a425-87a7b7f3df61',
          },
        ],
      },
      dataOverrides: {replacing_message_id: originalEvent.id},
    });

    const updatedEvent = getCommonMessageUpdates(originalEvent, editedEvent) as any;
    expect(updatedEvent.data.content).toBe('Edited Text Which Replaces The Original Text');
    expect(updatedEvent.status).toBe(StatusType.SEEN);
    expect(Object.keys(updatedEvent.read_receipts).length).toBe(1);
  });
});
