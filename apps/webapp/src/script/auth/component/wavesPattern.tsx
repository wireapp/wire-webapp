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

import {useState} from 'react';

import {WavesPattern as DefaultWavesPattern} from '../../uiKit/images/wavesPattern';

export const WavesPattern = () => {
  const [patternUnavailable, setPatternUnavailable] = useState(false);

  return patternUnavailable ? (
    <DefaultWavesPattern />
  ) : (
    <img
      src="/pattern/waves-pattern.svg"
      alt=""
      css={{
        bottom: 0,
        position: 'absolute',
        width: '100%',
        height: 'auto',
        left: 0,
      }}
      aria-hidden="true"
      onError={() => setPatternUnavailable(true)}
    />
  );
};
