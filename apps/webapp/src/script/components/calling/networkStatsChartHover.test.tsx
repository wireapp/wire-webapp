import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {toBeInTheDocument, toHaveAttribute, toHaveTextContent} from '@testing-library/jest-dom/matchers';
import {setStrings, setLocale} from '../../util/localizerUtil/translate';
import statsEnglish from '../../../i18n/en-US.json';
import statsGerman from '../../../i18n/de-DE.json';
import {fireEvent, render, screen} from '@testing-library/react';

import {NetworkStatsChart} from './networkStatsChart';
import type {NetworkStatsHistoryEntry} from '../../repositories/calling/networkStatsHistory';

expect.extend({toBeInTheDocument, toHaveAttribute, toHaveTextContent} as unknown as Parameters<
  typeof expect.extend
>[0]);

const history: NetworkStatsHistoryEntry[] = [
  {receivedAt: 20000, intervalSeconds: 20, sample: {receivedAt: 20000, quality: 1, rttMs: 100, audio: [], video: []}},
  {receivedAt: 40000, intervalSeconds: 20, sample: {receivedAt: 40000, quality: 1, rttMs: 200, audio: [], video: []}},
  {receivedAt: 60000, intervalSeconds: 0},
  {receivedAt: 100000, intervalSeconds: 20, sample: {receivedAt: 100000, quality: 1, rttMs: 300, audio: [], video: []}},
];

describe('connection statistics integration', () => {
  describe('network chart inspection', () => {
    const renderChart = (): SVGElement => {
      render(
        <NetworkStatsChart
          history={history}
          now={300000}
          label="Connection RTT"
          color="#c43c91"
          format={value => {
            return `${value} ms`;
          }}
          select={sample => {
            return sample.rttMs ?? undefined;
          }}
        />,
      );
      const chart = screen.getByRole('img');
      if (!(chart instanceof SVGElement)) throw new Error('Expected an SVG chart');
      vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 46));
      return chart;
    };

    it('shows time and the nearest actual measurement, without interpolating at twenty-second intervals', () => {
      const chart = renderChart();
      fireEvent.mouseMove(chart, {clientX: 3 + (35000 / 300000) * 234});
      expect(screen.getByRole('tooltip')).toHaveTextContent('200 ms');
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        new Date(40000).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit', second: '2-digit'}),
      );
      expect(chart.querySelector('line')).toHaveAttribute('stroke-dasharray', '2 2');
      expect(screen.queryByText('175 ms')).not.toBeInTheDocument();
      fireEvent.mouseLeave(chart);
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('does not show values in gaps but allows inspecting an isolated recorded point', () => {
      const chart = renderChart();
      fireEvent.mouseMove(chart, {clientX: 3 + (70000 / 300000) * 234});
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
      const dot = chart.querySelector('[data-history-time="100000"]');
      if (dot === null) {
        throw new Error('Missing measurement dot');
      }
      fireEvent.mouseMove(dot, {clientX: 81});
      expect(screen.getByRole('tooltip')).toHaveTextContent('300 ms');
    });

    it('labels zero and the upper scale value without changing the fixed chart height', () => {
      renderChart();
      expect(screen.getByText('0 ms')).toBeInTheDocument();
      expect(screen.getByText('330 ms')).toBeInTheDocument();
      expect(screen.getByText('Peak 300 ms')).toBeInTheDocument();
    });

    it.each([
      [
        'en',
        'Connection RTT: last five minutes. Gaps indicate unavailable measurements.',
        'Y-axis: 0 ms to 330 ms. Hover to inspect the nearest recorded sample.',
      ],
      [
        'de',
        'Connection RTT: Verlauf der letzten fünf Minuten. Lücken kennzeichnen fehlende Messwerte.',
        'Y-Achse: 0 ms bis 330 ms. Bewege den Mauszeiger über den Graphen, um den nächstgelegenen Messwert anzuzeigen.',
      ],
    ])('localizes the SVG title and description in %s', (locale, title, description) => {
      setLocale(locale);
      const chart = renderChart();
      expect(chart.querySelector('title')).toHaveTextContent(title);
      expect(chart.querySelector('desc')).toHaveTextContent(description);
    });
  });

  beforeEach(() => {
    setStrings({en: statsEnglish, de: statsGerman});
    setLocale('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setLocale('en');
    setStrings({});
  });
});
