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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isFunction, isUndefined} from '@sindresorhus/is';
import 'core-js/actual/symbol/dispose';

import {EventEmitter} from 'events';

import {AccountAPI} from './account/accountApi';
import {AssetAPI} from './asset/assetApi';
import type {AccessTokenData} from './auth/accessTokenData';
import {AccessTokenStore} from './auth/accessTokenStore';
import {AuthAPI} from './auth/authApi';
import {InvalidTokenError, MissingCookieError} from './auth/authenticationError';
import type {Context} from './auth/context';
import {Cookie} from './auth/cookie';
import {CookieStore} from './auth/cookieStore';
import type {LoginData} from './auth/loginData';
import {parseAccessToken} from './auth/parseAccessToken';
import type {RegisterData} from './auth/registerData';
import {BroadcastAPI} from './broadcast/broadcastApi';
import {CellsAPI} from './cells/cellsApi';
import {ClientAPI} from './client/clientApi';
import {ClientType} from './client/clientType';
import {Config, MINIMUM_API_VERSION} from './config';
import {ConnectionAPI} from './connection/connectionApi';
import {ConversationAPI} from './conversation/conversationApi/conversationApi';
import {Backend} from './env/backend';
import {GenericAPI} from './generic/genericApi';
import {GiphyAPI} from './giphy/giphyApi';
import {HttpClient} from './http/httpClient';
import {MeetingsAPI} from './meetings/meetingsApi';
import {NotificationAPI} from './notification/notificationApi/notificationApi';
import {OAuthAPI} from './oauth/oAuthApi';
import type {ApiClientPlatform} from './platform';
import {SelfAPI} from './self/selfApi';
import {ServiceProviderAPI} from './serviceProvider/serviceProviderApi';
import {ServicesAPI} from './services/servicesApi';
import type {ReconnectingWebsocketWallClock} from './tcp/reconnectingWebsocket';
import {type OnConnect, WebSocketClient} from './tcp/webSocketClient';
import {BillingAPI} from './team/billing/billingApi';
import {TeamConversationAPI} from './team/conversation/teamConversationApi';
import {FeatureAPI} from './team/feature/featureApi';
import {IdentityProviderAPI} from './team/identityprovider/identityProviderApi';
import {TeamInvitationAPI} from './team/invitation/teamInvitationApi';
import {LegalHoldAPI} from './team/legalhold/legalHoldApi';
import {MemberAPI} from './team/member/memberApi';
import {PaymentAPI} from './team/payment/paymentApi';
import {ScimAPI} from './team/scim/scimApi';
import {TeamSearchAPI} from './team/search/teamSearchApi';
import {ServiceAPI} from './team/service/serviceApi';
import {SSOAPI} from './team/sso/ssoApi';
import {TeamAPI} from './team/team/teamApi';
import {UserAPI} from './user/userApi';
import {UserGroupAPI} from './userGroups/userGroupApi';

import {getLogger} from '../logger/getLogger';
import type {Logger} from '../logger/logger';

const minimumMlsBackendVersion = 5;
const minimumGuestLinkPasswordBackendVersion = 4;

// Retain the final standalone SDK version for callers of APIClient.VERSION.
// This is distinct from the webapp release version and is no longer independently versioned.
const version = '27.96.0';

enum TOPIC {
  ACCESS_TOKEN_REFRESH = 'APIClient.TOPIC.ACCESS_TOKEN_REFRESH',
  COOKIE_REFRESH = 'APIClient.TOPIC.COOKIE_REFRESH',
  /** Event being sent when logout is done. */
  ON_LOGOUT = 'APIClient.TOPIC.ON_LOGOUT',
}

const defaultConfig = {
  wallClock: {
    clearInterval: globalThis.clearInterval.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),

    get currentTimestampInMilliseconds() {
      return Date.now();
    },

    setInterval: globalThis.setInterval.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis),
  },
  urls: Backend.PRODUCTION,
} satisfies Config & Pick<APIClientConfiguration, 'wallClock'>;

export interface APIClient {
  on(event: TOPIC.ON_LOGOUT, listener: (error: InvalidTokenError) => void): this;

  on(event: TOPIC.COOKIE_REFRESH, listener: (cookie?: Cookie) => void): this;

  on(event: TOPIC.ACCESS_TOKEN_REFRESH, listener: (accessToken: AccessTokenData) => void): this;
}

export type APIClientConfiguration = {
  readonly platform: ApiClientPlatform;
  readonly wallClock: ReconnectingWebsocketWallClock;
};

export type APIClientConstructorConfiguration = Partial<Config> &
  Partial<Pick<APIClientConfiguration, 'wallClock'>> & {
    readonly fireAndForgetInvoker: FireAndForgetInvoker;
    readonly platform: ApiClientPlatform;
  };

type Apis = {
  account: AccountAPI;
  asset: AssetAPI;
  auth: AuthAPI;
  broadcast: BroadcastAPI;
  cells: CellsAPI;
  client: ClientAPI;
  connection: ConnectionAPI;
  conversation: ConversationAPI;
  giphy: GiphyAPI;
  meetings: MeetingsAPI;
  notification: NotificationAPI;
  oauth: OAuthAPI;
  self: SelfAPI;
  services: ServicesAPI;
  serviceProvider: ServiceProviderAPI;
  teams: {
    conversation: TeamConversationAPI;
    feature: FeatureAPI;
    identityProvider: IdentityProviderAPI;
    invitation: TeamInvitationAPI;
    legalhold: LegalHoldAPI;
    member: MemberAPI;
    payment: PaymentAPI;
    billing: BillingAPI;
    scim: ScimAPI;
    search: TeamSearchAPI;
    service: ServiceAPI;
    sso: SSOAPI;
    team: TeamAPI;
  };
  userGroup: UserGroupAPI;
  user: UserAPI;
  generic: GenericAPI;
};

/** map of all the features that the backend supports (depending on the backend api version number) */
export type BackendFeatures = {
  /** The actual version used to communicate with backend */
  version: number;
  /** Does the backend API support federated endpoints */
  federationEndpoints: boolean;
  /** Is the backend actually talking to other federated domains */
  isFederated: boolean;
  /** Does the backend API support MLS features */
  supportsMLS: boolean;
  /** Does the backend API support creating guest links with password */
  supportsGuestLinksWithPassword: boolean;
  domain: string;
};

export type BackendVersionResponse = {
  supported: number[];
  federation?: boolean;
  development?: number[];
  domain: string;
};

/** Owns a cookie subscription until disposal, independently of session and WebSocket state. */
export class APIClient extends EventEmitter implements Disposable {
  private readonly logger: Logger;
  private readonly fireAndForgetInvoker: FireAndForgetInvoker;

  // APIs
  public api: Apis;
  private cellsApi: CellsAPI | null = null;

  // Configuration
  private readonly accessTokenStore: AccessTokenStore;
  public context?: Context;
  public transport: {http: HttpClient; ws: WebSocketClient};
  public config: Config & APIClientConfiguration;
  public backendFeatures: BackendFeatures;

  private cookieRefreshListener?: (cookie?: Cookie) => void;

  public static BACKEND = Backend;

  public static readonly TOPIC = TOPIC;

  public static VERSION = version;

  constructor(config: APIClientConstructorConfiguration) {
    super();
    const {fireAndForgetInvoker, ...apiClientConfig} = config;
    this.fireAndForgetInvoker = fireAndForgetInvoker;
    this.config = {...defaultConfig, ...apiClientConfig};
    this.accessTokenStore = new AccessTokenStore();
    this.accessTokenStore.on(AccessTokenStore.TOPIC.ACCESS_TOKEN_REFRESH, (accessToken: AccessTokenData) => {
      return this.emit(APIClient.TOPIC.ACCESS_TOKEN_REFRESH, accessToken);
    });
    this.logger = getLogger('@wireapp/api-client/Client');

    const httpClient = new HttpClient(this.config, this.accessTokenStore, {
      cookie: this.config.platform.cookie,
      fireAndForgetInvoker: this.fireAndForgetInvoker,
    });
    const webSocket = new WebSocketClient(this.config.urls.ws, httpClient, {
      wallClock: this.config.wallClock,
      platform: this.config.platform.websocket,
    });

    const onInvalidCredentials = async (error: InvalidTokenError | MissingCookieError): Promise<void> => {
      try {
        await this.logout({skipLogoutRequest: true});
      } finally {
        // Send a guaranteed logout event to the application so that the UI can respond
        this.emit(APIClient.TOPIC.ON_LOGOUT, error);
      }
    };
    webSocket.on(WebSocketClient.TOPIC.ON_INVALID_TOKEN, onInvalidCredentials);
    httpClient.on(HttpClient.TOPIC.ON_INVALID_TOKEN, onInvalidCredentials);

    this.transport = {
      http: httpClient,
      ws: webSocket,
    };
    this.backendFeatures = this.computeBackendFeatures(MINIMUM_API_VERSION);
    this.api = this.configureApis(this.backendFeatures);
    this.cookieRefreshListener = this.forwardCookieRefresh.bind(this);
    CookieStore.emitter.on(CookieStore.TOPIC.COOKIE_REFRESH, this.cookieRefreshListener);
  }

  private forwardCookieRefresh(cookie?: Cookie): void {
    this.emit(APIClient.TOPIC.COOKIE_REFRESH, cookie);
  }

  private configureApis(backendFeatures: BackendFeatures): Apis {
    this.logger.info('configuring APIs with config:', {backendFeatures});

    const assetAPI = new AssetAPI(this.transport.http, this.config.platform.buffer);

    // Prevents the CellsAPI from being initialized multiple times
    if (this.cellsApi === null) {
      this.cellsApi = new CellsAPI({
        httpClientConfig: this.config,
        cookie: this.config.platform.cookie,
        accessTokenStore: this.accessTokenStore,
        fireAndForgetInvoker: this.fireAndForgetInvoker,
      });
    }

    return {
      account: new AccountAPI(this.transport.http),
      asset: assetAPI,
      auth: new AuthAPI(this.transport.http, this.config.platform.cookie),
      services: new ServicesAPI(this.transport.http, assetAPI),
      broadcast: new BroadcastAPI(this.transport.http),
      cells: this.cellsApi,
      client: new ClientAPI(this.transport.http),
      connection: new ConnectionAPI(this.transport.http),
      conversation: new ConversationAPI(this.transport.http, backendFeatures),
      giphy: new GiphyAPI(this.transport.http),
      meetings: new MeetingsAPI(this.transport.http),
      notification: new NotificationAPI(this.transport.http),
      oauth: new OAuthAPI(this.transport.http),
      self: new SelfAPI(this.transport.http),
      serviceProvider: new ServiceProviderAPI(this.transport.http),
      teams: {
        conversation: new TeamConversationAPI(this.transport.http),
        feature: new FeatureAPI(this.transport.http),
        identityProvider: new IdentityProviderAPI(this.transport.http),
        invitation: new TeamInvitationAPI(this.transport.http),
        legalhold: new LegalHoldAPI(this.transport.http),
        member: new MemberAPI(this.transport.http),
        payment: new PaymentAPI(this.transport.http),
        billing: new BillingAPI(this.transport.http),
        scim: new ScimAPI(this.transport.http),
        search: new TeamSearchAPI(this.transport.http),
        service: new ServiceAPI(this.transport.http),
        sso: new SSOAPI(this.transport.http),
        team: new TeamAPI(this.transport.http),
      },
      userGroup: new UserGroupAPI(this.transport.http),
      user: new UserAPI(this.transport.http, backendFeatures),
      generic: new GenericAPI(this.transport.http),
    };
  }

  /**
   * Will compute all the capabilities of the backend API according to the selected version and the version response payload
   * @param backendVersion The agreed used version between the client and the backend
   * @param responsePayload? The response from the server
   */
  private computeBackendFeatures(backendVersion: number, responsePayload?: BackendVersionResponse): BackendFeatures {
    return {
      version: backendVersion,
      domain: responsePayload?.domain ?? '',
      federationEndpoints: backendVersion > 0,
      isFederated: responsePayload?.federation ?? false,
      supportsMLS: backendVersion >= minimumMlsBackendVersion,
      supportsGuestLinksWithPassword: backendVersion >= minimumGuestLinkPasswordBackendVersion,
    };
  }

  /**
   * Sets the API client to use the highest supported version within a given range,
   * with a hard minimum of version 8 enforced.
   *
   * @param min - Minimum acceptable version (must be ≥ 8)
   * @param max - Maximum acceptable version
   * @param allowDev - If true, allows using development versions from the backend
   * @returns Backend feature configuration for the selected version
   * @throws Error if no compatible version is found
   */
  async useVersion(min: number, max: number, allowDev: boolean = false): Promise<BackendFeatures> {
    if (min < MINIMUM_API_VERSION) {
      throw new Error(`Minimum supported API version is ${MINIMUM_API_VERSION}. Received: ${min}`);
    }

    const response = await this.transport.http.sendRequest<BackendVersionResponse>({
      url: '/api-version',
    });

    const {supported, development = [], domain, federation} = response.data;
    const availableVersions = allowDev ? [...supported, ...development] : supported;
    const compatibleVersion = this.findHighestCompatibleVersion(availableVersions, min, max);

    if (isUndefined(compatibleVersion)) {
      throw new Error(
        `No compatible API version in range [${min}-${max}]. ` + `Backend supports: [${supported.join(', ')}]`,
      );
    }

    this.backendFeatures = this.computeBackendFeatures(compatibleVersion, {federation, supported, development, domain});
    this.transport.http.useVersion(compatibleVersion);
    this.transport.ws.useVersion(compatibleVersion);
    this.api = this.configureApis(this.backendFeatures);

    return this.backendFeatures;
  }

  /**
   * Returns the highest version from the list that falls within the specified range.
   *
   * @param versions - List of available versions
   * @param min - Minimum required version
   * @param max - Maximum allowed version
   * @returns The highest version in the allowed range, or undefined if none are compatible
   */
  private findHighestCompatibleVersion(versions: number[], min: number, max: number): number | undefined {
    const inRangeVersions = versions.filter(version => {
      return version >= min && version <= max;
    });
    const [highestVersion] = inRangeVersions.toSorted((firstVersion, secondVersion) => {
      return secondVersion - firstVersion;
    });
    return highestVersion;
  }

  public async init(clientType: ClientType = ClientType.NONE, cookie?: Cookie): Promise<Context> {
    CookieStore.setCookie(cookie);

    const initialAccessToken = await this.transport.http.refreshAccessToken();
    const context = await this.createContext(initialAccessToken.user, clientType);

    await this.accessTokenStore.updateToken(initialAccessToken);

    return context;
  }

  public async login(loginData: LoginData): Promise<Context> {
    if (Boolean(this.context)) {
      await this.logout();
    }

    const accessToken = await this.api.auth.postLogin(loginData);

    this.logger.info('Saved initial access token', {expiresInSeconds: accessToken.expires_in});

    await this.accessTokenStore.updateToken(accessToken);

    return this.createContext(accessToken.user, loginData.clientType);
  }

  public async loginWithToken(accessTokenString: string, clientType: ClientType = ClientType.NONE): Promise<Context> {
    const {userId} = parseAccessToken(accessTokenString);

    const accessTokenData: AccessTokenData = {
      access_token: accessTokenString,
      expires_in: 1,
      token_type: 'Bearer',
      user: userId,
    };

    await this.accessTokenStore.updateToken(accessTokenData);

    return this.createContext(userId, clientType);
  }

  public async register(userAccount: RegisterData, clientType: ClientType = ClientType.PERMANENT): Promise<Context> {
    if (Boolean(this.context)) {
      await this.logout();
    }

    const user = await this.api.auth.postRegister(userAccount);

    await this.createContext(user.id, clientType);

    return this.init(clientType, CookieStore.getCookie());
  }

  /** Ends the current session while keeping the client and its cookie subscription available for another login. */
  public async logout(options: {skipLogoutRequest: boolean} = {skipLogoutRequest: false}): Promise<void> {
    try {
      this.disconnect('Closed by client logout');
      if (!options.skipLogoutRequest) {
        await this.api.auth.postLogout();
      }
    } catch (error: unknown) {
      this.logger.warn('Failed to log out on the backend', {error});
    }

    CookieStore.deleteCookie();
    await this.accessTokenStore.delete();
    delete this.context;
  }

  public connect(onConnect?: OnConnect): WebSocketClient {
    return this.transport.ws.connect(this.context?.clientId, onConnect);
  }

  private async createContext(userId: string, clientType: ClientType): Promise<Context> {
    let selfDomain = undefined;
    try {
      const self = await this.api.self.getSelf();
      selfDomain = self.qualified_id?.domain;
    } catch (error: unknown) {
      this.logger.warn('Could not get self user', {error});
    }

    this.context =
      this.context !== undefined
        ? {...this.context, clientType, domain: selfDomain}
        : {clientType, userId, domain: selfDomain};
    return this.context;
  }

  /** Disconnects only the WebSocket transport; HTTP requests and cookie notifications remain active. */
  public disconnect(reason?: string): void {
    this.transport.ws.disconnect(reason);
  }

  /**
   * Permanently releases the cookie subscription and disconnects the WebSocket. Repeated calls are safe.
   * Each call retries WebSocket cleanup, including after a previous cleanup failure.
   * Does not log out or cancel in-flight HTTP requests. Disposed clients must not be reused.
   */
  public dispose(): void {
    if (isFunction(this.cookieRefreshListener)) {
      CookieStore.emitter.off(CookieStore.TOPIC.COOKIE_REFRESH, this.cookieRefreshListener);
      this.cookieRefreshListener = undefined;
    }

    this.disconnect('Closed by client disposal');
  }

  public [Symbol.dispose](): void {
    this.dispose();
  }

  public get clientId(): string | undefined {
    return this.context?.clientId;
  }

  public get userId(): string | undefined {
    return this.context?.userId;
  }

  public get domain(): string | undefined {
    return this.context?.domain;
  }

  /** Should be used in cases where the user ID is MANDATORY. */
  public get validatedUserId(): string {
    if (this.userId !== undefined && this.userId.length > 0) {
      return this.userId;
    }
    throw new Error('No valid user ID.');
  }

  /** Should be used in cases where the client ID is MANDATORY. */
  public get validatedClientId(): string {
    if (this.clientId !== undefined && this.clientId.length > 0) {
      return this.clientId;
    }
    throw new Error('No valid client ID.');
  }

  /**
   * Will check if MLS is supported by backend (whether the api version used supports MLS, and whether a backend removal key is present).
   */
  public async supportsMLS(): Promise<boolean> {
    const {supportsMLS} = this.backendFeatures;

    if (!supportsMLS) {
      return false;
    }

    try {
      const backendRemovalKey = (await this.api.client.getPublicKeys()).removal;
      return backendRemovalKey !== undefined;
    } catch {
      // Ignore errors, backend might not support removal keys
    }

    return false;
  }
}
