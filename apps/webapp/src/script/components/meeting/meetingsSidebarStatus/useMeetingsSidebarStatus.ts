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

import {useEffect, useLayoutEffect, useMemo, useState} from 'react';

import type {Clock} from '@enormora/clock/clock';
import {startOfDay} from 'date-fns';
import ko from 'knockout';

import type {STATE as CALL_STATE} from '@wireapp/avs';

import {
  emptyMeetingsSidebarStatus,
  getMeetingsSidebarInstances,
  getMeetingsSidebarPeekSelection,
  getMeetingsSidebarStatus,
  getMillisecondsUntilMeetingsSidebarPeekChange,
  getMillisecondsUntilMeetingsSidebarStatusChange,
  type MeetingsSidebarPeekSelection,
  type MeetingsSidebarStatus,
} from './meetingsSidebarStatus';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {type CallSnapshot, isSelfInMeetingCall} from '../meetingPrep/isMeetingCallInProgress';
import type {MeetingSeries} from '../types/meetingSeries';

/** Longest wait between two status checks, so a sleep or a clock change is caught within a minute. */
const statusRecheckIntervalInMilliseconds = 60_000;

interface ClockReading {
  readonly nowInMilliseconds: number;
}

/** The part of a call the status reads. Both reads are knockout observables, so the status follows them. */
interface MeetingsSidebarCall {
  readonly conversation: {readonly qualifiedId: QualifiedId};
  readonly state: () => CALL_STATE;
}

/** What the status reads from the app. The caller passes them in, so this hook stays out of the app-wide import cycle. */
export interface MeetingsSidebarStatusSources {
  readonly clock: Clock;
  readonly meetingSeries: readonly MeetingSeries[];
  readonly hasLoadError: boolean;
  /** The calls of this device, as a knockout observable. */
  readonly calls: () => readonly MeetingsSidebarCall[];
}

export interface MeetingsSidebarState {
  readonly status: MeetingsSidebarStatus;
  readonly peek: MeetingsSidebarPeekSelection;
  readonly hasLoadError: boolean;
}

const emptyPeekSelection: MeetingsSidebarPeekSelection = {earlierCount: 0, rows: [], moreCount: 0};

/** Today's status and peek of the Meetings entry, updated at each boundary and when meetings or calls change. */
export const useMeetingsSidebarStatus = (
  {clock, meetingSeries, hasLoadError, calls}: MeetingsSidebarStatusSources,
  isPeekOpen: boolean,
): MeetingsSidebarState => {
  const callSnapshotSource = useMemo(() => {
    return {
      callSnapshots: ko.pureComputed((): readonly CallSnapshot[] => {
        return calls().map(call => {
          return {qualifiedConversationId: call.conversation.qualifiedId, state: call.state()};
        });
      }),
    };
  }, [calls]);
  const {callSnapshots} = useKoSubscribableChildren(callSnapshotSource, ['callSnapshots']);
  const [clockReading, setClockReading] = useState((): ClockReading => {
    return {nowInMilliseconds: clock.currentUnixEpochMilliseconds};
  });
  const {nowInMilliseconds} = clockReading;
  const dayStartInMilliseconds = startOfDay(new Date(nowInMilliseconds)).getTime();
  const meetingInstances = useMemo(() => {
    return getMeetingsSidebarInstances(meetingSeries, dayStartInMilliseconds);
  }, [dayStartInMilliseconds, meetingSeries]);

  useLayoutEffect((): void => {
    setClockReading({nowInMilliseconds: clock.currentUnixEpochMilliseconds});
  }, [callSnapshots, clock, isPeekOpen, meetingSeries]);

  useEffect((): (() => void) => {
    const delay = Math.min(
      getMillisecondsUntilMeetingsSidebarStatusChange(meetingInstances, clockReading.nowInMilliseconds),
      isPeekOpen
        ? getMillisecondsUntilMeetingsSidebarPeekChange(meetingInstances, clockReading.nowInMilliseconds)
        : statusRecheckIntervalInMilliseconds,
      statusRecheckIntervalInMilliseconds,
    );
    const timeoutId = clock.setTimeout(() => {
      setClockReading({nowInMilliseconds: clock.currentUnixEpochMilliseconds});
    }, delay);

    return (): void => {
      clock.clearTimeout(timeoutId);
    };
  }, [clock, clockReading, isPeekOpen, meetingInstances]);

  return useMemo((): MeetingsSidebarState => {
    if (hasLoadError) {
      return {status: emptyMeetingsSidebarStatus, peek: emptyPeekSelection, hasLoadError};
    }

    const input = {
      meetingInstances,
      nowInMilliseconds,
      isSelfInMeetingCall: (qualifiedConversationId: QualifiedId): boolean => {
        return isSelfInMeetingCall(callSnapshots, qualifiedConversationId);
      },
    };

    return {
      status: getMeetingsSidebarStatus(input),
      peek: getMeetingsSidebarPeekSelection(input),
      hasLoadError,
    };
  }, [callSnapshots, hasLoadError, meetingInstances, nowInMilliseconds]);
};
