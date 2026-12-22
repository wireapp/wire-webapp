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

import 'core-js/full/reflect';

import '../../util/test/mock/wireEnvMock';

import {FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';
import {UserType} from '../../apiClient/user/user';

import {randomUUID} from 'crypto';

import {User} from '../entity/user/user';
import {UserState} from '../user/userState';
import {translateForTest} from '../../util/test/translateForTest';

import {TeamEntity} from './teamEntity';
import {TeamState} from './teamState';
import {describe, expect, it} from 'vitest';

function createTeamMember(id: string, domain: string, teamId: string, type: UserType = UserType.REGULAR): User {
  const user = new User(id, domain, translateForTest);
  user.teamId = teamId;
  user.type = type;
  return user;
}

describe('TeamState', () => {
  describe('teamMembers', () => {
    it('excludes the self user, users outside the team, and app-type users', () => {
      const domain = 'example.com';
      const team = new TeamEntity(randomUUID());
      const userState = new UserState();

      const selfUser = createTeamMember('self-id', domain, team.id as string);
      selfUser.isMe = true;
      userState.self(selfUser);

      const teamState = new TeamState(userState);
      teamState.team(team);

      const regularMember = createTeamMember('member-id', domain, team.id as string);
      // Apps resolved into the shared userState.users() cache (e.g. by TeamRepository.loadTeamAppsAndCollaborators)
      // must never leak into teamMembers/teamUsers - they were never legitimately selectable team members.
      const appMember = createTeamMember('app-id', domain, team.id as string, UserType.APP);
      const outsideTeamMember = createTeamMember('outside-id', domain, randomUUID());

      userState.users([selfUser, regularMember, appMember, outsideTeamMember]);

      const teamMembers = teamState.teamMembers();

      expect(
        teamMembers.map(user => {
          return user.id;
        }),
      ).toEqual([regularMember.id]);
    });
  });

  describe('teamApps and teamCollaborators', () => {
    it('default to empty arrays and can be written to directly (populated by TeamRepository.loadTeamAppsAndCollaborators)', () => {
      const userState = new UserState();
      userState.self(createTeamMember('self-id', 'example.com', randomUUID()));
      const teamState = new TeamState(userState);

      expect(teamState.teamApps()).toEqual([]);
      expect(teamState.teamCollaborators()).toEqual([]);

      const app = createTeamMember('app-id', 'example.com', randomUUID(), UserType.APP);
      const collaborator = createTeamMember('collaborator-id', 'example.com', randomUUID());

      teamState.teamApps([app]);
      teamState.teamCollaborators([collaborator]);

      expect(teamState.teamApps()).toEqual([app]);
      expect(teamState.teamCollaborators()).toEqual([collaborator]);
    });
  });
  describe('call invitations', () => {
    function createTeamState(): TeamState {
      const userState = new UserState();
      userState.self(createTeamMember('self-id', 'example.com', randomUUID()));
      return new TeamState(userState);
    }

    it('is disabled with no guests allowed when the feature is missing', () => {
      const teamState = createTeamState();

      expect(teamState.isCallInvitationsEnabled()).toBe(false);
      expect(teamState.maxCallGuests()).toBe(0);
    });

    it('exposes the enabled status and the configured guest cap', () => {
      const teamState = createTeamState();
      teamState.teamFeatures({callInvitations: {status: FEATURE_STATUS.ENABLED, config: {maxGuests: 3}}});

      expect(teamState.isCallInvitationsEnabled()).toBe(true);
      expect(teamState.maxCallGuests()).toBe(3);
    });

    it('is disabled when the backend reports the feature as disabled', () => {
      const teamState = createTeamState();
      teamState.teamFeatures({callInvitations: {status: FEATURE_STATUS.DISABLED, config: {maxGuests: 3}}});

      expect(teamState.isCallInvitationsEnabled()).toBe(false);
    });

    it('treats an invalid guest cap as zero', () => {
      const teamState = createTeamState();
      teamState.teamFeatures({callInvitations: {status: FEATURE_STATUS.ENABLED, config: {maxGuests: -1}}});

      expect(teamState.maxCallGuests()).toBe(0);
    });
  });
});
