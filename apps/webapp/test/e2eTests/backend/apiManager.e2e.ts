/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {FEATURE_KEY} from '../../../src/script/apiClient/team/feature/featureList.types';
import {isUndefined} from '@sindresorhus/is';
import {AxiosResponse} from 'axios';

import {AuthRepositoryE2E} from './authRepository.e2e';
import {BrigRepositoryE2E} from './brigRepository.e2e';
import {CallingServiceClientE2E} from './callingServiceClient.e2e';
import {ConnectionRepositoryE2E} from './connectionRepository.e2e';
import {ConversationRepositoryE2E} from './conversationRepository/conversationRepository.e2e';
import {FeatureConfigRepositoryE2E} from './featureConfigRepository.e2e';
import {InbucketClientE2E} from './inbucketClient.e2e';
import {PropertiesRepositoryE2E} from './propertiesRepostitory.e2e';
import {TeamRepositoryE2E} from './teamRepository.e2e';
import {TestServiceClientE2E} from './testServiceClient.e2e';
import {UserRepositoryE2E} from './userRepository.e2e';
import {KeycloakClientE2E} from './keycloakClient.e2e';
import {IdentityProvidersRepositoryE2E} from './identityProvidersRepository.e2e';
import {ScimRepositoryE2E} from './scimRepository.e2e';

import {User} from '../data/user';

const TEST_API_VERSION = `v13`;

type CreateTeamOwnerResult = Promise<{
  teamId: string;
  qualifiedId: {domain: string; id: string};
  id: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  fullName: string;
  username: string;
  devices: string[];
  token: string;
  locale?: 'en-US' | 'de-DE';
}>;
export class ApiManagerE2E {
  user: UserRepositoryE2E;
  auth: AuthRepositoryE2E;
  brig: BrigRepositoryE2E;
  testService: TestServiceClientE2E;
  team: TeamRepositoryE2E;
  conversation: ConversationRepositoryE2E;
  featureConfig: FeatureConfigRepositoryE2E;
  inbucket: InbucketClientE2E;
  keycloak: KeycloakClientE2E;
  connection: ConnectionRepositoryE2E;
  callingService: CallingServiceClientE2E;
  properties: PropertiesRepositoryE2E;
  identityProviders: IdentityProvidersRepositoryE2E;
  scim: ScimRepositoryE2E;

  constructor(config: {backendUrl: string; basicAuth: string}) {
    const backendConfig = {backendUrl: config.backendUrl, apiVersion: TEST_API_VERSION};

    this.inbucket = new InbucketClientE2E();
    this.keycloak = new KeycloakClientE2E();
    this.testService = new TestServiceClientE2E();
    this.callingService = new CallingServiceClientE2E();

    this.user = new UserRepositoryE2E(backendConfig);
    this.auth = new AuthRepositoryE2E(backendConfig);
    this.brig = new BrigRepositoryE2E({...backendConfig, basicAuth: config.basicAuth});
    this.team = new TeamRepositoryE2E(backendConfig);
    this.conversation = new ConversationRepositoryE2E(backendConfig);
    this.featureConfig = new FeatureConfigRepositoryE2E(backendConfig);
    this.connection = new ConnectionRepositoryE2E(backendConfig);
    this.properties = new PropertiesRepositoryE2E(backendConfig);
    this.identityProviders = new IdentityProvidersRepositoryE2E(backendConfig);
    this.scim = new ScimRepositoryE2E(backendConfig);
  }

  async addDevicesToUser(user: User, numberOfDevices: number): Promise<void> {
    const token = user.token ?? (await this.auth.loginUser(user)).data.access_token;
    const isMlsEnabled = await this.featureConfig.isFeatureEnabled(token, FEATURE_KEY.MLS);
    for (let i = 0; i < numberOfDevices; i++) {
      const deviceName = `Device${i + 1}`;
      const response = await this.testService.createInstance(user.password, user.email, deviceName, isMlsEnabled);
      user.devices.push(response.instanceId);
    }
  }

  async createPersonalUser(user: User, invitationCode?: string): Promise<void> {
    // 1. Register
    const registerResponse = await this.auth.registerUser(user, invitationCode);
    const zuidCookie = this.extractCookieFromRegisterResponse(registerResponse);

    if (!invitationCode) {
      // 2. Get activation code via brig
      const activationCode = await this.brig.getActivationCodeForEmail(user.email);

      // 3. Activate Account
      await this.auth.activateAccount(user.email, activationCode);
    }

    // 4. Request Access Token
    user.token = await this.auth.requestAccessToken(zuidCookie);

    // 5. Set Unique Username (Handle)
    await this.user.setUniqueUsername(user.username, user.token);
  }

  async deletePersonalUser(user: User): Promise<void> {
    await this.user.deleteUser(user.password, user.token);
  }

  /**
   * Long polling to see if a conference calling feature is available for a given team.
   * This is to wait until stripe/ibis has set free account restrictions after team creation.
   *
   * @param token - The access token of the user.
   * @returns A promise that resolves to true if the feature is enabled, false otherwise.
   */
  async waitForFeatureToBeEnabled(featureKey: FEATURE_KEY, teamId: string, token?: string): Promise<boolean> {
    if (!token) {
      throw new Error('Token is required to check for feature');
    }

    const timeout = 300000;
    const interval = 1000;
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      const isEnabled = await this.featureConfig.isFeatureEnabled(token, featureKey);
      if (isEnabled) {
        return true;
      }
      await new Promise(resolve => {
        return setTimeout(resolve, interval);
      });
    }

    throw new Error(`${featureKey} feature is not enabled after waiting for ${timeout / 1000} seconds`);
  }

  async createTeamOwner(user: User, teamName: string): CreateTeamOwnerResult {
    // 1. Book email
    await this.auth.bookEmail(user.email);

    // 2. Get activation code
    const activationCode = await this.brig.getActivationCodeForEmail(user.email);

    // 3. Register user
    const registerResponse = await this.auth.registerTeamOwner(user, teamName, activationCode);
    const zuidCookie = this.extractCookieFromRegisterResponse(registerResponse);

    // 4. Request Access Token
    user.token = await this.auth.requestAccessToken(zuidCookie);

    // 5. Set Unique Username (Handle)
    await this.user.setUniqueUsername(user.username, user.token);

    return {
      ...user,
      teamId: registerResponse.data.team ?? '',
      qualifiedId: {
        domain: '',
        id: registerResponse.data.id,
      },
      id: registerResponse.data.id,
    };
  }

  async connectUsers(connectionInitiator: User, connectionReceiver: User): Promise<void> {
    if (!connectionInitiator.token) {
      throw new Error(`User1 ${connectionInitiator.username} has no token and can't be used for connection`);
    }
    if (!connectionReceiver.qualifiedId?.id.length) {
      throw new Error(`User2 ${connectionReceiver.username} has no qualifiedId and can't be used for connection`);
    }
    await this.connection.sendConnectionRequest(connectionInitiator.token, connectionReceiver.qualifiedId.id);
    await this.acceptConnectionRequest(connectionReceiver);
  }

  async acceptConnectionRequest(user: User): Promise<void> {
    const token = user.token ?? (await this.auth.loginUser(user)).data.access_token;
    const listOfConnections = await this.connection.getConnectionsList(token);
    await this.connection.acceptConnectionRequest(token, listOfConnections.data.connections[0].to);
  }

  async enableConferenceCallingFeature(teamId: string): Promise<void> {
    await this.brig.unlockConferenceCallingFeature(teamId);
    await this.brig.enableConferenceCallingBackdoorViaBackdoorTeam(teamId);
  }

  async enableChannelsFeature(teamId: string): Promise<void> {
    await this.brig.unlockChannelFeature(teamId);
    await this.brig.enableChannelsFeature(teamId);
  }

  private extractCookieFromRegisterResponse(registerResponse: AxiosResponse): string {
    try {
      const cookies = registerResponse.headers['set-cookie'];
      if (isUndefined(cookies)) {
        throw new Error('Response did not contain cookies');
      }
      const zuidCookie = cookies.find((cookieString: string) => {
        return cookieString.startsWith('zuid=');
      });
      if (isUndefined(zuidCookie)) {
        throw new Error('Response did not contain a zuid cookie');
      }

      return zuidCookie;
    } catch (error: unknown) {
      throw new Error(
        `Error extracting zuid cookie from register response: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}
