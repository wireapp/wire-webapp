import {act, render, screen, within, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState} from 'react';
import type {NetworkQualityInterval} from '../../repositories/calling/networkQualityInterval';

import {ParticipantNetworkStats, ParticipantNetworkStatsProvider} from './ParticipantNetworkStats';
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

describe('participant network statistics preview', () => {
  const renderStats = (): void => {
    render(
      <ParticipantNetworkStatsProvider>
        <ParticipantNetworkStats name="Me" isSelf variant="toolbar" sample={selfSample} />
        <ParticipantNetworkStats name="Alice" isSelf={false} sample={peerSample} />
      </ParticipantNetworkStatsProvider>,
    );
  };

  it('shows live per-participant values and only one panel at a time', async () => {
    const user = userEvent.setup();
    renderStats();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'My connection statistics'}));
    expect(within(screen.getByRole('dialog')).getByText('My connection')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('1.24 Mbit/s')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('TURN relay')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('TLS')).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Network statistics for Alice'}));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', {name: 'Network statistics for Alice'})).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('1.08 Mbit/s')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('0.12%')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByText('24 ms')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Close network statistics'}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows waiting and unavailable values instead of fabricated statistics', async () => {
    const user = userEvent.setup();
    const view = render(<ParticipantNetworkStats name="Me" isSelf variant="toolbar" />);
    await user.click(screen.getByRole('button', {name: 'My connection statistics'}));
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for AVS statistics');
    view.rerender(
      <ParticipantNetworkStats
        name="Me"
        isSelf
        variant="toolbar"
        sample={{
          ...selfSample,
          quality: 3,
          rttMs: null,
          video: [{bitrate: -1, jitter: -1, loss: -1, width: 0, height: 0, fps: -1}],
        }}
      />,
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('Poor')).toBeInTheDocument();
    expect(within(screen.getByRole('region', {name: 'Video statistics'})).getByText('No video')).toBeInTheDocument();
    expect(within(screen.getByRole('region', {name: 'Video statistics'})).queryByText('—')).not.toBeInTheDocument();
    expect(screen.queryByText('-1%')).not.toBeInTheDocument();
  });

  it('opens with the keyboard, closes on Escape and restores focus', async () => {
    const user = userEvent.setup();
    renderStats();
    const trigger = screen.getByRole('button', {name: 'My connection statistics'});
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it('keeps one media card across slot changes and summarizes concurrent streams', async () => {
    const user = userEvent.setup();
    render(
      <ParticipantNetworkStats
        name="Alice"
        isSelf={false}
        sample={{
          ...peerSample,
          video: [
            {...peerSample.video[0], trackId: 'current-main'},
            {trackId: 'current-secondary', bitrate: 420000, jitter: 20, loss: 1, width: 640, height: 360, fps: 15},
          ],
        }}
        history={[
          {
            receivedAt: Date.now() - 1000,
            intervalSeconds: 1,
            sample: {
              ...peerSample,
              receivedAt: Date.now() - 1000,
              video: [{...peerSample.video[0], trackId: 'old-slot'}],
            },
          },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', {name: 'Network statistics for Alice'}));
    expect(screen.getAllByRole('region', {name: 'Video statistics'})).toHaveLength(1);
    expect(screen.getAllByRole('region', {name: 'Audio statistics'})).toHaveLength(1);
    expect(screen.queryByText(/Track \d/)).not.toBeInTheDocument();
    expect(screen.queryByText('No video')).not.toBeInTheDocument();
    expect(screen.getByText('1.5 Mbit/s')).toBeInTheDocument();
    expect(screen.getByText('20 ms')).toBeInTheDocument();
    expect(screen.getByText('1%', {selector: 'dd'})).toBeInTheDocument();
    expect(screen.getByText('1280 × 720')).toBeInTheDocument();
  });

  it('offers the agreed intervals in self statistics and shows Off for peers too', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    const ControlledStats = (): React.ReactNode => {
      const [interval, setInterval] = useState<NetworkQualityInterval>(10);
      return (
        <ParticipantNetworkStatsProvider
          intervalSeconds={interval}
          onIntervalChange={value => {
            onChange(value);
            setInterval(value);
          }}
        >
          <ParticipantNetworkStats name="Me" isSelf variant="toolbar" />
          <ParticipantNetworkStats name="Alice" isSelf={false} />
        </ParticipantNetworkStatsProvider>
      );
    };
    render(<ControlledStats />);
    await user.click(screen.getByRole('button', {name: 'My connection statistics'}));
    const select = screen.getByRole('combobox', {name: 'Update interval'});
    expect(select).toHaveValue('10');
    expect(screen.getByRole('button', {name: 'My connection statistics'})).not.toHaveTextContent('OFF');
    expect(
      within(select)
        .getAllByRole('option')
        .map(option => {
          return option.getAttribute('value');
        }),
    ).toEqual(['1', '5', '10', '20', '0']);
    for (const interval of ['1', '5', '20', '10', '0']) {
      await user.selectOptions(select, interval);
      expect(onChange).toHaveBeenLastCalledWith(Number(interval));
      expect(select).toHaveValue(interval);
    }
    expect(screen.getByRole('status')).toHaveTextContent('Statistics are off');
    expect(screen.getByRole('button', {name: 'My connection statistics (off)'})).toHaveTextContent('OFF');
    await user.click(screen.getByRole('button', {name: 'Network statistics for Alice'}));
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Statistics are off');
    await user.click(screen.getByRole('button', {name: 'My connection statistics (off)'}));
    await user.selectOptions(screen.getByRole('combobox', {name: 'Update interval'}), '5');
    expect(screen.getByRole('button', {name: 'My connection statistics'})).not.toHaveTextContent('OFF');
  });

  it('keeps the selected interval when AVS rejects the change', async () => {
    const user = userEvent.setup();
    render(
      <ParticipantNetworkStatsProvider
        intervalSeconds={10}
        onIntervalChange={() => {
          throw new Error('Cannot update AVS interval');
        }}
      >
        <ParticipantNetworkStats name="Me" isSelf variant="toolbar" />
      </ParticipantNetworkStatsProvider>,
    );
    await user.click(screen.getByRole('button', {name: 'My connection statistics'}));
    const select = screen.getByRole('combobox', {name: 'Update interval'});
    await user.selectOptions(select, '5');
    expect(select).toHaveValue('10');
    expect(screen.getByRole('alert')).toHaveTextContent('Cannot update AVS interval');
  });

  it('renders collected video history only when opened, retains gaps, and returns to No video on expiry', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(1000000);
    const user = userEvent.setup({advanceTimers: jest.advanceTimersByTime});
    const video = {...peerSample.video[0], trackId: 'remote-video'};
    const before: ParticipantNetworkSample = {...peerSample, receivedAt: 998000, video: [video]};
    const missing: ParticipantNetworkSample = {...peerSample, receivedAt: 999000, video: []};
    const resumed: ParticipantNetworkSample = {...peerSample, receivedAt: 1000000, video: [video]};
    const history: NetworkStatsHistoryEntry[] = [before, missing].map(sample => {
      return {receivedAt: sample.receivedAt, intervalSeconds: 1, sample};
    });
    const view = render(<ParticipantNetworkStats name="Alice" isSelf={false} sample={missing} history={history} />);
    try {
      expect(screen.queryByRole('img', {name: /history over/})).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: 'Network statistics for Alice'}));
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
