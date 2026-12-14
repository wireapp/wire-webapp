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
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {afterEach, describe, expect, it, type Mock, vi} from 'vitest';

import {FEATURE_STATUS, type FeatureList} from '../../../apiClient/team/feature/featureList.types';
import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {WebAppEvents} from '../../../webAppEvents';
import {
  act,
  type ByRoleMatcher,
  type ByRoleOptions,
  cleanup,
  type Matcher,
  type MatcherOptions,
  render,
  screen,
  type SelectorMatcherOptions,
  waitFor,
  type waitForOptions,
} from '@testing-library/react';
import {amplify} from 'amplify';
import {result, task} from 'true-myth';
import {asyncNoop} from 'noop-esm';
import {container} from 'tsyringe';
import {Availability} from '@wireapp/protocol-messaging';
import {MeetingRecurrenceFrequency} from '../../../apiClient/meetings/meetingRecurrence';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {useMeetingStore} from './meetingStoreProvider';
import {useMeetingPrepModal} from '../meetingPrep/useMeetingPrepModal';
import {MeetingNotificationHost} from '../meetingNotificationHost/meetingNotificationHost';
import {
  MeetingNotificationKind,
  useMeetingNotificationStore,
} from '../meetingNotificationStore/meetingNotificationStore';
import {AudioType} from '../../../repositories/audio/audioType';
import {User} from '../../../repositories/entity/user/user';
import {MediaStreamHandler} from '../../../repositories/media/mediaStreamHandler';
import {TeamState} from '../../../repositories/team/teamState';
import {UserState} from '../../../repositories/user/userState';
import {Config} from '../../../config';
import * as browserNotificationApi from '../../../browser/notification/createSystemNotificationApiFromBrowserNotification';
import type {SystemNotificationRequest} from '../../../notification/systemNotificationTypes';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {Core} from '../../../service/coreSingleton';
import type {MainViewModel} from '../../../viewModel/mainViewModel';
import {translateForTest} from '../../../util/test/translateForTest';
import {TIME_IN_MILLIS} from '../../../util/timeUtil';

import {MeetingStoreRoot} from './meetingStoreRoot';
import type {FunctionComponent} from 'react';
import {isUndefined} from '@sindresorhus/is';

const meetingId: QualifiedId = {id: 'meeting-id', domain: 'example.com'};
const selfUserId: QualifiedId = {id: 'self-user-id', domain: 'example.com'};
const otherUserId: QualifiedId = {id: 'other-user-id', domain: 'example.com'};
const conversationId: QualifiedId = {id: 'conversation-id', domain: 'example.com'};

type CreateApiMeetingResult = {
  created_at: string;
  updated_at: string;
  start_time: string;
  end_time: string;
  title: string;
  qualified_conversation: {id: string; domain: string};
  qualified_creator: {id: string; domain: string};
  qualified_id: {domain: string; id: string};
  tzid: string;
};
const createApiMeeting = (title: string, qualifiedId: QualifiedId = meetingId): CreateApiMeetingResult => {
  return {
    created_at: '2026-06-15T09:00:00.000Z',
    updated_at: '2026-06-15T09:00:00.000Z',
    start_time: '2026-06-16T10:00:00.000Z',
    end_time: '2026-06-16T11:00:00.000Z',
    title,
    qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
    qualified_creator: {id: 'creator-id', domain: 'example.com'},
    qualified_id: qualifiedId,
    tzid: 'Europe/Berlin',
  };
};

const meetingTitlesTestId = 'meeting-titles';

const setMeetingsTeamFeature = (status: FEATURE_STATUS): void => {
  act(() => {
    container.resolve(TeamState).teamFeatures({meetings: {status}} as FeatureList);
  });
};

const setNegotiatedApiVersion = (apiVersion: number): void => {
  container.resolve(Core).backendFeatures.version = apiVersion;
};

const MeetingTitlesProbe: FunctionComponent = () => {
  const meetingSeries = useMeetingStore(state => {
    return state.meetingSeries;
  });

  return (
    <div data-uie-name={meetingTitlesTestId}>
      {meetingSeries
        .map(series => {
          return series.title;
        })
        .join(',')}
    </div>
  );
};

type RenderParameters = {
  readonly getMeetingsList?: Mock;
  readonly getMeeting?: Mock;
  readonly isMeetingsFeatureEnabled?: boolean;
  readonly apiVersion?: number;
  readonly clock?: ReturnType<typeof createDeterministicClock>;
  readonly fireAndForgetInvoker?: FireAndForgetInvoker;
  readonly initialAvailability?: Availability.Type;
  readonly isTemporaryGuest?: boolean;
  readonly showMeetingNotificationHost?: boolean;
};

type RenderMeetingStoreRootResult = {
  getMeetingsList: Mock;
  getMeeting: Mock;
  playSound: Mock;
  container: HTMLElement;
  baseElement: HTMLElement;
  debug: ReturnType<typeof render>['debug'];
  rerender: (ui: React.ReactNode) => void;
  unmount: () => void;
  asFragment: () => DocumentFragment;
  getByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement;
  getAllByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
  queryByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement | null;
  queryAllByLabelText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
  findByLabelText: (
    id: Matcher,
    options?: SelectorMatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByLabelText: (
    id: Matcher,
    options?: SelectorMatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
  getAllByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  queryByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
  queryAllByPlaceholderText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  findByPlaceholderText: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByPlaceholderText: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement;
  getAllByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
  queryByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement | null;
  queryAllByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement[];
  findByText: (
    id: Matcher,
    options?: SelectorMatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByText: (
    id: Matcher,
    options?: SelectorMatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
  getAllByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  queryByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
  queryAllByAltText: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  findByAltText: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByAltText: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
  getAllByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  queryByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
  queryAllByTitle: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  findByTitle: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByTitle: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
  getAllByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  queryByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
  queryAllByDisplayValue: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  findByDisplayValue: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByDisplayValue: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement;
  getAllByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement[];
  queryByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement | null;
  queryAllByRole: (role: ByRoleMatcher, options?: ByRoleOptions | undefined) => HTMLElement[];
  findByRole: (
    role: ByRoleMatcher,
    options?: ByRoleOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByRole: (
    role: ByRoleMatcher,
    options?: ByRoleOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
  getByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement;
  getAllByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  queryByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement | null;
  queryAllByTestId: (id: Matcher, options?: MatcherOptions | undefined) => HTMLElement[];
  findByTestId: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement>;
  findAllByTestId: (
    id: Matcher,
    options?: MatcherOptions | undefined,
    waitForElementOptions?: waitForOptions | undefined,
  ) => Promise<HTMLElement[]>;
};
const renderMeetingStoreRoot = ({
  getMeetingsList = vi.fn(() => {
    return task.resolve([createApiMeeting('Weekly sync')]);
  }),
  getMeeting = vi.fn(() => {
    return task.resolve(createApiMeeting('Weekly sync (updated)'));
  }),
  isMeetingsFeatureEnabled = true,
  apiVersion = Config.getConfig().MIN_MEETINGS_SUPPORTED_API_VERSION,
  clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
  fireAndForgetInvoker,
  initialAvailability = Availability.Type.AVAILABLE,
  isTemporaryGuest = false,
  showMeetingNotificationHost = false,
}: RenderParameters = {}): RenderMeetingStoreRootResult => {
  setMeetingsTeamFeature(isMeetingsFeatureEnabled ? FEATURE_STATUS.ENABLED : FEATURE_STATUS.DISABLED);
  setNegotiatedApiVersion(apiVersion);
  const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
  selfUser.availability(initialAvailability);
  selfUser.isTemporaryGuest(isTemporaryGuest);
  container.resolve(UserState).self(selfUser);
  container.registerInstance(MediaStreamHandler, {} as MediaStreamHandler);
  const playSound = vi.fn(asyncNoop);

  const mainViewModel = {
    content: {
      repositories: {
        meetings: {getMeetingsList, getMeeting},
        conversation: {},
        calling: {},
        audio: {play: playSound, stop: vi.fn()},
      },
    },
  } as unknown as MainViewModel;

  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: translateForTest,
      clock,
      mainViewModel,
      ...(!isUndefined(fireAndForgetInvoker) && {fireAndForgetInvoker}),
    }),
  );

  const renderResult = render(
    <MeetingStoreRoot>
      <MeetingTitlesProbe />
      {showMeetingNotificationHost && (
        <ThemeProvider>
          <MeetingNotificationHost isStandalone={false} />
        </ThemeProvider>
      )}
    </MeetingStoreRoot>,
    {wrapper: rootProviderWrapper},
  );

  return {...renderResult, getMeetingsList, getMeeting, playSound};
};

const getRenderedMeetingTitles = (): string => {
  return screen.getByTestId(meetingTitlesTestId).textContent;
};

const setAvailability = (availability: Availability.Type): void => {
  act(() => {
    container.resolve(UserState).self().availability(availability);
  });
};

describe('MeetingStoreRoot', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useMeetingNotificationStore.getState().clearNotifications();
    useMeetingPrepModal.getState().close();
    act(() => {
      container.resolve(TeamState).teamFeatures(undefined);
    });
    setNegotiatedApiVersion(1);
  });

  it('loads the meetings list once for the signed-in session', async () => {
    const {getMeetingsList} = renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    expect(getMeetingsList).toHaveBeenCalledTimes(1);
  });

  it('syncs a meeting into the store when a meeting created event is published', async () => {
    const {getMeeting} = renderMeetingStoreRoot({
      getMeetingsList: vi.fn(() => {
        return task.resolve([]);
      }),
      getMeeting: vi.fn(() => {
        return task.resolve(createApiMeeting('Newly created meeting'));
      }),
    });

    amplify.publish(WebAppEvents.MEETING.CREATED, meetingId);

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Newly created meeting');
    });

    expect(getMeeting).toHaveBeenCalledWith(meetingId);
  });

  it('does not create a notification for the host when a meeting is created', async () => {
    const {getMeeting} = renderMeetingStoreRoot({
      getMeetingsList: vi.fn(() => {
        return task.resolve([]);
      }),
      getMeeting: vi.fn(() => {
        return task.resolve(createApiMeeting('Newly created meeting'));
      }),
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.CREATED, meetingId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Newly created meeting');
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
    expect(getMeeting).toHaveBeenCalledWith(meetingId);
  });

  it('creates update notifications for existing participants while the meetings view is not mounted', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(useMeetingNotificationStore.getState().notifications).toEqual([
        expect.objectContaining({
          kind: MeetingNotificationKind.UPDATE,
          meetingTitle: 'Weekly sync (updated)',
          qualifiedId: meetingId,
        }),
      ]);
    });
  });

  it('does not notify the user who updated the meeting', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, selfUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync (updated)');
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('syncs a meeting into the store when a meeting member-added event is published', async () => {
    const {getMeeting} = renderMeetingStoreRoot({
      getMeetingsList: vi.fn(() => {
        return task.resolve([]);
      }),
      getMeeting: vi.fn(() => {
        return task.resolve(createApiMeeting('Late joiner meeting'));
      }),
    });

    amplify.publish(WebAppEvents.MEETING.MEMBER_ADDED, meetingId, otherUserId);

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Late joiner meeting');
    });

    expect(getMeeting).toHaveBeenCalledWith(meetingId);
  });

  it('creates an invite notification from the freshly synced member-added meeting', async () => {
    const {getMeeting} = renderMeetingStoreRoot({
      getMeetingsList: vi.fn(() => {
        return task.resolve([]);
      }),
      getMeeting: vi.fn(() => {
        return task.resolve(createApiMeeting('Late joiner meeting'));
      }),
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.MEMBER_ADDED, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(useMeetingNotificationStore.getState().notifications).toEqual([
        expect.objectContaining({
          kind: MeetingNotificationKind.INVITE,
          meetingTitle: 'Late joiner meeting',
          qualifiedId: meetingId,
        }),
      ]);
    });

    expect(getMeeting).toHaveBeenCalledWith(meetingId);
  });

  it.each([
    {event: WebAppEvents.MEETING.MEMBER_ADDED, expectedTitle: 'Weekly sync (updated)'},
    {event: WebAppEvents.MEETING.UPDATED, expectedTitle: 'Weekly sync (updated)'},
  ])('syncs $event without an in-app card while Away', async ({event, expectedTitle}) => {
    renderMeetingStoreRoot({initialAvailability: Availability.Type.AWAY});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(event, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe(expectedTitle);
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);

    setAvailability(Availability.Type.AVAILABLE);
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('syncs an ongoing meeting invite without an in-app card while Away', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T10:30:00.000Z')) * 1_000n,
    });
    renderMeetingStoreRoot({
      clock,
      initialAvailability: Availability.Type.AWAY,
      getMeetingsList: vi.fn(() => {
        return task.resolve([]);
      }),
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.MEMBER_ADDED, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync (updated)');
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('removes a meeting from the store when a meeting deleted event is published', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    amplify.publish(WebAppEvents.MEETING.DELETED, meetingId);

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });
  });

  it('creates a cancellation notification before removing a deleted meeting', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId, otherUserId);
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({
        kind: MeetingNotificationKind.CANCELLED,
        meetingTitle: 'Weekly sync',
        qualifiedId: meetingId,
      }),
    ]);

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });
  });

  it('removes a cancelled meeting without an in-app card while Away', async () => {
    renderMeetingStoreRoot({initialAvailability: Availability.Type.AWAY});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);

    setAvailability(Availability.Type.AVAILABLE);
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('keeps visible cards expanded on Away, suppresses new events and reminders, and resumes new notifications afterward', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
    });
    renderMeetingStoreRoot({clock});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    useMeetingNotificationStore.getState().addNotification({
      kind: MeetingNotificationKind.INVITE,
      meetingTitle: 'Existing invitation',
      meetingStartTime: '2026-06-16T10:00:00.000Z',
      qualifiedId: otherUserId,
      qualifiedConversationId: conversationId,
      qualifiedCreator: otherUserId,
    });
    useMeetingNotificationStore.getState().setIsExpanded(true);
    const existingNotifications = useMeetingNotificationStore.getState().notifications;

    setAvailability(Availability.Type.AWAY);
    expect(useMeetingNotificationStore.getState().notifications).toEqual(existingNotifications);
    expect(useMeetingNotificationStore.getState().isExpanded).toBe(true);

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, otherUserId);
    });
    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync (updated)');
    });
    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual(existingNotifications);
    expect(useMeetingNotificationStore.getState().isExpanded).toBe(true);

    setAvailability(Availability.Type.AVAILABLE);
    expect(useMeetingNotificationStore.getState().notifications).toEqual(existingNotifications);

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, otherUserId);
    });
    await waitFor(() => {
      expect(useMeetingNotificationStore.getState().notifications).toEqual([
        expect.objectContaining({kind: MeetingNotificationKind.UPDATE, qualifiedId: meetingId}),
        ...existingNotifications,
      ]);
    });
  });

  it('keeps existing expanded cards when mounted while Away', async () => {
    useMeetingNotificationStore.getState().addNotification({
      kind: MeetingNotificationKind.INVITE,
      meetingTitle: 'Existing invitation',
      meetingStartTime: '2026-06-16T10:00:00.000Z',
      qualifiedId: otherUserId,
      qualifiedConversationId: conversationId,
      qualifiedCreator: otherUserId,
    });
    useMeetingNotificationStore.getState().setIsExpanded(true);
    const existingNotifications = useMeetingNotificationStore.getState().notifications;

    renderMeetingStoreRoot({initialAvailability: Availability.Type.AWAY});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual(existingNotifications);
    expect(useMeetingNotificationStore.getState().isExpanded).toBe(true);
  });

  it('does not notify the user who deleted the meeting', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId, selfUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('dismisses leftover meeting cards without a cancellation when the current user deleted the meeting', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(useMeetingNotificationStore.getState().notifications).toEqual([
        expect.objectContaining({
          kind: MeetingNotificationKind.UPDATE,
          qualifiedId: meetingId,
        }),
      ]);
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId, selfUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('does not add an update notification when a queued sync is followed by deletion', async () => {
    let resolveMeeting: () => void = () => {
      return undefined;
    };
    const meetingFetch = new Promise<void>(resolve => {
      resolveMeeting = resolve;
    });
    const getMeeting = vi.fn(() => {
      return task.tryOrElse(
        () => {
          return new Error('fetch failed');
        },
        async () => {
          await meetingFetch;
          return createApiMeeting('Weekly sync (updated)');
        },
      );
    });
    renderMeetingStoreRoot({getMeeting});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, otherUserId);
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId);
      resolveMeeting();
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({
        kind: MeetingNotificationKind.CANCELLED,
        qualifiedId: meetingId,
      }),
    ]);
  });

  it('replaces update notifications with cancellation when self is removed from the meeting conversation', async () => {
    renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, otherUserId);
    });

    await waitFor(() => {
      expect(useMeetingNotificationStore.getState().notifications).toEqual([
        expect.objectContaining({
          kind: MeetingNotificationKind.UPDATE,
          qualifiedId: meetingId,
        }),
      ]);
    });

    act(() => {
      amplify.publish(WebAppEvents.CONVERSATION.SELF_REMOVED, {
        qualifiedConversationId: conversationId,
        initiatedBySelf: false,
      });
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({
        kind: MeetingNotificationKind.CANCELLED,
        qualifiedId: meetingId,
      }),
    ]);

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });
  });

  it('reloads meetings when missed events are reported', async () => {
    const getMeetingsList = vi
      .fn()
      .mockReturnValueOnce(task.resolve([createApiMeeting('Weekly sync')]))
      .mockReturnValueOnce(task.resolve([createApiMeeting('Weekly sync (refreshed)')]));
    renderMeetingStoreRoot({getMeetingsList});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    amplify.publish(WebAppEvents.CONVERSATION.MISSED_EVENTS);

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync (refreshed)');
    });
    expect(getMeetingsList).toHaveBeenCalledTimes(2);
  });

  it('reconciles a missed reminder when the connection recovers', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
    });
    const getMeetingsList = vi.fn().mockReturnValue(task.resolve([createApiMeeting('Recovered meeting')]));
    renderMeetingStoreRoot({
      clock,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      getMeetingsList,
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Recovered meeting');
    });

    act(() => {
      clock.setCurrentUnixEpochMicroseconds(BigInt(Date.parse('2026-06-16T09:55:00.000Z')) * 1_000n);
    });

    act(() => {
      amplify.publish(WebAppEvents.CONNECTION.ONLINE);
      amplify.publish(WebAppEvents.CONNECTION.ONLINE);
    });

    await waitFor(() => {
      expect(useMeetingNotificationStore.getState().notifications).toEqual([
        expect.objectContaining({
          kind: MeetingNotificationKind.REMINDER,
          meetingTitle: 'Recovered meeting',
          meetingStartTime: '2026-06-16T10:00:00.000Z',
        }),
      ]);
    });

    expect(getMeetingsList).toHaveBeenCalledTimes(1);
  });

  it('does not recover reminders after unmounting while recovery is waiting', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
    });
    const pendingMeeting = Promise.withResolvers<CreateApiMeetingResult>();
    const getMeeting = vi.fn(() => {
      return task.fromPromise(pendingMeeting.promise);
    });
    const getMeetingsList = vi.fn().mockReturnValue(task.resolve([createApiMeeting('Recovered meeting')]));
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {unmount} = renderMeetingStoreRoot({
      clock,
      fireAndForgetInvoker,
      getMeeting,
      getMeetingsList,
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Recovered meeting');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.UPDATED, meetingId, selfUserId);
    });
    await waitFor(() => {
      expect(getMeeting).toHaveBeenCalledWith(meetingId);
    });

    act(() => {
      amplify.publish(WebAppEvents.CONNECTION.ONLINE);
      unmount();
    });

    await act(async () => {
      pendingMeeting.resolve(createApiMeeting('Recovered meeting'));
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });

  it('stops handling meeting lifecycle events after unmounting', async () => {
    const {getMeeting, unmount} = renderMeetingStoreRoot();

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    unmount();

    await act(async () => {
      amplify.publish(WebAppEvents.MEETING.CREATED, meetingId);
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId);
      await Promise.resolve();
    });

    expect(getMeeting).not.toHaveBeenCalled();
  });

  it('loads accessible meetings when the team feature is disabled', async () => {
    const {getMeetingsList} = renderMeetingStoreRoot({isMeetingsFeatureEnabled: false});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    expect(getMeetingsList).toHaveBeenCalledTimes(1);
  });

  it('loads every meeting returned by the list endpoint for a temporary guest', async () => {
    const getMeetingsList = vi
      .fn()
      .mockReturnValue(
        task.resolve([
          createApiMeeting('First guest meeting'),
          createApiMeeting('Second guest meeting', {...meetingId, id: 'second-meeting-id'}),
        ]),
      );

    renderMeetingStoreRoot({getMeetingsList, isMeetingsFeatureEnabled: false, isTemporaryGuest: true});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toContain('First guest meeting');
      expect(getRenderedMeetingTitles()).toContain('Second guest meeting');
    });
  });

  it('mounts one Prep modal for an active session even when Meetings is disabled, then removes it on close', () => {
    renderMeetingStoreRoot({isMeetingsFeatureEnabled: false});

    expect(screen.queryByTestId('meeting-prep-modal')).toBeNull();

    act(() => {
      useMeetingPrepModal.getState().open({
        meetingTitle: 'Weekly sync',
        meetingStartTime: '2026-06-16T10:00:00.000Z',
        qualifiedMeetingId: meetingId,
        qualifiedConversationId: conversationId,
      });
    });

    expect(screen.getAllByTestId('meeting-prep-modal')).toHaveLength(1);

    act(() => {
      useMeetingPrepModal.getState().close();
    });

    expect(screen.queryByTestId('meeting-prep-modal')).toBeNull();
  });

  it('keeps the Prep modal mounted when the view changes', () => {
    const {rerender} = renderMeetingStoreRoot();

    act(() => {
      useMeetingPrepModal.getState().open({
        meetingTitle: 'Weekly sync',
        meetingStartTime: '2026-06-16T10:00:00.000Z',
        qualifiedMeetingId: meetingId,
        qualifiedConversationId: conversationId,
      });
    });

    const modal = screen.getByTestId('meeting-prep-modal');

    rerender(
      <MeetingStoreRoot>
        <div>Another view</div>
      </MeetingStoreRoot>,
    );

    expect(screen.getByText('Another view')).toBeInTheDocument();
    expect(screen.getByTestId('meeting-prep-modal')).toBe(modal);
  });

  it('does not load meeting data when the negotiated API version is below 19', async () => {
    const {getMeetingsList} = renderMeetingStoreRoot({
      apiVersion: Config.getConfig().MIN_MEETINGS_SUPPORTED_API_VERSION - 1,
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });

    expect(getMeetingsList).not.toHaveBeenCalled();
  });

  it('shows an in-app reminder ten minutes before a loaded meeting starts', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
    });
    renderMeetingStoreRoot({clock});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE - 1);
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);

    act(() => {
      clock.advanceByMilliseconds(1);
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({
        kind: MeetingNotificationKind.REMINDER,
        meetingTitle: 'Weekly sync',
        meetingStartTime: '2026-06-16T10:00:00.000Z',
        qualifiedId: meetingId,
      }),
    ]);
  });

  it('plays the meeting start sound once when a loaded meeting starts on time', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:59:00.000Z')) * 1_000n,
    });
    const {playSound} = renderMeetingStoreRoot({
      clock,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });
    expect(playSound).not.toHaveBeenCalled();

    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });

    await waitFor(() => {
      expect(playSound).toHaveBeenCalledWith(AudioType.MEETING_START, false, 1);
    });

    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });
    expect(playSound).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      title: 'Older daily meeting',
      meeting: {
        created_at: '2026-09-01T08:00:00Z',
        updated_at: '2026-09-01T08:00:00Z',
        start_time: '2026-09-01T08:15:00Z',
        end_time: '2026-09-01T08:45:00Z',
        recurrence: {frequency: MeetingRecurrenceFrequency.DAILY, interval: 1},
        qualified_id: {id: 'older-meeting-id', domain: 'example.com'},
        qualified_conversation: {id: 'older-conversation-id', domain: 'example.com'},
        qualified_creator: {id: 'creator-id', domain: 'example.com'},
      },
      triggerTime: '2026-11-24T09:05:00.000Z',
      occurrenceStart: '2026-11-24T09:15:00.000Z',
    },
    {
      title: 'Recent daily meeting',
      meeting: {
        created_at: '2026-11-23T10:20:00Z',
        updated_at: '2026-11-23T10:30:00Z',
        start_time: '2026-11-23T10:45:00Z',
        end_time: '2026-11-23T11:30:00Z',
        recurrence: {frequency: MeetingRecurrenceFrequency.DAILY, interval: 1},
        qualified_id: {id: 'recent-meeting-id', domain: 'example.com'},
        qualified_conversation: {id: 'recent-conversation-id', domain: 'example.com'},
        qualified_creator: {id: 'creator-id', domain: 'example.com'},
      },
      triggerTime: '2026-11-24T10:35:00.000Z',
      occurrenceStart: '2026-11-24T10:45:00.000Z',
    },
  ])('keeps the $title reminder in the sidebar when its system notification fires', async record => {
    const requests: SystemNotificationRequest[] = [];
    vi.spyOn(browserNotificationApi, 'createBrowserSystemNotificationApi').mockReturnValue({
      isSupported: () => {
        return true;
      },
      getPermission: () => {
        return 'granted';
      },
      requestPermission: async () => {
        return 'granted';
      },
      show: request => {
        requests.push(request);
        return result.ok({
          close: () => {
            return result.ok(undefined);
          },
        });
      },
    });
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse(record.triggerTime) - TIME_IN_MILLIS.MINUTE) * 1_000n,
    });
    renderMeetingStoreRoot({
      clock,
      showMeetingNotificationHost: true,
      getMeetingsList: vi.fn(() => {
        return task.resolve([{...record.meeting, title: record.title, tzid: 'Europe/Berlin'}]);
      }),
    });

    await waitFor(() => {
      return expect(getRenderedMeetingTitles()).toBe(record.title);
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);

    act(() => {
      return clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });

    expect(requests).toHaveLength(1);
    expect(useMeetingNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({
        kind: MeetingNotificationKind.REMINDER,
        meetingTitle: record.title,
        meetingStartTime: record.occurrenceStart,
        qualifiedId: record.meeting.qualified_id,
      }),
    ]);
    expect(screen.getByTestId('meeting-notification-host')).toHaveTextContent('meetings.notifications.total');

    act(() => {
      return clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });
    expect(useMeetingNotificationStore.getState().notifications).toHaveLength(1);
    expect(screen.getByTestId('meeting-notification-host')).toHaveTextContent('meetings.notifications.total');
  });

  it.each([
    {availability: Availability.Type.AWAY, expectedToasts: 0},
    {availability: Availability.Type.AVAILABLE, expectedToasts: 1},
  ])(
    'shows a reminder only while available and $expectedToasts OS toasts when availability is $availability',
    async ({availability, expectedToasts}) => {
      const requests: SystemNotificationRequest[] = [];
      vi.spyOn(browserNotificationApi, 'createBrowserSystemNotificationApi').mockReturnValue({
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted';
        },
        requestPermission: async () => {
          return 'granted';
        },
        show: request => {
          requests.push(request);
          return result.ok({
            close: () => {
              return result.ok(undefined);
            },
          });
        },
      });
      const clock = createDeterministicClock({
        initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
      });
      renderMeetingStoreRoot({clock, initialAvailability: availability});

      await waitFor(() => {
        expect(getRenderedMeetingTitles()).toBe('Weekly sync');
      });

      act(() => {
        clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
      });

      expect(useMeetingNotificationStore.getState().notifications).toEqual(
        availability === Availability.Type.AWAY
          ? []
          : [expect.objectContaining({kind: MeetingNotificationKind.REMINDER, meetingTitle: 'Weekly sync'})],
      );
      expect(requests).toHaveLength(expectedToasts);

      if (availability === Availability.Type.AWAY) {
        act(() => {
          container.resolve(UserState).self().availability(Availability.Type.AVAILABLE);
          clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
        });
        expect(requests).toHaveLength(0);
        expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
      }
    },
  );

  it('shows the T-10 reminder for a meeting the signed-in user created', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
    });
    renderMeetingStoreRoot({
      getMeetingsList: vi.fn(() => {
        return task.resolve([]);
      }),
      getMeeting: vi.fn(() => {
        return task.resolve(createApiMeeting('Newly created meeting'));
      }),
      clock,
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.CREATED, meetingId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Newly created meeting');
    });
    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);

    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([
      expect.objectContaining({
        kind: MeetingNotificationKind.REMINDER,
        meetingTitle: 'Newly created meeting',
        qualifiedId: meetingId,
      }),
    ]);
  });

  it('does not fire a reminder after the meeting is deleted', async () => {
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(Date.parse('2026-06-16T09:49:00.000Z')) * 1_000n,
    });
    renderMeetingStoreRoot({clock});

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('Weekly sync');
    });

    act(() => {
      amplify.publish(WebAppEvents.MEETING.DELETED, meetingId, selfUserId);
    });

    await waitFor(() => {
      expect(getRenderedMeetingTitles()).toBe('');
    });

    act(() => {
      clock.advanceByMilliseconds(TIME_IN_MILLIS.MINUTE);
    });

    expect(useMeetingNotificationStore.getState().notifications).toEqual([]);
  });
});
