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

import {isUndefined} from '@sindresorhus/is';

const DEFAULT_REGIONAL_DATE_LOCALE = 'en-US';
let regionalDateLocale = DEFAULT_REGIONAL_DATE_LOCALE;

function resolveRegionalDateLocale(localeName: string): string {
  try {
    const supportedLocales = Intl.DateTimeFormat.supportedLocalesOf(localeName);
    const firstSupportedLocale = supportedLocales[0];

    if (isUndefined(firstSupportedLocale)) {
      return DEFAULT_REGIONAL_DATE_LOCALE;
    }

    return firstSupportedLocale;
  } catch {
    return DEFAULT_REGIONAL_DATE_LOCALE;
  }
}

export function setRegionalDateLocale(newLocale: string): void {
  regionalDateLocale = resolveRegionalDateLocale(newLocale);
}

export const getRegionalDateLocale = (): string => {
  return regionalDateLocale;
};
