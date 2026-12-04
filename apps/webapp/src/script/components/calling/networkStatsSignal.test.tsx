import {render, screen} from '@testing-library/react';

import {NetworkStatsSignal, receivedMediaQuality} from './networkStatsSignal';
import {ParticipantNetworkStatsProvider} from './participantNetworkStats';

import english from '../../../i18n/en-US.json';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {setLocale, setStrings} from '../../util/localizerUtil';

const sample = (loss = 0, jitter = 5): ParticipantNetworkSample => {return {
  receivedAt: Date.now(), quality: null, rttMs: null,
  audio: [{bitrate: 32000, loss, jitter}], video: [],
}};

describe('network statistics signal', () => {
  beforeAll(() => {setStrings({en: english}); setLocale('en');});

  it('assesses received media independently from local connection quality', () => {
    expect(receivedMediaQuality({...sample(), quality: 3})).toBe('good');
    expect(receivedMediaQuality(sample(3))).toBe('weak');
    expect(receivedMediaQuality(sample(0, 30))).toBe('weak');
    expect(receivedMediaQuality({...sample(), video: [{bitrate: 1000000, jitter: 5, loss: 6, width: 1280, height: 720, fps: 30}]})).toBe('weak');
    expect(receivedMediaQuality()).toBe('unknown');
    expect(receivedMediaQuality({...sample(), audio: []})).toBe('unknown');
    expect(receivedMediaQuality({...sample(), audio: [{bitrate: 0, loss: 6, jitter: 50}]})).toBe('unknown');
    expect(receivedMediaQuality(sample(NaN))).toBe('unknown');
    expect(receivedMediaQuality(sample(6, NaN))).toBe('weak');
  });

  it('updates the accessible indicator and shows Off rather than retained good values', () => {
    const {rerender} = render(<NetworkStatsSignal sample={sample()} />);
    expect(screen.getByRole('img', {name: 'Good'})).toBeInTheDocument();
    rerender(<NetworkStatsSignal sample={sample(6)} />);
    expect(screen.getByRole('img', {name: 'Weak connection'})).toBeInTheDocument();
    rerender(<NetworkStatsSignal />);
    expect(screen.getByRole('img', {name: 'Unknown'})).toBeInTheDocument();
    rerender(<ParticipantNetworkStatsProvider intervalSeconds={0}><NetworkStatsSignal sample={sample()} /></ParticipantNetworkStatsProvider>);
    expect(screen.getByRole('img', {name: 'Off'})).toBeInTheDocument();
  });

});
