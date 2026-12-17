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

import {afterEach, beforeAll, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import type {ComponentProps} from 'react';

import {act, render, screen} from '@testing-library/react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {CALL_TYPE, STATE as CALL_STATE} from '@wireapp/avs';
import {task} from 'true-myth';
import {container} from 'tsyringe';
import {createStore, type StoreApi} from 'zustand/vanilla';

import en from '../../../../../../i18n/en-US.json';

import {MeetingsConversationTab} from './meetingsConversationTab';

import {CONVERSATION_PROTOCOL} from '../../../../../apiClient/team/feature/featureList.types';
import {buildMediaDevicesHandler, withThemeAndRootContext} from '../../../../../auth/util/test/testUtil';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../../commons/util/testUtils';
import type {MeetingStoreState} from '../../../../../components/meeting/meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../../../../../components/meeting/meetingStore/meetingStoreProvider';
import type {MeetingSeries} from '../../../../../components/meeting/types/meetingSeries';
import {Call} from '../../../../../repositories/calling/call';
import {CallState} from '../../../../../repositories/calling/callState';
import {Participant} from '../../../../../repositories/calling/participant';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {setStrings, translate} from '../../../../../util/localizerUtil/translate';
import {registerCallCanvasContextForTest} from '../../../../../util/test/mock/callCanvas.mock';
import {translateForTest} from '../../../../../util/test/translateForTest';
import type {MainViewModel} from '../../../../../viewModel/mainViewModel';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import {SidebarTabs} from '../useSidebarStore';

type MeetingsConversationTabProps = ComponentProps<typeof MeetingsConversationTab>;

/** The tab reads the calls through the app context, from the same call state the tests drive. */
const mainViewModelWithCalls = {calling: {callState: container.resolve(CallState)}} as MainViewModel;

const minute = 60_000;
const standupStart = new Date('2026-11-16T09:30:00.000Z').getTime();
const meetingConversationId = 'standup-conversation';

const standup: MeetingSeries = {
  series_start_date: '2026-11-16T09:30:00.000Z',
  series_end_date: '2026-11-16T09:45:00.000Z',
  duration_ms: 15 * minute,
  recurrence: 'doesNotRepeat',
  conversation_id: meetingConversationId,
  qualified_conversation: {id: meetingConversationId, domain: 'wire.test'},
  qualified_id: {id: 'standup', domain: 'wire.test'},
  qualified_creator: {id: 'creator', domain: 'wire.test'},
  has_password: false,
  invited_emails: [],
  title: 'Product Team - Standup',
  tzid: 'UTC',
  type: 'scheduled',
};

const weekly: MeetingSeries = {
  ...standup,
  series_start_date: '2026-11-16T10:15:00.000Z',
  series_end_date: '2026-11-16T11:00:00.000Z',
  duration_ms: 45 * minute,
  conversation_id: 'weekly-conversation',
  qualified_conversation: {id: 'weekly-conversation', domain: 'wire.test'},
  qualified_id: {id: 'weekly', domain: 'wire.test'},
  title: 'Product Weekly',
};

const createMeetingStoreForTest = (
  meetingSeries: readonly MeetingSeries[],
  loadMeetings: Mock = vi.fn().mockResolvedValue(undefined),
): StoreApi<MeetingStoreState> => {
  return createStore<MeetingStoreState>(() => {
    return {
      meetingSeries: [...meetingSeries],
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
};

const createMeetingCall = (state: CALL_STATE): Call => {
  const conversation = new Conversation(
    meetingConversationId,
    'wire.test',
    CONVERSATION_PROTOCOL.PROTEUS,
    translateForTest,
  );
  const call = new Call(
    {domain: 'wire.test', id: 'initiator'},
    conversation,
    0,
    new Participant(new User('self', 'wire.test', translateForTest), 'self-client'),
    CALL_TYPE.NORMAL,
    buildMediaDevicesHandler(),
  );
  call.state(state);

  return call;
};

const setUp = (
  initialTime: number,
  meetingStore: StoreApi<MeetingStoreState> = createMeetingStoreForTest([standup]),
  initialProps: Partial<MeetingsConversationTabProps> = {},
): {
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly onChangeTab: Mock;
  readonly tab: () => HTMLElement;
  readonly update: (props: Partial<MeetingsConversationTabProps>) => void;
} => {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(initialTime) * 1_000n});
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({clock, fireAndForgetInvoker, mainViewModel: mainViewModelWithCalls, translate}),
  );
  const onChangeTab = vi.fn();
  let props: MeetingsConversationTabProps = {conversationTabIndex: 0, isActive: false, onChangeTab, ...initialProps};
  const renderEntry = (): React.ReactElement => {
    return withThemeAndRootContext(
      <MeetingStoreProvider store={meetingStore}>
        <MeetingsConversationTab {...props} />
      </MeetingStoreProvider>,
      rootProviderWrapper,
    );
  };
  const {rerender} = render(renderEntry());

  return {
    clock,
    onChangeTab,
    tab: () => {
      return screen.getByRole('tab');
    },
    update: nextProps => {
      props = {...props, ...nextProps};
      rerender(renderEntry());
    },
  };
};

describe('MeetingsConversationTab', () => {
  const callState = container.resolve(CallState);

  registerCallCanvasContextForTest({afterEach, beforeEach});

  beforeAll(() => {
    setStrings({en});
  });

  afterEach(() => {
    act(() => {
      callState.calls([]);
    });
  });

  it('shows the count of meetings left today', () => {
    const {tab} = setUp(standupStart - 60 * minute);

    expect(tab()).toHaveAttribute('data-uie-value', 'none');
    expect(tab()).toHaveAccessibleName('Meetings, 1 meeting left today');
    expect(screen.getAllByText('1')).toHaveLength(2);
  });

  it('keeps the count next to the countdown and the live pill, status first in the name', () => {
    const {clock, tab} = setUp(standupStart - 8 * minute, createMeetingStoreForTest([standup, weekly]));

    expect(tab()).toHaveAccessibleName('Meetings, Product Team - Standup starts in 8 min, 2 meetings left today');
    expect(screen.getAllByText('2')).toHaveLength(2);
    expect(screen.getAllByText('in 8 min')).toHaveLength(2);

    act(() => {
      clock.advanceByMilliseconds(10 * minute);
    });
    expect(tab()).toHaveAccessibleName('Meetings, Product Team - Standup is live, 1 meeting left today');
    expect(screen.getAllByText('1')).toHaveLength(2);
    expect(screen.getAllByText('Live')).toHaveLength(2);
  });

  it('hides the count when no meeting is left to start', () => {
    const {tab} = setUp(standupStart + 2 * minute);

    expect(tab()).toHaveAttribute('data-uie-value', 'live');
    expect(tab()).toHaveAccessibleName('Meetings, Product Team - Standup is live');
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('names the tab after the label alone when nothing is planned', () => {
    const {tab} = setUp(standupStart + 60 * minute);

    expect(tab()).toHaveAttribute('data-uie-value', 'none');
    expect(tab()).toHaveAccessibleName('Meetings');
  });

  it('starts counting down at the reminder offset and updates every minute', () => {
    const {clock, tab} = setUp(standupStart - 10 * minute - 1);

    expect(tab()).toHaveAttribute('data-uie-value', 'none');

    act(() => {
      clock.advanceByMilliseconds(1);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'soon');
    expect(tab()).toHaveTextContent('in 10 min');

    act(() => {
      clock.advanceByMilliseconds(minute);
    });
    expect(tab()).toHaveTextContent('in 9 min');

    act(() => {
      clock.advanceByMilliseconds(9 * minute);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'live');
  });

  it('keeps updating when a timer fires before the wall clock moved', () => {
    const standupEnd = standupStart + 15 * minute;
    const {clock, tab} = setUp(standupEnd);

    expect(tab()).toHaveAttribute('data-uie-value', 'live');

    act(() => {
      clock.setCurrentUnixEpochMicroseconds(BigInt(standupEnd - 1) * 1_000n);
      clock.advanceByMilliseconds(1);
    });
    act(() => {
      clock.advanceByMilliseconds(10 * minute);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'none');
  });

  it('catches up within a minute after a wall-clock jump', () => {
    const {clock, tab} = setUp(standupStart - 60 * minute);

    act(() => {
      clock.setCurrentUnixEpochMicroseconds(BigInt(standupStart - 5 * minute) * 1_000n);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'none');

    act(() => {
      clock.advanceByMilliseconds(minute);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'soon');
  });

  it('does not show live while the self user is in the meeting call, even during a reconnect', () => {
    const call = createMeetingCall(CALL_STATE.MEDIA_ESTAB);
    act(() => {
      callState.calls([call]);
    });
    const {tab} = setUp(standupStart + minute);
    const observedStatuses: string[] = [];

    for (const state of [CALL_STATE.ANSWERED, CALL_STATE.MEDIA_ESTAB]) {
      act(() => {
        call.state(state);
      });
      observedStatuses.push(tab().getAttribute('data-uie-value') ?? '');
    }

    expect(observedStatuses).toEqual(['none', 'none']);

    act(() => {
      call.state(CALL_STATE.TERM_LOCAL);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'live');
  });

  it('shows nothing while the meetings failed to load, then the status once they load again', () => {
    const meetingStore = createMeetingStoreForTest([standup]);
    act(() => {
      meetingStore.setState({hasLoadError: true});
    });
    const {tab} = setUp(standupStart - 8 * minute, meetingStore);

    expect(tab()).toHaveAttribute('data-uie-value', 'none');
    expect(tab()).toHaveAccessibleName('Meetings');
    expect(screen.queryByText('1')).not.toBeInTheDocument();

    act(() => {
      meetingStore.setState({hasLoadError: false});
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'soon');
    expect(tab()).toHaveAccessibleName('Meetings, Product Team - Standup starts in 8 min, 1 meeting left today');
  });

  it('shows the status as soon as the meetings arrive', () => {
    const meetingStore = createMeetingStoreForTest([]);
    const {tab} = setUp(standupStart - 60 * minute, meetingStore);

    expect(tab()).toHaveAccessibleName('Meetings');

    act(() => {
      meetingStore.setState({meetingSeries: [standup]});
    });
    expect(tab()).toHaveAccessibleName('Meetings, 1 meeting left today');
  });

  it('uses the accessible name as the tooltip', () => {
    const {tab} = setUp(standupStart - 8 * minute);

    expect(tab()).toHaveAttribute('title', 'Meetings, Product Team - Standup starts in 8 min, 1 meeting left today');
  });

  it('keeps a meeting thirty days away quiet', () => {
    const later: MeetingSeries = {
      ...standup,
      series_start_date: '2026-12-16T09:30:00.000Z',
      series_end_date: '2026-12-16T09:45:00.000Z',
    };
    const {clock, tab} = setUp(standupStart, createMeetingStoreForTest([later]));

    act(() => {
      clock.advanceByMilliseconds(24 * 60 * minute);
    });
    expect(tab()).toHaveAttribute('data-uie-value', 'none');
    expect(tab()).toHaveAccessibleName('Meetings');
  });

  it('opens the Meetings tab and refreshes the meetings when it was not active', () => {
    const loadMeetings = vi.fn().mockResolvedValue(undefined);
    const {onChangeTab, tab, update} = setUp(standupStart, createMeetingStoreForTest([standup], loadMeetings));

    act(() => {
      tab().click();
    });
    expect(onChangeTab).toHaveBeenCalledWith(SidebarTabs.MEETINGS);
    expect(loadMeetings).toHaveBeenCalledTimes(1);

    update({isActive: true});
    act(() => {
      tab().click();
    });
    expect(loadMeetings).toHaveBeenCalledTimes(1);
    expect(tab()).toHaveAttribute('aria-selected', 'true');
  });
});
