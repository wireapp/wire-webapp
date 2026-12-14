import {getQualityTone, stabilizedReceivedMediaQuality, stabilizedReceivedMetricTone} from './networkQualityRating';
import type {ParticipantNetworkSample} from './networkStats.types';
import type {NetworkStatsHistoryEntry} from './networkStatsHistory';
import {describe, expect, it} from 'vitest';

describe('shared network quality thresholds', () => {
  it.each([
    ['roundTrip', 149, 150, 300, 301],
    ['jitter', 29, 30, 50, 51],
    ['packetLoss', 4, 5, 10, 11],
  ] as const)('rates %s at the exact fair and poor boundaries', (metric, good, fair, lastFair, poor) => {
    expect(getQualityTone(metric, good)).toBe('good');
    expect(getQualityTone(metric, fair)).toBe('warning');
    expect(getQualityTone(metric, lastFair)).toBe('warning');
    expect(getQualityTone(metric, poor)).toBe('bad');
  });

  it.each([undefined, null, NaN, Infinity, -1])('does not rate an unavailable measurement (%s) as good', value => {
    expect(getQualityTone('jitter', value)).toBe('muted');
  });

  it.each([1, 10, 20])(
    'confirms changes twice at a %s-second interval, suppressing isolated spikes',
    intervalSeconds => {
      const history: NetworkStatsHistoryEntry[] = [];
      const jitter = [5, 60, 5, 35, 35, 60, 60, 5, 5];
      const expected = ['good', 'good', 'good', 'good', 'fair', 'fair', 'poor', 'poor', 'good'];
      jitter.forEach((value, index) => {
        const sample: ParticipantNetworkSample = {
          receivedAt: index * intervalSeconds * 1000,
          quality: null,
          rttMs: null,
          audio: [{bitrate: 32000, jitter: value, loss: 0}],
          video: [],
        };
        history.push({receivedAt: sample.receivedAt, intervalSeconds, sample});
        expect(stabilizedReceivedMediaQuality(sample, history, intervalSeconds)).toBe(expected[index]);
      });
    },
  );

  it('resets after pauses, missing metrics and long gaps without counting duplicate samples twice', () => {
    const sample: ParticipantNetworkSample = {
      receivedAt: 1000,
      quality: null,
      rttMs: null,
      audio: [{bitrate: 32000, jitter: 60, loss: 0}],
      video: [],
    };
    const entry = {receivedAt: 1000, intervalSeconds: 1, sample};
    expect(stabilizedReceivedMediaQuality(sample, [entry, entry], 1)).toBe('unknown');
    const next = {...sample, receivedAt: 3000};
    expect(stabilizedReceivedMediaQuality(next, [entry, {receivedAt: 2000, intervalSeconds: 0}], 1)).toBe('unknown');
    expect(stabilizedReceivedMediaQuality({...next, receivedAt: 10000}, [entry], 1)).toBe('unknown');
    expect(stabilizedReceivedMediaQuality(undefined, [entry], 1)).toBe('unknown');
    expect(stabilizedReceivedMediaQuality(sample, [entry], 0)).toBe('unknown');
    expect(stabilizedReceivedMediaQuality(sample, [entry, {receivedAt: 2000, intervalSeconds: 0}], 1)).toBe('unknown');
  });

  it('does not confirm a packet loss spike just because jitter is already impaired', () => {
    const history = [0, 0, 12].map((loss, index) => {
      const sample: ParticipantNetworkSample = {
        receivedAt: index * 1000,
        quality: null,
        rttMs: null,
        audio: [{bitrate: 32000, jitter: 35, loss}],
        video: [],
      };
      return {receivedAt: sample.receivedAt, intervalSeconds: 1, sample};
    });
    const latest = history[2].sample;
    expect(stabilizedReceivedMetricTone('jitter', latest, history, 1)).toBe('warning');
    expect(stabilizedReceivedMetricTone('loss', latest, history, 1)).toBe('good');
  });
});
