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

import {STATE as CALL_STATE} from '@wireapp/avs';
import {result} from 'true-myth';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {createMeetingStartAlert, type MeetingStartAlert} from './createMeetingStartAlert';
import {type MeetingNotification, MeetingNotificationKind} from './meetingNotificationStore/meetingNotificationStore';
import type {CallSnapshot} from './meetingPrep/isMeetingCallInProgress';
import type {MeetingInstance} from './types/meetingInstance';
import type {MeetingSeries} from './types/meetingSeries';

import type {SystemNotificationPermission, SystemNotificationRequest} from '../../notification/systemNotificationTypes';
import type {Translate} from '../../util/localizerUtil/translationTypes';

const meetingSeries: MeetingSeries = {
  series_start_date: '2026-06-01T10:00:00.000Z',
  series_end_date: '2026-06-01T10:30:00.000Z',
  duration_ms: 30 * 60_000,
  recurrence: 'doesNotRepeat',
  conversation_id: 'conversation-id',
  qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
  qualified_id: {id: 'meeting-id', domain: 'example.com'},
  qualified_creator: {id: 'creator-id', domain: 'example.com'},
  title: 'Weekly sync',
  type: 'scheduled',
  tzid: 'UTC',
  has_password: false,
  invited_emails: [],
};

const instanceOf = (series: MeetingSeries): MeetingInstance => {
  return {meetingSeries: series, start: new Date(series.series_start_date), end: new Date(series.series_end_date)};
};

const translate: Translate = (identifier, substitutions): string => {
  return `${identifier} ${JSON.stringify(substitutions ?? {})}`;
};

interface SetUpOptions {
  readonly permission?: SystemNotificationPermission;
  readonly isAway?: boolean;
  readonly calls?: readonly CallSnapshot[];
  readonly selfUserId?: string;
}

const establishedCallIn = (conversationId: string): CallSnapshot => {
  return {qualifiedConversationId: {id: conversationId, domain: 'example.com'}, state: CALL_STATE.MEDIA_ESTAB};
};

const ongoingCard: MeetingNotification = {
  id: 'card-id',
  kind: MeetingNotificationKind.ONGOING,
  qualifiedId: meetingSeries.qualified_id,
  qualifiedConversationId: meetingSeries.qualified_conversation,
  meetingTitle: meetingSeries.title,
  meetingStartTime: meetingSeries.series_start_date,
  qualifiedCreator: meetingSeries.qualified_creator,
};

const setUp = (
  options: SetUpOptions = {},
): {
  readonly alert: MeetingStartAlert;
  readonly playSound: Mock;
  readonly stopSound: Mock;
  readonly openMeetingPrep: Mock;
  readonly requests: readonly SystemNotificationRequest[];
  readonly closedTags: readonly string[];
} => {
  const requests: SystemNotificationRequest[] = [];
  const closedTags: string[] = [];
  const playSound = vi.fn();
  const stopSound = vi.fn();
  const openMeetingPrep = vi.fn();
  const alert = createMeetingStartAlert({
    notificationApi: {
      isSupported: () => {
        return true;
      },
      getPermission: () => {
        return options.permission ?? 'granted';
      },
      requestPermission: async () => {
        return 'granted';
      },
      show: request => {
        requests.push(request);

        return result.ok({
          close: () => {
            closedTags.push(request.tag);
            return result.ok(undefined);
          },
        });
      },
    },
    playSound,
    stopSound,
    isAway: () => {
      return options.isAway ?? false;
    },
    isSelf: userId => {
      return userId.id === (options.selfUserId ?? 'self-id');
    },
    getCalls: () => {
      return options.calls ?? [];
    },
    openMeetingPrep,
    formatMeetingTime: meetingStartTime => {
      return meetingStartTime.slice(11, 16);
    },
    translate,
    logger: {info: vi.fn(), warn: vi.fn()},
  });

  return {alert, playSound, stopSound, openMeetingPrep, requests, closedTags};
};

describe('createMeetingStartAlert', () => {
  it('plays the start sound once and shows a silent notification that says the meeting started', () => {
    const {alert, playSound, requests} = setUp();

    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenCalledWith(1);
    expect(requests).toEqual([
      expect.objectContaining({
        title: 'Weekly sync',
        body: 'meetings.meetingStatus.startedAt {"time":"10:00"}',
        silent: true,
        requireInteraction: true,
      }),
    ]);
  });

  it('plays the sound quieter while the self user is in another call', () => {
    const {alert, playSound} = setUp({calls: [establishedCallIn('other-conversation-id')]});

    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    expect(playSound).toHaveBeenCalledWith(0.5);
  });

  it.each([
    ['a late start', {}, true],
    ['Away', {isAway: true}, false],
    ['the self user already in the meeting call', {calls: [establishedCallIn('conversation-id')]}, false],
  ] as const)('stays silent and shows nothing for %s', (_, options, isCatchUp) => {
    const {alert, playSound, requests} = setUp(options);

    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp});

    expect(playSound).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it('alerts the invitees of a Meet Now, not its creator', () => {
    const meetNow = instanceOf({...meetingSeries, type: 'immediate'});
    const invitee = setUp();
    const creator = setUp({selfUserId: 'creator-id'});

    invitee.alert.onStart({meetingInstance: meetNow, isCatchUp: false});
    creator.alert.onStart({meetingInstance: meetNow, isCatchUp: false});

    expect(invitee.playSound).toHaveBeenCalledTimes(1);
    expect(invitee.requests).toHaveLength(1);
    expect(creator.playSound).not.toHaveBeenCalled();
    expect(creator.requests).toEqual([]);
  });

  it('alerts the organizer of a scheduled meeting like everyone else', () => {
    const {alert, playSound} = setUp({selfUserId: 'creator-id'});

    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    expect(playSound).toHaveBeenCalledTimes(1);
  });

  it('still plays the sound without notification permission', () => {
    const {alert, playSound, requests} = setUp({permission: 'denied'});

    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    expect(playSound).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([]);
  });

  it('stops the sound once the self user joins the meeting call, not another call', () => {
    const {alert, stopSound} = setUp();
    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    alert.onCallsChanged([establishedCallIn('other-conversation-id')]);
    expect(stopSound).not.toHaveBeenCalled();

    alert.onCallsChanged([{...establishedCallIn('conversation-id'), state: CALL_STATE.ANSWERED}]);
    expect(stopSound).toHaveBeenCalledTimes(1);
  });

  it('stops the sound once the Ongoing card of the meeting goes away', () => {
    const {alert, stopSound} = setUp();
    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    alert.onNotificationsChanged([ongoingCard], []);
    expect(stopSound).not.toHaveBeenCalled();

    alert.onNotificationsChanged([], [ongoingCard]);
    alert.onNotificationsChanged([], [ongoingCard]);
    expect(stopSound).toHaveBeenCalledTimes(1);
  });

  it("does not stop the sound for another meeting's card, or for a card added", () => {
    const {alert, stopSound} = setUp();
    const otherMeetingCard: MeetingNotification = {
      ...ongoingCard,
      id: 'other-card-id',
      qualifiedId: {id: 'other-meeting-id', domain: 'example.com'},
    };
    alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});

    alert.onNotificationsChanged([], [otherMeetingCard]);
    alert.onNotificationsChanged([otherMeetingCard], []);

    expect(stopSound).not.toHaveBeenCalled();
  });

  it('opens the pre-join screen from the notification, and closes it at the end of the meeting', () => {
    const clicked = setUp();
    clicked.alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});
    clicked.requests[0].onClick();
    expect(clicked.openMeetingPrep).toHaveBeenCalledWith(instanceOf(meetingSeries));
    expect(clicked.closedTags).toHaveLength(1);

    const ended = setUp();
    ended.alert.onStart({meetingInstance: instanceOf(meetingSeries), isCatchUp: false});
    ended.alert.onEnd(instanceOf(meetingSeries));
    expect(ended.closedTags).toEqual([ended.requests[0].tag]);
  });
});
