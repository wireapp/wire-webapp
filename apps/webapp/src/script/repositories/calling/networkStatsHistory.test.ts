import {createDeterministicClock, type DeterministicClock} from '@enormora/clock/deterministic-clock';

import {fn} from '@vitest/spy';

import {NetworkStatsHistory, NETWORK_STATS_HISTORY_WINDOW_MS} from './networkStatsHistory';
import type {ParticipantNetworkSample} from './networkStats.types';
import {Participant} from './participant';
import {User} from '../entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';

type TestTimerApi = Pick<
  typeof jest,
  'useFakeTimers' | 'setSystemTime' | 'useRealTimers' | 'getTimerCount' | 'advanceTimersByTime'
>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

const sample = (receivedAt = Date.now()): ParticipantNetworkSample => {
  return {receivedAt, quality: 1, rttMs: 20, audio: [], video: []};
};

describe('call-local network statistics history', () => {
  const onExpiry = fn<(...invocationArguments: []) => void>();
  let clock: DeterministicClock;
  let history: NetworkStatsHistory;
  beforeEach(() => {
    clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_000_000_000n});
    history = new NetworkStatsHistory(onExpiry, clock);
    onExpiry.mockClear();
  });
  afterEach(() => {
    history.clear();
  });

  it('retains a bounded five-minute window while samples arrive', () => {
    for (let index = 0; index < 400; index++) {
      history.append(sample(clock.currentUnixEpochMilliseconds), 1);
      clock.advanceByMilliseconds(1000);
    }
    expect(history.entries().length).toBeLessThanOrEqual(300);
    expect(
      history.entries().every(entry => {
        return entry.receivedAt > clock.currentUnixEpochMilliseconds - NETWORK_STATS_HISTORY_WINDOW_MS;
      }),
    ).toBe(true);
    clock.advanceByMilliseconds(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(history.entries()).toEqual([]);
  });

  it('marks Off as a gap and expires entries using the injected clock without new samples', () => {
    history.append(sample(clock.currentUnixEpochMilliseconds), 20);
    clock.advanceByMilliseconds(1000);
    history.pause();
    expect(history.entries()).toHaveLength(2);
    expect(history.entries()[1]).toEqual({receivedAt: clock.currentUnixEpochMilliseconds, intervalSeconds: 0});
    clock.advanceByMilliseconds(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(history.entries()).toEqual([]);
    expect(onExpiry).toHaveBeenCalled();
  });

  it('cancels the scheduled expiry when cleared', () => {
    history.append(sample(clock.currentUnixEpochMilliseconds), 10);
    history.clear();
    clock.advanceByMilliseconds(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(history.entries()).toEqual([]);
    expect(onExpiry).not.toHaveBeenCalled();
  });
});

describe('participant network statistics cleanup', () => {
  beforeEach(() => {
    testTimerApi.useFakeTimers();
    testTimerApi.setSystemTime(1000000);
  });
  afterEach(() => {
    testTimerApi.useRealTimers();
  });

  it('clears samples and the expiry timer at call cleanup', () => {
    const participant = new Participant(new User('self', 'example.com', translateForTest), 'client');
    participant.recordNetworkStats(sample(), 10);
    participant.pauseNetworkStats();
    expect(participant.networkStatsHistory()).toHaveLength(2);
    participant.releaseMediaStream(true);
    expect(participant.networkStatsHistory()).toEqual([]);
    expect(participant.networkStats()).toBeUndefined();
    expect(testTimerApi.getTimerCount()).toBe(0);
  });

  it('expires the latest snapshot as well as history when AVS stops delivering samples', () => {
    const participant = new Participant(new User('self', 'example.com', translateForTest), 'client');
    participant.recordNetworkStats(sample(), 10);
    testTimerApi.advanceTimersByTime(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(participant.networkStats()).toBeUndefined();
    expect(participant.networkStatsHistory()).toEqual([]);
    participant.clearNetworkStats();
  });

  it('uses the injected clock for both history expiry and the latest snapshot', () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_000_000_000n});
    const participant = new Participant(new User('self', 'example.com', translateForTest), 'client', clock);
    const latest = sample(clock.currentUnixEpochMilliseconds);
    participant.recordNetworkStats(latest, 10);
    clock.advanceByMilliseconds(NETWORK_STATS_HISTORY_WINDOW_MS - 1);
    expect(participant.networkStats()).toEqual(latest);
    expect(participant.networkStatsHistory()).toHaveLength(1);
    clock.advanceByMilliseconds(1);
    expect(Date.now()).toBe(1000000);
    expect(participant.networkStats()).toBeUndefined();
    expect(participant.networkStatsHistory()).toEqual([]);
    participant.clearNetworkStats();
  });
});
