import {setStrings, setLocale} from '../../util/localizerUtil';
import statsEnglish from '../../../i18n/en-US.json';
import statsGerman from '../../../i18n/de-DE.json';
import {act, render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type ReactNode} from 'react';
import type {NetworkQualityInterval} from '../../repositories/calling/networkQualityInterval';
import {
  ParticipantNetworkStats,
  ParticipantNetworkStatsProvider,
  NetworkStatsToolbarButton,
} from './participantNetworkStats';
import type {ParticipantNetworkSample} from '../../repositories/calling/participantNetworkStats';
import {
  NETWORK_STATS_HISTORY_WINDOW_MS,
  type NetworkStatsHistoryEntry,
} from '../../repositories/calling/networkStatsHistory';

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
    setStrings({en: statsEnglish, de: statsGerman});
    setLocale('en');
  });

  describe('sidebar network statistics', () => {
    it('shows connection and media data without popup triggers', () => {
      render(<ParticipantNetworkStats name="Me" isSelf sample={selfSample} />);
      expect(screen.getByText('TURN relay')).toBeInTheDocument();
      expect(screen.getByText('Server')).toBeInTheDocument();
      expect(screen.getByText('24 ms')).toBeInTheDocument();
      expect(screen.getByText('1.24 Mbit/s')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', {name: /Network statistics/})).not.toBeInTheDocument();
    });
    it('shows waiting and unavailable values instead of fabricated metrics', () => {
      const view = render(<ParticipantNetworkStats name="Me" isSelf />);
      expect(screen.getByRole('status')).toHaveTextContent('Waiting for connection statistics');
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
      expect(screen.getByText('Poor')).toBeInTheDocument();
      expect(within(screen.getByRole('region', {name: 'Video statistics'})).getByText('No video')).toBeInTheDocument();
      expect(screen.queryByText('-1%')).not.toBeInTheDocument();
    });
    it('shares interval and Off state between settings and the toolbar and re-enables collection', async () => {
      const user = userEvent.setup();
      const press = jest.fn<void, []>();
      const Wrapper = (): ReactNode => {
        const [interval, setInterval] = useState<NetworkQualityInterval>(10);
        return (
          <ParticipantNetworkStatsProvider intervalSeconds={interval} onIntervalChange={setInterval}>
            <NetworkStatsToolbarButton expanded onPress={press} />
            <ParticipantNetworkStats name="Me" isSelf sections="connection" sample={selfSample} />
          </ParticipantNetworkStatsProvider>
        );
      };
      render(<Wrapper />);
      const select = screen.getByRole('combobox', {name: 'Update interval'});
      for (const value of ['0', '1', '5', '10', '20'])
        expect(
          within(select).getByRole('option', {
            name: value === '0' ? 'Off' : value === '1' ? '1 second' : value + ' seconds',
          }),
        ).toHaveValue(value);
      await user.selectOptions(select, '0');
      const off = screen.getByRole('status');
      expect(off).toHaveTextContent('Statistics are off.');
      expect(off.parentElement?.firstElementChild).toBe(off);
      expect(screen.queryByRole('img', {name: /history over/})).not.toBeInTheDocument();
      const button = screen.getByRole('button', {name: 'Connection statistics (Off)'});
      expect(button).toHaveTextContent('Off');
      await user.click(button);
      expect(press).toHaveBeenCalledTimes(1);
      await user.selectOptions(select, '5');
      expect(screen.getByRole('button', {name: 'Connection statistics'})).not.toHaveTextContent('Off');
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
    it('renders collected video history, retains gaps, and returns to No video on expiry', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(1000000);
      const video = {...peerSample.video[0], trackId: 'remote-video'};
      const before: ParticipantNetworkSample = {...peerSample, receivedAt: 998000, video: [video]};
      const missing: ParticipantNetworkSample = {...peerSample, receivedAt: 999000, video: []};
      const resumed: ParticipantNetworkSample = {...peerSample, receivedAt: 1000000, video: [video]};
      const history: NetworkStatsHistoryEntry[] = [before, missing].map(sample => {
        return {receivedAt: sample.receivedAt, intervalSeconds: 1, sample};
      });
      const view = render(<ParticipantNetworkStats name="Alice" isSelf={false} sample={missing} history={history} />);
      try {
        expect(screen.getByText('No video')).toBeInTheDocument();
        expect(screen.getByRole('img', {name: /Video Bandwidth history/})).toBeInTheDocument();
        const complete = [...history, {receivedAt: resumed.receivedAt, intervalSeconds: 1, sample: resumed}];
        view.rerender(<ParticipantNetworkStats name="Alice" isSelf={false} sample={resumed} history={complete} />);
        expect(screen.queryByText('No video')).not.toBeInTheDocument();
        expect(screen.getByRole('img', {name: /Video Bandwidth history/}).querySelectorAll('polyline')).toHaveLength(2);
        act(() => {
          jest.advanceTimersByTime(NETWORK_STATS_HISTORY_WINDOW_MS);
        });
        view.rerender(<ParticipantNetworkStats name="Alice" isSelf={false} history={complete} />);
        expect(screen.getByText('No video')).toBeInTheDocument();
        expect(screen.queryByRole('img', {name: /Video Bandwidth history/})).not.toBeInTheDocument();
      } finally {
        view.unmount();
        jest.useRealTimers();
      }
    });
  });

  it('keeps waiting through initial empty samples and clears it on a real connection measurement', () => {
    const empty: ParticipantNetworkSample = {receivedAt: Date.now(), quality: null, rttMs: null, audio: [], video: []};
    const view = render(<ParticipantNetworkStats name="Me" isSelf sections="connection" />);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for connection statistics');
    view.rerender(<ParticipantNetworkStats name="Me" isSelf sections="connection" sample={empty} />);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for connection statistics');
    view.rerender(
      <ParticipantNetworkStats name="Me" isSelf sections="connection" sample={{...empty, quality: 0, rttMs: -1}} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for connection statistics');
    view.rerender(<ParticipantNetworkStats name="Me" isSelf sections="connection" sample={{...empty, rttMs: 25}} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    view.rerender(<ParticipantNetworkStats name="Me" isSelf sections="connection" sample={{...empty, quality: 1}} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
