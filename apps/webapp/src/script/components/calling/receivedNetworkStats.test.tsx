import {act, render, screen} from '@testing-library/react';
import type {ReactNode} from 'react';

import {ReceivedNetworkStats} from './receivedNetworkStats';
import {ParticipantNetworkStatsProvider} from './participantNetworkStats';

import english from '../../../i18n/en-US.json';
import {Participant} from '../../repositories/calling/participant';
import {User} from '../../repositories/entity/user/user';
import {setLocale, setStrings} from '../../util/localizerUtil/translate';
import {translateForTest} from '../../util/test/translateForTest';

const wrapper = ({children}: {children: ReactNode}): ReactNode => {
  return <ParticipantNetworkStatsProvider connectionQualityEnabled>{children}</ParticipantNetworkStatsProvider>;
};

describe('compact received network statistics', () => {
  beforeAll(() => {
    setStrings({en: english});
    setLocale('en');
  });

  it('sums audio/video and shows each worst impaired metric with the worst overall rating', () => {
    const peer = new Participant(new User('peer', 'example.com', translateForTest), 'client');
    const sample = {
      receivedAt: Date.now(),
      quality: null,
      rttMs: 999,
      audio: [{bitrate: 32000, jitter: 35, loss: 0}],
      video: [{bitrate: 1368000, jitter: 5, loss: 12, width: 1280, height: 720, fps: 30}],
    };
    const update = (value: typeof sample): void => {
      peer.networkStatsHistory([
        {
          receivedAt: value.receivedAt - 10000,
          intervalSeconds: 10,
          sample: {...value, receivedAt: value.receivedAt - 10000},
        },
        {receivedAt: value.receivedAt, intervalSeconds: 10, sample: value},
      ]);
      peer.networkStats(value);
    };
    update(sample);
    render(<ReceivedNetworkStats participant={peer} />, {wrapper});
    expect(screen.getByText('1.4 Mbit/s')).toBeInTheDocument();
    expect(screen.getByText(/35 ms Jitter/)).toBeInTheDocument();
    expect(screen.getByText(/12% Packet loss/)).toBeInTheDocument();
    expect(screen.getByRole('img', {name: 'Poor'})).toBeInTheDocument();
    expect(screen.getByText(/35 ms Jitter/)).toHaveStyle({color: '#ffd152'});
    expect(screen.getByText(/12% Packet loss/)).toHaveStyle({color: '#ff6b6b'});
    expect(screen.queryByText(/999|720|1280/)).not.toBeInTheDocument();
    act(() => {
      update({...sample, audio: [{bitrate: 32000, jitter: 5, loss: 0}], video: []});
    });
    expect(screen.getByText('32 kbit/s')).toBeInTheDocument();
    expect(screen.getByRole('img', {name: 'Good'})).toBeInTheDocument();
    expect(screen.queryByText(/Jitter|Packet loss/)).not.toBeInTheDocument();
    act(() => {
      update({...sample, audio: [{bitrate: 32000, jitter: 35, loss: 0}], video: []});
    });
    expect(screen.getByRole('img', {name: 'Fair'})).toBeInTheDocument();
  });

  it('does not show stale values when measurements disappear or updates are off', () => {
    const peer = new Participant(new User('peer', 'example.com', translateForTest), 'client');
    const {rerender} = render(<ReceivedNetworkStats participant={peer} />, {wrapper});
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByRole('img', {name: 'Unknown'})).toBeInTheDocument();
    act(() => {
      peer.networkStats({
        receivedAt: Date.now(),
        quality: null,
        rttMs: null,
        audio: [{bitrate: 32000, jitter: 30, loss: 15}],
        video: [],
      });
    });
    rerender(
      <ParticipantNetworkStatsProvider connectionQualityEnabled intervalSeconds={0}>
        <ReceivedNetworkStats participant={peer} />
      </ParticipantNetworkStatsProvider>,
    );
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByRole('img', {name: 'Off'})).toBeInTheDocument();
    expect(screen.queryByText(/kbit|Jitter|Packet loss/)).not.toBeInTheDocument();
  });

  it('keeps isolated spikes out of the badge but shows a confirmed problem', () => {
    const peer = new Participant(new User('peer', 'example.com', translateForTest), 'client');
    const push = (receivedAt: number, jitter: number): void => {
      const sample = {receivedAt, quality: null, rttMs: null, audio: [{bitrate: 32000, jitter, loss: 0}], video: []};
      peer.networkStatsHistory([...peer.networkStatsHistory(), {receivedAt, intervalSeconds: 1, sample}]);
      peer.networkStats(sample);
    };
    push(1000, 5);
    render(<ReceivedNetworkStats participant={peer} />, {wrapper});
    act(() => {
      push(2000, 60);
    });
    expect(screen.getByRole('img', {name: 'Good'})).toBeInTheDocument();
    expect(screen.queryByText(/Jitter/)).not.toBeInTheDocument();
    act(() => {
      push(3000, 5);
    });
    expect(screen.getByRole('img', {name: 'Good'})).toBeInTheDocument();
    act(() => {
      push(4000, 60);
      push(5000, 60);
    });
    expect(screen.getByRole('img', {name: 'Poor'})).toBeInTheDocument();
    expect(screen.getByText(/60 ms Jitter/)).toBeInTheDocument();
  });
});
