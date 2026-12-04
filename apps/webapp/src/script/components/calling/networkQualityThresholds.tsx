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

import type {ReactNode} from 'react';

import {qualityCheckIds, qualityThresholds} from '../../repositories/calling/networkQualityRating';
import {translate} from '../../util/localizerUtil/translate';

export const NetworkQualityThresholds = (): ReactNode => {
  return (
    <details
      css={{
        marginTop: '8px',
        fontSize: '11px',
        lineHeight: '16px',
        color: 'var(--text-input-placeholder)',
        summary: {cursor: 'pointer'},
        table: {width: '100%', marginTop: 4, borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums'},
        'th, td': {padding: '3px 4px', textAlign: 'right', whiteSpace: 'nowrap'},
        'tbody th': {textAlign: 'left', paddingLeft: 0, fontWeight: 'normal'},
        'thead th': {fontWeight: 600, borderBottom: '1px solid var(--separator-color)'},
        'td:last-child, th:last-child': {paddingRight: 0},
      }}
    >
      <summary>{translate('troubleshooter.qualityThresholds')}</summary>
      <table aria-label={translate('troubleshooter.qualityThresholds')}>
        <thead>
          <tr>
            <td />
            {(
              [
                ['troubleshooter.status.good', '#27883e'],
                ['troubleshooter.qualityFair', '#b56a12'],
                ['troubleshooter.qualityPoor', '#c62828'],
              ] as const
            ).map(([label, color]) => {
              return (
                <th key={label} scope="col">
                  <span
                    aria-hidden="true"
                    css={{
                      display: 'inline-block',
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: color,
                      marginRight: 4,
                      verticalAlign: 'middle',
                    }}
                  />
                  {translate(label)}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {qualityCheckIds.map(id => {
            const {fair, poorAbove, unit} = qualityThresholds[id];
            return (
              <tr key={id}>
                <th scope="row">
                  {id === 'roundTrip' ? 'RTT' : translate(`troubleshooter.check.${id}.title`)} · {unit}
                </th>
                <td>&lt; {fair}</td>
                <td>
                  {fair}–{poorAbove}
                </td>
                <td>&gt; {poorAbove}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
};
