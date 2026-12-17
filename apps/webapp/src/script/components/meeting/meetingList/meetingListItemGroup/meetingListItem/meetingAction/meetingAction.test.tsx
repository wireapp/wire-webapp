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

import '../../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../../../test/vitest/reactTestSetup';

import {beforeEach, describe, expect, it, vi} from 'vitest';
import ko from 'knockout';
import {container} from 'tsyringe';
import {toBeInTheDocument} from '@testing-library/jest-dom/matchers';
import {render, screen, type RenderResult} from '@testing-library/react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {ThemeProvider} from '../../../../../../uiKit/identity/theme/theme';

import {MeetingStoreProvider} from '../../../../meetingStore/meetingStoreProvider';
import {createMeetingStore, type MeetingStore} from '../../../../meetingStore/createMeetingStore';
import type {MeetingStoreServiceTasks} from '../../../../meetingStore/meetingStoreDeps';
import {MeetingAction} from './meetingAction';
import {teamStateToken} from '../../../../../../repositories/team/teamStateToken';
import type {MeetingInstance} from '../../../../types/meetingInstance';
import type {MeetingSeries} from '../../../../types/meetingSeries';
import type {CallingRepository} from '../../../../../../repositories/calling/callingRepository';
import type {ConversationRepository} from '../../../../../../repositories/conversation/conversationRepository';
import {User} from '../../../../../../repositories/entity/user/user';
import type {MeetingsRepository} from '../../../../../../repositories/meetings/meetingsRepository';
import {translateForTest} from '../../../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../page/testSupport/rootContextTestSupport';

const start = new Date('2026-06-15T14:00:00.000Z');
const end = new Date('2026-06-15T15:00:00.000Z');
const series: MeetingSeries = {
  series_start_date: start.toISOString(),
  series_end_date: end.toISOString(),
  duration_ms: end.getTime() - start.getTime(),
  recurrence: 'doesNotRepeat',
  conversation_id: 'conversation-id',
  title: 'Meeting',
  type: 'scheduled',
  qualified_id: {id: 'meeting-id', domain: 'example.com'},
  qualified_creator: {id: 'host-id', domain: 'example.com'},
  qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
  tzid: 'Europe/Berlin',
  has_password: false,
  invited_emails: [],
};
const meetingInstance: MeetingInstance = {meetingSeries: series, start, end};
const selfUser = new User('host-id', 'example.com', translateForTest);

const createMeetingStoreForTest = (): MeetingStore => {
  return createMeetingStore({
    meetingsRepository: {} as MeetingsRepository,
    conversationRepository: {} as ConversationRepository,
    callingRepository: {} as CallingRepository,
    clock: createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
    deviceTimeZone: {ianaTimeZoneId: 'Europe/Berlin'},
    serviceTasks: {
      scheduleMeeting: vi.fn(),
      meetNowMeeting: vi.fn(),
      updateMeeting: vi.fn(),
      deleteMeetingForMe: vi.fn(),
      deleteMeetingForAll: vi.fn(),
    } as MeetingStoreServiceTasks,
  });
};

const renderAction = (
  now: string,
  user = selfUser,
  clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(Date.parse(now)) * 1_000n}),
): RenderResult => {
  return render(
    <MeetingStoreProvider store={createMeetingStoreForTest()}>
      <ThemeProvider>
        <MeetingAction
          canManageMeetings
          meetingInstance={meetingInstance}
          selfUser={user}
          joinMeeting={() => {
            return undefined;
          }}
          isJoinDisabled={false}
        />
      </ThemeProvider>
    </MeetingStoreProvider>,
    {
      wrapper: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          clock,
        }),
      ),
    },
  );
};

expect.extend({
  toBeInTheDocument,
} as unknown as Parameters<typeof expect.extend>[0]);

describe('MeetingAction', () => {
  beforeEach(() => {
    container.registerInstance(teamStateToken, {
      isMeetingsPremiumEnabled: ko.pureComputed(() => {
        return true;
      }),
    });
  });

  it.each([
    ['upcoming', '2026-06-15T13:00:00.000Z'],
    ['ongoing', '2026-06-15T14:30:00.000Z'],
    ['ongoing at the scheduled end', '2026-06-15T15:00:00.000Z'],
    ['past', '2026-06-15T16:00:00.000Z'],
  ])('renders the action button for %s meetings for the host', (_status, now) => {
    renderAction(now);

    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it.each([
    ['upcoming', '2026-06-15T13:00:00.000Z'],
    ['ongoing', '2026-06-15T14:30:00.000Z'],
    ['past', '2026-06-15T16:00:00.000Z'],
  ])('renders the action button for %s meetings for an invitee', (_status, now) => {
    renderAction(now, new User('invitee-id', 'example.com', translateForTest));

    expect(screen.getByRole('button')).toBeInTheDocument();
  });
});
