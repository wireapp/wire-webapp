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

import {isNan, isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import ko from 'knockout';
import {container, singleton} from 'tsyringe';

import {TeamEntity} from './teamEntity';

import {Backend} from '../../apiClient/env/backend';
import {FEATURE_STATUS, FeatureList, SELF_DELETING_TIMEOUT} from '../../apiClient/team/feature/featureList.types';
import {Role} from '../../apiClient/team/member/role';
import {UserType} from '../../apiClient/user/user';
import {Config} from '../../config';
import {sortUsersByPriority} from '../../util/stringUtil';
import {Conversation} from '../entity/conversation';
import {User} from '../entity/user/user';
import {ROLE, roleMap} from '../user/userPermission';
import {UserState} from '../user/userState';

const millisecondsPerSecond = 1000;

@singleton()
export class TeamState {
  public readonly isTeamDeleted: ko.Observable<boolean>;
  public readonly memberInviters: ko.Observable<Record<string, string>>;
  public readonly memberRoles: ko.Observable<Record<string, ROLE>>;
  public readonly supportsLegalHold: ko.Observable<boolean>;
  public readonly hasWhitelistedServices: ko.Observable<boolean>;
  public readonly teamName: ko.PureComputed<string>;
  public readonly teamFeatures: ko.Observable<FeatureList | undefined>;
  public readonly isTeamFeatureConfigFallback: ko.Observable<boolean>;
  public readonly classifiedDomains: ko.PureComputed<string[] | undefined>;
  public readonly isConferenceCallingEnabled: ko.PureComputed<boolean>;
  public readonly isFileSharingSendingEnabled: ko.PureComputed<boolean>;
  public readonly isFileSharingReceivingEnabled: ko.PureComputed<boolean>;
  public readonly isVideoCallingEnabled: ko.PureComputed<boolean>;
  public readonly isMLSEnabled: ko.PureComputed<boolean>;
  public readonly isProtocolToggleEnabledForUser: ko.PureComputed<boolean>;
  public readonly isGuestLinkEnabled: ko.PureComputed<boolean>;
  public readonly isProfileLinkEnabled: ko.PureComputed<boolean>;
  public readonly isSelfDeletingMessagesEnabled: ko.PureComputed<boolean>;
  public readonly isSelfDeletingMessagesEnforced: ko.PureComputed<boolean>;
  public readonly getEnforcedSelfDeletingMessagesTimeout: ko.PureComputed<SELF_DELETING_TIMEOUT>;
  /** all the members of the team (excludes apps, which are never legitimately selectable team members) */
  readonly teamMembers: ko.PureComputed<User[]>;
  /** all the members of the team + the users the selfUser is connected with */
  readonly teamUsers: ko.PureComputed<User[]>;
  /** team-owned apps merged with app-type collaborators, see TeamRepository.loadTeamAppsAndCollaborators */
  readonly teamApps: ko.Observable<User[]>;
  /** human (non-app) team collaborators, resolved from GET /teams/:tid/collaborators - see TeamRepository.loadTeamAppsAndCollaborators */
  readonly teamCollaborators: ko.Observable<User[]>;
  readonly isTeam: ko.PureComputed<boolean>;
  readonly team = ko.observable(new TeamEntity());
  readonly teamDomain: ko.PureComputed<string>;
  readonly teamSize: ko.PureComputed<number>;
  readonly selfRole: ko.PureComputed<Role | undefined>;
  readonly isCellsEnabled: ko.PureComputed<boolean>;
  readonly isMeetingsEnabled: ko.PureComputed<boolean>;
  readonly isMeetingsPremiumEnabled: ko.PureComputed<boolean>;
  /** whether call guests (users invited into a 1:1 call only) can be managed */
  readonly isCallInvitationsEnabled: ko.PureComputed<boolean>;
  /** maximum number of call guests that can be invited into a single 1:1 call */
  readonly maxCallGuests: ko.PureComputed<number>;
  readonly isAuditLogEnabled: ko.PureComputed<boolean>;
  readonly isAppsEnabled: ko.PureComputed<boolean>;

  constructor(private readonly userState = container.resolve(UserState)) {
    this.isTeam = ko.pureComputed(() => {
      return isNonEmptyString(this.team()?.id);
    });
    this.isTeamDeleted = ko.observable(false);

    /** Note: this does not include the self user, nor apps (type === UserType.APP) */
    this.teamMembers = ko.pureComputed(() => {
      return this.userState.users().filter(user => {
        return !user.isMe && this.isInTeam(user) && user.type !== UserType.APP;
      });
    });
    this.memberRoles = ko.observable({});
    this.memberInviters = ko.observable({});
    this.teamFeatures = ko.observable();
    this.isTeamFeatureConfigFallback = ko.observable(false);
    this.teamApps = ko.observable([]);
    this.teamCollaborators = ko.observable([]);

    this.teamDomain = ko.pureComputed(() => {
      return userState.self().domain;
    });
    this.teamName = ko.pureComputed(() => {
      return this.isTeam() ? this.team().name() : this.userState.self().name();
    });
    this.teamSize = ko.pureComputed(() => {
      return this.teamMembers().length + 1;
    });
    this.teamUsers = ko.pureComputed(() => {
      return this.teamMembers()
        .concat(this.userState.connectedUsers())
        .filter((item, index, array) => {
          return array.indexOf(item) === index;
        })
        .toSorted(sortUsersByPriority);
    });

    this.supportsLegalHold = ko.observable(false);
    this.hasWhitelistedServices = ko.observable(false);

    this.isFileSharingSendingEnabled = ko.pureComputed(() => {
      const status = this.teamFeatures()?.fileSharing?.status;
      return isNonEmptyString(status) ? status === FEATURE_STATUS.ENABLED : true;
    });
    this.isFileSharingReceivingEnabled = ko.pureComputed(() => {
      const status = this.teamFeatures()?.fileSharing?.status;
      return isNonEmptyString(status) ? status === FEATURE_STATUS.ENABLED : true;
    });

    this.classifiedDomains = ko.pureComputed(() => {
      return this.teamFeatures()?.classifiedDomains?.status === FEATURE_STATUS.ENABLED
        ? this.teamFeatures()?.classifiedDomains?.config.domains
        : undefined;
    });

    this.isSelfDeletingMessagesEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.selfDeletingMessages?.status === FEATURE_STATUS.ENABLED;
    });
    this.getEnforcedSelfDeletingMessagesTimeout = ko.pureComputed(() => {
      const timeoutSeconds = this.teamFeatures()?.selfDeletingMessages?.config?.enforcedTimeoutSeconds;
      const effectiveTimeoutSeconds =
        !isNullOrUndefined(timeoutSeconds) && timeoutSeconds !== 0 && !isNan(timeoutSeconds)
          ? timeoutSeconds
          : SELF_DELETING_TIMEOUT.OFF;
      return effectiveTimeoutSeconds * millisecondsPerSecond;
    });
    this.isSelfDeletingMessagesEnforced = ko.pureComputed(() => {
      return this.getEnforcedSelfDeletingMessagesTimeout() > SELF_DELETING_TIMEOUT.OFF;
    });

    this.isVideoCallingEnabled = ko.pureComputed(
      // TODO connect to video calling feature config
      () => {
        return true || this.teamFeatures()?.videoCalling?.status === FEATURE_STATUS.ENABLED;
      },
    );

    this.isMLSEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.mls?.status === FEATURE_STATUS.ENABLED;
    });

    this.isProtocolToggleEnabledForUser = ko.pureComputed(() => {
      return this.teamFeatures()?.mls?.config.protocolToggleUsers.includes(this.userState.self().id) ?? false;
    });

    // this feature is used to check if the customer is part of premium plan
    this.isConferenceCallingEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.conferenceCalling?.status === FEATURE_STATUS.ENABLED;
    });

    this.isGuestLinkEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.conversationGuestLinks?.status === FEATURE_STATUS.ENABLED;
    });

    this.isProfileLinkEnabled = ko.pureComputed(() => {
      const status = this.teamFeatures()?.simplifiedUserConnectionRequestQRCode?.status;
      return isNonEmptyString(status) ? status === FEATURE_STATUS.ENABLED : true;
    });

    this.selfRole = ko.pureComputed(() => {
      const roles = this.memberRoles();
      const userId = this.userState.self()?.id;
      return isNonEmptyString(userId) ? roleMap[roles[userId]] : undefined;
    });

    this.isCellsEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.cells?.status === FEATURE_STATUS.ENABLED;
    });

    this.isMeetingsEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.meetings?.status === FEATURE_STATUS.ENABLED;
    });

    this.isMeetingsPremiumEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.meetingsPremium?.status === FEATURE_STATUS.ENABLED;
    });

    this.isCallInvitationsEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.callInvitations?.status === FEATURE_STATUS.ENABLED;
    });

    this.maxCallGuests = ko.pureComputed(() => {
      const maxGuests = this.teamFeatures()?.callInvitations?.config.maxGuests;
      return typeof maxGuests === 'number' && Number.isInteger(maxGuests) && maxGuests > 0 ? maxGuests : 0;
    });

    this.isAppsEnabled = ko.pureComputed(() => {
      return this.teamFeatures()?.apps?.status === FEATURE_STATUS.ENABLED;
    });

    this.isAuditLogEnabled = ko.pureComputed(() => {
      const {BACKEND_REST} = Config.getConfig();

      return (
        this.teamFeatures()?.assetAuditLog?.status === FEATURE_STATUS.ENABLED &&
        // Check if audit logging is enabled for the current backend.
        // Audit logging is explicitly disabled for the production cloud backend.
        BACKEND_REST !== Backend.PRODUCTION.rest
      );
    });
  }

  isInTeam(entity: User | Conversation): boolean {
    const team = this.team();
    return isNonEmptyString(team.id) && entity.domain === this.teamDomain() && entity.teamId === team.id;
  }

  isExternal(userId: string): boolean {
    return this.memberRoles()[userId] === ROLE.PARTNER;
  }
}
