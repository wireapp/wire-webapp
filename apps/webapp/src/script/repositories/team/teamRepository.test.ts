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

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, describe, expect, it, type Mock, vi} from 'vitest';

import {CollaboratorPermission, TeamCollaborator} from '../../apiClient/team/team/collaborator/teamCollaborator';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {FeatureList, FEATURE_STATUS, CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {TEAM_EVENT} from '../../apiClient/event/teamEvent';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {UserType} from '../../apiClient/user/user';
import {amplify} from 'amplify';

import {randomUUID} from 'crypto';
import {Maybe, task} from 'true-myth';

import {AssetRepository} from '../assets/assetRepository';
import {User} from '../entity/user/user';
import {ROLE} from '../user/userPermission';
import {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';

import {TeamEntity} from './teamEntity';
import {TeamMemberEntity} from './teamMemberEntity';
import {TeamRepository} from './teamRepository';
import {TeamService} from './teamService';
import {TeamState} from './teamState';
import {translateForTest} from '../../util/test/translateForTest';
import {WebAppEvents} from '../../webAppEvents';
import {EventSource} from '../event/eventSource';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';

type TeamRepositoryTestDependencies = {
  readonly userState: UserState;
  readonly teamState: TeamState;
  readonly userRepository: UserRepository;
  readonly assetRepository: AssetRepository;
  readonly teamService: TeamService;
  readonly translate: Mock<(...invocationArguments: [translationKey: string]) => string>;
  readonly onMemberDeleted: Mock<(...invocationArguments: []) => Promise<void>>;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};
type TeamRepositoryTestFixture = readonly [TeamRepository, TeamRepositoryTestDependencies];
const teamRepositoriesForSubscriptionCleanup = new Set<TeamRepository>();

function buildConnectionRepository(
  fireAndForgetInvoker: FireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest(),
): TeamRepositoryTestFixture {
  const team = new TeamEntity(randomUUID());
  const userState = new UserState();
  const selfUser = new User('self-id', 'self-domain', translateForTest);
  selfUser.teamId = team.id;
  selfUser.isMe = true;
  selfUser.teamRole(ROLE.NONE);
  userState.self(selfUser);

  const teamState = new TeamState(userState);
  teamState.team(team);
  const userRepository = {} as UserRepository;
  const assetRepository = {} as AssetRepository;
  const teamService = new TeamService({} as any);
  const onMemberDeleted = vi.fn<(...invocationArguments: []) => Promise<void>>().mockResolvedValue(undefined);
  const translate = vi.fn((translationKey: string) => {
    return `translated:${translationKey}`;
  });
  const teamRepository = new TeamRepository(
    userRepository,
    assetRepository,
    onMemberDeleted,
    teamService,
    translate,
    fireAndForgetInvoker,
    userState,
    teamState,
  );
  teamRepositoriesForSubscriptionCleanup.add(teamRepository);

  return [
    teamRepository,
    {
      userState,
      teamState,
      userRepository,
      assetRepository,
      teamService,
      translate,
      onMemberDeleted,
      fireAndForgetInvoker,
    },
  ] as const;
}

describe('TeamRepository', () => {
  afterEach(function unsubscribeTeamRepositoryEventsForTest(): void {
    teamRepositoriesForSubscriptionCleanup.forEach(teamRepository => {
      amplify.unsubscribe(WebAppEvents.TEAM.EVENT_FROM_BACKEND, teamRepository['onBackendTeamEvent']);
      amplify.unsubscribe(
        WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE,
        teamRepository['onNotificationHandlingState'],
      );
      amplify.unsubscribe(WebAppEvents.TEAM.UPDATE_INFO, teamRepository['onTeamUpdateInfo']);
    });
    teamRepositoriesForSubscriptionCleanup.clear();
  });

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

  const services_data: {has_more: boolean; services: any[]} = {has_more: false, services: []};

  it('reports rejected Amplify subscription work through the injected invoker', async () => {
    const reportedErrors: unknown[] = [];
    const fireAndForgetInvoker = createFireAndForgetInvoker({
      reportError(error: unknown) {
        reportedErrors.push(error);
      },
    });
    const [teamRepository, {teamState, onMemberDeleted}] = buildConnectionRepository(fireAndForgetInvoker);
    const teamEventError = new Error('Team deletion failed');
    const notificationStateError = new Error('Team feature update failed');
    const accountInfoError = new Error('Account info update failed');
    onMemberDeleted.mockRejectedValueOnce(teamEventError);
    const teamRepositoryWithUpdateFeatureConfig = teamRepository as unknown as {
      updateFeatureConfig: () => Promise<unknown>;
    };
    vi.spyOn(teamRepositoryWithUpdateFeatureConfig, 'updateFeatureConfig').mockRejectedValue(notificationStateError);
    vi.spyOn(teamRepository, 'sendAccountInfo').mockRejectedValue(accountInfoError);

    amplify.publish(
      WebAppEvents.TEAM.EVENT_FROM_BACKEND,
      {type: TEAM_EVENT.DELETE, team: teamState.team().id},
      EventSource.WEBSOCKET,
    );
    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
    amplify.publish(WebAppEvents.TEAM.UPDATE_INFO);

    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(reportedErrors).toHaveLength(3);
    expect(reportedErrors).toEqual(expect.arrayContaining([teamEventError, notificationStateError, accountInfoError]));
  });

  describe('getTeam()', () => {
    it('returns the team entity', async () => {
      const [teamRepo, {teamService}] = buildConnectionRepository();
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));

      const team_et = await teamRepo.getTeam();
      const [team_data] = teams_data.teams;

      expect(team_et.creator).toEqual(team_data.creator);
      expect(team_et.id).toEqual(team_data.id);
    });
  });

  describe('initTeam', () => {
    it('updates team feature config from backend', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));

      const localFeatures = {
        appLock: {status: FEATURE_STATUS.ENABLED, config: {enforceAppLock: true, inactivityTimeoutSecs: 60}},
        mls: {
          config: {supportedProtocols: [CONVERSATION_PROTOCOL.PROTEUS]},
          status: FEATURE_STATUS.ENABLED,
        },
      } as FeatureList;

      teamState.teamFeatures(localFeatures);

      const featuresFromBackend = {
        appLock: {status: FEATURE_STATUS.ENABLED, config: {enforceAppLock: true, inactivityTimeoutSecs: 60}},
        mls: {
          config: {supportedProtocols: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]},
          status: FEATURE_STATUS.ENABLED,
        },
      } as FeatureList;

      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue(featuresFromBackend);

      teamRepo.on('featureConfigUpdated', update => {
        expect(update.prevFeatureList).toEqual(localFeatures);
        expect(update.newFeatureList).toEqual(featuresFromBackend);
        expect(teamState.teamFeatures()).toEqual(featuresFromBackend);
      });

      await teamRepo.initTeam();

      expect(teamState.teamFeatures()).toEqual(featuresFromBackend);
    });

    it('fetches only the first page of 100 team members', async () => {
      const [teamRepo, {teamService, userRepository}] = buildConnectionRepository();
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({} as FeatureList);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));
      userRepository.saveTeamMemberRoles = vi.fn().mockResolvedValue(undefined);
      const getAllTeamMembers = vi
        .spyOn(teamService, 'getAllTeamMembers')
        .mockResolvedValue({members: [], hasMore: true, pagingState: 'next-page'});

      await teamRepo.fetchInitialTeamMembers(team_metadata.id);

      expect(getAllTeamMembers).toHaveBeenCalledTimes(1);
      expect(getAllTeamMembers).toHaveBeenCalledWith(team_metadata.id, 100);
    });

    it('does not fetch the team members', async () => {
      const [teamRepo, {teamService}] = buildConnectionRepository();
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({} as FeatureList);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));
      const getAllTeamMembers = vi.spyOn(teamService, 'getAllTeamMembers');

      await teamRepo.initTeam(team_metadata.id);

      expect(getAllTeamMembers).not.toHaveBeenCalled();
    });

    it('restores the stored roles and inviters without fetching the team members', async () => {
      const [teamRepo, {teamService, teamState, userRepository}] = buildConnectionRepository();
      const getAllTeamMembers = vi.spyOn(teamService, 'getAllTeamMembers');
      userRepository.loadTeamMemberRoles = vi.fn().mockReturnValue(
        task.resolve(
          Maybe.just({
            roles: {'partner-id': ROLE.PARTNER},
            inviters: {'partner-id': 'inviter-id'},
          }),
        ),
      );

      const hasStoredRoles = await teamRepo.restoreStoredTeamMemberRoles();

      expect(hasStoredRoles).toBe(true);
      expect(getAllTeamMembers).not.toHaveBeenCalled();
      expect(teamState.isExternal('partner-id')).toBe(true);
      expect(teamState.memberInviters()).toEqual({'partner-id': 'inviter-id'});
    });

    it('reports that no roles were restored when none are stored', async () => {
      const [teamRepo, {userRepository}] = buildConnectionRepository();
      userRepository.loadTeamMemberRoles = vi.fn().mockReturnValue(task.resolve(Maybe.nothing()));

      expect(await teamRepo.restoreStoredTeamMemberRoles()).toBe(false);
    });

    it('reports that no roles were restored when the stored roles cannot be read', async () => {
      const [teamRepo, {teamState, userRepository}] = buildConnectionRepository();
      userRepository.loadTeamMemberRoles = vi.fn().mockReturnValue(task.reject(new Error('db failure')));

      expect(await teamRepo.restoreStoredTeamMemberRoles()).toBe(false);
      expect(teamState.memberRoles()).toEqual({});
    });

    it('keeps the stored roles when the team is initialized after restoring them', async () => {
      const [teamRepo, {teamService, teamState, userState, userRepository}] = buildConnectionRepository();
      let storedRoles = {roles: {'partner-id': ROLE.PARTNER}, inviters: {'partner-id': 'inviter-id'}};
      userRepository.loadTeamMemberRoles = vi.fn().mockImplementation(() => {
        return task.resolve(Maybe.just(storedRoles));
      });
      userRepository.saveTeamMemberRoles = vi.fn().mockImplementation(async roles => {
        storedRoles = roles;
      });
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({} as FeatureList);
      vi.spyOn(teamService, 'getTeamMember').mockResolvedValue({
        user: userState.self().id,
        permissions: {copy: 1587, self: 1587},
      });

      await teamRepo.restoreStoredTeamMemberRoles();
      await teamRepo.initTeam(team_metadata.id);

      expect(storedRoles.roles).toEqual({'partner-id': ROLE.PARTNER, [userState.self().id]: ROLE.MEMBER});
      expect(storedRoles.inviters).toEqual({'partner-id': 'inviter-id'});
      expect(teamState.isExternal('partner-id')).toBe(true);
    });

    it('stores the self role even when the self member is not part of the first page', async () => {
      const [teamRepo, {teamService, teamState, userState, userRepository}] = buildConnectionRepository();
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({} as FeatureList);
      vi.spyOn(teamService, 'getTeamMember').mockResolvedValue({
        user: userState.self().id,
        permissions: {copy: 1587, self: 1587},
      });
      const saveTeamMemberRoles = vi.fn().mockResolvedValue(undefined);
      userRepository.saveTeamMemberRoles = saveTeamMemberRoles;

      await teamRepo.initTeam(team_metadata.id);

      expect(teamState.memberRoles()[userState.self().id]).toBe(ROLE.MEMBER);
      expect(saveTeamMemberRoles).toHaveBeenCalledWith(
        expect.objectContaining({roles: expect.objectContaining({[userState.self().id]: ROLE.MEMBER})}),
      );
    });

    it('marks initial compatibility defaults when fetching features fails', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));
      vi.spyOn(teamService, 'getAllTeamFeatures').mockRejectedValue(new Error('Backend unavailable'));

      await teamRepo.initTeam();

      expect(teamState.isTeamFeatureConfigFallback()).toBe(true);
      expect(teamState.teamFeatures()?.appLock?.status).toBe(FEATURE_STATUS.ENABLED);
    });

    it('recovers from startup defaults when a valid response omits optional default features', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const backendFeatures = {
        appLock: {status: FEATURE_STATUS.ENABLED, config: {enforceAppLock: false, inactivityTimeoutSecs: 60}},
        fileSharing: {status: FEATURE_STATUS.DISABLED},
      };
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));
      vi.spyOn(teamService, 'getAllTeamFeatures')
        .mockRejectedValueOnce(new Error('Backend unavailable'))
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce(backendFeatures);
      const onUpdate = vi.fn();
      teamRepo.on('featureConfigUpdated', onUpdate);

      await teamRepo.initTeam();
      const defaults = teamState.teamFeatures();
      expect(defaults?.videoCalling).toBeDefined();
      expect(teamState.isTeamFeatureConfigFallback()).toBe(true);

      await teamRepo['updateFeatureConfig']();
      expect(teamState.teamFeatures()).toBe(defaults);
      expect(teamState.isTeamFeatureConfigFallback()).toBe(true);
      expect(onUpdate).not.toHaveBeenCalled();

      await teamRepo['updateFeatureConfig']();
      expect(teamState.teamFeatures()).toBe(backendFeatures);
      expect(teamState.isTeamFeatureConfigFallback()).toBe(false);
      expect(onUpdate).toHaveBeenCalledTimes(1);
      expect(onUpdate).toHaveBeenCalledWith({prevFeatureList: defaults, newFeatureList: backendFeatures});
    });

    it('keeps previously loaded features when initial fetching fails', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const previousFeatures = {
        appLock: {status: FEATURE_STATUS.ENABLED, config: {enforceAppLock: true, inactivityTimeoutSecs: 60}},
        fileSharing: {status: FEATURE_STATUS.DISABLED},
      };
      teamState.teamFeatures(previousFeatures);
      vi.spyOn(teamService, 'getTeamById').mockResolvedValue(team_metadata);
      vi.spyOn(teamService, 'getWhitelistedServices').mockResolvedValue(services_data);
      vi.spyOn(teamRepo, 'getSelfMember').mockResolvedValue(new TeamMemberEntity(randomUUID()));
      vi.spyOn(teamService, 'getAllTeamFeatures').mockRejectedValue(new Error('Backend unavailable'));

      await teamRepo.initTeam();

      expect(teamState.teamFeatures()).toBe(previousFeatures);
      expect(teamState.isTeamFeatureConfigFallback()).toBe(false);
    });
  });

  describe('fetchMissingTeamMemberRoles', () => {
    it('looks up by ID only the members without a role', async () => {
      const [teamRepo, {teamService, teamState, userRepository}] = buildConnectionRepository();
      userRepository.saveTeamMemberRoles = vi.fn().mockResolvedValue(undefined);
      teamState.memberRoles({'member-id': ROLE.MEMBER});
      const getTeamMembersByIds = vi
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
      const getTeamMembersByIds = vi.spyOn(teamService, 'getTeamMembersByIds');

      await teamRepo.fetchMissingTeamMemberRoles(team_metadata.id, ['member-id']);

      expect(getTeamMembersByIds).not.toHaveBeenCalled();
    });
  });

  describe('feature refresh', () => {
    const appLock = {
      status: FEATURE_STATUS.ENABLED,
      config: {enforceAppLock: true, inactivityTimeoutSecs: 60},
    };

    it('keeps the last feature configuration when the response is undefined', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const previousFeatures = {appLock, fileSharing: {status: FEATURE_STATUS.ENABLED}};
      teamState.teamFeatures(previousFeatures);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue(undefined as unknown as FeatureList);
      const onUpdate = vi.fn();
      teamRepo.on('featureConfigUpdated', onUpdate);

      await teamRepo['updateFeatureConfig']();

      expect(teamState.teamFeatures()).toBe(previousFeatures);
      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('rejects an empty feature response without dropping other features', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const previousFeatures = {appLock, fileSharing: {status: FEATURE_STATUS.ENABLED}};
      teamState.teamFeatures(previousFeatures);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({});
      const onUpdate = vi.fn();
      teamRepo.on('featureConfigUpdated', onUpdate);

      await teamRepo['updateFeatureConfig']();

      expect(teamState.teamFeatures()).toBe(previousFeatures);
      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('rejects an app lock feature without enforcement and timeout settings', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const previousFeatures = {appLock};
      teamState.teamFeatures(previousFeatures);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({
        appLock: {status: FEATURE_STATUS.ENABLED},
      } as FeatureList);

      await teamRepo['updateFeatureConfig']();

      expect(teamState.teamFeatures()).toBe(previousFeatures);
      expect(teamState.teamFeatures()?.appLock?.config?.enforceAppLock).toBe(true);
    });

    it('rejects a response that omits another previously known feature', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const previousFeatures = {appLock, fileSharing: {status: FEATURE_STATUS.ENABLED}};
      teamState.teamFeatures(previousFeatures);
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({appLock});

      await teamRepo['updateFeatureConfig']();

      expect(teamState.teamFeatures()).toBe(previousFeatures);
    });

    it('does not rewrite MLS protocols or emit an update when fetching fails', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      const protocols = [CONVERSATION_PROTOCOL.PROTEUS];
      const previousFeatures = {
        appLock,
        mls: {status: FEATURE_STATUS.ENABLED, config: {supportedProtocols: protocols}},
      } as FeatureList;
      teamState.teamFeatures(previousFeatures);
      teamRepo['hasPersistedSupportedProtocols'] = true;
      vi.spyOn(teamService, 'getAllTeamFeatures').mockRejectedValue(new Error('Backend unavailable'));
      const onUpdate = vi.fn();
      teamRepo.on('featureConfigUpdated', onUpdate);

      await teamRepo['updateFeatureConfig']();

      expect(teamState.teamFeatures()).toBe(previousFeatures);
      expect(teamState.teamFeatures()?.mls?.config.supportedProtocols).toBe(protocols);
      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('applies an explicit team disable', async () => {
      const [teamRepo, {teamService, teamState}] = buildConnectionRepository();
      teamState.teamFeatures({appLock});
      const disabledAppLock = {...appLock, status: FEATURE_STATUS.DISABLED};
      vi.spyOn(teamService, 'getAllTeamFeatures').mockResolvedValue({appLock: disabledAppLock});

      await teamRepo['updateFeatureConfig']();

      expect(teamState.teamFeatures()?.appLock).toEqual(disabledAppLock);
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

  describe('getRoleBadge', () => {
    it('uses the injected translate function', () => {
      const [teamRepo, {teamState, translate}] = buildConnectionRepository();

      teamState.memberRoles({'external-user': ROLE.PARTNER});
      teamState.memberInviters({});

      expect(teamRepo.getRoleBadge('external-user')).toBe('translated:rolePartner');
      expect(translate).toHaveBeenCalledWith('rolePartner');
    });
  });

  describe('loadTeamAppsAndCollaborators', () => {
    function createResolvedUser(id: string, domain: string, type: UserType = UserType.REGULAR): User {
      const user = new User(id, domain, translateForTest);
      user.type = type;
      return user;
    }

    it('merges team-owned apps with app-type collaborators, and puts human collaborators in teamCollaborators', async () => {
      const [teamRepo, {teamState, teamService, userRepository}] = buildConnectionRepository();
      const teamId = teamState.team().id as string;
      const domain = teamState.teamDomain();

      const ownedApp = createResolvedUser('owned-app-id', domain, UserType.APP);
      const newAppCollaborator = createResolvedUser('collab-app-id', domain, UserType.APP);
      const humanCollaborator = createResolvedUser('collab-human-id', domain, UserType.REGULAR);

      const rawAppsFromBackend = [{id: 'owned-app-id'}] as any[];
      const collaboratorsFromBackend: TeamCollaborator[] = [
        {user: 'collab-app-id', team: teamId, permissions: [CollaboratorPermission.CREATE_TEAM_CONVERSATION]},
        {user: 'collab-human-id', team: teamId, permissions: [CollaboratorPermission.IMPLICIT_CONNECTION]},
      ];

      vi.spyOn(teamService, 'getApps').mockResolvedValue(rawAppsFromBackend as any);
      vi.spyOn(teamService, 'getCollaborators').mockResolvedValue(collaboratorsFromBackend);

      (userRepository as any).userMapper = {mapUsersFromJson: vi.fn().mockReturnValue([ownedApp])};
      const getUsersByIdMock = vi.fn().mockResolvedValue([newAppCollaborator, humanCollaborator]);
      userRepository.getUsersById = getUsersByIdMock;

      await teamRepo.loadTeamAppsAndCollaborators(teamId);

      const requestedIds = getUsersByIdMock.mock.calls[0][0] as QualifiedId[];
      expect(requestedIds).toEqual([
        {domain, id: 'collab-app-id'},
        {domain, id: 'collab-human-id'},
      ]);

      const teamApps = teamState.teamApps();
      expect(teamApps).toEqual([ownedApp, newAppCollaborator]);

      expect(teamState.teamCollaborators()).toEqual([humanCollaborator]);
    });

    it('resolves nothing when the team has no apps or collaborators', async () => {
      const [teamRepo, {teamState, teamService, userRepository}] = buildConnectionRepository();
      const teamId = teamState.team().id as string;

      vi.spyOn(teamService, 'getApps').mockResolvedValue([]);
      vi.spyOn(teamService, 'getCollaborators').mockResolvedValue([]);
      (userRepository as any).userMapper = {mapUsersFromJson: vi.fn().mockReturnValue([])};
      userRepository.getUsersById = vi.fn().mockResolvedValue([]);

      await teamRepo.loadTeamAppsAndCollaborators(teamId);

      expect(teamState.teamApps()).toEqual([]);
      expect(teamState.teamCollaborators()).toEqual([]);
    });
  });
});
