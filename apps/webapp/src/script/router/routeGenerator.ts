/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {QualifiedId} from '../apiClient/user/qualifiedId';

export const generateConversationUrl = ({id, domain, filePath}: QualifiedId & {filePath?: string}): string => {
  let baseUrl = `/conversation/${id}`;

  if (isNonEmptyString(domain)) {
    baseUrl += `/${domain}`;
  }

  if (isNonEmptyString(filePath)) {
    baseUrl += `/${filePath}`;
  }

  return baseUrl;
};

export const generateMeetingConversationUrl = ({id, domain}: QualifiedId): string => {
  const baseUrl = `/meetings/conversation/${id}`;
  return isNonEmptyString(domain) ? `${baseUrl}/${domain}` : baseUrl;
};

export const isDomainRouteParameter = (domain: string): boolean => {
  return domain === '' || /^[\w-]+(?:\.[\w-]+)*(?::\d+)?$/.test(domain);
};
