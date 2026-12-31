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

export const liveCaptionsLanguages = [
  {code: 'en', label: 'English', modelFileName: 'en-ru-uk.tzf.gz'},
  {code: 'fr', label: 'Français', modelFileName: 'fr-de.tzf.gz'},
  {code: 'de', label: 'Deutsch', modelFileName: 'fr-de.tzf.gz'},
  {code: 'es', label: 'Español', modelFileName: 'en-es-it-pt.tzf.gz'},
  {code: 'it', label: 'Italiano', modelFileName: 'en-es-it-pt.tzf.gz'},
  {code: 'pt', label: 'Português', modelFileName: 'en-es-it-pt.tzf.gz'},
  {code: 'ru', label: 'Русский', modelFileName: 'en-ru-uk.tzf.gz'},
  {code: 'uk', label: 'Українська', modelFileName: 'en-ru-uk.tzf.gz'},
] as const;

export type LiveCaptionsLanguage = (typeof liveCaptionsLanguages)[number];

export const findLiveCaptionsLanguage = (code: string | null | undefined): LiveCaptionsLanguage | undefined => {
  return liveCaptionsLanguages.find(language => {
    return language.code === code;
  });
};
