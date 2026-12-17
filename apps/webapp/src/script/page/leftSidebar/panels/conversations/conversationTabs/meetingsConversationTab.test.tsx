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

import '../../../../../../../test/vitest/reactTestSetup';

import {act, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {task} from 'true-myth';
import {createStore, type StoreApi} from 'zustand/vanilla';

import type {MeetingStoreState} from '../../../../../components/meeting/meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../../../../../components/meeting/meetingStore/meetingStoreProvider';
import {RootProvider} from '../../../../rootProvider';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../../commons/util/testUtils';
import {createRootContextValueForTest} from '../../../../testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../../../uiKit/layout/styledApp/styledApp';
import {translateForTest} from '../../../../../util/test/translateForTest';

import {MeetingsConversationTab} from './meetingsConversationTab';
import {SidebarTabs} from '../useSidebarStore';

describe('MeetingsConversationTab', () => {
  function createMeetingStoreForTest(loadMeetings: MeetingStoreState['loadMeetings']): StoreApi<MeetingStoreState> {
    return createStore<MeetingStoreState>(() => {
      return {
        meetingSeries: [],
        isLoading: false,
        hasLoadError: false,
        loadMeetings,
        scheduleMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
        meetNowMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
        rotateMeetingLink: vi.fn(),
        updateMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
        deleteMeetingForMe: vi.fn().mockReturnValue(task.resolve(undefined)),
        deleteMeetingForAll: vi.fn().mockReturnValue(task.resolve(undefined)),
        removeMeetingByQualifiedId: vi.fn(),
        syncMeetingByQualifiedId: vi.fn(),
        loadMeetingForEdit: vi.fn(),
      };
    });
  }

  it('refreshes meetings when switching to the tab from another tab', async () => {
    const loadMeetings = vi.fn().mockResolvedValue(undefined);
    const meetingStore = createMeetingStoreForTest(loadMeetings);
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootContextValue = createRootContextValueForTest({
      fireAndForgetInvoker,
      translate: translateForTest,
    });
    const onChangeTab = vi.fn();

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <RootProvider value={rootContextValue}>
          <MeetingStoreProvider store={meetingStore}>
            <MeetingsConversationTab conversationTabIndex={0} isActive={false} onChangeTab={onChangeTab} />
          </MeetingStoreProvider>
        </RootProvider>
      </StyledApp>,
    );

    act(() => {
      screen.getByRole('tab', {name: 'meetings.navigation.label'}).click();
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(onChangeTab).toHaveBeenCalledWith(SidebarTabs.MEETINGS);
    expect(loadMeetings).toHaveBeenCalledTimes(1);
  });

  it('does not refresh meetings when the tab is already active', async () => {
    const loadMeetings = vi.fn().mockResolvedValue(undefined);
    const meetingStore = createMeetingStoreForTest(loadMeetings);
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootContextValue = createRootContextValueForTest({
      fireAndForgetInvoker,
      translate: translateForTest,
    });
    const onChangeTab = vi.fn();

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <RootProvider value={rootContextValue}>
          <MeetingStoreProvider store={meetingStore}>
            <MeetingsConversationTab conversationTabIndex={0} isActive onChangeTab={onChangeTab} />
          </MeetingStoreProvider>
        </RootProvider>
      </StyledApp>,
    );

    act(() => {
      screen.getByRole('tab', {name: 'meetings.navigation.label'}).click();
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(onChangeTab).toHaveBeenCalledWith(SidebarTabs.MEETINGS);
    expect(loadMeetings).not.toHaveBeenCalled();
  });
});
