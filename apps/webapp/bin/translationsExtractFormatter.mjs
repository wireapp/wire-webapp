/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import webappTranslations from '../src/i18n/en-US.json' with {type: 'json'};

/**
 * @typedef {object} ExtractedMessage
 * @property {string} [defaultMessage]
 * @property {string} [description]
 * @property {string} [file]
 */

/**
 * Determines if a translation key appears to be dynamically generated
 * based on the message descriptor information from formatjs extraction.
 *
 * @param {string} key
 * @param {ExtractedMessage} value
 * @returns {boolean}
 */
function isDynamicId(key, value) {
  // If there's no defaultMessage, it's likely a dynamic reference.
  if (value.defaultMessage === undefined) {
    return true;
  }

  // These patterns identify dynamic IDs managed manually.
  const dynamicPatterns = [/\[.*\]/, /errorHandler/i, /validationError/i, /logoutReason/i, /translatedErrors/i];
  const description = value.description || '';
  const file = value.file || '';

  if (dynamicPatterns.some(pattern => pattern.test(key))) {
    return true;
  }

  if (dynamicPatterns.some(pattern => pattern.test(description) || pattern.test(file))) {
    return true;
  }

  return false;
}

/**
 * @param {Record<string, ExtractedMessage>} messages
 * @returns {Record<string, string>}
 */
function format(messages) {
  return Object.entries(messages).reduce(
    (accumulator, [key, value]) => {
      if (isDynamicId(key, value)) {
        return accumulator;
      }

      if (value.defaultMessage !== undefined) {
        return {
          ...accumulator,
          [key]: value.defaultMessage,
        };
      }

      return accumulator;
    },
    {...webappTranslations},
  );
}

export {format};
