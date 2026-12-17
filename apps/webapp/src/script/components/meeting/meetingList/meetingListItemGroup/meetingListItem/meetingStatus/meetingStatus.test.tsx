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

import '../../../../../../../../test/vitest/reactTestSetup';

import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {MeetingStatus, type MeetingStatusProps} from './meetingStatus';
import {MeetingTemporalStatuses} from '../../../../utils/meetingStatusUtil';
import {translateForTest} from '../../../../../../util/test/translateForTest';
import {StyledApp} from '../../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../../uiKit/identity/theme/theme';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../page/testSupport/rootContextTestSupport';

const createTestProps = (): MeetingStatusProps & {joinMeeting: Mock} => {
  const joinMeeting = vi.fn();

  return {
    temporalStatus: MeetingTemporalStatuses.ON_GOING,
    joinMeeting,
    isJoinDisabled: false,
    isCallActive: false,
  };
};

describe('MeetingStatus', () => {
  it('calls joinMeeting when the Join button is clicked on an ongoing meeting', () => {
    const {joinMeeting, ...props} = createTestProps();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest}),
    );

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        {rootProviderWrapper({children: <MeetingStatus {...props} joinMeeting={joinMeeting} />})}
      </StyledApp>,
    );

    fireEvent.click(screen.getByRole('button', {name: translateForTest('callJoin')}));

    expect(joinMeeting).toHaveBeenCalledTimes(1);
  });

  it('shows Participating when the user is attending the meeting call', () => {
    const {joinMeeting: _joinMeeting, ...props} = createTestProps();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest}),
    );

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        {rootProviderWrapper({
          children: <MeetingStatus {...props} joinMeeting={vi.fn()} isJoinDisabled isCallActive />,
        })}
      </StyledApp>,
    );

    expect(screen.getByText(translateForTest('meetings.meetingStatus.participating'))).toBeDefined();
    expect(screen.queryByRole('button', {name: translateForTest('callJoin')})).toBeNull();
  });

  it('shows Participating even when the meeting is past its scheduled end', () => {
    const {joinMeeting: _joinMeeting, ...props} = createTestProps();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest}),
    );

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        {rootProviderWrapper({
          children: (
            <MeetingStatus
              {...props}
              temporalStatus={MeetingTemporalStatuses.PAST}
              joinMeeting={vi.fn()}
              isJoinDisabled
              isCallActive
            />
          ),
        })}
      </StyledApp>,
    );

    expect(screen.getByText(translateForTest('meetings.meetingStatus.participating'))).toBeDefined();
  });
});
