/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {isNonEmptyString} from '@sindresorhus/is';
import {objectHasOwn} from 'ts-extras';

import cs from '../../i18n/cs-CZ.json';
import da from '../../i18n/da-DK.json';
import de from '../../i18n/de-DE.json';
import el from '../../i18n/el-GR.json';
import en from '../../i18n/en-US.json';
import enOverride from '../../i18n/en-US.override.json';
import es from '../../i18n/es-ES.json';
import et from '../../i18n/et-EE.json';
import fi from '../../i18n/fi-FI.json';
import fr from '../../i18n/fr-FR.json';
import hr from '../../i18n/hr-HR.json';
import hu from '../../i18n/hu-HU.json';
import it from '../../i18n/it-IT.json';
import lt from '../../i18n/lt-LT.json';
import nl from '../../i18n/nl-NL.json';
import pl from '../../i18n/pl-PL.json';
import pt from '../../i18n/pt-BR.json';
import ro from '../../i18n/ro-RO.json';
import ru from '../../i18n/ru-RU.json';
import si from '../../i18n/si-LK.json';
import sk from '../../i18n/sk-SK.json';
import sl from '../../i18n/sl-SI.json';
import tr from '../../i18n/tr-TR.json';
import uk from '../../i18n/uk-UA.json';
import {URLParameter} from '../auth/urlParameter';
import {Config} from '../config';
import {StorageKey} from '../repositories/storage/storageKey';
import {DEFAULT_LOCALE, setLocale, setStrings} from '../util/localizerUtil/translate';
import {loadValue, storeValue} from '../util/storageUtil';
import {setDateLocale, setRegionalDateLocale} from '../util/timeUtil';
import {getParameter} from '../util/urlUtil';

const strings = {
  cs,
  da,
  de,
  el,
  en: {
    ...en,
    // The configuration setup can replace the empty default for a distribution.
    ...enOverride,
  },
  es,
  et,
  fi,
  fr,
  hr,
  hu,
  it,
  lt,
  nl,
  pl,
  pt,
  ro,
  ru,
  si,
  sk,
  sl,
  tr,
  uk,
};

setStrings(strings);

type ApplicationTranslationLanguage = keyof typeof strings;

export type ApplicationLocaleResolutionInput = {
  browserLocale: string;
  desktopRegionalLocale: unknown;
  queryParameter: unknown;
  storedLocale: unknown;
};

export type ApplicationLocaleSettings = {
  applicationTranslationLanguage: ApplicationTranslationLanguage;
  regionalDateLocale: string;
};

function isApplicationTranslationLanguage(value: string): value is ApplicationTranslationLanguage {
  return objectHasOwn(strings, value);
}

export function resolveApplicationLocale(input: ApplicationLocaleResolutionInput): ApplicationLocaleSettings {
  const browserLanguage = input.browserLocale.split('-')[0];
  let selectedLanguage: string = DEFAULT_LOCALE;

  if (isNonEmptyString(input.queryParameter)) {
    selectedLanguage = input.queryParameter;
  } else if (isNonEmptyString(input.storedLocale)) {
    selectedLanguage = input.storedLocale;
  } else if (isNonEmptyString(browserLanguage)) {
    selectedLanguage = browserLanguage;
  }

  let applicationTranslationLanguage: ApplicationTranslationLanguage = DEFAULT_LOCALE;
  if (isApplicationTranslationLanguage(selectedLanguage)) {
    applicationTranslationLanguage = selectedLanguage;
  }

  const regionalDateLocale = isNonEmptyString(input.desktopRegionalLocale)
    ? input.desktopRegionalLocale
    : input.browserLocale;

  return {
    applicationTranslationLanguage,
    regionalDateLocale,
  };
}

export function setAppLocale(): void {
  const queryParam = getParameter(URLParameter.LOCALE);
  const browserLocale = navigator.language;
  const desktopRegionalLocale = Config.getDesktopConfig()?.regionalLocale;

  if (isNonEmptyString(queryParam)) {
    storeValue(StorageKey.LOCALIZATION.LOCALE, queryParam);
  }

  const storedLocale = loadValue<unknown>(StorageKey.LOCALIZATION.LOCALE);
  const resolvedLocaleSettings = resolveApplicationLocale({
    queryParameter: queryParam,
    storedLocale,
    browserLocale,
    desktopRegionalLocale,
  });
  const {applicationTranslationLanguage, regionalDateLocale} = resolvedLocaleSettings;

  setLocale(applicationTranslationLanguage);
  setDateLocale(applicationTranslationLanguage);
  setRegionalDateLocale(regionalDateLocale);

  document.getElementsByTagName('html')[0].setAttribute('lang', applicationTranslationLanguage);
}
