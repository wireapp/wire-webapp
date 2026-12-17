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

import axios, {AxiosInstance} from 'axios';

export class BrigRepositoryE2E {
  readonly axiosInstance: AxiosInstance;

  constructor(config: {backendUrl: string; basicAuth: string}) {
    this.axiosInstance = axios.create({
      baseURL: config.backendUrl,
      withCredentials: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${config.basicAuth}`,
      },
    });
  }

  public async getActivationCodeForEmail(email: string): Promise<string> {
    const activationCodeResponse = await this.axiosInstance.get(`/i/users/activation-code`, {
      params: {email: email},
    });

    return activationCodeResponse.data.code;
  }

  public async getTeamInvitationCodeForEmail(teamId: string, invitationId: string): Promise<string> {
    const invitationCodeResponse = await this.axiosInstance.get(`/i/teams/invitation-code`, {
      params: {
        team: teamId,
        invitation_id: invitationId,
      },
    });

    return invitationCodeResponse.data.code;
  }

  public async unlockConferenceCallingFeature(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/conferenceCalling/unlocked`, {});
  }

  public async enableConferenceCallingBackdoorViaBackdoorTeam(teamId: string): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/conferenceCalling`, {
      status: 'enabled',
    });
  }

  public async unlockChannelFeature(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/channels/unlocked`, {});
  }

  public async unlockSndFactorPasswordChallenge(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/sndFactorPasswordChallenge/unlocked`, {});
  }

  public async unlockAppLock(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/appLock/unlocked`, {});
  }

  public async enableChannelsFeature(teamId: string): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/channels`, {
      status: 'enabled',
    });
  }

  public async enableMeetingsFeature(teamId: string): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/meetings`, {
      status: 'enabled',
    });
  }

  public async unlockMeetingsFeature(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/meetings/unlocked`, {});
  }

  public async unlockAppsFeature(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/apps/unlocked`, {});
  }

  public async enableAppsFeature(teamId: string): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/apps`, {
      status: 'enabled',
    });
  }

  public async configureMLSFeature(
    teamId: string,
    config: {
      status?: 'enabled' | 'disabled';
      defaultProtocol: 'mls' | 'proteus';
      supportedProtocols: ('mls' | 'proteus')[];
    },
  ): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/mls`, {
      status: config.status ?? 'enabled',
      config: {
        protocolToggleUsers: [],
        allowedCipherSuites: [2],
        defaultProtocol: config?.defaultProtocol ?? 'mls',
        defaultCipherSuite: 2,
        supportedProtocols: config?.supportedProtocols ?? ['mls', 'proteus'],
      },
    });
  }

  public async toggleAppLock(
    teamId: string,
    status: 'enabled' | 'disabled',
    enforceAppLock: boolean = true,
  ): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/appLock`, {
      status: status,
      config: {
        enforceAppLock: enforceAppLock,
        inactivityTimeoutSecs: 30,
      },
    });
  }

  public async unlockCellsFeature(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/cells/unlocked`, {});
  }

  public async enableCells(teamId: string): Promise<void> {
    await this.axiosInstance.put(`i/teams/${teamId}/features/cells`, {
      config: {
        channels: {
          default: 'enabled',
          enabled: true,
        },
        collabora: {
          enabled: true,
        },
        groups: {
          default: 'enabled',
          enabled: true,
        },
        metadata: {
          namespaces: {
            usermetaTags: {
              allowFreeValues: true,
              defaultValues: [],
            },
          },
        },
        one2one: {
          default: 'enabled',
          enabled: true,
        },
        publicLinks: {
          enableFiles: true,
          enableFolders: true,
          enforceExpirationDefault: 0,
          enforceExpirationMax: 0,
          enforcePassword: false,
        },
        storage: {
          perFileQuotaBytes: '104857600',
          recycle: {
            allowSkip: false,
            autoPurgeDays: 30,
            disable: false,
          },
        },
        users: {
          externals: true,
          guests: true,
        },
      },
      status: 'enabled',
      ttl: 'unlimited',
    });
  }

  public async claimDomain(domain: string, federation: {webappUrl: string; backendUrl: string}): Promise<void> {
    await this.axiosInstance.put(`i/domain-registration/${domain}`, {
      backend: {
        config_url: new URL('deeplink.json', federation.backendUrl),
        webapp_url: federation.webappUrl,
      },
      domain_redirect: 'backend',
      team_invite: 'not-allowed',
    });
  }

  public async deleteDomainClaim(domain: string): Promise<void> {
    await this.axiosInstance.delete(`i/domain-registration/${domain}`);
  }

  public async enableSSOFeature(teamId: string): Promise<void> {
    await this.axiosInstance.patch(`i/teams/${teamId}/features/sso`, {
      status: 'enabled',
    });
  }
}
