import {beforeAll, describe, expect, it, vi} from 'vitest';
import {useState, type ReactNode} from 'react';

import {act, cleanup, render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach} from 'vitest';
import {VIDEO_STATE} from '@wireapp/avs';

import {CallNetworkStatsPopover} from './callNetworkStatsPopover';
import {ParticipantStatsRow} from './callingCell/callIngParticipantList/callingParticipantList';
import {GroupVideoGridTile} from './groupVideoGridTile';
import {ParticipantNetworkStatsProvider} from './participantNetworkStats';
import {WindowContextProvider} from './useWindow';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {Participant} from '../../repositories/calling/participant';
import type {NetworkQualityInterval} from '../../repositories/calling/networkQualityInterval';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {User} from '../../repositories/entity/user/user';
import {setLocale, setStrings} from '../../util/localizerUtil/translate';
import {translateForTest} from '../../util/test/translateForTest';

const wrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
const person = (name: string, self = false): Participant => {
  const user = new User(name, 'example.com', translateForTest);
  user.name(name);
  user.isMe = self;
  return new Participant(user, name);
};
const sample = (bitrate: number): ParticipantNetworkSample => {
  return {
    receivedAt: Date.now(),
    quality: 1,
    rttMs: 24,
    peer: 'Server',
    connection: {candidate: 'Host', protocol: 'UDP'},
    audio: [{bitrate: 32000, jitter: 3, loss: 0}],
    video: [{bitrate, jitter: 5, loss: 0.1, width: 1280, height: 720, fps: 30}],
  };
};

describe('call header connection statistics', () => {
  beforeEach(() => {
    localStorage.removeItem('calling-network-stats-show-on-tiles');
  });
  beforeAll(() => {
    setStrings({en: {videoCallStatsMediaRegion: 'videoCallStatsMediaRegion:{media}'}});
    setLocale('en');
  });

  const setup = (
    callWindow: Window = window,
    connectionQualityEnabled = true,
    withInitialSample = true,
    initialQuality: number | null = 1,
  ): {self: Participant; alice: Participant; bob: Participant} => {
    const self = person('Me', true);
    const alice = person('Alice');
    const bob = person('Bob');
    const noStats = person('No stats');
    if (withInitialSample) {
      self.networkStats({...sample(1240000), quality: initialQuality});
    }
    alice.networkStats({...sample(1080000), quality: null, rttMs: null});
    bob.networkStats({...sample(420000), quality: null, rttMs: null});
    alice.videoState(VIDEO_STATE.STARTED);
    const Content = (): ReactNode => {
      const [isOpen, setOpen] = useState(false);
      const [detailsVisible, setDetailsVisible] = useState(false);
      const [interval, setInterval] = useState<NetworkQualityInterval>(10);
      return (
        <ParticipantNetworkStatsProvider
          connectionQualityEnabled={connectionQualityEnabled}
          intervalSeconds={interval}
          onIntervalChange={setInterval}
        >
          <CallNetworkStatsPopover
            downloadReport={vi.fn()}
            renderParticipant={(participant, expanded, onToggle) => {
              return <ParticipantStatsRow participant={participant} expanded={expanded} onToggle={onToggle} />;
            }}
            detailsVisible={detailsVisible}
            onDetailsOpenChange={setDetailsVisible}
            selfParticipant={self}
            participants={[noStats, bob, self, alice]}
            isOpen={isOpen}
            onOpenChange={setOpen}
          />
          <GroupVideoGridTile
            participant={alice}
            selfParticipant={self}
            participantCount={3}
            minimized={false}
            isMaximized={false}
            onTileDoubleClick={vi.fn()}
          />
          <GroupVideoGridTile
            participant={self}
            selfParticipant={self}
            participantCount={3}
            minimized={false}
            isMaximized={false}
            onTileDoubleClick={vi.fn()}
          />
        </ParticipantNetworkStatsProvider>
      );
    };
    const container = callWindow.document.createElement('div');
    callWindow.document.body.appendChild(container);
    render(
      <WindowContextProvider value={callWindow}>
        <Content />
      </WindowContextProvider>,
      {wrapper, container},
    );
    return {self, alice, bob};
  };

  it('hides the action footer and clears tile statistics when connection quality is disabled', async () => {
    localStorage.setItem('calling-network-stats-show-on-tiles', 'true');
    const user = userEvent.setup();
    setup(window, false);
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    expect(screen.queryByRole('button', {name: 'videoCallStatsShowOnTiles'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'videoCallStatsReport'})).not.toBeInTheDocument();
    expect(screen.getByRole('dialog').querySelector('footer')).toBeNull();
    expect(screen.getByRole('button', {name: 'redirectShowDetails'})).toBeInTheDocument();
    expect(document.querySelector('[data-uie-name="tile-network-statistics"]')).toBeNull();
    expect(localStorage.getItem('calling-network-stats-show-on-tiles')).toBe('false');
    cleanup();
    setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    expect(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'})).toBeEnabled();
    expect(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'})).toHaveAttribute('aria-pressed', 'false');
  });

  it('preserves showing and hiding tile statistics when the call view is recreated', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    await user.click(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'}));
    cleanup();
    setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    expect(screen.getByRole('button', {name: 'videoCallStatsHideOnTiles'})).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', {name: 'videoCallStatsHideOnTiles'}));
    cleanup();
    setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    expect(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'})).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens the popover and details in the detached call window', async () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const callWindow = frame.contentWindow;
    if (!callWindow) {
      throw new Error('Detached call window is unavailable');
    }
    try {
      setup(callWindow);
      const call = within(callWindow.document.body);
      const user = userEvent.setup({document: callWindow.document});
      const trigger = call.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'});
      await user.click(trigger);
      expect(call.getByRole('dialog', {name: 'videoCallStatsTitle'})).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await user.keyboard('{Escape}');
      expect(call.queryByRole('dialog')).not.toBeInTheDocument();
      await user.click(trigger);
      await user.click(call.getByRole('button', {name: 'redirectShowDetails'}));
      expect(call.getByRole('complementary')).toBeInTheDocument();
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    } finally {
      cleanup();
      frame.remove();
    }
  });

  it('keeps connection metrics above collapsible self and participant media without duplicate controls', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    expect(screen.getByRole('dialog', {name: 'videoCallStatsTitle'})).toBeInTheDocument();
    expect(screen.getByText('24 ms', {selector: 'dd'})).toBeInTheDocument();
    expect(screen.getByText('videoCallStatsServer', {selector: 'dd'})).toBeInTheDocument();
    expect(screen.getByRole('heading', {name: 'videoCallStatsConnectionGoodTitle'})).toBeInTheDocument();
    expect(screen.getByText('videoCallStatsConnectionGoodBody')).toBeInTheDocument();
    expect(screen.queryByText('videoCallStatsQuality')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', {name: 'videoCallStatsMediaRegion:videoCallStatsAudio'}),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'videoCallStatsReport'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'})).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', {name: 'redirectShowDetails'}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const sidebar = within(screen.getByRole('complementary'));
    expect(sidebar.getByText('24 ms', {selector: 'dd'})).toBeInTheDocument();
    expect(sidebar.getByText('videoCallStatsServer', {selector: 'dd'})).toBeInTheDocument();
    expect(sidebar.getByText('videoCallStatsDirect', {selector: 'dd'})).toBeInTheDocument();
    expect(sidebar.getByText('UDP', {selector: 'dd'})).toBeInTheDocument();
    const thresholds = sidebar.getByText('troubleshooter.qualityThresholds');
    expect(thresholds.closest('details')).not.toHaveAttribute('open');
    await user.click(thresholds);
    expect(thresholds.closest('details')).toHaveAttribute('open');
    const table = within(sidebar.getByRole('table', {name: 'troubleshooter.qualityThresholds'}));
    expect(table.getByRole('columnheader', {name: 'troubleshooter.status.good'})).toBeInTheDocument();
    expect(table.getByRole('columnheader', {name: 'troubleshooter.qualityFair'})).toBeInTheDocument();
    expect(table.getByRole('columnheader', {name: 'troubleshooter.qualityPoor'})).toBeInTheDocument();
    for (const [label, values] of [
      ['RTT · ms', ['< 150', '150–300', '> 300']],
      ['troubleshooter.check.jitter.title · ms', ['< 30', '30–50', '> 50']],
      ['troubleshooter.check.packetLoss.title · %', ['< 5', '5–10', '> 10']],
    ] as const) {
      const row = table.getByRole('rowheader', {name: label}).closest('tr');
      expect(row?.textContent).toContain(label);
      for (const value of values) {
        expect(row?.textContent).toContain(value);
      }
    }
    expect(screen.getByRole('combobox', {name: 'videoCallStatsInterval'})).toHaveValue('10');
    expect(
      screen.queryByRole('region', {name: 'videoCallStatsMediaRegion:videoCallStatsAudio'}),
    ).not.toBeInTheDocument();
    const selfRow = screen.getByRole('button', {name: 'videoCallStatsYourSending'});
    expect(within(selfRow).queryByRole('img')).not.toBeInTheDocument();
    await user.click(selfRow);
    expect(screen.getByRole('combobox', {name: 'videoCallStatsInterval'})).toHaveValue('10');
    expect(screen.getByText('1.24 Mbit/s', {selector: 'dd'})).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsYourSending'}));
    expect(screen.getByRole('combobox', {name: 'videoCallStatsInterval'})).toHaveValue('10');
    await user.click(within(screen.getByRole('complementary')).getByRole('button', {name: /^Alice /}));
    expect(screen.queryByText('1.24 Mbit/s', {selector: 'dd'})).not.toBeInTheDocument();
    expect(screen.getByText('1.08 Mbit/s', {selector: 'dd'})).toBeInTheDocument();
    expect(screen.getAllByRole('region', {name: 'videoCallStatsMediaRegion:videoCallStatsAudio'})).toHaveLength(1);
    await user.click(screen.getByRole('button', {name: /Bob/}));
    expect(screen.queryByText('1.08 Mbit/s', {selector: 'dd'})).not.toBeInTheDocument();
    expect(screen.getByText('420 kbit/s', {selector: 'dd'})).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'videoCallStatsShowOnTiles'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'videoCallStatsReport'})).not.toBeInTheDocument();
    expect(screen.getByRole('heading', {name: 'videoCallStatsYourSending'})).toBeInTheDocument();
    expect(screen.getByRole('heading', {name: 'videoCallStatsYourReceiving'})).toBeInTheDocument();
    expect(screen.getByRole('heading', {name: 'videoCallStatsYourConnectionStats'})).toBeInTheDocument();
    expect(screen.getByRole('combobox', {name: 'videoCallStatsInterval'})).toHaveValue('10');
    await user.click(screen.getByRole('button', {name: 'modalCloseButton'}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([null, 0])('starts with Good when the initial sample has no valid quality (%s)', initialQuality => {
    setup(window, true, true, initialQuality);
    expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'})).toBeInTheDocument();
  });

  it('starts with Good until a valid quality arrives and later shows unknown quality without text', async () => {
    const user = userEvent.setup();
    const {self} = setup(window, true, false);
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    expect(screen.getByRole('heading', {name: 'videoCallStatsConnectionUnknownTitle'})).toBeInTheDocument();
    for (const quality of [null, 0]) {
      act(() => {
        self.networkStats({...sample(0), quality});
      });
      expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'})).toBeInTheDocument();
    }
    act(() => {
      self.networkStats({...sample(1240000), quality: 3});
    });
    expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsPoor'})).toBeInTheDocument();
    act(() => {
      self.networkStats(undefined);
    });
    const unknownButton = screen.getByRole('button', {name: 'videoCallStatsTitle'});
    expect(unknownButton).toHaveTextContent('');
    expect(unknownButton.querySelector('span')).toBeNull();
  });

  it('reflects live quality, Off and the screenshare label in the existing media cards', async () => {
    const user = userEvent.setup();
    const {self, alice} = setup();
    act(() => {
      self.networkStats({...sample(1240000), quality: 3});
    });
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsPoor'}));
    expect(screen.getByRole('heading', {name: 'videoCallStatsConnectionPoorTitle'})).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'redirectShowDetails'}));
    await user.click(screen.getByRole('button', {name: 'videoCallStatsYourSending'}));
    await user.selectOptions(screen.getByRole('combobox', {name: 'videoCallStatsInterval'}), '0');
    expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsOff'})).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', {name: 'videoCallStatsInterval'}), '5');
    expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'})).toBeInTheDocument();
    act(() => {
      self.networkStats({...sample(0), quality: null});
    });
    expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'})).toBeInTheDocument();
    act(() => {
      self.networkStats({...sample(1240000), quality: 3});
    });
    expect(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsPoor'})).toBeInTheDocument();
    act(() => {
      alice.videoState(VIDEO_STATE.SCREENSHARE);
    });
    await user.click(within(screen.getByRole('complementary')).getByRole('button', {name: /^Alice /}));
    expect(screen.getByRole('heading', {name: 'videoCallStatsScreenshareVideo'})).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'modalCloseButton'}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('updates the connection explanation for all AVS quality states and missing samples', async () => {
    const user = userEvent.setup();
    const {self} = setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    for (const [quality, title] of [
      [2, 'videoCallStatsConnectionFairTitle'],
      [3, 'videoCallStatsConnectionPoorTitle'],
      [4, 'videoCallStatsConnectionProblemTitle'],
      [5, 'videoCallStatsConnectionReconnectingTitle'],
    ] as const) {
      act(() => {
        self.networkStats({...sample(1240000), quality});
      });
      expect(screen.getByRole('heading', {name: title})).toBeInTheDocument();
    }
    act(() => {
      self.networkStats(undefined);
    });
    expect(screen.getByRole('heading', {name: 'videoCallStatsConnectionUnknownTitle'})).toBeInTheDocument();
  });

  it('shows optional peer buttons and opens the corresponding participant directly', async () => {
    const user = userEvent.setup();
    setup();
    expect(document.querySelector('[data-uie-name=tile-network-statistics]')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    await user.click(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'}));
    expect(screen.getByRole('button', {name: 'videoCallStatsHideOnTiles'})).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelectorAll('[data-uie-name=tile-network-statistics]')).toHaveLength(1);
    expect(screen.getByText('1.11 Mbit/s')).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'modalCloseButton'}));
    await user.click(screen.getByRole('button', {name: 'videoCallStatsForParticipant'}));
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    expect(within(screen.getByRole('complementary')).getByRole('button', {name: /^Alice /})).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText('1.08 Mbit/s', {selector: 'dd'})).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'modalCloseButton'}));
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    await user.click(screen.getByRole('button', {name: 'videoCallStatsHideOnTiles'}));
    expect(screen.getByRole('button', {name: 'videoCallStatsShowOnTiles'})).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('[data-uie-name=tile-network-statistics]')).not.toBeInTheDocument();
  });
  it('only lists peers with measurements and reorders them when their media changes', async () => {
    const user = userEvent.setup();
    const {alice, bob} = setup();
    await user.click(screen.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'}));
    await user.click(screen.getByRole('button', {name: 'redirectShowDetails'}));
    const list = screen.getByRole('list', {name: 'videoCallStatsYourReceiving'});
    expect(within(list).queryByText('No stats')).not.toBeInTheDocument();
    expect(
      within(list)
        .getAllByRole('button')
        .map(row => {
          return row.getAttribute('data-uie-value');
        }),
    ).toEqual(['Alice', 'Bob']);
    act(() => {
      bob.videoState(VIDEO_STATE.SCREENSHARE);
    });
    expect(
      within(list)
        .getAllByRole('button')
        .map(row => {
          return row.getAttribute('data-uie-value');
        }),
    ).toEqual(['Bob', 'Alice']);
    act(() => {
      alice.networkStats(undefined);
    });
    expect(within(list).queryByText('Alice')).not.toBeInTheDocument();
    act(() => {
      alice.networkStats({...sample(1080000), audio: [], video: []});
    });
    expect(within(list).queryByText('Alice')).not.toBeInTheDocument();
    act(() => {
      alice.networkStats(sample(1080000));
    });
    expect(within(list).getByText('Alice')).toBeInTheDocument();
  });
});
