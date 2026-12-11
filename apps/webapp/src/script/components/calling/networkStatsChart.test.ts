import {isUndefined} from '@sindresorhus/is';
import {networkHistorySegments, videoIsAvailable, summarizeNetworkMedia} from './networkStatsChart';
import type {NetworkStatsHistoryEntry} from '../../repositories/calling/networkStatsHistory';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {describe, expect, it} from 'vitest';

const sample = (receivedAt: number, bitrate = 100): ParticipantNetworkSample => {
  return {
    receivedAt,
    quality: 1,
    rttMs: 20,
    audio: [],
    video: [{trackId: 'video', bitrate, jitter: 0, loss: 0, width: 640, height: 360, fps: 30}],
  };
};
const point = (receivedAt: number, bitrate = 100, intervalSeconds = 1): NetworkStatsHistoryEntry => {
  return {receivedAt, intervalSeconds, sample: sample(receivedAt, bitrate)};
};
const select = (value: ParticipantNetworkSample): number | undefined => {
  return value.video[0]?.bitrate;
};

describe('network history graph segments', () => {
  it('leaves gaps for missing video, unavailable values and Off instead of drawing zeros', () => {
    const history = [
      point(1000),
      {...point(2000), sample: {...sample(2000), video: []}},
      point(3000),
      {receivedAt: 3500, intervalSeconds: 0},
      point(4000),
      point(5000, -1),
      point(6000, 0),
    ];
    const segments = networkHistorySegments(history, select, 6000);
    expect(
      segments.map(segment => {
        return segment.map(value => {
          return value.receivedAt;
        });
      }),
    ).toEqual([[1000], [3000], [4000], [6000]]);
    expect(segments[3][0].value).toBe(0);
  });

  it('uses timestamps for twenty-second intervals, breaking a missed interval and pruning old values', () => {
    const segments = networkHistorySegments(
      [point(1000), point(350000, 100, 20), point(370000, 200, 20), point(430000, 300, 20)],
      select,
      430000,
    );
    expect(
      segments.map(segment => {
        return segment.length;
      }),
    ).toEqual([2, 1]);
  });

  it('detects absent video without mistaking unknown dimensions for an absent stream', () => {
    expect(videoIsAvailable({...sample(1000).video[0], width: 0})).toBe(true);
    expect(videoIsAvailable({...sample(1000).video[0], width: 0, height: 0, fps: 0, bitrate: 0})).toBe(false);
    expect(videoIsAvailable({...sample(1000).video[0], fps: -1, bitrate: -1})).toBe(false);
    expect(videoIsAvailable(sample(1000).video[0])).toBe(true);
  });

  it('starts a new segment on a slot change without needing a missing sample', () => {
    const first = point(1000);
    const replacement = point(2000);
    if (isUndefined(replacement.sample)) {
      throw new Error('Missing sample');
    }
    replacement.sample.video[0].trackId = 'replacement';
    const segments = networkHistorySegments([first, replacement], select, 2000, value => {
      return summarizeNetworkMedia(value.video, 'video')?.sourceKey;
    });
    expect(
      segments.map(segment => {
        return segment.length;
      }),
    ).toEqual([1, 1]);
  });

  it('ignores array ordering and sums bandwidth while keeping worst-case jitter and loss', () => {
    const first = {...sample(1000).video[0], trackId: 'first', bitrate: 100, jitter: 3, loss: 0.5};
    const second = {...first, trackId: 'second', bitrate: 200, jitter: 10, loss: 2};
    const combined = summarizeNetworkMedia([first, second], 'video');
    expect(combined?.metrics).toMatchObject({bitrate: 300, jitter: 10, loss: 2});
    expect(summarizeNetworkMedia([second, first], 'video')).toEqual(combined);
    expect(summarizeNetworkMedia([], 'audio')).toBeUndefined();
    expect(summarizeNetworkMedia([{...first, bitrate: -1}, second], 'video')?.metrics.bitrate).toBe(-1);
  });
});
