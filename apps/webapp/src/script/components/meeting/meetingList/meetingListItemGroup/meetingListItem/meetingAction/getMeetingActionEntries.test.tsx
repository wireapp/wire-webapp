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

import '../../../../../../util/test/mock/wireEnvMock';

import {describe, expect, it, vi} from 'vitest';
import {maybe as Maybe, type Maybe as MaybeType} from 'true-myth';

import type {MeetingInstance} from '../../../../types/meetingInstance';
import type {MeetingSeries} from '../../../../types/meetingSeries';
import {getMeetingActionEntries as getMeetingActionEntriesImpl} from './getMeetingActionEntries';
import {MEETING_ACTION_TRANSLATION_KEYS} from './meetingActionTranslationKeys';
import {User} from '../../../../../../repositories/entity/user/user';
import {translateForTest} from '../../../../../../util/test/translateForTest';
import type {ContextMenuEntry} from '../../../../../../ui/contextMenu';

const futureNowMilliseconds = Date.parse('2026-06-15T13:00:00.000Z');
const ongoingNowMilliseconds = Date.parse('2026-06-15T14:30:00.000Z');
const pastNowMilliseconds = Date.parse('2026-06-15T16:00:00.000Z');

const createSeries = (overrides: Partial<MeetingSeries> = {}): MeetingSeries => {
  return {
    series_start_date: '2026-06-15T14:00:00.000Z',
    series_end_date: '2026-06-15T15:00:00.000Z',
    duration_ms: 3_600_000,
    recurrence: 'weekly',
    conversation_id: 'conv-id',
    title: 'Weekly sync',
    type: 'scheduled',
    qualified_id: {id: 'meeting-id', domain: 'example.com'},
    qualified_creator: {id: 'host-id', domain: 'example.com'},
    qualified_conversation: {id: 'conv-id', domain: 'example.com'},
    tzid: 'Europe/Berlin',
    has_password: false,
    invited_emails: [],
    ...overrides,
  };
};

const createMeetingInstance = (overrides: Partial<MeetingSeries> = {}): MeetingInstance => {
  const meetingSeries = createSeries(overrides);

  return {
    meetingSeries,
    start: new Date(meetingSeries.series_start_date),
    end: new Date(meetingSeries.series_end_date),
  };
};

const createSelfUser = (id = 'host-id'): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name('Host');
  return user;
};

const translate = (key: string): string => {
  return key;
};

const noop = (): undefined => {
  return undefined;
};

const getMeetingActionEntries = (
  params: Omit<
    Parameters<typeof getMeetingActionEntriesImpl>[0],
    'onRotateMeetingLink' | 'onOpenChat' | 'canManageMeetings' | 'isMeetingsPremiumEnabled'
  > & {
    onOpenChat?: () => void;
    onRotateMeetingLink?: () => void;
    canManageMeetings?: boolean;
    isMeetingsPremiumEnabled?: boolean;
  },
): ContextMenuEntry[] => {
  return getMeetingActionEntriesImpl({
    ...params,
    onRotateMeetingLink: params.onRotateMeetingLink ?? noop,
    onOpenChat: params.onOpenChat ?? noop,
    canManageMeetings: params.canManageMeetings ?? true,
    isMeetingsPremiumEnabled: params.isMeetingsPremiumEnabled ?? true,
  });
};

const getEditEntryLabel = (entries: ReturnType<typeof getMeetingActionEntries>): ContextMenuEntry | undefined => {
  return entries.find(entry => {
    return entry.label === MEETING_ACTION_TRANSLATION_KEYS.editMeeting;
  });
};

const getDeleteForMeEntryLabel = (
  entries: ReturnType<typeof getMeetingActionEntries>,
): ContextMenuEntry | undefined => {
  return entries.find(entry => {
    return entry.label === MEETING_ACTION_TRANSLATION_KEYS.deleteMeetingForMe;
  });
};

const getDeleteForAllEntryLabel = (
  entries: ReturnType<typeof getMeetingActionEntries>,
): ContextMenuEntry | undefined => {
  return entries.find(entry => {
    return entry.label === MEETING_ACTION_TRANSLATION_KEYS.deleteMeetingForAll;
  });
};

const getJoinEntry = (entries: ReturnType<typeof getMeetingActionEntries>): ContextMenuEntry | undefined => {
  return entries.find(entry => {
    return entry.label === MEETING_ACTION_TRANSLATION_KEYS.joinNow;
  });
};

const getShowMeetingLinkEntry = (
  entries: ReturnType<typeof getMeetingActionEntries>,
): MaybeType<ReturnType<typeof getMeetingActionEntries>[number]> => {
  return Maybe.find(entry => {
    return entry.label === MEETING_ACTION_TRANSLATION_KEYS.showMeetingLink;
  }, entries);
};

const getEntryLabels = (entries: ReturnType<typeof getMeetingActionEntries>): (string | undefined)[] => {
  return entries.map(entry => {
    return entry.label;
  });
};

describe('getMeetingActionEntries', () => {
  it('returns the expected action labels without Start meeting', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      isJoinDisabled: false,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEntryLabels(entries)).toEqual([
      MEETING_ACTION_TRANSLATION_KEYS.joinNow,
      MEETING_ACTION_TRANSLATION_KEYS.editMeeting,
      MEETING_ACTION_TRANSLATION_KEYS.openChat,
      MEETING_ACTION_TRANSLATION_KEYS.rotateMeetingLink,
      MEETING_ACTION_TRANSLATION_KEYS.deleteMeetingForAll,
    ]);
    expect(getEntryLabels(entries)).not.toContain('meetings.action.startMeeting');
  });

  it.each([futureNowMilliseconds, ongoingNowMilliseconds, pastNowMilliseconds])(
    'includes Join now for upcoming, ongoing, and completed meetings',
    nowMilliseconds => {
      const onJoin = vi.fn();
      const entries = getMeetingActionEntries({
        meetingInstance: createMeetingInstance(),
        selfUser: createSelfUser(),
        nowMilliseconds,
        translate,
        onJoin,
        isJoinDisabled: false,
        onEdit: noop,
        onShowMeetingLink: noop,
        onDeleteForAll: noop,
        onDeleteForMe: noop,
      });

      const joinEntry = getJoinEntry(entries);
      expect(joinEntry).toBeDefined();
      expect(joinEntry?.isDisabled).toBe(false);
      joinEntry?.click?.();
      expect(onJoin).toHaveBeenCalledTimes(1);
    },
  );

  it('includes Edit meeting for an eligible host', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEditEntryLabel(entries)).toBeDefined();
  });

  it('omits Edit meeting for a non-host invitee', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser('invitee-id'),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEditEntryLabel(entries)).toBeUndefined();
  });

  it('includes Edit meeting when the instance is ongoing', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: ongoingNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEditEntryLabel(entries)).toBeDefined();
  });

  it('omits Edit meeting when the instance is in the past', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: pastNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEditEntryLabel(entries)).toBeUndefined();
  });

  it('includes Edit meeting for a recurring series whose anchor has started when the instance is upcoming', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: {
        meetingSeries: createSeries({
          series_start_date: '2026-06-01T10:00:00.000Z',
          series_end_date: '2026-06-01T11:00:00.000Z',
          recurrence: 'weekly',
        }),
        start: new Date('2026-06-22T10:00:00.000Z'),
        end: new Date('2026-06-22T11:00:00.000Z'),
      },
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEditEntryLabel(entries)).toBeDefined();
  });

  it('includes Delete meeting for everyone for the host', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getDeleteForAllEntryLabel(entries)).toBeDefined();
    expect(getDeleteForMeEntryLabel(entries)).toBeUndefined();
  });

  it('includes Delete meeting for everyone when the instance has started', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: ongoingNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getDeleteForAllEntryLabel(entries)).toBeDefined();
    expect(getDeleteForMeEntryLabel(entries)).toBeUndefined();
  });

  it('includes Delete meeting for me for a participant', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser('invitee-id'),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getDeleteForMeEntryLabel(entries)).toBeDefined();
    expect(getDeleteForAllEntryLabel(entries)).toBeUndefined();
  });

  it('includes Delete meeting for me for a participant while the meeting is ongoing', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser('invitee-id'),
      nowMilliseconds: ongoingNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getDeleteForMeEntryLabel(entries)).toBeDefined();
    expect(getDeleteForAllEntryLabel(entries)).toBeUndefined();
  });

  it('includes Delete meeting for everyone when the instance is in the past', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: pastNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getDeleteForAllEntryLabel(entries)).toBeDefined();
    expect(getDeleteForMeEntryLabel(entries)).toBeUndefined();
    expect(getJoinEntry(entries)).toBeDefined();
  });

  it('includes Delete meeting for me for a participant when the instance is in the past', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser('invitee-id'),
      nowMilliseconds: pastNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: vi.fn(),
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getDeleteForMeEntryLabel(entries)).toBeDefined();
    expect(getDeleteForAllEntryLabel(entries)).toBeUndefined();
    expect(getJoinEntry(entries)).toBeDefined();
  });

  it('keeps Join now visible but disables it while joining or in a call', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      isJoinDisabled: true,
      onEdit: noop,
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    const joinEntry = getJoinEntry(entries);
    expect(joinEntry).toBeDefined();
    expect(joinEntry?.isDisabled).toBe(true);
  });

  it('includes Show meeting link when a meeting link is available', () => {
    const onShowMeetingLink = vi.fn();
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink,
      meetingLink: 'https://wire.example/meeting-link',
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    const showMeetingLinkEntry = getShowMeetingLinkEntry(entries);
    expect(showMeetingLinkEntry.isJust).toBe(true);
    showMeetingLinkEntry.match({
      Just: entry => {
        entry.click?.();
      },
      Nothing: noop,
    });
    expect(onShowMeetingLink).toHaveBeenCalledTimes(1);
  });

  it('omits Show meeting link when a meeting link is not available', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getShowMeetingLinkEntry(entries).isNothing).toBe(true);
  });

  it('omits meeting link actions when meetingsPremium is disabled', () => {
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink: noop,
      onRotateMeetingLink: noop,
      meetingLink: 'https://wire.example/meeting-link',
      isMeetingsPremiumEnabled: false,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getShowMeetingLinkEntry(entries).isNothing).toBe(true);
    expect(
      entries.some(entry => {
        return entry.label === MEETING_ACTION_TRANSLATION_KEYS.rotateMeetingLink;
      }),
    ).toBe(false);
  });

  it.each([
    ['with an existing link', 'https://wire.example/meeting-link'],
    ['without an existing link', undefined],
  ])('includes Generate new link for the organizer before the meeting starts %s', (_description, meetingLink) => {
    const onRotateMeetingLink = vi.fn();
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink: noop,
      onRotateMeetingLink,
      meetingLink,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    const rotateEntry = entries.find(entry => {
      return entry.label === MEETING_ACTION_TRANSLATION_KEYS.rotateMeetingLink;
    });
    expect(rotateEntry).toBeDefined();
    rotateEntry?.click?.();
    expect(onRotateMeetingLink).toHaveBeenCalledTimes(1);
  });

  it.each([ongoingNowMilliseconds, pastNowMilliseconds])(
    'does not include Generate new link once the meeting has started (%s)',
    nowMilliseconds => {
      const onRotateMeetingLink = vi.fn();
      const entries = getMeetingActionEntries({
        meetingInstance: createMeetingInstance({recurrence: 'doesNotRepeat'}),
        selfUser: createSelfUser(),
        nowMilliseconds,
        translate,
        onJoin: noop,
        onEdit: noop,
        onShowMeetingLink: noop,
        onRotateMeetingLink,
        onDeleteForAll: noop,
        onDeleteForMe: noop,
      });

      expect(
        entries.some(entry => {
          return entry.label === MEETING_ACTION_TRANSLATION_KEYS.rotateMeetingLink;
        }),
      ).toBe(false);
      expect(onRotateMeetingLink).not.toHaveBeenCalled();
    },
  );

  it('does not include Generate new link for a participant', () => {
    const onRotateMeetingLink = vi.fn();
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser('invitee-id'),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink: noop,
      onRotateMeetingLink,
      meetingLink: undefined,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(
      entries.some(entry => {
        return entry.label === MEETING_ACTION_TRANSLATION_KEYS.rotateMeetingLink;
      }),
    ).toBe(false);
    expect(onRotateMeetingLink).not.toHaveBeenCalled();
  });

  it('places Open chat directly below Meeting link', () => {
    const onOpenChat = vi.fn();
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: createSelfUser(),
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink: noop,
      meetingLink: 'https://example.com/meeting',
      onOpenChat,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });
    const labels = getEntryLabels(entries);
    const chatIndex = labels.indexOf(MEETING_ACTION_TRANSLATION_KEYS.openChat);

    expect(labels[chatIndex - 1]).toBe(MEETING_ACTION_TRANSLATION_KEYS.showMeetingLink);
    entries[chatIndex].click?.();
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('offers Open chat to temporary guests', () => {
    const guest = createSelfUser();
    guest.isTemporaryGuest(true);
    const entries = getMeetingActionEntries({
      meetingInstance: createMeetingInstance(),
      selfUser: guest,
      canManageMeetings: false,
      nowMilliseconds: futureNowMilliseconds,
      translate,
      onJoin: noop,
      onEdit: noop,
      onShowMeetingLink: noop,
      onDeleteForAll: noop,
      onDeleteForMe: noop,
    });

    expect(getEntryLabels(entries)).toEqual([
      MEETING_ACTION_TRANSLATION_KEYS.joinNow,
      MEETING_ACTION_TRANSLATION_KEYS.openChat,
    ]);
  });
});
