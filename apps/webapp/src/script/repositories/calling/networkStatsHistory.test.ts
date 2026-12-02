import {NetworkStatsHistory, NETWORK_STATS_HISTORY_WINDOW_MS} from './networkStatsHistory';
import type {ParticipantNetworkSample} from './participantNetworkStats';
import {Participant} from './participant';
import {User} from '../entity/user';
import {translateForTest} from '../../util/test/translateForTest';

const sample = (): ParticipantNetworkSample => {
  return {receivedAt: Date.now(), quality: 1, rttMs: 20, audio: [], video: []};
};

describe('call-local network statistics history', () => {
  const onExpiry = jest.fn<void, []>();
  let history: NetworkStatsHistory;
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1000000);
    history = new NetworkStatsHistory(onExpiry);
    onExpiry.mockClear();
  });
  afterEach(() => {
    history.clear();
    jest.useRealTimers();
  });

  it('retains a bounded five-minute window while samples arrive', () => {
    for (let index = 0; index < 400; index++) {
      history.append(sample(), 1);
      jest.advanceTimersByTime(1000);
    }
    expect(history.entries().length).toBeLessThanOrEqual(300);
    expect(
      history.entries().every(entry => {
        return entry.receivedAt > Date.now() - NETWORK_STATS_HISTORY_WINDOW_MS;
      }),
    ).toBe(true);
    expect(jest.getTimerCount()).toBe(1);
  });

  it('marks Off as a gap while retaining earlier data, then expires it without new callbacks', () => {
    history.append(sample(), 20);
    jest.advanceTimersByTime(1000);
    history.pause();
    expect(history.entries()).toHaveLength(2);
    expect(history.entries()[1].sample).toBeUndefined();
    jest.advanceTimersByTime(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(history.entries()).toEqual([]);
    expect(onExpiry).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('clears samples and the expiry timer at call cleanup', () => {
    const participant = new Participant(new User('self', 'example.com', translateForTest), 'client');
    participant.recordNetworkStats(sample(), 10);
    participant.pauseNetworkStats();
    expect(participant.networkStatsHistory()).toHaveLength(2);
    participant.releaseMediaStream(true);
    expect(participant.networkStatsHistory()).toEqual([]);
    expect(participant.networkStats()).toBeUndefined();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('expires the latest snapshot as well as history when AVS stops delivering samples', () => {
    const participant = new Participant(new User('self', 'example.com', translateForTest), 'client');
    participant.recordNetworkStats(sample(), 10);
    jest.advanceTimersByTime(NETWORK_STATS_HISTORY_WINDOW_MS);
    expect(participant.networkStats()).toBeUndefined();
    expect(participant.networkStatsHistory()).toEqual([]);
    participant.clearNetworkStats();
  });
});
