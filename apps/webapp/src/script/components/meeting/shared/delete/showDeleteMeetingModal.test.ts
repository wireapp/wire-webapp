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

/** @vitest-environment jsdom */

import '../../../../util/test/mock/wireEnvMock';

import {getDeleteMeetingModalMessageKey} from './showDeleteMeetingModal';
import {describe, expect, it} from 'vitest';

describe('getDeleteMeetingModalMessageKey', () => {
  it('warns that all occurrences are deleted for a recurring delete for everyone', () => {
    expect(getDeleteMeetingModalMessageKey({mode: 'forAll', isRecurring: true})).toBe(
      'meetings.deleteModal.forAllRecurringMessage',
    );
  });

  it('uses the one-off delete for everyone message when the series does not repeat', () => {
    expect(getDeleteMeetingModalMessageKey({mode: 'forAll', isRecurring: false})).toBe(
      'meetings.deleteModal.forAllMessage',
    );
  });

  it('keeps delete for me copy without a series-wide warning', () => {
    expect(getDeleteMeetingModalMessageKey({mode: 'forMe', isRecurring: true})).toBe(
      'meetings.deleteModal.forMeMessage',
    );
    expect(getDeleteMeetingModalMessageKey({mode: 'forMe', isRecurring: false})).toBe(
      'meetings.deleteModal.forMeMessage',
    );
  });
});
