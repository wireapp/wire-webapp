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

import {AxiosRequestConfig, AxiosResponse} from 'axios';

import type {AccessTokenData} from './accessTokenData';
import {CookieList} from './cookieList';
import type {LoginData} from './loginData';
import {RegisterData} from './registerData';

import {ClientType} from '../client/clientType';
import {HttpClient} from '../http/httpClient';
import type {CookiePlatform} from '../platform';
import type {User} from '../user/user';

export class AuthAPI {
  constructor(
    private readonly client: HttpClient,
    private readonly cookie: CookiePlatform,
  ) {}

  public static readonly URL = {
    ACCESS: '/access',
    COOKIES: '/cookies',
    EMAIL: 'email',
    INITIATE_LOGIN: 'initiate-login',
    LOGIN: '/login',
    LOGOUT: 'logout',
    REGISTER: '/register',
    REMOVE: 'remove',
    SELF: 'self',
    SEND: 'send',
    SSO: '/sso',
  };

  public getCookies(labels?: string[]): Promise<AxiosResponse<CookieList>> {
    const config: AxiosRequestConfig = {
      method: 'get',
      params: {},
      url: AuthAPI.URL.COOKIES,
    };

    if (labels !== undefined) {
      config.params.labels = labels.join(',');
    }

    return this.client.sendRequest(config);
  }

  public async postCookiesRemove(password: string, labels?: string[], ids?: string[]): Promise<void> {
    const config: AxiosRequestConfig = {
      data: {
        ids,
        labels,
        password,
      },
      method: 'post',
      url: `${AuthAPI.URL.COOKIES}/${AuthAPI.URL.REMOVE}`,
      withCredentials: true,
    };

    await this.client.sendJSON(config);
  }

  public async postLogin(loginData: LoginData): Promise<AccessTokenData> {
    const {verificationCode, ...rest} = loginData;
    const login = {
      ...rest,
      ...(verificationCode !== undefined && verificationCode.length > 0 && {verification_code: verificationCode}),
      clientType: undefined as any,
      password: loginData.password !== undefined ? String(loginData.password) : undefined,
    };

    const config: AxiosRequestConfig = {
      data: login,
      method: 'post',
      params: {
        persist: loginData.clientType === ClientType.PERMANENT,
      },
      url: AuthAPI.URL.LOGIN,
      withCredentials: true,
    };

    const response = await this.client.sendJSON<AccessTokenData>(config);
    return this.cookie.retrieveCookie(response);
  }

  public async postLogout(): Promise<void> {
    const config: AxiosRequestConfig = {
      method: 'post',
      url: `${AuthAPI.URL.ACCESS}/${AuthAPI.URL.LOGOUT}`,
      withCredentials: true,
    };

    await this.cookie.sendRequestWithCookie(this.client, config);
  }

  public async postRegister(userAccount: RegisterData): Promise<User> {
    const config: AxiosRequestConfig = {
      data: userAccount,
      method: 'post',
      url: AuthAPI.URL.REGISTER,
      withCredentials: true,
    };

    const response = await this.client.sendJSON<User>(config);
    return this.cookie.retrieveCookie(response);
  }

  public async putEmail(emailData: {email: string}): Promise<void> {
    const config: AxiosRequestConfig = {
      data: emailData,
      method: 'put',
      url: `${AuthAPI.URL.ACCESS}/${AuthAPI.URL.SELF}/${AuthAPI.URL.EMAIL}`,
      withCredentials: true,
    };

    await this.client.sendJSON(config);
  }

  public async headInitiateLogin(ssoCode: string): Promise<void> {
    const config: AxiosRequestConfig = {
      method: 'head',
      url: `${AuthAPI.URL.SSO}/${AuthAPI.URL.INITIATE_LOGIN}/${ssoCode}`,
    };

    await this.client.sendJSON(config);
  }
}
