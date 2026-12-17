/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import {describe, expect, it, vi} from 'vitest';

import {createCallNetworkStatsReport, downloadCallNetworkStatsReport} from './callNetworkStatsReport';

import {Participant} from '../../repositories/calling/participant';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {NETWORK_STATS_HISTORY_WINDOW_MS} from '../../repositories/calling/networkStatsHistory';
import {User} from '../../repositories/entity/user/user';
import {translateForTest} from '../../util/test/translateForTest';

describe('network statistics report', () => {
  it('exports identified senders and receivers with only the current five-minute history, including pauses', async () => {
    const now = 1000000;
    const self = new Participant(new User('self', 'example.com', translateForTest), 'self-client');
    const peer = new Participant(new User('peer', 'example.com', translateForTest), 'peer-client');
    const sample: ParticipantNetworkSample = {receivedAt: now, quality: 1, rttMs: 20, audio: [], video: []};
    self.networkStats(sample);
    peer.networkStats({...sample, receivedAt: now - NETWORK_STATS_HISTORY_WINDOW_MS});
    const pause = {receivedAt: now - 1000, intervalSeconds: 0};
    self.networkStatsHistory([
      {receivedAt: now - NETWORK_STATS_HISTORY_WINDOW_MS, intervalSeconds: 10, sample},
      pause,
      {receivedAt: now, intervalSeconds: 10, sample},
      {receivedAt: now + 1, intervalSeconds: 10, sample},
    ]);
    const report = createCallNetworkStatsReport({
      participants: [self, peer],
      selfParticipant: self,
      intervalSeconds: 0,
      now,
    });
    expect(report.participants).toHaveLength(2);
    expect(report.intervalSeconds).toBe(0);
    expect(report.participants[0]).toMatchObject({
      participantId: 'self@example.com',
      direction: 'outbound',
      sample,
      history: [pause, {receivedAt: now, intervalSeconds: 10, sample}],
    });
    expect(report.participants[1]).toMatchObject({
      participantId: 'peer@example.com',
      direction: 'inbound',
      sample: null,
    });
    const download = vi.fn();
    downloadCallNetworkStatsReport(report, download);
    const [blob, filename, mime] = download.mock.calls[0];
    expect(filename).toMatch(/^wire-network-statistics-.*\.json$/);
    expect(mime).toBe('application/json');
    const contents = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        return resolve(String(reader.result));
      };
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    expect(JSON.parse(contents)).toEqual(report);
  });
  it('retains changing track IDs while removing user/client identifiers from latest and historical samples', () => {
    const user = new User('secret-user', 'example.com', translateForTest);
    user.name('Private Name');
    const self = new Participant(user, 'secret-client');
    const now = 1000000;
    const audio = {
      bitrate: 32000,
      jitter: 5,
      loss: 0,
      trackId: 'secret-track',
      userId: 'secret-raw-user',
      clientId: 'secret-raw-client',
    };
    const video = {...audio, width: 1280, height: 720, fps: 30};
    const sample: ParticipantNetworkSample = {receivedAt: now, quality: 1, rttMs: 20, audio: [audio], video: [video]};
    self.networkStats(sample);
    const previousSample = {
      ...sample,
      receivedAt: now - 1000,
      audio: [{...audio, trackId: 'previous-audio-track'}],
      video: [{...video, trackId: 'previous-video-track'}],
    };
    self.networkStatsHistory([
      {receivedAt: now - 1000, intervalSeconds: 10, sample: previousSample},
      {receivedAt: now, intervalSeconds: 10, sample},
    ]);
    const report = createCallNetworkStatsReport({
      participants: [self],
      selfParticipant: self,
      intervalSeconds: 10,
      now,
    });
    const serialized = JSON.stringify(report);
    expect(report.participants[0].participantId).toBe('secret-user@example.com');
    expect(report.schemaVersion).toBe(2);
    for (const key of ['name', 'userId', 'clientId', 'conversationId']) {
      expect(serialized).not.toContain('"' + key + '"');
    }
    for (const value of ['Private Name', 'secret-client', 'secret-raw-user', 'secret-raw-client']) {
      expect(serialized).not.toContain(value);
    }
    expect(serialized.match(/secret-user@example.com/g)).toHaveLength(1);
    expect(report.participants[0].sample?.audio).toEqual([
      {trackId: 'secret-track', bitrate: 32000, jitter: 5, loss: 0},
    ]);
    expect(report.participants[0].sample?.video).toEqual([
      {trackId: 'secret-track', bitrate: 32000, jitter: 5, loss: 0, width: 1280, height: 720, fps: 30},
    ]);
    expect(report.participants[0].history[0].sample?.audio[0].trackId).toBe('previous-audio-track');
    expect(report.participants[0].history[0].sample?.video[0].trackId).toBe('previous-video-track');
    expect(report.participants[0].history[1].sample?.video[0].trackId).toBe('secret-track');
    expect(self.networkStats()?.audio[0]).toHaveProperty('trackId', 'secret-track');
  });
});
