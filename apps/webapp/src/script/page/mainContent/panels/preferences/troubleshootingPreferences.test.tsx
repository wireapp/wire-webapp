/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import 'core-js/full/reflect';

import '../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';
import '@testing-library/jest-dom/vitest';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {act, fireEvent, render, screen, type RenderResult} from '@testing-library/react';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {Maybe} from 'true-myth';
import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import type {ConnectionTestResult} from '@wireapp/avs';

import {
  createTroubleshooterRepository,
  type TroubleshooterRepository,
} from '../../../../repositories/troubleshooter/troubleshooterRepository';
import {
  createAvsTroubleshooterService,
  createMockTroubleshooterService,
  MOCK_CONNECTION_DELAY_MILLISECONDS,
  MOCK_SCAN_DELAY_MILLISECONDS,
  type TroubleshooterService,
} from '../../../../repositories/troubleshooter/troubleshooterService';
import {Config} from '../../../../config';
import {Runtime} from '../../../../commons/util/runtime';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import * as clipboard from '../../../../util/clipboardUtil';
import * as utilities from '../../../../util/util';
import {translateForTest} from '../../../../util/test/translateForTest';

import {TroubleshootingPreferences} from './troubleshootingPreferences';

const setup = (
  service?: TroubleshooterService,
): RenderResult & {
  clock: ReturnType<typeof createDeterministicClock>;
  repository: TroubleshooterRepository;
} => {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
  const repository = createTroubleshooterRepository(service ?? createMockTroubleshooterService(clock), clock);
  const wrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      clock,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      translate: translateForTest,
    }),
  );
  const view = render(
    <ThemeProvider>
      <TroubleshootingPreferences repository={repository} />
    </ThemeProvider>,
    {wrapper},
  );
  return {clock, repository, ...view};
};

describe('TroubleshootingPreferences', () => {
  const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');

  beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => {
        return {
          addEventListener: () => {
            return undefined;
          },
          addListener: () => {
            return undefined;
          },
          dispatchEvent: () => {
            return true;
          },
          matches: true,
          media: query,
          onchange: null,
          removeEventListener: () => {
            return undefined;
          },
          removeListener: () => {
            return undefined;
          },
        };
      },
      writable: true,
    });
  });

  afterAll(() => {
    if (originalMatchMediaDescriptor === undefined) {
      Reflect.deleteProperty(window, 'matchMedia');
    } else {
      Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
    }
  });

  beforeEach(() => {
    vi.spyOn(Runtime, 'isChrome').mockReturnValue(false);
    vi.spyOn(Runtime, 'isEdge').mockReturnValue(false);
    vi.spyOn(Runtime, 'isOpera').mockReturnValue(false);
    vi.spyOn(Runtime, 'isElectron').mockReturnValue(false);
    const config = Config.getConfig();
    vi.spyOn(Config, 'getConfig').mockReturnValue({...config, BRAND_NAME: 'Wire', VERSION: 'test-version'});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['isChrome', 'isEdge', 'isOpera', 'isElectron'] as const)(
    'shows a neutral unsupported check for %s',
    async browserCheck => {
      vi.spyOn(Runtime, browserCheck).mockReturnValue(true);
      const {clock} = setup();
      fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.runScan'}));
      await act(async () => {
        clock.advanceByMilliseconds(MOCK_SCAN_DELAY_MILLISECONDS);
      });
      const incoming = screen.getByText('troubleshooter.reachabilityPreview.incoming').closest('details');
      expect(incoming).toHaveTextContent('troubleshooter.reachabilityPreview.notSupported');
      expect(incoming).toHaveTextContent('troubleshooter.reachabilityPreview.unsupportedExplanation');
      expect(incoming).not.toHaveTextContent('troubleshooter.reachabilityPreview.notReachable');
    },
  );

  it.each(['isChrome', 'isEdge', 'isOpera', 'isElectron'] as const)(
    'prioritizes a public endpoint over the unsupported hint for %s',
    browserCheck => {
      vi.spyOn(Runtime, browserCheck).mockReturnValue(true);
      const {repository} = setup();
      act(() => {
        repository.store.setState({
          scan: Maybe.just({
            completedAt: 0,
            durationMilliseconds: 180,
            data: {
              checks: [],
              report: {
                schemaVersion: 1,
                runs: [
                  {
                    serverUrl: 'stun:server.example.invalid:3478',
                    requestedTransport: 'udp',
                    status: 'complete',
                    gatheringDurationMs: 180,
                    errors: [],
                    localCandidates: [
                      {
                        id: 'public',
                        type: 'srflx',
                        ip: '203.0.113.42',
                        port: 50000,
                        protocol: 'udp',
                        serverUrl: 'stun:server.example.invalid:3478',
                      },
                    ],
                  },
                ],
              },
            },
          }),
        });
      });
      for (const label of ['troubleshooter.group.reachability.title', 'troubleshooter.reachabilityPreview.incoming']) {
        expect(screen.getByText(label).closest('summary')).toHaveTextContent(
          'troubleshooter.reachabilityPreview.reachable',
        );
      }
      expect(screen.queryByText('troubleshooter.reachabilityPreview.notSupported')).not.toBeInTheDocument();
      expect(screen.queryByText('troubleshooter.reachabilityPreview.unsupportedExplanation')).not.toBeInTheDocument();
    },
  );

  it('keeps the failed AVS step visible and enables retry', async () => {
    const pending = Promise.withResolvers<ConnectionTestResult>();
    const candidates = {localCandidateFound: true, relayCandidateFound: false};
    const service = createAvsTroubleshooterService(
      onProgress => {
        onProgress({step: 'ice_gathering_finished', status: 'ok', candidates});
        return pending.promise.catch((error: unknown) => {
          onProgress({step: 'connected', status: 'error', candidates, error: 'Setup failed'});
          throw error;
        });
      },
      async () => {
        return {schemaVersion: 1, runs: []};
      },
    );
    setup(service);
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.testConnection'}));
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '1');
    expect(screen.getByText('troubleshooter.connectionStep.connected').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    await act(async () => {
      pending.reject(new Error('Setup failed'));
    });
    expect(screen.getByText('Setup failed')).toBeVisible();
    expect(screen.getByText('troubleshooter.connectionFailed')).toBeVisible();
    expect(screen.getByRole('button', {name: 'troubleshooter.testConnection'})).toBeEnabled();
  });

  it.each([
    {rtt: 42, jitter: null, loss: 0, expected: 'status.good'},
    {rtt: 50, jitter: 9, loss: 0, expected: 'status.good'},
    {rtt: 150, jitter: 9, loss: 0, expected: 'qualityFair'},
    {rtt: 300, jitter: 9, loss: 0, expected: 'qualityFair'},
    {rtt: 301, jitter: 9, loss: 0, expected: 'qualityPoor'},
    {rtt: 150, jitter: 50, loss: 10, expected: 'qualityFair'},
    {rtt: 42, jitter: 51, loss: 0, expected: 'qualityPoor'},
    {rtt: 42, jitter: 0, loss: 11, expected: 'qualityPoor'},
  ])('shows quality $expected for RTT $rtt, jitter $jitter, and loss $loss', async ({rtt, jitter, loss, expected}) => {
    const service = createAvsTroubleshooterService(
      async onProgress => {
        const candidates = {localCandidateFound: true, relayCandidateFound: false};
        for (const step of ['ice_gathering_finished', 'connected', 'media_flow', 'measurement_finished'] as const) {
          onProgress({step, status: 'ok', candidates});
        }
        return {
          measurementDurationMs: 20_000,
          device: {status: 'ok', microphone: 'ready', localCandidates: []},
          network: {
            status: 'ok',
            selectedCandidateProtocol: 'udp',
            roundTripTimeMs: rtt,
            jitterMs: jitter,
            packetLossPercent: loss,
          },
          wireServer: {
            status: 'ok',
            target: 'sft',
            connectionStatus: 'connected',
            route: 'direct',
            failureReason: null,
          },
        };
      },
      async () => {
        return {schemaVersion: 1, runs: []};
      },
    );
    setup(service);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.testConnection'}));
    });
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText('troubleshooter.connectionMicrophoneReady')).toBeInTheDocument();
    expect(screen.getByText('troubleshooter.connectionSft')).toBeInTheDocument();
    expect(screen.getByText('troubleshooter.group.quality.title').closest('summary')).toHaveTextContent(
      `troubleshooter.${expected}`,
    );
    expect(screen.getByText(`${rtt} ms`)).toBeInTheDocument();
    expect(screen.getByText(`${loss} %`)).toBeInTheDocument();
  });

  it('starts results collapsed and resets them when leaving troubleshooting', async () => {
    const {clock, unmount, repository} = setup();
    expect(screen.queryByText('troubleshooter.warningTitle')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.testConnection'}));
    expect(screen.getByRole('button', {name: 'troubleshooter.runScan'})).toBeDisabled();
    expect(screen.getByText('troubleshooter.testing')).toBeInTheDocument();
    await act(async () => {
      clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    });
    expect(screen.getByText('troubleshooter.warningTitle')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'troubleshooter.testAgain'})).toBeEnabled();
    const quality = screen.getByText('troubleshooter.group.quality.title').closest('summary');
    expect(quality?.closest('section')).toHaveAttribute('aria-labelledby', 'connection-test-title');
    expect(quality?.closest('details')).not.toHaveAttribute('open');
    if (quality) {
      fireEvent.click(quality);
    }
    expect(quality?.closest('details')).toHaveAttribute('open');
    expect(screen.getByText('42 ms')).toBeVisible();
    const info = screen.getByRole('link', {name: 'videoCallStatsInfo'});
    expect(info).toHaveAttribute(
      'href',
      'https://support.wire.com/hc/en-us/articles/34087740781213-Check-network-quality',
    );
    expect(info).toHaveAttribute('target', '_blank');
    expect(info).toHaveAttribute('rel', 'nofollow noopener noreferrer');
    expect(screen.queryByText('troubleshooter.qualityThresholds')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.runScan'}));
    await act(async () => {
      clock.advanceByMilliseconds(MOCK_SCAN_DELAY_MILLISECONDS);
    });
    expect(screen.getByText('troubleshooter.check.udp.title')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'troubleshooter.scanAgain'})).toBeEnabled();
    const networkSummary = screen.getByText('troubleshooter.group.network.title').closest('summary');
    expect(networkSummary?.closest('details')).not.toHaveAttribute('open');
    if (networkSummary) {
      fireEvent.click(networkSummary);
    }
    expect(networkSummary?.closest('details')).toHaveAttribute('open');
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.scanAgain'}));
    await act(async () => {
      clock.advanceByMilliseconds(MOCK_SCAN_DELAY_MILLISECONDS);
    });
    expect(screen.getByText('troubleshooter.group.network.title').closest('details')).not.toHaveAttribute('open');
    unmount();
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        clock,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        translate: translateForTest,
      }),
    );
    render(
      <ThemeProvider>
        <TroubleshootingPreferences repository={repository} />
      </ThemeProvider>,
      {wrapper},
    );
    expect(screen.queryByText('troubleshooter.warningTitle')).not.toBeInTheDocument();
    expect(screen.queryByText('troubleshooter.group.network.title')).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'troubleshooter.testConnection'})).toBeEnabled();
    expect(screen.getByRole('button', {name: 'troubleshooter.runScan'})).toBeEnabled();
  });

  it('copies and saves the shared simulated report', async () => {
    const copied = vi.spyOn(clipboard, 'copyText').mockResolvedValue();
    const saved = vi.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
    const {clock} = setup();
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.testConnection'}));
    await act(async () => {
      clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.copyResults'}));
    });
    expect(JSON.parse(copied.mock.calls[0][0])).toMatchObject({simulated: true, version: 'test-version'});
    expect(screen.getByText('troubleshooter.copied')).toBeInTheDocument();
    expect(screen.getByText('troubleshooter.copied').parentElement).toBe(
      screen.getByRole('button', {name: 'troubleshooter.copyResults'}).parentElement,
    );
    expect(screen.getByText('troubleshooter.copied').querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.saveReport'}));
    expect(saved).toHaveBeenCalledWith(expect.any(Blob), 'troubleshooting-report.json');
    fireEvent.click(screen.getByRole('button', {name: 'troubleshooter.testAgain'}));
    expect(screen.queryByText('troubleshooter.copied')).not.toBeInTheDocument();
    await act(async () => {
      clock.advanceByMilliseconds(MOCK_CONNECTION_DELAY_MILLISECONDS);
    });
  });

  it('shows missing checks as neutral results instead of hiding them', () => {
    const {repository} = setup();
    act(() => {
      repository.store.setState({scan: Maybe.just({data: {checks: []}, completedAt: 0, durationMilliseconds: 0})});
    });
    expect(screen.getByText('troubleshooter.reachabilityPreview.unknown')).toBeInTheDocument();
    expect(screen.queryByText('troubleshooter.check.sft.title')).not.toBeInTheDocument();
    expect(screen.queryByText('troubleshooter.reachabilityPreview.notTested')).not.toBeInTheDocument();
    expect(screen.queryByText('troubleshooter.status.good')).not.toBeInTheDocument();
    expect(screen.queryByText('troubleshooter.status.allowed')).not.toBeInTheDocument();
  });

  it.each(['Firefox', 'Chrome', 'Electron'] as const)(
    'shows STUN diagnostics appropriately in %s without treating relay addresses as public',
    browser => {
      vi.spyOn(Runtime, 'isFirefox').mockReturnValue(browser === 'Firefox');
      vi.spyOn(Runtime, 'isChrome').mockReturnValue(browser === 'Chrome');
      vi.spyOn(Runtime, 'isElectron').mockReturnValue(browser === 'Electron');
      const {repository} = setup();
      const serverUrl = 'turn:relay.example.invalid:3478?transport=tcp';
      act(() => {
        repository.store.setState({
          scan: Maybe.just({
            completedAt: 0,
            durationMilliseconds: 180,
            data: {
              checks: [],
              report: {
                schemaVersion: 1,
                runs: [
                  {
                    serverUrl,
                    requestedTransport: 'tcp',
                    status: 'complete',
                    gatheringDurationMs: 180,
                    localCandidates: [
                      {id: 'host', type: 'host', ip: '192.0.2.1', port: 9, protocol: 'tcp', serverUrl: null},
                      {
                        id: 'mdns',
                        type: 'host',
                        ip: null,
                        hostname: 'device.local',
                        port: 12345,
                        protocol: 'udp',
                        serverUrl: null,
                      },
                      {
                        id: 'relay',
                        type: 'relay',
                        ip: '203.0.113.1',
                        port: 50000,
                        protocol: 'udp',
                        serverUrl: 'turns:relay.example.invalid:3478?transport=tcp',
                      },
                    ],
                    errors: [{url: 'stun:relay.example.invalid:3478', code: 1, message: 'Unauthorized'}],
                  },
                  {
                    serverUrl: 'turns:relay.example.invalid:5349?transport=tcp',
                    requestedTransport: 'tcp',
                    status: 'complete',
                    gatheringDurationMs: 96,
                    localCandidates: [],
                    errors: [
                      {url: 'turns:relay.example.invalid:5349?transport=tcp', code: 701, message: ''},
                      {url: 'turns:other-relay.example.invalid:5349?transport=tcp', code: 701, message: ''},
                    ],
                  },
                  {
                    serverUrl: 'turns:relay.example.invalid:5349?transport=tcp',
                    requestedTransport: 'tcp',
                    status: 'complete',
                    gatheringDurationMs: 98,
                    localCandidates: [],
                    errors: [{url: null, code: 701, message: ''}],
                  },
                ],
              },
            },
          }),
        });
      });
      expect(screen.getByText('192.0.2.1')).toBeInTheDocument();
      expect(screen.getAllByText('device.local (mDNS)')).toHaveLength(2);
      expect(screen.getAllByText('troubleshooter.networkPreview.mdnsAddressFamily')).toHaveLength(2);
      expect(screen.getByText('troubleshooter.check.udp.title').closest('details')?.querySelector('ul')).toBeNull();
      expect(screen.getByText('troubleshooter.check.tcp.title').closest('details')?.querySelector('ul')).toBeNull();
      expect(screen.getAllByText('relay.example.invalid')).toHaveLength(2);
      expect(screen.getByText('troubleshooter.reachabilityPreview.endpoint')).toBeInTheDocument();
      expect(screen.getByText('troubleshooter.check.tls.title').closest('summary')).toHaveTextContent(
        'troubleshooter.networkPreview.notFound',
      );
      expect(screen.getByText('troubleshooter.networkPreview.tlsErrorCode')).toBeInTheDocument();
      expect(screen.getByText('troubleshooter.networkPreview.tlsComingSoon')).toBeInTheDocument();
      expect(screen.getByText('Unauthorized').closest('details')?.querySelector('h4')).toBeNull();
      expect(screen.getByText('troubleshooter.reachabilityPreview.relay')).toBeInTheDocument();
      for (const label of ['troubleshooter.group.reachability.title', 'troubleshooter.reachabilityPreview.incoming']) {
        const summary = screen.getByText(label).closest('summary');
        if (summary) {
          fireEvent.click(summary);
        }
      }
      if (browser === 'Firefox') {
        expect(screen.getByText('troubleshooter.reachabilityPreview.notReachable')).toBeInTheDocument();
        expect(screen.getByText('Unauthorized')).toBeVisible();
        expect(screen.queryByText('troubleshooter.reachabilityPreview.unsupportedExplanation')).not.toBeInTheDocument();
      } else {
        expect(screen.getByText('troubleshooter.reachabilityPreview.notSupported')).toBeInTheDocument();
        expect(screen.getByText('Unauthorized')).not.toBeVisible();
        const technicalDetails = screen.getByText('troubleshooter.reachabilityPreview.technicalDetails');
        expect(technicalDetails.closest('details')).not.toHaveAttribute('open');
        fireEvent.click(technicalDetails);
        expect(screen.getByText('Unauthorized')).toBeVisible();
      }
      expect(repository.getReport('test-version')).toContain('Unauthorized');
      expect(screen.queryByText('troubleshooter.reachabilityPreview.stunPublicEndpoint')).not.toBeInTheDocument();
      expect(JSON.parse(repository.getReport('test-version')).simulated).toBe(false);
    },
  );
});
