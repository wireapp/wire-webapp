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
import '@testing-library/jest-dom/vitest';
import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactTestSetup';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import ko from 'knockout';
import {container} from 'tsyringe';
import {noop} from 'noop-esm';
import {maybe, task} from 'true-myth';
import {createStore, type StoreApi} from 'zustand/vanilla';

import type {MeetingStoreState} from '../meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../meetingStore/meetingStoreProvider';
import {meetingSubmitErrors} from '../meetingSubmitErrors';
import {meetingPasswordConfirmationRequiredKey} from '../shared/validation/meetingPasswordValidation';
import type {MeetingSeries} from '../types/meetingSeries';
import {ConversationState} from '../../../repositories/conversation/conversationState';
import {User} from '../../../repositories/entity/user/user';
import {TeamState} from '../../../repositories/team/teamState';
import {teamStateToken} from '../../../repositories/team/teamStateToken';
import {UserState} from '../../../repositories/user/userState';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {KEY} from '../../../util/keyboardUtil';
import {translateForTest} from '../../../util/test/translateForTest';

import {ScheduleMeetingModal} from './scheduleMeetingModal';
import {useScheduleMeetingModal} from './useScheduleMeetingModal';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

const clock = createDeterministicClock({
  initialUnixEpochMicroseconds: BigInt(Date.parse('2026-08-12T10:00:00Z')) * 1_000n,
});

function createDeferred<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

const createMeetingStore = (
  scheduleMeeting: MeetingStoreState['scheduleMeeting'],
  updateMeeting: MeetingStoreState['updateMeeting'] = vi
    .fn()
    .mockReturnValue(task.reject(meetingSubmitErrors.updateFailed)),
): StoreApi<MeetingStoreState> => {
  return createStore<MeetingStoreState>(() => {
    return {
      meetingSeries: [],
      isLoading: false,
      hasLoadError: false,
      loadMeetings: vi.fn().mockResolvedValue(undefined),
      scheduleMeeting,
      meetNowMeeting: vi.fn().mockReturnValue(task.reject(meetingSubmitErrors.createFailed)),
      updateMeeting,
      loadMeetingForEdit: vi.fn().mockReturnValue(task.reject(meetingSubmitErrors.updateFailed)),
      deleteMeetingForMe: vi.fn().mockReturnValue(task.resolve(undefined)),
      deleteMeetingForAll: vi.fn().mockReturnValue(task.resolve(undefined)),
      removeMeetingByQualifiedId: vi.fn(),
      syncMeetingByQualifiedId: vi.fn().mockReturnValue(task.reject('meetingNotFound')),
      rotateMeetingLink: vi.fn(),
    };
  });
};

let setMeetingsPremiumEnabled: (enabled: boolean) => void = noop;
const setupContainerMocks = (isPremiumEnabled = false): void => {
  const selfUser = new User('self-id', 'example.com', translateForTest);
  const conversationState = {findConversation: vi.fn().mockReturnValue(undefined)} as unknown as ConversationState;
  const userState = {
    self: ko.observable(selfUser),
    connectedUsers: ko.pureComputed(() => {
      return [] as User[];
    }),
  } as unknown as UserState;
  const meetingsPremiumEnabled = ko.observable(isPremiumEnabled);
  setMeetingsPremiumEnabled = meetingsPremiumEnabled;
  const teamState = {
    isTeam: ko.pureComputed(() => {
      return false;
    }),
    teamUsers: ko.pureComputed(() => {
      return [] as User[];
    }),
    isMeetingsPremiumEnabled: meetingsPremiumEnabled,
  } as unknown as TeamState;

  vi.spyOn(container, 'resolve').mockImplementation(token => {
    if (token === ConversationState) return conversationState;
    if (token === UserState) return userState;
    if (token === TeamState || token === teamStateToken) return teamState;
    throw new Error(`Unexpected container token: ${String(token)}`);
  });
};

type RenderModalResult = {fireAndForgetInvoker: FireAndForgetInvoker};
const renderModal = (
  scheduleMeeting = vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
  isPremiumEnabled = false,
  updateMeeting?: MeetingStoreState['updateMeeting'],
): RenderModalResult => {
  setupContainerMocks(isPremiumEnabled);
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const store = createMeetingStore(scheduleMeeting, updateMeeting);
  const mainViewModel = {
    content: {
      repositories: {
        conversation: {
          findConversation: vi.fn(),
          getAllGroupConversations: () => {
            return [];
          },
        },
        search: {
          searchByName: async () => {
            return [];
          },
          searchUserInSet: () => {
            return [];
          },
        },
        team: {
          filterExternals: async (users: User[]) => {
            return users;
          },
          filterRemoteDomainUsers: async (users: User[]) => {
            return users;
          },
        },
      },
    },
  };

  render(
    <ThemeProvider>
      {createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          clock,
          mainViewModel: mainViewModel as never,
          fireAndForgetInvoker,
        }),
      )({
        children: (
          <MeetingStoreProvider store={store}>
            <ScheduleMeetingModal />
          </MeetingStoreProvider>
        ),
      })}
    </ThemeProvider>,
  );

  act(() => {
    useScheduleMeetingModal.getState().openCreate(clock);
  });

  return {fireAndForgetInvoker};
};

describe('ScheduleMeetingModal', () => {
  it('preserves the date and selected times while replacing the year one digit at a time', async () => {
    const user = userEvent.setup();
    renderModal();
    const initialStart = new Date(2026, 7, 12, 13, 30);
    const initialEnd = new Date(2026, 7, 12, 15, 0);
    act(() => {
      useScheduleMeetingModal.getState().setStart(maybe.just(initialStart));
      useScheduleMeetingModal.getState().setEnd(maybe.just(initialEnd));
    });
    const yearSegment = screen.getByRole('spinbutton', {name: /year/i});
    act(() => {
      yearSegment.focus();
    });

    for (const [digit, year] of [
      ['2', 2],
      ['0', 20],
      ['2', 202],
      ['7', 2027],
    ] as const) {
      await user.keyboard(digit);
      expect(screen.getByRole('spinbutton', {name: /month/i})).toHaveAttribute('aria-valuenow', '8');
      expect(screen.getByRole('spinbutton', {name: /day/i})).toHaveAttribute('aria-valuenow', '12');
      expect(yearSegment).toHaveAttribute('aria-valuenow', String(year));
      const {start, end} = useScheduleMeetingModal.getState().formState;
      expect(start.isJust).toBe(true);
      expect(end.isJust).toBe(true);
      const startDate = start.unwrapOr(initialStart);
      const endDate = end.unwrapOr(initialEnd);
      expect(startDate.getFullYear()).toBe(year);
      expect(startDate.getMonth()).toBe(7);
      expect(startDate.getDate()).toBe(12);
      expect([startDate.getHours(), startDate.getMinutes()]).toEqual([13, 30]);
      expect([endDate.getHours(), endDate.getMinutes()]).toEqual([15, 0]);
      expect(endDate.getTime() - startDate.getTime()).toBe(initialEnd.getTime() - initialStart.getTime());
    }
  });

  it('moves focus through the date segments, calendar button and start-time control in both directions', async () => {
    const user = userEvent.setup();
    renderModal();
    const segments = screen.getAllByRole('spinbutton');
    const firstSegment = segments[0];
    act(() => {
      firstSegment.focus();
    });
    for (const segment of segments.slice(1)) {
      await user.tab();
      expect(segment).toHaveFocus();
    }
    await user.tab();
    const calendarButton = screen.getByRole('button', {name: /openCalendarAriaLabel/});
    expect(calendarButton).toHaveFocus();
    await user.tab();
    expect(
      document.activeElement?.contains(screen.getByRole('combobox', {name: 'meetings.scheduleModal.startsLabel'})),
    ).toBe(true);
    await user.tab({shift: true});
    expect(calendarButton).toHaveFocus();
    for (const segment of segments.toReversed()) {
      await user.tab({shift: true});
      expect(segment).toHaveFocus();
    }
  });
  it('requires confirmation after submit and clears the error when it matches', () => {
    useScheduleMeetingModal.getState().openCreate(clock);
    useScheduleMeetingModal.getState().setPassword('ValidPassword1!');
    expect(useScheduleMeetingModal.getState().errors.passwordConfirmation).toBeUndefined();
    expect(useScheduleMeetingModal.getState().validate(clock).passwordConfirmation).toBe(
      meetingPasswordConfirmationRequiredKey,
    );
    useScheduleMeetingModal.getState().setPasswordConfirmation('ValidPassword1!');
    expect(useScheduleMeetingModal.getState().errors.passwordConfirmation).toBeUndefined();
    useScheduleMeetingModal.getState().reset(clock);
  });
  afterEach(() => {
    act(() => {
      useScheduleMeetingModal.getState().close();
      useScheduleMeetingModal.getState().reset(clock);
    });
    vi.restoreAllMocks();
  });

  it('focuses the title and closes when Escape is pressed after opening', () => {
    renderModal();

    const title = screen.getByTestId('schedule-meeting-title');
    expect(title).toHaveFocus();

    fireEvent.keyDown(title, {key: KEY.ESC});

    expect(useScheduleMeetingModal.getState().isOpen).toBe(false);
  });

  it('stays open when the overlay is clicked', () => {
    renderModal();

    fireEvent.click(screen.getByRole('dialog'));

    expect(useScheduleMeetingModal.getState().isOpen).toBe(true);
  });

  it('closes when the close button is clicked', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', {name: 'meetings.scheduleModal.closeAriaLabel'}));

    expect(useScheduleMeetingModal.getState().isOpen).toBe(false);
  });

  it('stays open when Escape is pressed while submission is pending', async () => {
    const deferred = createDeferred<{failedToAdd: User[]}>();
    const scheduleMeeting = vi.fn().mockReturnValue(
      task.tryOrElse(
        () => {
          return meetingSubmitErrors.createFailed;
        },
        () => {
          return deferred.promise;
        },
      ),
    );
    const {fireAndForgetInvoker} = renderModal(scheduleMeeting);

    act(() => {
      useScheduleMeetingModal.getState().setTitle('Standup');
      useScheduleMeetingModal.getState().setStart(maybe.just(new Date('2026-08-13T10:00:00Z')));
      useScheduleMeetingModal.getState().setEnd(maybe.just(new Date('2026-08-13T11:00:00Z')));
    });
    const submitButton = screen.getByRole('button', {name: 'meetings.action.scheduleMeeting'});
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(submitButton).toBeDisabled();
    });
    fireEvent.keyDown(screen.getByTestId('schedule-meeting-title'), {key: KEY.ESC});

    expect(useScheduleMeetingModal.getState().isOpen).toBe(true);

    deferred.resolve({failedToAdd: []});
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
  });

  it('completes scheduling when premium is disabled before a generated link returns', async () => {
    const deferred = createDeferred<{failedToAdd: User[]; link: string; hasPassword: boolean}>();
    const scheduleMeeting = vi.fn().mockReturnValue(
      task.tryOrElse(
        () => {
          return meetingSubmitErrors.createFailed;
        },
        () => {
          return deferred.promise;
        },
      ),
    );
    const {fireAndForgetInvoker} = renderModal(scheduleMeeting, true);

    act(() => {
      useScheduleMeetingModal.getState().setTitle('Standup');
      useScheduleMeetingModal.getState().setStart(maybe.just(new Date('2026-08-13T10:00:00Z')));
      useScheduleMeetingModal.getState().setEnd(maybe.just(new Date('2026-08-13T11:00:00Z')));
    });
    fireEvent.click(screen.getByRole('button', {name: 'meetings.action.scheduleMeeting'}));

    await waitFor(() => {
      expect(scheduleMeeting).toHaveBeenCalledTimes(1);
    });
    act(() => {
      setMeetingsPremiumEnabled(false);
    });

    deferred.resolve({failedToAdd: [], link: 'https://wire.example/meeting', hasPassword: false});
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useScheduleMeetingModal.getState().isOpen).toBe(false);
  });

  it('does not submit draft email invitees after premium is disabled', async () => {
    const scheduleMeeting = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const {fireAndForgetInvoker} = renderModal(scheduleMeeting, true);

    act(() => {
      useScheduleMeetingModal.getState().setTitle('Standup');
      useScheduleMeetingModal.getState().setStart(maybe.just(new Date('2026-08-13T10:00:00Z')));
      useScheduleMeetingModal.getState().setEnd(maybe.just(new Date('2026-08-13T11:00:00Z')));
      useScheduleMeetingModal.getState().setInvitedEmails(['guest@example.com']);
      setMeetingsPremiumEnabled(false);
    });

    fireEvent.click(screen.getByRole('button', {name: 'meetings.action.scheduleMeeting'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(scheduleMeeting).toHaveBeenCalledTimes(1);
    expect(scheduleMeeting.mock.calls[0][0].invitedEmails).toEqual([]);
  });

  it('preserves original email invitees when editing after premium is disabled', async () => {
    const updateMeeting = vi.fn().mockReturnValue(task.resolve({failedToAdd: []}));
    const {fireAndForgetInvoker} = renderModal(undefined, true, updateMeeting);
    const meetingId = {id: 'meeting-id', domain: 'example.com'};

    act(() => {
      const state = useScheduleMeetingModal.getState();
      state.openEdit(
        {qualified_id: meetingId} as MeetingSeries,
        {
          ...state.formState,
          title: 'Standup',
          start: maybe.just(new Date('2026-08-13T10:00:00Z')),
          end: maybe.just(new Date('2026-08-13T11:00:00Z')),
          invitedEmails: ['original@example.com'],
        },
        meetingId,
        [],
      );
      useScheduleMeetingModal.getState().setInvitedEmails(['draft@example.com']);
      setMeetingsPremiumEnabled(false);
    });

    fireEvent.click(screen.getByRole('button', {name: 'meetings.scheduleModal.confirmChanges'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(updateMeeting).toHaveBeenCalledTimes(1);
    expect(updateMeeting.mock.calls[0][0].invitedEmails).toEqual(['original@example.com']);
    expect(updateMeeting.mock.calls[0][0].originalInvitedEmails).toEqual(['original@example.com']);
  });
});
