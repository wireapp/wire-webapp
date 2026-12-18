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

import {FeatureList, FEATURE_STATUS, CONVERSATION_PROTOCOL} from '@wireapp/api-client/lib/team/feature/';

import {randomUUID} from 'crypto';

import {AssetRepository} from 'Repositories/assets/AssetRepository';
import {User} from 'Repositories/entity/User';
import {ROLE} from 'Repositories/user/UserPermission';
import {UserRepository} from 'Repositories/user/UserRepository';
import {UserState} from 'Repositories/user/UserState';

import {TeamEntity} from './TeamEntity';
import {TeamMemberEntity} from './TeamMemberEntity';
import {TeamRepository} from './TeamRepository';
import {TeamService} from './TeamService';
import {TeamState} from './TeamState';

function buildConnectionRepository() {
  const team = new TeamEntity(randomUUID());
  const userState = new UserState();
  const selfUser = new User('self-id', 'self-domain');
  selfUser.teamId = team.id;
  selfUser.isMe = true;
  selfUser.teamRole(ROLE.NONE);
  userState.self(selfUser);

  const teamState = new TeamState(userState);
  teamState.team(team);
  const userRepository = {} as UserRepository;
  const assetRepository = {} as AssetRepository;
  const teamService = new TeamService({} as any);
  const onMemberDeleted = jest.fn();
  return [
    new TeamRepository(userRepository, assetRepository, onMemberDeleted, teamService, userState, teamState),
    {userState, teamState, userRepository, assetRepository, teamService},
  ] as const;
}

describe('TeamRepository', () => {
  const teams_data = {
    teams: [
      {
        binding: true,
        creator: '9ca1bf41-42cd-4ee4-b54e-99e8dcc9d375',
        icon_key: '',
        icon: '',
        id: 'e6d3adc5-9140-477a-abc1-8279d210ceab',
        name: 'Wire GmbH',
      },
    ],
    has_more: false,
  };
  const team_metadata = teams_data.teams[0];

  describe('getTeam()', () => {
    it('returns the team entity', async () => {
      const [teamRepo, {teamService}] = buildConnectionRepository();
      jest.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);

      jest.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));

      const team_et = await teamRepo.getTeam();
      const [team_data] = teams_data.teams;

      expect(team_et.creator).toEqual(team_data.creator);
      expect(team_et.id).toEqual(team_data.id);
    });
  });

  describe('initTeam', () => {
    it('updates team feature config from backend', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      jest.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      jest.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));

      const localFeatures = {
        mls: {
          config: {supportedProtocols: [CONVERSATION_PROTOCOL.PROTEUS]},
          status: FEATURE_STATUS.ENABLED,
        },
      } as FeatureList;

      teamState.teamFeatures(localFeatures);

      const featuresFromBackend = {
        mls: {
          config: {supportedProtocols: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]},
          status: FEATURE_STATUS.ENABLED,
        },
      } as FeatureList;

      jest.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue(featuresFromBackend);

      teamRepo.on('featureConfigUpdated', update => {
        expect(update.prevFeatureList).toEqual(localFeatures);
        expect(update.newFeatureList).toEqual(featuresFromBackend);
        expect(teamState.teamFeatures()).toEqual(featuresFromBackend);
      });

      await teamRepo.initTeam();

      expect(teamState.teamFeatures()).toEqual(featuresFromBackend);
    });
  });

  describe('team members', () => {
    it('fetches only the first page of 100 team members', async () => {
      const [teamRepo, {teamService, userRepository}] = buildConnectionRepository();
      userRepository.saveTeamMemberRoles = jest.fn().mockResolvedValue(undefined);
      const getAllTeamMembers = jest
        .spyOn(teamService, 'getAllTeamMembers')
        .mockResolvedValue({members: [], hasMore: true, pagingState: 'next-page'});

      await teamRepo.fetchInitialTeamMembers(team_metadata.id);

      expect(getAllTeamMembers).toHaveBeenCalledTimes(1);
      expect(getAllTeamMembers).toHaveBeenCalledWith(team_metadata.id, 100);
    });

    it('does not fetch the team members when initializing the team', async () => {
      const [teamRepo, {teamService}] = buildConnectionRepository();
      jest.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      jest.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({} as FeatureList);
      jest.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));
      const getAllTeamMembers = jest.spyOn(teamService, 'getAllTeamMembers');

      await teamRepo.initTeam(team_metadata.id);

      expect(getAllTeamMembers).not.toHaveBeenCalled();
    });

    it('restores the stored roles and inviters without fetching the team members', async () => {
      const [teamRepo, {teamService, teamState, userRepository}] = buildConnectionRepository();
      const getAllTeamMembers = jest.spyOn(teamService, 'getAllTeamMembers');
      userRepository.loadTeamMemberRoles = jest.fn().mockResolvedValue({
        roles: {'partner-id': ROLE.PARTNER},
        inviters: {'partner-id': 'inviter-id'},
      });

      const hasStoredRoles = await teamRepo.restoreStoredTeamMemberRoles();

      expect(hasStoredRoles).toBe(true);
      expect(getAllTeamMembers).not.toHaveBeenCalled();
      expect(teamState.isExternal('partner-id')).toBe(true);
      expect(teamState.memberInviters()).toEqual({'partner-id': 'inviter-id'});
    });

    it('reports that no roles were restored when none are stored', async () => {
      const [teamRepo, {userRepository}] = buildConnectionRepository();
      userRepository.loadTeamMemberRoles = jest.fn().mockResolvedValue(undefined);

      expect(await teamRepo.restoreStoredTeamMemberRoles()).toBe(false);
    });

    it('reports that no roles were restored when the stored roles cannot be read', async () => {
      const [teamRepo, {teamState, userRepository}] = buildConnectionRepository();
      userRepository.loadTeamMemberRoles = jest.fn().mockRejectedValue(new Error('db failure'));

      expect(await teamRepo.restoreStoredTeamMemberRoles()).toBe(false);
      expect(teamState.memberRoles()).toEqual({});
    });

    it('keeps the stored roles when the team is initialized after restoring them', async () => {
      const [teamRepo, {teamService, teamState, userState, userRepository}] = buildConnectionRepository();
      let storedRoles = {roles: {'partner-id': ROLE.PARTNER}, inviters: {'partner-id': 'inviter-id'}};
      userRepository.loadTeamMemberRoles = jest.fn().mockImplementation(async () => storedRoles);
      userRepository.saveTeamMemberRoles = jest.fn().mockImplementation(async roles => {
        storedRoles = roles;
      });
      jest.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      jest.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({} as FeatureList);
      jest.spyOn(teamService, 'getTeamMember').mockResolvedValue({
        user: userState.self().id,
        permissions: {copy: 1587, self: 1587},
      });

      await teamRepo.restoreStoredTeamMemberRoles();
      await teamRepo.initTeam(team_metadata.id);

      expect(storedRoles.roles).toEqual({'partner-id': ROLE.PARTNER, [userState.self().id]: ROLE.MEMBER});
      expect(storedRoles.inviters).toEqual({'partner-id': 'inviter-id'});
      expect(teamState.isExternal('partner-id')).toBe(true);
    });

    it('looks up by ID only the members without a role', async () => {
      const [teamRepo, {teamService, teamState, userRepository}] = buildConnectionRepository();
      userRepository.saveTeamMemberRoles = jest.fn().mockResolvedValue(undefined);
      teamState.memberRoles({'member-id': ROLE.MEMBER});
      const getTeamMembersByIds = jest
        .spyOn(teamService, 'getTeamMembersByIds')
        .mockResolvedValue([{user: 'partner-id', permissions: {copy: 1025, self: 1025}, created_by: 'inviter-id'}]);

      await teamRepo.fetchMissingTeamMemberRoles(team_metadata.id, ['member-id', 'partner-id']);

      expect(getTeamMembersByIds).toHaveBeenCalledWith(team_metadata.id, ['partner-id']);
      expect(teamState.memberRoles()).toEqual({'member-id': ROLE.MEMBER, 'partner-id': ROLE.PARTNER});
      expect(teamState.memberInviters()).toEqual({'partner-id': 'inviter-id'});
    });

    it('does not look up members when all of them have a role', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      teamState.memberRoles({'member-id': ROLE.MEMBER});
      const getTeamMembersByIds = jest.spyOn(teamService, 'getTeamMembersByIds');

      await teamRepo.fetchMissingTeamMemberRoles(team_metadata.id, ['member-id']);

      expect(getTeamMembersByIds).not.toHaveBeenCalled();
    });
  });

  describe('sendAccountInfo', () => {
    it('does not crash when there is no team logo', async () => {
      const [teamRepo] = buildConnectionRepository();

      expect(teamRepo['teamState'].isTeam()).toBe(true);

      const accountInfo = await teamRepo.sendAccountInfo(true);

      expect(accountInfo.picture).toBeUndefined();
    });
  });

  describe('getTeamSupportedProtocols', () => {
    it('returns team supported protocols from mls feature config', async () => {
      const [teamRepo, {teamState}] = buildConnectionRepository();

      const mockedTeamProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      const mockedFeatureList = {
        mls: {config: {supportedProtocols: mockedTeamProtocols}, status: FEATURE_STATUS.ENABLED},
      } as FeatureList;

      teamState.teamFeatures(mockedFeatureList);

      const protocols = teamRepo.getTeamSupportedProtocols();

      expect(protocols).toEqual(mockedTeamProtocols);
    });

    it('returns proteus if mls feature is disabled', async () => {
      const [teamRepo, {teamState}] = buildConnectionRepository();

      const mockedTeamProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      const mockedFeatureList = {
        mls: {config: {supportedProtocols: mockedTeamProtocols}, status: FEATURE_STATUS.DISABLED},
      } as FeatureList;

      teamState.teamFeatures(mockedFeatureList);

      const protocols = teamRepo.getTeamSupportedProtocols();

      expect(protocols).toEqual([CONVERSATION_PROTOCOL.PROTEUS]);
    });

    it('returns proteus if mls feature does not exist in team features', async () => {
      const [teamRepo, {teamState}] = buildConnectionRepository();

      const mockedFeatureList = {
        mls: undefined,
      } as FeatureList;

      teamState.teamFeatures(mockedFeatureList);

      const protocols = teamRepo.getTeamSupportedProtocols();

      expect(protocols).toEqual([CONVERSATION_PROTOCOL.PROTEUS]);
    });

    it('returns proteus if supported protocols field does not exist on mls feature', async () => {
      const [teamRepo, {teamState}] = buildConnectionRepository();

      const mockedFeatureList = {
        mls: {config: {supportedProtocols: undefined}, status: FEATURE_STATUS.ENABLED},
      } as unknown as FeatureList;

      teamState.teamFeatures(mockedFeatureList);

      const protocols = teamRepo.getTeamSupportedProtocols();

      expect(protocols).toEqual([CONVERSATION_PROTOCOL.PROTEUS]);
    });

    it('returns proteus if supported protocols on mls feature config is an empty list', async () => {
      const [teamRepo, {teamState}] = buildConnectionRepository();

      const mockedFeatureList = {
        mls: {config: {supportedProtocols: []}, status: FEATURE_STATUS.ENABLED},
      } as unknown as FeatureList;

      teamState.teamFeatures(mockedFeatureList);

      const protocols = teamRepo.getTeamSupportedProtocols();

      expect(protocols).toEqual([CONVERSATION_PROTOCOL.PROTEUS]);
    });
  });
});
