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

import '../../../../../test/vitest/reactTestSetup';
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {render, screen} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {MeetingConversationLayout} from './meetingConversationLayout';

const {useMatchMedia} = vi.hoisted(() => {
  return {useMatchMedia: vi.fn()};
});

vi.mock('../../../uiKit/layout/matchMedia/matchMedia', () => {
  return {useMatchMedia};
});

vi.mock('../meetingCallingView/meetingCallingView', () => {
  return {
    MeetingCallingView: () => {
      return <div>call controls</div>;
    },
  };
});

describe('MeetingConversationLayout', () => {
  beforeEach(() => {
    useMatchMedia.mockReset();
  });

  it.each([
    ['wide screens', false, true, 1],
    ['small screens when the content does not show calls', true, false, 1],
    ['small screens when the content shows calls itself', true, true, 0],
  ])(
    'renders the call controls on %s',
    (_description, isSmallScreen, contentShowsCallsOnSmallScreens, expectedCount) => {
      useMatchMedia.mockReturnValue(isSmallScreen);

      render(
        <MeetingConversationLayout contentShowsCallsOnSmallScreens={contentShowsCallsOnSmallScreens}>
          messages
        </MeetingConversationLayout>,
      );

      expect(screen.queryAllByText('call controls')).toHaveLength(expectedCount);
      expect(screen.queryByText('messages')).not.toBeNull();
    },
  );
});
