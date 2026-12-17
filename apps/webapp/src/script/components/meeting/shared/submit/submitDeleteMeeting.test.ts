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

import '../../../../util/test/mock/wireEnvMock';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {task} from 'true-myth';

import {meetingSubmitErrors} from '../../meetingSubmitErrors';
import type {MeetingInstance} from '../../types/meetingInstance';
import type {MeetingSeries} from '../../types/meetingSeries';
import {PrimaryModal} from '../../../modals/primaryModal';
import {User} from '../../../../repositories/entity/user/user';
import {translateForTest} from '../../../../util/test/translateForTest';

import {
  deleteMeetingSubmitResults,
  resetInFlightDeleteMeetingsForTest,
  submitDeleteMeeting,
} from './submitDeleteMeeting';
import type {Translate} from '../../../../util/localizerUtil/translationTypes';

const meetingId = {id: 'meeting-id', domain: 'example.com'};

const createSeries = (overrides: Partial<MeetingSeries> = {}): MeetingSeries => {
  return {
    series_start_date: '2026-06-15T14:00:00.000Z',
    series_end_date: '2026-06-15T15:00:00.000Z',
    duration_ms: 3_600_000,
    recurrence: 'weekly',
    conversation_id: 'conv-id',
    title: 'Weekly sync',
    type: 'scheduled',
    qualified_id: meetingId,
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

describe('submitDeleteMeeting', () => {
  let primaryModalShow: Mock;

  beforeEach(() => {
    resetInFlightDeleteMeetingsForTest();
    primaryModalShow = vi.fn();
    vi.spyOn(PrimaryModal, 'show').mockImplementation(primaryModalShow);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetInFlightDeleteMeetingsForTest();
  });

  type CreateSubmitDepsResult = {
    meetingInstance: MeetingInstance;
    mode: 'forAll';
    selfUser: User | undefined;
    translate: (translationKey: Parameters<Translate>[0]) => string;
    deleteMeetingForMe: Mock;
    deleteMeetingForAll: Mock;
    removeMeetingByQualifiedId: Mock;
    loadMeetings: Mock;
  };
  const createSubmitDeps = (
    overrides: {
      deleteMeetingForAll?: Mock;
      deleteMeetingForMe?: Mock;
      removeMeetingByQualifiedId?: Mock;
      loadMeetings?: Mock;
      selfUser?: User | undefined;
    } = {},
  ): CreateSubmitDepsResult => {
    return {
      meetingInstance: createMeetingInstance(),
      mode: 'forAll' as const,
      selfUser: 'selfUser' in overrides ? overrides.selfUser : createSelfUser(),
      translate: translateForTest,
      deleteMeetingForMe: overrides.deleteMeetingForMe ?? vi.fn().mockReturnValue(task.resolve(undefined)),
      deleteMeetingForAll: overrides.deleteMeetingForAll ?? vi.fn().mockReturnValue(task.resolve(undefined)),
      removeMeetingByQualifiedId: overrides.removeMeetingByQualifiedId ?? vi.fn(),
      loadMeetings: overrides.loadMeetings ?? vi.fn().mockResolvedValue(undefined),
    };
  };

  it('removes the meeting from the store after a successful delete for all', async () => {
    const removeMeetingByQualifiedId = vi.fn();
    const deleteMeetingForAll = vi.fn().mockReturnValue(task.resolve(undefined));

    const result = await submitDeleteMeeting(
      createSubmitDeps({
        deleteMeetingForAll,
        removeMeetingByQualifiedId,
      }),
    );

    expect(result).toBe(deleteMeetingSubmitResults.succeeded);
    expect(deleteMeetingForAll).toHaveBeenCalledTimes(1);
    expect(removeMeetingByQualifiedId).toHaveBeenCalledWith(meetingId);
    expect(primaryModalShow).not.toHaveBeenCalled();
  });

  it('removes the meeting and shows cleanup error when delete succeeded but local cleanup failed', async () => {
    const removeMeetingByQualifiedId = vi.fn();
    const deleteMeetingForAll = vi
      .fn()
      .mockReturnValue(task.reject(meetingSubmitErrors.deleteSucceededButLocalCleanupFailed));
    const loadMeetings = vi.fn().mockResolvedValue(undefined);

    const result = await submitDeleteMeeting(
      createSubmitDeps({
        deleteMeetingForAll,
        removeMeetingByQualifiedId,
        loadMeetings,
      }),
    );

    expect(result).toBe(deleteMeetingSubmitResults.deletedButCleanupFailed);
    expect(removeMeetingByQualifiedId).toHaveBeenCalledWith(meetingId);
    expect(loadMeetings).toHaveBeenCalledTimes(1);
    expect(primaryModalShow).toHaveBeenCalledWith(
      PrimaryModal.type.ACKNOWLEDGE,
      expect.objectContaining({
        text: expect.objectContaining({
          title: translateForTest('meetings.deleteModal.error.cleanupFailedTitle'),
          message: translateForTest('meetings.deleteModal.error.deleteSucceededButLocalCleanupFailed'),
        }),
      }),
      undefined,
      translateForTest,
    );
  });

  it('keeps the meeting and does not refresh when delete fails before server deletion', async () => {
    const removeMeetingByQualifiedId = vi.fn();
    const deleteMeetingForAll = vi.fn().mockReturnValue(task.reject(meetingSubmitErrors.deleteFailed));
    const loadMeetings = vi.fn().mockResolvedValue(undefined);

    const result = await submitDeleteMeeting(
      createSubmitDeps({
        deleteMeetingForAll,
        removeMeetingByQualifiedId,
        loadMeetings,
      }),
    );

    expect(result).toBe(deleteMeetingSubmitResults.failed);
    expect(removeMeetingByQualifiedId).not.toHaveBeenCalled();
    expect(loadMeetings).not.toHaveBeenCalled();
    expect(primaryModalShow).toHaveBeenCalledTimes(1);
  });

  it('shows feedback when selfUser is missing', async () => {
    const deleteMeetingForAll = vi.fn().mockReturnValue(task.resolve(undefined));

    const result = await submitDeleteMeeting(
      createSubmitDeps({
        deleteMeetingForAll,
        selfUser: undefined,
      }),
    );

    expect(result).toBe(deleteMeetingSubmitResults.blocked);
    expect(deleteMeetingForAll).not.toHaveBeenCalled();
    expect(primaryModalShow).toHaveBeenCalledWith(
      PrimaryModal.type.ACKNOWLEDGE,
      expect.objectContaining({
        text: expect.objectContaining({
          title: translateForTest('meetings.deleteModal.error.notAllowedTitle'),
          message: translateForTest('meetings.deleteModal.error.notAllowed'),
        }),
      }),
      undefined,
      translateForTest,
    );
  });

  it('shows feedback when a second submit for the same meeting is already in flight', async () => {
    const {promise: deleteGate, resolve: releaseDelete} = Promise.withResolvers<void>();
    const deleteMeetingForAll = vi
      .fn()
      .mockReturnValueOnce(
        task.tryOrElse(
          () => {
            return meetingSubmitErrors.deleteFailed;
          },
          async () => {
            await deleteGate;
          },
        ),
      )
      .mockReturnValue(task.resolve(undefined));
    const removeMeetingByQualifiedId = vi.fn();

    const deps = createSubmitDeps({
      deleteMeetingForAll,
      removeMeetingByQualifiedId,
    });

    const firstSubmit = submitDeleteMeeting(deps);
    try {
      const secondSubmit = submitDeleteMeeting(deps);

      expect(await secondSubmit).toBe(deleteMeetingSubmitResults.alreadyInFlight);
      expect(deleteMeetingForAll).toHaveBeenCalledTimes(1);
      expect(primaryModalShow).toHaveBeenCalledWith(
        PrimaryModal.type.ACKNOWLEDGE,
        expect.objectContaining({
          text: expect.objectContaining({
            title: translateForTest('meetings.deleteModal.error.alreadyInFlightTitle'),
            message: translateForTest('meetings.deleteModal.error.alreadyInFlight'),
          }),
        }),
        undefined,
        translateForTest,
      );
    } finally {
      releaseDelete();
      await firstSubmit;
    }

    expect(await firstSubmit).toBe(deleteMeetingSubmitResults.succeeded);
    expect(removeMeetingByQualifiedId).toHaveBeenCalledWith(meetingId);
  });

  it('removes the meeting from the store after a successful delete for me', async () => {
    const removeMeetingByQualifiedId = vi.fn();
    const deleteMeetingForMe = vi.fn().mockReturnValue(task.resolve(undefined));
    const invitee = createSelfUser('invitee-id');

    const result = await submitDeleteMeeting({
      ...createSubmitDeps({
        deleteMeetingForMe,
        removeMeetingByQualifiedId,
        selfUser: invitee,
      }),
      mode: 'forMe',
    });

    expect(result).toBe(deleteMeetingSubmitResults.succeeded);
    expect(deleteMeetingForMe).toHaveBeenCalledTimes(1);
    expect(removeMeetingByQualifiedId).toHaveBeenCalledWith(meetingId);
  });

  it('keeps the meeting in the store when delete for me fails to leave the conversation', async () => {
    const removeMeetingByQualifiedId = vi.fn();
    const deleteMeetingForMe = vi.fn().mockReturnValue(task.reject(meetingSubmitErrors.leaveConversationFailed));
    const invitee = createSelfUser('invitee-id');

    const result = await submitDeleteMeeting({
      ...createSubmitDeps({
        deleteMeetingForMe,
        removeMeetingByQualifiedId,
        selfUser: invitee,
      }),
      mode: 'forMe',
    });

    expect(result).toBe(deleteMeetingSubmitResults.failed);
    expect(removeMeetingByQualifiedId).not.toHaveBeenCalled();
    expect(primaryModalShow).toHaveBeenCalledWith(
      PrimaryModal.type.ACKNOWLEDGE,
      expect.objectContaining({
        text: expect.objectContaining({
          title: translateForTest('meetings.deleteModal.error.leaveConversationFailedTitle'),
          message: translateForTest('meetings.deleteModal.error.leaveConversationFailed'),
        }),
      }),
      undefined,
      translateForTest,
    );
  });
});
