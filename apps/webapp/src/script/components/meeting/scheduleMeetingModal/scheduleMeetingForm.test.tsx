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
import '../../../../../test/vitest/teamStateTestSetup';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {describe, expect, it, type Mock, vi} from 'vitest';
import {Maybe, maybe} from 'true-myth';

import type {User} from '../../../repositories/entity/user/user';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import type {MainViewModel} from '../../../viewModel/mainViewModel';
import {translateForTest} from '../../../util/test/translateForTest';
import {FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import {TeamState} from '../../../repositories/team/teamState';
import {container} from 'tsyringe';

import {ScheduleMeetingForm} from './scheduleMeetingForm';
import {emptyScheduleMeetingFormErrors} from './scheduleMeetingValidationTypes';

const renderScheduleMeetingForm = ({
  end = maybe.just(new Date(2026, 8, 24, 14, 0)),
  mode = 'create',
  onEndChange = vi.fn(),
  onStartChange = vi.fn(),
  start = maybe.just(new Date(2026, 8, 24, 13, 0)),
}: {
  end?: Maybe<Date>;
  mode?: 'create' | 'edit';
  onEndChange?: Mock;
  onStartChange?: Mock;
  start?: Maybe<Date>;
}): void => {
  const mainViewModel = {
    content: {
      repositories: {
        conversation: {
          getAllGroupConversations: () => {
            return [];
          },
        },
        search: {},
        team: {},
      },
    },
  };
  const clock = createDeterministicClock({
    initialUnixEpochMicroseconds: BigInt(new Date(2026, 8, 24, 12, 49).getTime()) * 1_000n,
  });

  render(
    <ThemeProvider>
      {createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          mainViewModel: mainViewModel as unknown as MainViewModel,
          clock,
        }),
      )({
        children: (
          <ScheduleMeetingForm
            isOpen={false}
            mode={mode}
            formState={{
              title: '',
              start,
              end,
              recurrence: 'doesNotRepeat',
              selectedUsers: [],
              invitedEmails: [],
              participantsFilter: '',
              password: '',
              passwordConfirmation: '',
            }}
            errors={emptyScheduleMeetingFormErrors()}
            onTitleChange={vi.fn()}
            onStartChange={onStartChange}
            onEndChange={onEndChange}
            onRecurrenceChange={vi.fn()}
            onSelectedUsersChange={vi.fn()}
            onParticipantsFilterChange={vi.fn()}
            selfUser={{} as User}
          />
        ),
      })}
    </ThemeProvider>,
  );
};

describe('ScheduleMeetingForm', () => {
  it('shows the password form only when meetingsPremium is enabled', () => {
    container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.DISABLED}});
    renderScheduleMeetingForm({});
    expect(screen.queryByText('meetings.meetingLink.title')).toBeNull();
  });

  it('shows the password form when meetingsPremium is enabled', () => {
    container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.ENABLED}});
    renderScheduleMeetingForm({});
    expect(screen.getByText('meetings.meetingLink.title')).toBeInTheDocument();
  });

  it('disables browser autocomplete for the meeting title', () => {
    const mainViewModel = {
      content: {
        repositories: {
          conversation: {
            getAllGroupConversations: () => {
              return [];
            },
          },
          search: {},
          team: {},
        },
      },
    };

    const {rerender} = render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(
          createRootContextValueForTest({
            translate: translateForTest,
            mainViewModel: mainViewModel as unknown as MainViewModel,
          }),
        )({
          children: (
            <ScheduleMeetingForm
              isOpen={false}
              mode="create"
              formState={{
                title: '',
                start: maybe.nothing(),
                end: maybe.nothing(),
                recurrence: 'doesNotRepeat',
                selectedUsers: [],
                invitedEmails: [],
                participantsFilter: '',
                password: '',
                passwordConfirmation: '',
              }}
              errors={{...emptyScheduleMeetingFormErrors(), title: undefined}}
              onTitleChange={vi.fn()}
              onStartChange={vi.fn()}
              onEndChange={vi.fn()}
              onRecurrenceChange={vi.fn()}
              onSelectedUsersChange={vi.fn()}
              onParticipantsFilterChange={vi.fn()}
              selfUser={{} as User}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(screen.getByTestId('schedule-meeting-title')).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByTestId('schedule-meeting-date')).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', {name: translateForTest('meetings.scheduleModal.startsLabel')}),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', {name: translateForTest('meetings.scheduleModal.endsLabel')}),
    ).toBeInTheDocument();

    const titleInput = screen.getByTestId('schedule-meeting-title');
    rerender(
      <ThemeProvider>
        {createRootProviderWrapperForTest(
          createRootContextValueForTest({
            translate: translateForTest,
            mainViewModel: mainViewModel as unknown as MainViewModel,
          }),
        )({
          children: (
            <ScheduleMeetingForm
              isOpen
              mode="create"
              formState={{
                title: '',
                start: maybe.nothing(),
                end: maybe.nothing(),
                recurrence: 'doesNotRepeat',
                selectedUsers: [],
                invitedEmails: [],
                participantsFilter: '',
                password: '',
                passwordConfirmation: '',
              }}
              errors={{...emptyScheduleMeetingFormErrors(), title: undefined}}
              onTitleChange={vi.fn()}
              onStartChange={vi.fn()}
              onEndChange={vi.fn()}
              onRecurrenceChange={vi.fn()}
              onSelectedUsersChange={vi.fn()}
              onParticipantsFilterChange={vi.fn()}
              selfUser={{} as User}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(titleInput).toHaveFocus();
  });

  it('renders the end-time validation error next to the end-time field', () => {
    const mainViewModel = {
      content: {
        repositories: {
          conversation: {
            getAllGroupConversations: () => {
              return [];
            },
          },
          search: {},
          team: {},
        },
      },
    };

    render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(
          createRootContextValueForTest({
            translate: translateForTest,
            mainViewModel: mainViewModel as unknown as MainViewModel,
          }),
        )({
          children: (
            <ScheduleMeetingForm
              isOpen={false}
              mode="create"
              formState={{
                title: '',
                start: maybe.just(new Date(2026, 5, 16, 15, 0)),
                end: maybe.just(new Date(2026, 5, 16, 14, 0)),
                recurrence: 'doesNotRepeat',
                selectedUsers: [],
                invitedEmails: [],
                participantsFilter: '',
                password: '',
                passwordConfirmation: '',
              }}
              errors={{
                ...emptyScheduleMeetingFormErrors(),
                endBeforeStart: translateForTest('meetings.scheduleModal.error.endBeforeStart'),
              }}
              onTitleChange={vi.fn()}
              onStartChange={vi.fn()}
              onEndChange={vi.fn()}
              onRecurrenceChange={vi.fn()}
              onSelectedUsersChange={vi.fn()}
              onParticipantsFilterChange={vi.fn()}
              selfUser={{} as User}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(screen.getByTestId('schedule-meeting-end-time-error')).toHaveTextContent(
      'meetings.scheduleModal.error.endBeforeStart',
    );
  });

  it('rounds a cleared start time up to the next available interval', async () => {
    const user = userEvent.setup();
    const onStartChange = vi.fn();
    const mainViewModel = {
      content: {
        repositories: {
          conversation: {
            getAllGroupConversations: () => {
              return [];
            },
          },
          search: {},
          team: {},
        },
      },
    };
    const clock = createDeterministicClock({
      initialUnixEpochMicroseconds: BigInt(new Date(2026, 8, 24, 12, 49).getTime()) * 1_000n,
    });

    render(
      <ThemeProvider>
        {createRootProviderWrapperForTest(
          createRootContextValueForTest({
            translate: translateForTest,
            mainViewModel: mainViewModel as unknown as MainViewModel,
            clock,
          }),
        )({
          children: (
            <ScheduleMeetingForm
              isOpen={false}
              mode="create"
              formState={{
                title: '',
                start: maybe.nothing(),
                end: maybe.nothing(),
                recurrence: 'doesNotRepeat',
                selectedUsers: [],
                invitedEmails: [],
                participantsFilter: '',
                password: '',
                passwordConfirmation: '',
              }}
              errors={emptyScheduleMeetingFormErrors()}
              onTitleChange={vi.fn()}
              onStartChange={onStartChange}
              onEndChange={vi.fn()}
              onRecurrenceChange={vi.fn()}
              onSelectedUsersChange={vi.fn()}
              onParticipantsFilterChange={vi.fn()}
              selfUser={{} as User}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', {name: /meetings\.scheduleModal\.openCalendarAriaLabel/}));
    await user.click(screen.getByRole('button', {name: /^Today,/}));

    const [selectedStart] = onStartChange.mock.calls[0];
    const selectedStartDate = selectedStart.unwrapOr(null);
    expect(selectedStartDate).toEqual(expect.any(Date));
    expect(selectedStartDate?.getHours()).toBe(13);
    expect(selectedStartDate?.getMinutes()).toBe(0);
  });

  it('updates the start time date while preserving its time', async () => {
    const user = userEvent.setup();
    const onStartChange = vi.fn();
    renderScheduleMeetingForm({onStartChange});

    await user.click(screen.getByRole('button', {name: /meetings\.scheduleModal\.openCalendarAriaLabel/}));
    await user.click(screen.getByRole('button', {name: /Friday, September 25, 2026/}));

    expect(onStartChange).toHaveBeenCalledWith(maybe.just(new Date(2026, 8, 25, 13, 0)));
  });

  it('allows selecting a past start time while editing', async () => {
    const user = userEvent.setup();
    const onStartChange = vi.fn();
    renderScheduleMeetingForm({
      mode: 'edit',
      onStartChange,
      start: maybe.just(new Date(2026, 8, 25, 10, 0)),
    });

    await user.click(screen.getByRole('button', {name: /meetings\.scheduleModal\.openCalendarAriaLabel/}));
    await user.click(screen.getByRole('button', {name: /Thursday, September 24, 2026/}));

    expect(onStartChange).toHaveBeenCalledWith(maybe.just(new Date(2026, 8, 24, 10, 0)));
  });

  it('updates the start time while preserving its date', async () => {
    const user = userEvent.setup();
    const onStartChange = vi.fn();
    renderScheduleMeetingForm({onStartChange});

    await user.click(screen.getByRole('combobox', {name: translateForTest('meetings.scheduleModal.startsLabel')}));
    await user.click(screen.getByRole('option', {name: /2:15/}));

    expect(onStartChange).toHaveBeenCalledWith(maybe.just(new Date(2026, 8, 24, 14, 15)));
  });

  it('updates the end time while preserving the start date', async () => {
    const user = userEvent.setup();
    const onEndChange = vi.fn();
    renderScheduleMeetingForm({onEndChange});

    await user.click(screen.getByRole('combobox', {name: translateForTest('meetings.scheduleModal.endsLabel')}));
    await user.click(screen.getByRole('option', {name: /3:15/}));

    expect(onEndChange).toHaveBeenCalledWith(maybe.just(new Date(2026, 8, 24, 15, 15)));
  });
});
