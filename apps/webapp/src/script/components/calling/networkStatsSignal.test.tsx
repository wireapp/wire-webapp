import {render, screen} from '@testing-library/react';
import type {ReactNode} from 'react';

import {NetworkStatsSignal} from './networkStatsSignal';
import {ParticipantNetworkStatsProvider} from './participantNetworkStats';

import {receivedMediaQuality} from '../../repositories/calling/networkQualityRating';
import type {NetworkStatsHistoryEntry} from '../../repositories/calling/networkStatsHistory';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {setLocale, setStrings} from '../../util/localizerUtil/translate';
import {beforeAll, describe, expect, it} from 'vitest';

const wrapper = ({children}: {children: ReactNode}): ReactNode => {
  return <ParticipantNetworkStatsProvider connectionQualityEnabled>{children}</ParticipantNetworkStatsProvider>;
};

const sample = (loss = 0, jitter = 5): ParticipantNetworkSample => {
  return {
    receivedAt: Date.now(),
    quality: null,
    rttMs: null,
    audio: [{bitrate: 32000, loss, jitter}],
    video: [],
  };
};

describe('network statistics signal', () => {
  beforeAll(() => {
    setStrings({});
    setLocale('en');
  });

  it('assesses received media independently from local connection quality', () => {
    expect(receivedMediaQuality({...sample(), quality: 3})).toBe('good');
    expect(receivedMediaQuality(sample(3))).toBe('good');
    expect(receivedMediaQuality(sample(0, 30))).toBe('fair');
    expect(
      receivedMediaQuality({
        ...sample(),
        video: [{bitrate: 1000000, jitter: 5, loss: 6, width: 1280, height: 720, fps: 30}],
      }),
    ).toBe('fair');
    expect(receivedMediaQuality(sample(11))).toBe('poor');
    expect(receivedMediaQuality(sample(0, 51))).toBe('poor');
    expect(receivedMediaQuality()).toBe('unknown');
    expect(receivedMediaQuality({...sample(), audio: []})).toBe('unknown');
    expect(receivedMediaQuality({...sample(), audio: [{bitrate: 0, loss: 6, jitter: 50}]})).toBe('unknown');
    expect(receivedMediaQuality(sample(NaN))).toBe('unknown');
    expect(receivedMediaQuality(sample(6, NaN))).toBe('fair');
  });

  const confirmed = (sample: ParticipantNetworkSample): NetworkStatsHistoryEntry[] => {
    return [
      {
        receivedAt: sample.receivedAt - 10000,
        intervalSeconds: 10,
        sample: {...sample, receivedAt: sample.receivedAt - 10000},
      },
      {receivedAt: sample.receivedAt, intervalSeconds: 10, sample},
    ];
  };

  it('updates the accessible indicator and shows Off rather than retained good values', () => {
    const {rerender} = render(<NetworkStatsSignal sample={sample()} />, {wrapper});
    expect(screen.getByRole('img', {name: 'videoCallStatsGood'})).toBeInTheDocument();
    rerender(<NetworkStatsSignal sample={sample(6)} history={confirmed(sample(6))} />);
    expect(screen.getByRole('img', {name: 'videoCallStatsFair'})).toBeInTheDocument();
    rerender(<NetworkStatsSignal sample={sample(11)} history={confirmed(sample(11))} />);
    expect(screen.getByRole('img', {name: 'videoCallStatsPoor'})).toBeInTheDocument();
    rerender(<NetworkStatsSignal />);
    expect(screen.getByRole('img', {name: 'videoCallStatsUnknown'})).toBeInTheDocument();
    rerender(
      <ParticipantNetworkStatsProvider connectionQualityEnabled intervalSeconds={0}>
        <NetworkStatsSignal sample={sample()} />
      </ParticipantNetworkStatsProvider>,
    );
    expect(screen.getByRole('img', {name: 'videoCallStatsOff'})).toBeInTheDocument();
  });

  it('always shows green full bars when connection quality is disabled', () => {
    const poor = sample(15, 60);
    const {rerender} = render(
      <ParticipantNetworkStatsProvider connectionQualityEnabled={false}>
        <NetworkStatsSignal sample={poor} history={confirmed(poor)} />
      </ParticipantNetworkStatsProvider>,
    );
    expect(screen.getByRole('img', {name: 'videoCallStatsGood'})).toHaveStyle({color: '#27883e'});
    rerender(
      <ParticipantNetworkStatsProvider connectionQualityEnabled={false} intervalSeconds={0}>
        <NetworkStatsSignal />
      </ParticipantNetworkStatsProvider>,
    );
    expect(screen.getByRole('img', {name: 'videoCallStatsGood'})).toHaveStyle({color: '#27883e'});
  });
});
