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

import {startOfDay} from 'date-fns';
import ko from 'knockout';
import {container} from 'tsyringe';

import {
  emptyMeetingsSidebarStatus,
  getMeetingsSidebarInstances,
  getMeetingsSidebarStatus,
  getMillisecondsUntilMeetingsSidebarStatusChange,
  type MeetingsSidebarStatus,
} from './meetingsSidebarStatus';

import {useApplicationContext} from '../../../page/rootProvider';
import {CallState} from '../../../repositories/calling/callState';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {type CallSnapshot, isSelfInMeetingCall} from '../meetingPrep/isMeetingCallInProgress';
import {useMeetingStore} from '../meetingStore/meetingStoreProvider';

/** Longest wait between two status checks, so a sleep or a clock change is caught within a minute. */
const statusRecheckIntervalInMilliseconds = 60_000;

interface ClockReading {
  readonly nowInMilliseconds: number;
}

/** Sidebar status of today's meetings, updated at each boundary and when the meetings or the calls change. */
export const useMeetingsSidebarStatus = (): MeetingsSidebarStatus => {
  const {clock} = useApplicationContext();
  const meetingSeries = useMeetingStore(state => {
    return state.meetingSeries;
  });
  const hasLoadError = useMeetingStore(state => {
    return state.hasLoadError;
  });
  const callState = container.resolve(CallState);
  const callSnapshotSource = useMemo(() => {
    return {
      callSnapshots: ko.pureComputed((): readonly CallSnapshot[] => {
        return callState.calls().map(call => {
          return {qualifiedConversationId: call.conversation.qualifiedId, state: call.state()};
        });
      }),
    };
  }, [callState]);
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
  }, [callSnapshots, clock, meetingSeries]);

  useEffect((): (() => void) => {
    const delay = Math.min(
      getMillisecondsUntilMeetingsSidebarStatusChange(meetingInstances, clockReading.nowInMilliseconds),
      statusRecheckIntervalInMilliseconds,
    );
    const timeoutId = clock.setTimeout(() => {
      setClockReading({nowInMilliseconds: clock.currentUnixEpochMilliseconds});
    }, delay);

    return (): void => {
      clock.clearTimeout(timeoutId);
    };
  }, [clock, clockReading, meetingInstances]);

  return useMemo((): MeetingsSidebarStatus => {
    if (hasLoadError) {
      return emptyMeetingsSidebarStatus;
    }

    return getMeetingsSidebarStatus({
      meetingInstances,
      nowInMilliseconds,
      isSelfInMeetingCall: qualifiedConversationId => {
        return isSelfInMeetingCall(callSnapshots, qualifiedConversationId);
      },
    });
  }, [callSnapshots, hasLoadError, meetingInstances, nowInMilliseconds]);
};
