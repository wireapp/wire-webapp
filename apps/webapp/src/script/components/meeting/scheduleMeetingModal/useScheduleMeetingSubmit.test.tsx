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

import type {ReactNode} from 'react';

import {act, renderHook} from '@testing-library/react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {AddUsersFailureReasons} from '../../../core/conversation';
import {GROUP_CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {maybe, task} from 'true-myth';
import {createStore, type StoreApi} from 'zustand/vanilla';

import type {MeetingStoreState} from '../meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../meetingStore/meetingStoreProvider';
import {meetingSubmitErrors} from '../meetingSubmitErrors';
import {PrimaryModal, removeCurrentModal, usePrimaryModalState} from '../../modals/primaryModal';
import {Conversation} from '../../../repositories/entity/conversation';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import type {MainViewModel} from '../../../viewModel/mainViewModel';
import {translateForTest} from '../../../util/test/translateForTest';

import {useScheduleMeetingSubmit} from './useScheduleMeetingSubmit';
import {useScheduleMeetingModal} from './useScheduleMeetingModal';
import {
  type ScheduleMeetingSubmitResult,
  scheduleMeetingSubmitResults,
  wasScheduleMeetingPersisted,
} from './scheduleMeetingTypes';

const fixedNow = new Date('2026-06-16T09:00:00.000Z');
const futureStartDate = new Date('2026-06-16T10:00:00.000Z');
const futureEndDate = new Date('2026-06-16T11:00:00.000Z');

const clock = createDeterministicClock({
  initialUnixEpochMicroseconds: BigInt(fixedNow.getTime()) * 1_000n,
});

const formState = {
  title: 'Weekly sync',
  start: maybe.just(futureStartDate),
  end: maybe.just(futureEndDate),
  recurrence: 'doesNotRepeat' as const,
  selectedUsers: [],
  invitedEmails: [],
  participantsFilter: '',
  password: '',
  passwordConfirmation: '',
};

const scheduleCommand = {
  title: 'Weekly sync',
  start: futureStartDate,
  end: futureEndDate,
  recurrence: 'doesNotRepeat' as const,
  selectedUsers: [],
  invitedEmails: [],
};

const updateCommand = {
  meetingId: {id: 'meeting-id', domain: 'example.com'},
  title: 'Weekly sync',
  start: futureStartDate,
  end: futureEndDate,
  originalTitle: 'Weekly sync',
  originalStart: futureStartDate,
  originalEnd: futureEndDate,
  recurrence: 'doesNotRepeat' as const,
  originalRecurrence: 'doesNotRepeat' as const,
  selectedUsers: [],
  originalSelectedUsers: [],
  invitedEmails: [],
  originalInvitedEmails: [],
  qualifiedConversation: maybe.just({id: 'conversation-id', domain: 'example.com'}),
};

const createMainViewModel = ({
  renameConversation = jest.fn().mockResolvedValue(undefined),
  safeGetConversationById = jest.fn().mockReturnValue(task.reject(new Error('unused'))),
}: {
  renameConversation?: jest.Mock;
  safeGetConversationById?: jest.Mock;
} = {}): MainViewModel => {
  return {
    content: {
      repositories: {
        conversation: {
          renameConversation,
          safeGetConversationById,
        },
      },
    },
  } as unknown as MainViewModel;
};

const createMeetingStore = ({
  loadMeetings = jest.fn().mockResolvedValue(undefined),
  scheduleMeeting = jest.fn().mockReturnValue(
    task.resolve({
      failedToAdd: [],
      qualifiedMeetingId: {id: 'meeting-id', domain: 'example.com'},
      link: 'meeting-link',
      hasPassword: false,
    }),
  ),
  updateMeeting = jest.fn().mockReturnValue(task.resolve({failedToAdd: []})),
}: Partial<
  Pick<MeetingStoreState, 'loadMeetings' | 'scheduleMeeting' | 'updateMeeting'>
> = {}): StoreApi<MeetingStoreState> => {
  return createStore<MeetingStoreState>(() => {
    return {
      meetingSeries: [],
      isLoading: false,
      hasLoadError: false,
      loadMeetings,
      scheduleMeeting,
      rotateMeetingLink: jest.fn(),
      meetNowMeeting: jest.fn().mockReturnValue(task.resolve({failedToAdd: []})),
      updateMeeting,
      deleteMeetingForMe: jest.fn().mockReturnValue(task.resolve(undefined)),
      deleteMeetingForAll: jest.fn().mockReturnValue(task.resolve(undefined)),
      removeMeetingByQualifiedId: jest.fn(),
      syncMeetingByQualifiedId: jest.fn().mockReturnValue(task.reject('meetingNotFound')),
      loadMeetingForEdit: jest.fn().mockReturnValue(task.reject(meetingSubmitErrors.updateFailed)),
    };
  });
};

const createWrapper = (
  store: ReturnType<typeof createMeetingStore>,
  mainViewModel: MainViewModel = createMainViewModel(),
) => {
  return ({children}: {children: ReactNode}) => {
    const RootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        translate: translateForTest,
        clock,
        mainViewModel,
      }),
    );

    return (
      <RootProviderWrapper>
        <MeetingStoreProvider store={store}>{children}</MeetingStoreProvider>
      </RootProviderWrapper>
    );
  };
};

describe('useScheduleMeetingSubmit', () => {
  beforeEach(() => {
    removeCurrentModal();
    useScheduleMeetingModal.getState().reset(clock);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not refresh meetings after a successful submit', async () => {
    const loadMeetings = jest.fn().mockResolvedValue(undefined);
    const scheduleMeeting = jest.fn().mockReturnValue(
      task.resolve({
        failedToAdd: [],
        qualifiedMeetingId: {id: 'meeting-id', domain: 'example.com'},
        link: 'meeting-link',
        hasPassword: false,
      }),
    );
    const store = createMeetingStore({loadMeetings, scheduleMeeting});

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.submitFailed;
    await act(async () => {
      submitResult = await result.current.submit(formState);
    });

    expect(submitResult).toBe(scheduleMeetingSubmitResults.succeeded);
    expect(scheduleMeeting).toHaveBeenCalledWith(scheduleCommand);
    expect(loadMeetings).not.toHaveBeenCalled();
    expect(usePrimaryModalState.getState().currentModalContent.titleText).toBe('meetings.meetingLink.title');
  });

  it('returns setupFailed and refreshes meetings after a partial create failure', async () => {
    const loadMeetings = jest.fn().mockResolvedValue(undefined);
    const scheduleMeeting = jest.fn().mockReturnValue(task.reject(meetingSubmitErrors.addParticipantsFailed));
    const store = createMeetingStore({loadMeetings, scheduleMeeting});

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.submitFailed;
    await act(async () => {
      submitResult = await result.current.submit(formState);
    });

    expect(submitResult).toBe(scheduleMeetingSubmitResults.setupFailed);
    expect(wasScheduleMeetingPersisted(submitResult)).toBe(true);
    expect(loadMeetings).toHaveBeenCalledTimes(1);
  });

  it('does not show a link after a partial create success', async () => {
    const scheduleMeeting = jest.fn().mockReturnValue(
      task.resolve({
        failedToAdd: [{users: [], backends: [], reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS}],
        qualifiedMeetingId: {id: 'meeting-id', domain: 'example.com'},
        link: 'meeting-link',
        hasPassword: false,
      }),
    );
    const store = createMeetingStore({scheduleMeeting});

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.succeeded;
    await act(async () => {
      submitResult = await result.current.submit(formState);
    });

    expect(submitResult).toBe(scheduleMeetingSubmitResults.setupFailed);
    expect(usePrimaryModalState.getState().currentModalContent.titleText).not.toBe('meetings.meetingLink.title');
  });

  it.each([meetingSubmitErrors.removeParticipantsFailed, meetingSubmitErrors.emailRemovedButUpdateFailed])(
    'returns setupFailed and refreshes meetings after %s',
    async error => {
      const loadMeetings = jest.fn().mockResolvedValue(undefined);
      const updateMeeting = jest.fn().mockReturnValue(task.reject(error));
      const store = createMeetingStore({loadMeetings, updateMeeting});

      useScheduleMeetingModal.getState().openEdit(
        {
          title: formState.title,
          qualified_id: {id: 'meeting-id', domain: 'example.com'},
          qualified_creator: {id: 'creator-id', domain: 'example.com'},
          qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
          series_start_date: '2026-06-16T10:00:00.000Z',
          series_end_date: '2026-06-16T11:00:00.000Z',
          duration_ms: 3_600_000,
          recurrence: 'doesNotRepeat',
          conversation_id: 'conversation-id',
          tzid: 'Europe/Berlin',
          has_password: false,
          invited_emails: [],
        },
        formState,
        {id: 'conversation-id', domain: 'example.com'},
        [],
      );

      const {result} = renderHook(
        () => {
          return useScheduleMeetingSubmit();
        },
        {wrapper: createWrapper(store)},
      );

      let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.submitFailed;
      await act(async () => {
        submitResult = await result.current.submit(formState);
      });

      expect(submitResult).toBe(scheduleMeetingSubmitResults.setupFailed);
      expect(wasScheduleMeetingPersisted(submitResult)).toBe(true);
      expect(updateMeeting).toHaveBeenCalledWith(updateCommand);
      expect(loadMeetings).toHaveBeenCalledTimes(1);
    },
  );

  it('returns submitFailed and does not refresh meetings when create fails before server state changes', async () => {
    const loadMeetings = jest.fn().mockResolvedValue(undefined);
    const scheduleMeeting = jest.fn().mockReturnValue(task.reject(meetingSubmitErrors.createFailed));
    const store = createMeetingStore({loadMeetings, scheduleMeeting});

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.submitFailed;
    await act(async () => {
      submitResult = await result.current.submit(formState);
    });

    expect(submitResult).toBe(scheduleMeetingSubmitResults.submitFailed);
    expect(wasScheduleMeetingPersisted(submitResult)).toBe(false);
    expect(loadMeetings).not.toHaveBeenCalled();
  });

  it('fails closed when original edit times are missing', async () => {
    const updateMeeting = jest.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const store = createMeetingStore({updateMeeting});

    openEditMeetingModal();
    useScheduleMeetingModal.setState({originalStart: maybe.nothing(), originalEnd: maybe.nothing()});

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.succeeded;
    await act(async () => {
      submitResult = await result.current.submit(formState);
    });

    expect(submitResult).toBe(scheduleMeetingSubmitResults.submitFailed);
    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it('keeps fetched email invitees as the original edit selection', () => {
    const invitedEmails = ['guest@example.com'];
    useScheduleMeetingModal.getState().openEdit(
      {
        title: formState.title,
        qualified_id: {id: 'meeting-id', domain: 'example.com'},
        qualified_creator: {id: 'creator-id', domain: 'example.com'},
        qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
        series_start_date: '2026-06-16T10:00:00.000Z',
        series_end_date: '2026-06-16T11:00:00.000Z',
        duration_ms: 3_600_000,
        recurrence: 'doesNotRepeat',
        conversation_id: 'conversation-id',
        tzid: 'Europe/Berlin',
        has_password: false,
        invited_emails: [],
      },
      {...formState, invitedEmails},
      {id: 'conversation-id', domain: 'example.com'},
      [],
    );
    expect(useScheduleMeetingModal.getState().originalInvitedEmails).toEqual(invitedEmails);
  });

  const openEditMeetingModal = ({
    seriesStartDate = '2026-06-16T10:00:00.000Z',
    seriesEndDate = '2026-06-16T11:00:00.000Z',
  }: {
    seriesStartDate?: string;
    seriesEndDate?: string;
  } = {}): void => {
    useScheduleMeetingModal.getState().openEdit(
      {
        title: formState.title,
        qualified_id: {id: 'meeting-id', domain: 'example.com'},
        qualified_creator: {id: 'creator-id', domain: 'example.com'},
        qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
        series_start_date: seriesStartDate,
        series_end_date: seriesEndDate,
        duration_ms: 3_600_000,
        recurrence: 'doesNotRepeat',
        conversation_id: 'conversation-id',
        tzid: 'Europe/Berlin',
        has_password: false,
        invited_emails: [],
      },
      formState,
      {id: 'conversation-id', domain: 'example.com'},
      [],
    );
  };

  it('snapshots original edit times from the upcoming form instance', async () => {
    const updateMeeting = jest.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const store = createMeetingStore({updateMeeting});

    openEditMeetingModal({
      seriesStartDate: '2026-06-16T09:00:00.000Z',
      seriesEndDate: '2026-06-16T10:00:00.000Z',
    });

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    await act(async () => {
      await result.current.submit(formState);
    });

    expect(updateMeeting).toHaveBeenCalledWith(updateCommand);
  });

  it('shows rename retry modal and refreshes meetings when conversation rename fails after update', async () => {
    const primaryModalShow = jest.spyOn(PrimaryModal, 'show').mockImplementation(jest.fn());
    const loadMeetings = jest.fn().mockResolvedValue(undefined);
    const updateMeeting = jest.fn().mockReturnValue(task.reject(meetingSubmitErrors.conversationRenameFailed));
    const store = createMeetingStore({loadMeetings, updateMeeting});

    openEditMeetingModal();

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {wrapper: createWrapper(store)},
    );

    let submitResult: ScheduleMeetingSubmitResult = scheduleMeetingSubmitResults.submitFailed;
    await act(async () => {
      submitResult = await result.current.submit(formState);
    });

    expect(submitResult).toBe(scheduleMeetingSubmitResults.setupFailed);
    expect(wasScheduleMeetingPersisted(submitResult)).toBe(true);
    expect(loadMeetings).toHaveBeenCalledTimes(1);
    expect(updateMeeting).toHaveBeenCalledWith(updateCommand);
    expect(primaryModalShow).toHaveBeenCalledWith(
      PrimaryModal.type.CONFIRM,
      expect.objectContaining({
        text: {
          title: translateForTest('meetings.scheduleModal.error.conversationRenameFailedTitle'),
          message: translateForTest('meetings.scheduleModal.error.conversationRenameFailed'),
        },
      }),
      undefined,
      translateForTest,
    );
  });

  it('retries rename only from the confirm primary action without calling updateMeeting again', async () => {
    const primaryModalShow = jest.spyOn(PrimaryModal, 'show').mockImplementation(jest.fn());
    const loadMeetings = jest.fn().mockResolvedValue(undefined);
    const updateMeeting = jest.fn().mockReturnValue(task.reject(meetingSubmitErrors.conversationRenameFailed));
    const store = createMeetingStore({loadMeetings, updateMeeting});

    const conversation = new Conversation(
      'conversation-id',
      'example.com',
      CONVERSATION_PROTOCOL.MLS,
      translateForTest,
    );
    conversation.name('Stale call name');
    conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);

    const renameConversation = jest.fn().mockResolvedValue(undefined);
    const safeGetConversationById = jest.fn().mockReturnValue(task.resolve(conversation));
    const mainViewModel = createMainViewModel({renameConversation, safeGetConversationById});

    openEditMeetingModal();

    const {result} = renderHook(
      () => {
        return useScheduleMeetingSubmit();
      },
      {
        wrapper: createWrapper(store, mainViewModel),
      },
    );

    await act(async () => {
      await result.current.submit(formState);
    });

    expect(updateMeeting).toHaveBeenCalledTimes(1);

    const modalOptions = primaryModalShow.mock.calls[0][1];
    await act(async () => {
      if (modalOptions.primaryAction?.action) {
        await modalOptions.primaryAction.action();
      }
    });

    expect(updateMeeting).toHaveBeenCalledTimes(1);
    expect(safeGetConversationById).toHaveBeenCalledWith({id: 'conversation-id', domain: 'example.com'});
    expect(renameConversation).toHaveBeenCalledWith(conversation, 'Weekly sync');
  });
});
