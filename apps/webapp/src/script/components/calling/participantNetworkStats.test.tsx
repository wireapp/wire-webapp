import {setStrings, setLocale} from '../../util/localizerUtil/translate';
import {act, render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type ReactNode} from 'react';
import type {NetworkQualityInterval} from '../../repositories/calling/networkQualityInterval';
import {ParticipantNetworkStats, ParticipantNetworkStatsProvider} from './participantNetworkStats';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {
  NETWORK_STATS_HISTORY_WINDOW_MS,
  type NetworkStatsHistoryEntry,
} from '../../repositories/calling/networkStatsHistory';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'setSystemTime' | 'advanceTimersByTime' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

const selfSample: ParticipantNetworkSample = {
  receivedAt: 1000,
  quality: 1,
  rttMs: 24,
  peer: 'Server',
  connection: {candidate: 'Relay', protocol: 'UDP', local_proto: 'TLS', local_cand: 'Relay'},
  audio: [{bitrate: 32000, jitter: 3, loss: 0}],
  video: [{bitrate: 1240000, jitter: 8, loss: 0, width: 1280, height: 720, fps: 30}],
};
const peerSample: ParticipantNetworkSample = {
  receivedAt: 1000,
  quality: null,
  rttMs: null,
  audio: [{bitrate: 32000, jitter: 5, loss: 0}],
  video: [{bitrate: 1080000, jitter: 12, loss: 0.12, width: 1280, height: 720, fps: 30}],
};

describe('connection statistics integration', () => {
  beforeAll(() => {
    setStrings({
      en: {
        videoCallStatsMediaRegion: 'videoCallStatsMediaRegion:{media}',
        videoCallStatsHistoryLabel: 'videoCallStatsHistoryLabel:{label}',
      },
    });
    setLocale('en');
  });

  describe('sidebar network statistics', () => {
    it('shows connection and media data without popup triggers', () => {
      render(<ParticipantNetworkStats name="Me" isSelf sample={selfSample} />);
      expect(screen.getByText('videoCallStatsTurnRelay')).toBeInTheDocument();
      expect(screen.getByText('videoCallStatsServer')).toBeInTheDocument();
      expect(screen.getByText('24 ms')).toBeInTheDocument();
      expect(screen.getByText('1.24 Mbit/s')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'videoCallStatsForParticipant'})).not.toBeInTheDocument();
    });
    it('shows waiting and unavailable values instead of fabricated metrics', () => {
      const view = render(<ParticipantNetworkStats name="Me" isSelf />);
      expect(screen.getByRole('status')).toHaveTextContent('videoCallStatsWaiting');
      expect(screen.getByRole('status').parentElement?.firstElementChild).toBe(screen.getByRole('status'));
      view.rerender(
        <ParticipantNetworkStats
          name="Me"
          isSelf
          sample={{
            ...selfSample,
            quality: 3,
            rttMs: null,
            video: [{bitrate: -1, jitter: -1, loss: -1, width: 0, height: 0, fps: -1}],
          }}
        />,
      );
      expect(screen.getByText('videoCallStatsPoor')).toBeInTheDocument();
      expect(
        within(screen.getByRole('region', {name: 'videoCallStatsMediaRegion:videoCallStatsVideo'})).getByText(
          'videoCallStatsNoVideo',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText('-1%')).not.toBeInTheDocument();
    });
    it('supports Off and re-enables collection through the settings', async () => {
      const user = userEvent.setup();
      const Wrapper = (): ReactNode => {
        const [interval, setInterval] = useState<NetworkQualityInterval>(10);
        return (
          <ParticipantNetworkStatsProvider intervalSeconds={interval} onIntervalChange={setInterval}>
            <ParticipantNetworkStats name="Me" isSelf sections="connection" sample={selfSample} />
          </ParticipantNetworkStatsProvider>
        );
      };
      render(<Wrapper />);
      const select = screen.getByRole('combobox', {name: 'videoCallStatsInterval'});
      expect(
        within(select)
          .getAllByRole('option')
          .map(option => {
            return (option as HTMLOptionElement).value;
          }),
      ).toEqual(['1', '5', '10', '20', '0']);
      await user.selectOptions(select, '0');
      const off = screen.getByRole('status');
      expect(off).toHaveTextContent('videoCallStatsOffMessage');
      expect(off.parentElement?.firstElementChild).toBe(off);
      expect(screen.queryByRole('img', {name: /^videoCallStatsHistoryLabel:/})).not.toBeInTheDocument();
      expect(select).toHaveValue('0');
      await user.selectOptions(select, '5');
      expect(select).toHaveValue('5');
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
    it('retains the selected interval when updating it fails', async () => {
      const user = userEvent.setup();
      render(
        <ParticipantNetworkStatsProvider
          intervalSeconds={10}
          onIntervalChange={() => {
            throw Error('Cannot update AVS interval');
          }}
        >
          <ParticipantNetworkStats name="Me" isSelf sections="connection" />
        </ParticipantNetworkStatsProvider>,
      );
      const select = screen.getByRole('combobox');
      await user.selectOptions(select, '5');
      expect(select).toHaveValue('10');
      expect(screen.getByRole('alert')).toHaveTextContent('Cannot update AVS interval');
    });
    it('shows zero sending audio while muted, retains history for five minutes and resumes after unmuting', () => {
      testTimerApi.useFakeTimers();
      testTimerApi.setSystemTime(1000000);
      const before = {...selfSample, receivedAt: 999000};
      const muted = {...selfSample, receivedAt: 1000000, audioMuted: true};
      const history = [before, muted].map(sample => {
        return {receivedAt: sample.receivedAt, intervalSeconds: 1, sample};
      });
      const view = render(
        <ParticipantNetworkStats name="Me" isSelf isAudioMuted sample={muted} history={history} sections="media" />,
      );
      try {
        const audio = within(screen.getByRole('region', {name: 'videoCallStatsMediaRegion:videoCallStatsAudio'}));
        expect(audio.getByText('videoCallStatsNoAudio')).toBeInTheDocument();
        expect(audio.getByText('0 kbit/s', {selector: 'dd'})).toBeInTheDocument();
        const graphName = 'videoCallStatsHistoryLabel:videoCallStatsAudio videoCallStatsBandwidth';
        const line = audio.getByRole('img', {name: graphName}).querySelector('polyline');
        const points = line
          ?.getAttribute('points')
          ?.trim()
          .split(/\s+/)
          .map(point => {
            return point.split(',').map(Number);
          });
        expect(points?.length).toBeGreaterThan(1);
        expect(points?.at(-1)?.[1]).toBeGreaterThan(points?.[0]?.[1] ?? Infinity);
        act(() => {
          testTimerApi.advanceTimersByTime(NETWORK_STATS_HISTORY_WINDOW_MS);
        });
        expect(audio.getByText('videoCallStatsNoAudio')).toBeInTheDocument();
        expect(audio.queryByRole('img', {name: graphName})).not.toBeInTheDocument();
        const resumed = {...selfSample, receivedAt: Date.now()};
        view.rerender(
          <ParticipantNetworkStats
            name="Me"
            isSelf
            sample={resumed}
            history={[{receivedAt: resumed.receivedAt, intervalSeconds: 1, sample: resumed}]}
            sections="media"
          />,
        );
        expect(audio.queryByText('videoCallStatsNoAudio')).not.toBeInTheDocument();
        expect(audio.getByText('32 kbit/s', {selector: 'dd'})).toBeInTheDocument();
      } finally {
        view.unmount();
        testTimerApi.useRealTimers();
      }
    });

    it('renders collected video history, retains gaps, and returns to No video on expiry', async () => {
      testTimerApi.useFakeTimers();
      testTimerApi.setSystemTime(1000000);
      const video = {...peerSample.video[0], trackId: 'remote-video'};
      const before: ParticipantNetworkSample = {...peerSample, receivedAt: 998000, video: [video]};
      const missing: ParticipantNetworkSample = {...peerSample, receivedAt: 999000, video: []};
      const resumed: ParticipantNetworkSample = {...peerSample, receivedAt: 1000000, video: [video]};
      const history: NetworkStatsHistoryEntry[] = [before, missing].map(sample => {
        return {receivedAt: sample.receivedAt, intervalSeconds: 1, sample};
      });
      const view = render(<ParticipantNetworkStats name="Alice" isSelf={false} sample={missing} history={history} />);
      try {
        expect(screen.getByText('videoCallStatsNoVideo')).toBeInTheDocument();
        expect(
          screen.getByRole('img', {name: 'videoCallStatsHistoryLabel:videoCallStatsVideo videoCallStatsBandwidth'}),
        ).toBeInTheDocument();
        const complete = [...history, {receivedAt: resumed.receivedAt, intervalSeconds: 1, sample: resumed}];
        view.rerender(<ParticipantNetworkStats name="Alice" isSelf={false} sample={resumed} history={complete} />);
        expect(screen.queryByText('videoCallStatsNoVideo')).not.toBeInTheDocument();
        expect(
          screen
            .getByRole('img', {name: 'videoCallStatsHistoryLabel:videoCallStatsVideo videoCallStatsBandwidth'})
            .querySelectorAll('polyline'),
        ).toHaveLength(2);
        act(() => {
          testTimerApi.advanceTimersByTime(NETWORK_STATS_HISTORY_WINDOW_MS);
        });
        view.rerender(<ParticipantNetworkStats name="Alice" isSelf={false} history={complete} />);
        expect(screen.getByText('videoCallStatsNoVideo')).toBeInTheDocument();
        expect(
          screen.queryByRole('img', {name: 'videoCallStatsHistoryLabel:videoCallStatsVideo videoCallStatsBandwidth'}),
        ).not.toBeInTheDocument();
      } finally {
        view.unmount();
        testTimerApi.useRealTimers();
      }
    });
  });

  it('keeps waiting through initial empty samples and clears it on a real connection measurement', () => {
    const empty: ParticipantNetworkSample = {receivedAt: Date.now(), quality: null, rttMs: null, audio: [], video: []};
    const view = render(<ParticipantNetworkStats name="Me" isSelf sections="connection" />);
    expect(screen.getByRole('status')).toHaveTextContent('videoCallStatsWaiting');
    view.rerender(<ParticipantNetworkStats name="Me" isSelf sections="connection" sample={empty} />);
    expect(screen.getByRole('status')).toHaveTextContent('videoCallStatsWaiting');
    view.rerender(
      <ParticipantNetworkStats name="Me" isSelf sections="connection" sample={{...empty, quality: 0, rttMs: -1}} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('videoCallStatsWaiting');
    view.rerender(<ParticipantNetworkStats name="Me" isSelf sections="connection" sample={{...empty, rttMs: 25}} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    view.rerender(<ParticipantNetworkStats name="Me" isSelf sections="connection" sample={{...empty, quality: 1}} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
