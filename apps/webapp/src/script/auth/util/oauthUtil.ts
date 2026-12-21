/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {arrayIncludes, objectValues} from 'ts-extras';

import type {OAuthBody} from '../../apiClient/oauth/oAuthBody';
import {QUERY_KEY} from '../route';

export enum Scope {
  WRITE_CONVERSATIONS = 'write:conversations',
  WRITE_CONVERSATIONS_CODE = 'write:conversations_code',
  DELETE_MEETINGS = 'delete-only:meetings',
  WRITE_MEETINGS = 'write-only:meetings',
  READ_SELF = 'read:self',
  READ_FEATURE_CONFIGS = 'read:feature_configs',
}

/**
 *  Takes the oauth parameters and returns the oauth object expected by the API.
 * @param location window.location
 * @returns OAuthBody
 */
export const oAuthParams = (location: Location): OAuthBody => {
  const queryString = getOAuthQueryString(location);
  const params = new URLSearchParams(queryString ?? location.hash);
  return Object.fromEntries(params) as unknown as OAuthBody;
};

export const getOAuthQueryString = (location: Pick<Location, 'hash'>): string => {
  const hash = location.hash;
  const queryParamIndex = hash.indexOf('?');
  return queryParamIndex < 0 ? '' : hash.substring(queryParamIndex);
};

/** Preserve the original encoding of OAuth state and PKCE parameters across auth routes. */
export const withOAuthQuery = (route: string, location: Pick<Location, 'hash'> = window.location): string => {
  const query = getOAuthQueryString(location);
  return new URLSearchParams(query).has(QUERY_KEY.SCOPE) ? `${route}${query}` : route;
};

/**
 * Takes the oauth body and returns the scopes as an array of Scopes accepted by the app.
 * @param oauthBody oauth body object
 * @returns Scope[]
 */
export const oAuthScope = (oauthBody: OAuthBody): Scope[] => {
  return oauthBody.scope.split(/\+|%20|\s/).filter(scope => {
    return arrayIncludes(objectValues(Scope), scope);
  });
};

/**
 * Takes the oauth Scopes and returns the scopes as a string accepted by the API.
 * @param Scopes Scopes accepted by the app
 * @returns string
 */
export const oAuthScopesToString = (scopes: Scope[]): string => {
  return scopes.join(' ');
};
