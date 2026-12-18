import 'core-js/full/reflect';
import '@testing-library/jest-dom/vitest';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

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
import {fireEvent, render, screen, type RenderResult} from '@testing-library/react';
import {afterAll, beforeEach, describe, expect, it, vi} from 'vitest';
import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {getCssDeclarationForTest} from '../../../util/test/getCssDeclarationForTest';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import {container} from 'tsyringe';

import en from '../../../../i18n/en-US.json';
import {User} from '../../../repositories/entity/user/user';
import {UserState} from '../../../repositories/user/userState';
import '../../../../../test/runnerFixtures/meetingNotificationCard.mocks';
import {useMeetingPrepModal} from '../meetingPrep/useMeetingPrepModal';
import * as joinMeetingCallModule from '../useJoinMeetingCall';
import {MeetingNotificationCard} from './meetingNotificationCard';
import {type MeetingNotification, MeetingNotificationKind} from '../meetingNotificationStore/meetingNotificationStore';
import {formatLocale} from '../../../util/timeUtil';
import {setStrings, translate} from '../../../util/localizerUtil/translate';
import type {Substitutions, TranslationKey, Translate} from '../../../util/localizerUtil/translationTypes';
import type {ReactElement} from 'react';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import type {MainViewModel} from '../../../viewModel/mainViewModel';

const qualifiedId: QualifiedId = {id: 'meeting-id', domain: 'example.com'};
const qualifiedConversationId: QualifiedId = {id: 'conversation-id', domain: 'example.com'};
const qualifiedCreator: QualifiedId = {id: 'creator-id', domain: 'example.com'};
const meetingStartTime = '2026-06-01T09:00:00.000Z';
const ongoingMeetingStartTime = '2026-06-01T09:50:00.000Z';
const mockUseJoinMeetingCall = vi.spyOn(joinMeetingCallModule, 'useJoinMeetingCall');
const specialCharacterName = `Eldon Bauch ±§!@#{}[]:"|;'\\<>?,./$%^&*()`;
const renderedTranslations: Partial<Record<TranslationKey, (substitutions?: Substitutions) => string>> = {
  'meetings.notifications.title': substitutions => {
    return `${substitutions?.label} ${substitutions?.meetingTitle}`;
  },
  'meetings.notifications.by': substitutions => {
    return `By ${substitutions?.organizer}`;
  },
  'meetings.meetingStatus.startedAt': substitutions => {
    return `Started at ${substitutions?.time}`;
  },
  'meetings.notifications.startsAt': substitutions => {
    return `Starts at ${substitutions?.time}`;
  },
};

const translateForNotificationTest: Translate = (key, substitutions) => {
  return renderedTranslations[key]?.(substitutions) ?? key;
};
const mainViewModel = {
  content: {repositories: {conversation: {}, calling: {}}},
  calling: {callActions: {answer: vi.fn(), startAudio: vi.fn()}},
} as unknown as MainViewModel;
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForNotificationTest, mainViewModel}),
);

const renderCard = (card: ReactElement): RenderResult => {
  return render(<ThemeProvider>{card}</ThemeProvider>, {wrapper: rootProviderWrapper});
};

describe('MeetingNotificationCard', () => {
  afterAll(() => {
    mockUseJoinMeetingCall.mockRestore();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '#/');
    mockUseJoinMeetingCall.mockClear();
    mockUseJoinMeetingCall.mockReturnValue({
      joinMeeting: vi.fn(),
      isJoinDisabled: false,
      isCallActive: false,
      isCallConnecting: false,
      isJoining: false,
    });
  });

  const notifications = [
    {
      id: 'notification-invite',
      kind: MeetingNotificationKind.INVITE,
      meetingTitle: 'meeting Title',
      qualifiedId,
      qualifiedConversationId,
      qualifiedCreator,
      meetingStartTime,
    },
    {
      id: 'notification-update',
      kind: MeetingNotificationKind.UPDATE,
      meetingTitle: 'meeting Title',
      qualifiedId,
      qualifiedConversationId,
      qualifiedCreator,
      meetingStartTime,
    },
    {
      id: 'notification-cancelled',
      kind: MeetingNotificationKind.CANCELLED,
      meetingTitle: 'meeting Title',
      qualifiedId,
      qualifiedConversationId,
      qualifiedCreator,
      meetingStartTime,
    },
    {
      id: 'notification-ongoing',
      kind: MeetingNotificationKind.ONGOING,
      meetingTitle: 'meeting Title',
      qualifiedId,
      qualifiedConversationId,
      qualifiedCreator,
      meetingStartTime: ongoingMeetingStartTime,
    },
    {
      id: 'notification-reminder',
      kind: MeetingNotificationKind.REMINDER,
      meetingTitle: 'meeting Title',
      qualifiedId,
      qualifiedConversationId,
      qualifiedCreator,
      meetingStartTime,
    },
  ] satisfies readonly MeetingNotification[];

  it.each(notifications)('renders the $kind variant', notification => {
    renderCard(<MeetingNotificationCard {...notification} onDismiss={vi.fn()} />);

    const card = screen.getByRole('listitem');
    expect(card).toHaveTextContent('meeting Title');
    expect(card).toHaveTextContent(
      {
        [MeetingNotificationKind.INVITE]: 'meetings.notifications.invitation',
        [MeetingNotificationKind.UPDATE]: 'meetings.notifications.update',
        [MeetingNotificationKind.CANCELLED]: 'meetings.notifications.canceled',
        [MeetingNotificationKind.ONGOING]: 'meetings.notifications.ongoing',
        [MeetingNotificationKind.REMINDER]: 'meetings.notifications.reminder',
      }[notification.kind],
    );
    expect(screen.getByRole('button', {name: 'meetings.notifications.dismiss'})).toBeInTheDocument();

    if (
      notification.kind === MeetingNotificationKind.INVITE ||
      notification.kind === MeetingNotificationKind.CANCELLED
    ) {
      expect(card).toHaveTextContent(`By creator-id • ${formatLocale(meetingStartTime, 'PP, p')}`);
    }

    if (notification.kind === MeetingNotificationKind.UPDATE) {
      expect(card).toHaveTextContent(`By creator-id • ${formatLocale(meetingStartTime, 'PP, p')}`);
      expect(card).not.toHaveTextContent('meetings.notifications.newTime');
    }

    if (notification.kind === MeetingNotificationKind.ONGOING) {
      expect(card).toHaveTextContent('By creator-id');
      expect(card).toHaveTextContent(`Started at ${formatLocale(ongoingMeetingStartTime, 'p')}`);
      const startTime = screen.getByText(`Started at ${formatLocale(ongoingMeetingStartTime, 'p')}`);
      expect(getCssDeclarationForTest({element: startTime, property: 'color'})).toBe('var(--accent-color)');
    }

    if (notification.kind === MeetingNotificationKind.REMINDER) {
      expect(card).toHaveTextContent('By creator-id');
      expect(card).toHaveTextContent(`Starts at ${formatLocale(meetingStartTime, 'p')}`);
    }

    if (notification.kind === MeetingNotificationKind.CANCELLED) {
      expect(card).toHaveTextContent('By creator-id');
      expect(screen.queryByRole('button', {name: 'meetings.notifications.view'})).not.toBeInTheDocument();
    } else if (notification.kind === MeetingNotificationKind.ONGOING) {
      expect(screen.getByRole('button', {name: 'callJoin'})).toBeEnabled();
      expect(screen.queryByRole('button', {name: 'meetings.notifications.view'})).not.toBeInTheDocument();
    } else {
      expect(screen.getByRole('button', {name: 'meetings.notifications.view'})).toBeInTheDocument();
    }
  });

  it.each(notifications)('omits the metadata separator for an empty organizer in $kind notifications', notification => {
    renderCard(
      <MeetingNotificationCard
        {...notification}
        qualifiedCreator={{id: '', domain: 'empty-organizer-domain'}}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByRole('listitem')).not.toHaveTextContent('•');
  });

  it('highlights an ongoing time', () => {
    renderCard(
      <MeetingNotificationCard
        id="notification-ongoing"
        kind={MeetingNotificationKind.ONGOING}
        meetingTitle="Meeting Title"
        qualifiedId={qualifiedId}
        qualifiedConversationId={qualifiedConversationId}
        qualifiedCreator={qualifiedCreator}
        meetingStartTime={ongoingMeetingStartTime}
        onDismiss={vi.fn()}
      />,
    );
    const startTime = screen.getByText(`Started at ${formatLocale(ongoingMeetingStartTime, 'p')}`);
    expect(getCssDeclarationForTest({element: startTime, property: 'color'})).toBe('var(--accent-color)');
  });

  it('opens the prep modal when Join is clicked', () => {
    const joinMeeting = vi.fn();
    const onDismiss = vi.fn();
    mockUseJoinMeetingCall.mockReturnValue({
      joinMeeting,
      isJoinDisabled: false,
      isCallActive: false,
      isCallConnecting: false,
      isJoining: false,
    });

    renderCard(
      <MeetingNotificationCard
        id="notification-ongoing"
        kind={MeetingNotificationKind.ONGOING}
        meetingTitle="Meeting Title"
        qualifiedId={qualifiedId}
        qualifiedConversationId={qualifiedConversationId}
        qualifiedCreator={qualifiedCreator}
        meetingStartTime={ongoingMeetingStartTime}
        onDismiss={onDismiss}
      />,
    );

    fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));

    expect(mockUseJoinMeetingCall).toHaveBeenCalledWith(qualifiedConversationId);
    expect(joinMeeting).not.toHaveBeenCalled();
    expect(useMeetingPrepModal.getState().session.unwrapOr({meetingTitle: ''}).meetingTitle).toBe('Meeting Title');
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('uses the panel-closing callback once the call is active', () => {
    const onCallJoined = vi.fn();
    mockUseJoinMeetingCall.mockReturnValue({
      joinMeeting: vi.fn(),
      isJoinDisabled: true,
      isCallActive: true,
      isCallConnecting: false,
      isJoining: false,
    });

    renderCard(
      <MeetingNotificationCard
        id="notification-ongoing"
        kind={MeetingNotificationKind.ONGOING}
        meetingTitle="Meeting Title"
        qualifiedId={qualifiedId}
        qualifiedConversationId={qualifiedConversationId}
        qualifiedCreator={qualifiedCreator}
        meetingStartTime={ongoingMeetingStartTime}
        onDismiss={vi.fn()}
        onCallJoined={onCallJoined}
      />,
    );

    expect(onCallJoined).toHaveBeenCalledTimes(1);
  });

  it('omits View for canceled cards and dismisses every variant', () => {
    const onDismiss = vi.fn();
    const {rerender} = renderCard(
      <MeetingNotificationCard
        id="notification-cancelled"
        kind={MeetingNotificationKind.CANCELLED}
        meetingTitle="Meeting Title"
        qualifiedId={qualifiedId}
        qualifiedConversationId={qualifiedConversationId}
        qualifiedCreator={qualifiedCreator}
        meetingStartTime={meetingStartTime}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.queryByRole('button', {name: 'meetings.notifications.view'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'meetings.notifications.dismiss'}));

    rerender(
      <ThemeProvider>
        <MeetingNotificationCard
          id="notification-invite"
          kind={MeetingNotificationKind.INVITE}
          meetingTitle="Meeting Title"
          qualifiedId={qualifiedId}
          qualifiedConversationId={qualifiedConversationId}
          qualifiedCreator={qualifiedCreator}
          meetingStartTime={meetingStartTime}
          onDismiss={onDismiss}
        />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', {name: 'meetings.notifications.dismiss'}));
    fireEvent.click(screen.getByRole('button', {name: 'meetings.notifications.view'}));

    expect(onDismiss).toHaveBeenCalledTimes(3);
    expect(window.location.hash).toBe('#/meetings');
  });

  it('renders the creator ID and formatted time from a store-shaped notification', () => {
    renderCard(
      <MeetingNotificationCard
        id="notification-invite"
        kind={MeetingNotificationKind.INVITE}
        meetingTitle="Meeting Title"
        qualifiedId={qualifiedId}
        qualifiedConversationId={qualifiedConversationId}
        qualifiedCreator={qualifiedCreator}
        meetingStartTime={meetingStartTime}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByRole('listitem')).toHaveTextContent(
      `By creator-id • ${formatLocale(meetingStartTime, 'PP, p')}`,
    );
  });

  it('renders an apostrophe in the meeting title instead of an HTML entity', () => {
    setStrings({en});
    const productionTranslateWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

    render(
      <ThemeProvider>
        <MeetingNotificationCard
          id="notification-invite"
          kind={MeetingNotificationKind.INVITE}
          meetingTitle="Cleopatra's meeting"
          qualifiedId={qualifiedId}
          qualifiedConversationId={qualifiedConversationId}
          qualifiedCreator={qualifiedCreator}
          meetingStartTime={meetingStartTime}
          onDismiss={vi.fn()}
        />
      </ThemeProvider>,
      {wrapper: productionTranslateWrapper},
    );

    const card = screen.getByRole('listitem');
    expect(card).toHaveTextContent("Invitation: Cleopatra's meeting");
    expect(card).not.toHaveTextContent('&#x27;');
  });

  it('renders special characters in the organizer name without encoding them', () => {
    setStrings({en});
    const user = new User(qualifiedCreator.id, qualifiedCreator.domain, translate);
    user.name(specialCharacterName);
    const userState = container.resolve(UserState);
    const previousUsers = userState.users();
    userState.users([user]);

    try {
      render(
        <ThemeProvider>
          <MeetingNotificationCard
            id="notification-invite"
            kind={MeetingNotificationKind.INVITE}
            meetingTitle="Meeting Title"
            qualifiedId={qualifiedId}
            qualifiedConversationId={qualifiedConversationId}
            qualifiedCreator={qualifiedCreator}
            meetingStartTime={meetingStartTime}
            onDismiss={vi.fn()}
          />
        </ThemeProvider>,
        {wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate}))},
      );

      const card = screen.getByRole('listitem');
      expect(card).toHaveTextContent(`By ${specialCharacterName} • ${formatLocale(meetingStartTime, 'PP, p')}`);
      expect(card).not.toHaveTextContent(/&quot;|&#x27;|&lt;|&gt;|&amp;/);
    } finally {
      userState.users(previousUsers);
    }
  });
});
