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

import {container} from 'tsyringe';

import type {ConversationRolesList} from '../../apiClient/conversation/conversationRole';
import type {FeatureList} from '../../apiClient/team/feature/featureList.types';
import {FEATURE_STATUS, FEATURE_KEY} from '../../apiClient/team/feature/featureList.types';
import type {TeamInvitation} from '../../apiClient/team/invitation/teamInvitation';
import {TeamMigrationPayload} from '../../apiClient/team/invitation/teamMigrationPayload';
import type {LegalHoldMemberData} from '../../apiClient/team/legalhold/legalHoldMemberStatus';
import type {MemberData} from '../../apiClient/team/member/memberData';
import type {Members} from '../../apiClient/team/member/members';
import type {Services} from '../../apiClient/team/service/services';
import type {TeamCollaborator} from '../../apiClient/team/team/collaborator/teamCollaborator';
import type {TeamData} from '../../apiClient/team/team/teamData';
import type {User as APIClientUser} from '../../apiClient/user/user';
import {APIClient} from '../../service/apiClientSingleton';
import {StorageSchemata} from '../storage/storageSchemata';
import {StorageService} from '../storage/storageService';
import type {ROLE} from '../user/userPermission';

const TEAM_MEMBER_ROLES_KEY = 'z.storage.StorageKey.TEAM.MEMBER_ROLES';

export type StoredTeamMemberRoles = {
  roles: Record<string, ROLE>;
  inviters: Record<string, string>;
};

export class TeamService {
  constructor(
    private readonly apiClient = container.resolve(APIClient),
    private readonly storageService = container.resolve(StorageService),
  ) {}

  async loadMemberRolesFromDb(): Promise<StoredTeamMemberRoles | undefined> {
    return this.storageService.load<StoredTeamMemberRoles>(StorageSchemata.OBJECT_STORE.AMPLIFY, TEAM_MEMBER_ROLES_KEY);
  }

  async saveMemberRolesInDb(memberRoles: StoredTeamMemberRoles): Promise<void> {
    await this.storageService.save(StorageSchemata.OBJECT_STORE.AMPLIFY, TEAM_MEMBER_ROLES_KEY, memberRoles);
  }

  getTeamConversationRoles(teamId: string): Promise<ConversationRolesList> {
    return this.apiClient.api.teams.conversation.getRoles(teamId);
  }

  getTeamById(teamId: string): Promise<TeamData> {
    return this.apiClient.api.teams.team.getTeam(teamId);
  }

  getTeamMember(teamId: string, userId: string): Promise<MemberData> {
    return this.apiClient.api.teams.member.getMember(teamId, userId);
  }

  getLegalHoldState(teamId: string, userId: string): Promise<LegalHoldMemberData> {
    return this.apiClient.api.teams.legalhold.getMemberLegalHold(teamId, userId);
  }

  sendLegalHoldApproval(teamId: string, userId: string, password: string): Promise<void> {
    return this.apiClient.api.teams.legalhold.putMemberApproveLegalHold(teamId, userId, password);
  }

  getAllTeamMembers(teamId: string, maxResults?: number): Promise<Members> {
    return this.apiClient.api.teams.member.getAllMembers(teamId, maxResults);
  }

  getTeamMembersByIds(teamId: string, userIds: string[]): Promise<MemberData[]> {
    return this.apiClient.api.teams.member.getMembers(teamId, {ids: userIds});
  }

  getWhitelistedServices(teamId: string): Promise<Services> {
    return this.apiClient.api.teams.service.getTeamServices(teamId);
  }

  getApps(teamId: string, abortController?: AbortController): Promise<APIClientUser[]> {
    return this.apiClient.api.teams.team.getApps(teamId, abortController);
  }

  getCollaborators(teamId: string, abortController?: AbortController): Promise<TeamCollaborator[]> {
    return this.apiClient.api.teams.team.getCollaborators(teamId, abortController);
  }

  async conversationHasGuestLink(conversationId: string): Promise<boolean> {
    const {status} = await this.apiClient.api.conversation.getConversationGuestLinkFeature(conversationId);
    return status === 'enabled';
  }

  async upgradePersonalToTeamUser(payload: TeamMigrationPayload): Promise<TeamInvitation> {
    return this.apiClient.api.teams.invitation.upgradePersonalToTeamUser(payload);
  }

  getAllTeamFeatures(): Promise<FeatureList> {
    return this.apiClient.api.teams.feature.getAllFeatures();
  }

  getDefaultTeamFeatures(): FeatureList {
    // The following code enables all default features to ensure that modern webapps work with legacy backends (backends that don't provide a "feature-configs" endpoint)
    const defaultFeatures: FeatureList = {
      [FEATURE_KEY.APPLOCK]: {
        config: {
          enforceAppLock: false,
          inactivityTimeoutSecs: 60,
        },
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.CLASSIFIED_DOMAINS]: {
        config: {
          domains: [],
        },
        status: FEATURE_STATUS.DISABLED,
      },
      [FEATURE_KEY.CONFERENCE_CALLING]: {
        config: {useSFTForOneToOneCalls: false},
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.DIGITAL_SIGNATURES]: {
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.FILE_SHARING]: {
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.LEGALHOLD]: {
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.SEARCH_VISIBILITY]: {
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.SSO]: {
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.MLS]: undefined,
      [FEATURE_KEY.VALIDATE_SAML_EMAILS]: {
        status: FEATURE_STATUS.ENABLED,
      },
      [FEATURE_KEY.VIDEO_CALLING]: {
        status: FEATURE_STATUS.ENABLED,
      },
    };
    return defaultFeatures;
  }
}
