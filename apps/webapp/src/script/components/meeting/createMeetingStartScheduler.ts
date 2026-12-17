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

import type {Clock} from '@enormora/clock/clock';
import {Maybe, maybe} from 'true-myth';

import {getFirstMeetingInstanceOnOrAfter} from './selectors/getMeetingInstancesInRange';
import type {MeetingInstance} from './types/meetingInstance';
import type {MeetingSeries} from './types/meetingSeries';
import {toMeetingIdKey} from './utils/toMeetingIdKey';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';

/**
 * A start seen later than this, after a sleep or with the app opened during the meeting, is a catch-up.
 * Chrome runs the timers of a tab hidden for a while once a minute, so an on-time start can arrive up to a
 * minute late.
 */
const lateStartThresholdInMilliseconds = 120_000;

/** Longest wait between two checks, so a sleep or a clock change is caught within a minute. */
const recheckIntervalInMilliseconds = 60_000;

export interface MeetingStartEvent {
  readonly meetingInstance: MeetingInstance;
  /** True when the start was not seen on time: show it, but do not alert. */
  readonly isCatchUp: boolean;
}

export interface CreateMeetingStartSchedulerDependencies {
  readonly clock: Clock;
  readonly onStart: (event: MeetingStartEvent) => void;
  /** The started occurrence is over: it ended, its start moved, or its meeting went away or was cancelled. */
  readonly onEnd: (meetingInstance: MeetingInstance) => void;
}

export interface MeetingStartScheduler {
  readonly sync: (meetingSeries: readonly MeetingSeries[]) => void;
  readonly invalidate: (meetingId: QualifiedId) => void;
  readonly stop: () => void;
}

interface CachedOccurrence {
  readonly meetingSeries: MeetingSeries;
  readonly occurrence: Maybe<MeetingInstance>;
}

const toOccurrenceKey = (meetingKey: string, meetingInstance: MeetingInstance): string => {
  return `${meetingKey}:${meetingInstance.start.getTime()}`;
};

const toValidInstance = (meetingInstance: MeetingInstance | undefined): Maybe<MeetingInstance> => {
  return Maybe.of(meetingInstance).andThen((instance): Maybe<MeetingInstance> => {
    const hasValidTimes = Number.isFinite(instance.start.getTime()) && Number.isFinite(instance.end.getTime());

    return hasValidTimes ? Maybe.just(instance) : Maybe.nothing();
  });
};

const isRunningAt = (meetingInstance: MeetingInstance, nowInMilliseconds: number): boolean => {
  return meetingInstance.start.getTime() <= nowInMilliseconds && nowInMilliseconds <= meetingInstance.end.getTime();
};

/** Tells when each meeting occurrence starts and when it is over, at most a minute late after a sleep. */
export const createMeetingStartScheduler = ({
  clock,
  onStart,
  onEnd,
}: CreateMeetingStartSchedulerDependencies): MeetingStartScheduler => {
  let meetingSeriesList: readonly MeetingSeries[] = [];
  let timeoutId: Maybe<ReturnType<Clock['setTimeout']>> = Maybe.nothing();
  const occurrenceCache = new Map<string, CachedOccurrence>();
  const runningOccurrences = new Map<string, MeetingInstance>();
  const startedOccurrenceKeys = new Set<string>();
  const invalidatedMeetingKeys = new Set<string>();

  /**
   * Running or next occurrence. The series is walked again only when it changed or the cached occurrence is
   * over; a series without any left stays cached as such.
   */
  const getCurrentOrNextOccurrence = (
    meetingKey: string,
    meetingSeries: MeetingSeries,
    nowInMilliseconds: number,
  ): Maybe<MeetingInstance> => {
    const cached = Maybe.of(occurrenceCache.get(meetingKey));
    const isCacheValid =
      maybe.isJust(cached) &&
      cached.value.meetingSeries === meetingSeries &&
      cached.value.occurrence.mapOr(true, occurrence => {
        return nowInMilliseconds <= occurrence.end.getTime();
      });

    if (isCacheValid && maybe.isJust(cached)) {
      return cached.value.occurrence;
    }

    const duration = Number.isFinite(meetingSeries.duration_ms) ? meetingSeries.duration_ms : 0;
    const occurrence = toValidInstance(
      getFirstMeetingInstanceOnOrAfter(meetingSeries, new Date(nowInMilliseconds - duration)),
    );

    occurrenceCache.set(meetingKey, {meetingSeries, occurrence});

    return occurrence;
  };

  const endRunning = (meetingKey: string): void => {
    const running = Maybe.of(runningOccurrences.get(meetingKey));

    if (maybe.isJust(running)) {
      runningOccurrences.delete(meetingKey);
      onEnd(running.value);
    }
  };

  const evaluate = (): void => {
    const nowInMilliseconds = clock.currentUnixEpochMilliseconds;
    const currentMeetingKeys = new Set<string>();
    let nextCheckInMilliseconds = recheckIntervalInMilliseconds;

    for (const meetingSeries of meetingSeriesList) {
      const meetingKey = toMeetingIdKey(meetingSeries.qualified_id);

      if (invalidatedMeetingKeys.has(meetingKey)) {
        continue;
      }

      currentMeetingKeys.add(meetingKey);
      const occurrence = getCurrentOrNextOccurrence(meetingKey, meetingSeries, nowInMilliseconds);
      const running = occurrence.andThen((instance): Maybe<MeetingInstance> => {
        return isRunningAt(instance, nowInMilliseconds) ? Maybe.just(instance) : Maybe.nothing();
      });
      const previous = Maybe.of(runningOccurrences.get(meetingKey));
      // The start identifies an occurrence: a new end time keeps it until that end, and a wall clock set
      // back before the start does not end it.
      const isPreviousStillCurrent =
        maybe.isJust(previous) &&
        occurrence.mapOr(false, instance => {
          return instance.start.getTime() === previous.value.start.getTime();
        });

      if (maybe.isJust(previous) && !isPreviousStillCurrent) {
        endRunning(meetingKey);
      }

      if (maybe.isJust(running)) {
        const occurrenceKey = toOccurrenceKey(meetingKey, running.value);

        runningOccurrences.set(meetingKey, running.value);

        if (!startedOccurrenceKeys.has(occurrenceKey)) {
          startedOccurrenceKeys.add(occurrenceKey);
          onStart({
            meetingInstance: running.value,
            isCatchUp: nowInMilliseconds - running.value.start.getTime() > lateStartThresholdInMilliseconds,
          });
        }

        nextCheckInMilliseconds = Math.min(
          nextCheckInMilliseconds,
          running.value.end.getTime() - nowInMilliseconds + 1,
        );
      } else if (maybe.isJust(occurrence)) {
        nextCheckInMilliseconds = Math.min(
          nextCheckInMilliseconds,
          occurrence.value.start.getTime() - nowInMilliseconds,
        );
      }
    }

    for (const meetingKey of [...runningOccurrences.keys()]) {
      if (!currentMeetingKeys.has(meetingKey)) {
        endRunning(meetingKey);
      }
    }

    for (const meetingKey of [...occurrenceCache.keys()]) {
      if (!currentMeetingKeys.has(meetingKey)) {
        occurrenceCache.delete(meetingKey);
      }
    }

    arm(Math.max(nextCheckInMilliseconds, 1));
  };

  const cancelTimer = (): void => {
    if (maybe.isJust(timeoutId)) {
      clock.clearTimeout(timeoutId.value);
      timeoutId = Maybe.nothing();
    }
  };

  const arm = (delayInMilliseconds: number): void => {
    cancelTimer();
    timeoutId = Maybe.just(clock.setTimeout(evaluate, delayInMilliseconds));
  };

  return {
    sync: meetingSeries => {
      const nextMeetingKeys = new Set(
        meetingSeries.map(meeting => {
          return toMeetingIdKey(meeting.qualified_id);
        }),
      );

      // A cancelled meeting that left the list can come back, for example when the self user is added again.
      for (const meetingKey of [...invalidatedMeetingKeys]) {
        if (!nextMeetingKeys.has(meetingKey)) {
          invalidatedMeetingKeys.delete(meetingKey);
        }
      }

      meetingSeriesList = meetingSeries;
      evaluate();
    },
    invalidate: meetingId => {
      const meetingKey = toMeetingIdKey(meetingId);

      invalidatedMeetingKeys.add(meetingKey);
      endRunning(meetingKey);
      occurrenceCache.delete(meetingKey);
    },
    stop: () => {
      cancelTimer();
      meetingSeriesList = [];
      occurrenceCache.clear();
      runningOccurrences.clear();
      startedOccurrenceKeys.clear();
      invalidatedMeetingKeys.clear();
    },
  };
};
