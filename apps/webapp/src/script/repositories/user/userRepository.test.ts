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

import {afterAll, afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {RECEIPT_MODE} from '../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import {USER_EVENT, UserUpdateEvent} from '../../apiClient/event/userEvent';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import type {User as APIClientUser} from '../../apiClient/user/user';
import {amplify} from 'amplify';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';

import {Availability} from '@wireapp/protocol-messaging';
import {WebAppEvents} from '../../webAppEvents';

import {entities} from '../../../../test/api/payloads';
import {TestFactory} from '../../../../test/helper/testFactory';
import {generateAPIUser} from '../../../../test/helper/userGenerator';

import {AssetRepository} from '../assets/assetRepository';
import {ClientRepository} from '../client/clientRepository';
import {ClientMapper} from '../client/clientMapper';
import {ConnectionEntity} from '../connection/connectionEntity';
import {User} from '../entity/user/user';
import {EventRepository} from '../event/eventRepository';
import {PropertiesRepository} from '../properties/propertiesRepository';
import {StorageService} from '../storage/storageService';
import {SelfService} from '../self/selfService';
import {TeamState} from '../team/teamState';
import type {UserRecord} from '../storage/record/userRecord';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../commons/util/testUtils';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../util/test/translateForTest';
import {createUuid} from '../../util/uuid';

import {ConsentValue} from './consentValue';
import {UserRepository} from './userRepository';
import {UserService} from './userService';
import {UserState} from './userState';

import {serverTimeHandler} from '../../time/serverTimeHandler';
import {DatabaseTypes, createStorageEngine} from '../../service/storeEngineProvider';

const testFactory = new TestFactory();
type UserRepositoryTestDependencies = {
  readonly userService: UserService;
  readonly assetRepository: AssetRepository;
  readonly selfService: SelfService;
  readonly clientRepository: ClientRepository;
  readonly serverTimeHandler: typeof serverTimeHandler;
  readonly propertyRepository: PropertiesRepository;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly userState: UserState;
  readonly teamState: TeamState;
};
type UserRepositoryTestFixture = readonly [UserRepository, UserRepositoryTestDependencies];

const userRepositoriesForSubscriptionCleanup = new Set<UserRepository>();
const clientRepositoriesForSubscriptionCleanup = new Set<ClientRepository>();
const storageServicesForCleanup = new Set<StorageService>();

function disposeUserRepositorySubscriptionsForTest(): void {
  userRepositoriesForSubscriptionCleanup.forEach(userRepository => {
    amplify.unsubscribe(WebAppEvents.CLIENT.ADD, userRepository['addClientToUser']);
    amplify.unsubscribe(WebAppEvents.CLIENT.REMOVE, userRepository['removeClientFromUser']);
    amplify.unsubscribe(WebAppEvents.CLIENT.UPDATE, userRepository['updateClientsFromUser']);
    amplify.unsubscribe(WebAppEvents.USER.SET_AVAILABILITY, userRepository['setAvailability']);
    amplify.unsubscribe(WebAppEvents.USER.EVENT_FROM_BACKEND, userRepository['onUserEvent']);
    amplify.unsubscribe(WebAppEvents.USER.UPDATE, userRepository['refreshUser']);
  });
  userRepositoriesForSubscriptionCleanup.clear();

  clientRepositoriesForSubscriptionCleanup.forEach(clientRepository => {
    amplify.unsubscribe(WebAppEvents.LIFECYCLE.ASK_TO_CLEAR_DATA, clientRepository['logoutClient']);
    amplify.unsubscribe(WebAppEvents.USER.EVENT_FROM_BACKEND, clientRepository['onUserEvent']);
  });
  clientRepositoriesForSubscriptionCleanup.clear();
}

async function disposeUserRepositoryStorageForTest(): Promise<void> {
  const storageServices = [...storageServicesForCleanup];
  for (const storageService of storageServices) {
    await storageService.deleteDatabase();
  }
  storageServicesForCleanup.clear();
}

async function buildUserRepository(translate: Translate): Promise<UserRepositoryTestFixture> {
  const storageService = new StorageService();
  const storageEngine = await createStorageEngine(createUuid(), DatabaseTypes.PERMANENT);
  storageService.init(storageEngine);
  storageServicesForCleanup.add(storageService);

  const userService = new UserService(storageService);
  const assetRepository = new AssetRepository();
  const selfService = new SelfService();
  const clientRepository = new ClientRepository({} as any, {} as any, translate, () => {
    return 0;
  });
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const propertyRepository = new PropertiesRepository({} as any, {} as any, translate, fireAndForgetInvoker);
  const userState = new UserState();
  const teamState = new TeamState();

  const userRepository = new UserRepository(
    userService,
    assetRepository,
    selfService,
    clientRepository,
    serverTimeHandler,
    propertyRepository,
    translate,
    fireAndForgetInvoker,
    userState,
    teamState,
  );
  userRepositoriesForSubscriptionCleanup.add(userRepository);
  clientRepositoriesForSubscriptionCleanup.add(clientRepository);
  return [
    userRepository,
    {
      userService,
      assetRepository,
      selfService,
      clientRepository,
      serverTimeHandler,
      propertyRepository,
      fireAndForgetInvoker,
      userState,
      teamState,
    },
  ] as const;
}

function createConnections(users: APIClientUser[]): ConnectionEntity[] {
  return users.map(user => {
    const connection = new ConnectionEntity();
    connection.userId = user.qualified_id;
    return connection;
  });
}

describe('UserRepository', () => {
  afterEach(disposeUserRepositorySubscriptionsForTest);

  afterEach(async () => {
    await disposeUserRepositoryStorageForTest();
  });

  afterAll(() => {
    testFactory.dispose();
  });

  describe('Account preferences', () => {
    describe('Data usage permissions', () => {
      it('syncs the "Send anonymous data" preference through WebSocket events', async () => {
        const [, {propertyRepository}] = await buildUserRepository(translateForTest);
        const setPropertyMock = vi.spyOn(propertyRepository, 'setProperty').mockReturnValue(undefined);
        const turnOnErrorReporting = {
          key: 'webapp',
          type: 'user.properties-set',
          value: {
            settings: {
              privacy: {
                telemetry_data_sharing: true,
              },
            },
            version: 1,
          },
        };

        const turnOffErrorReporting = {
          key: 'webapp',
          type: 'user.properties-set',
          value: {
            settings: {
              privacy: {
                telemetry_data_sharing: false,
              },
            },
            version: 1,
          },
        };

        const source = EventRepository.SOURCE.WEB_SOCKET;

        amplify.publish(WebAppEvents.USER.EVENT_FROM_BACKEND, turnOnErrorReporting, source);

        expect(setPropertyMock).toHaveBeenCalledWith(turnOnErrorReporting.key, turnOnErrorReporting.value);

        amplify.publish(WebAppEvents.USER.EVENT_FROM_BACKEND, turnOffErrorReporting, source);

        expect(setPropertyMock).toHaveBeenCalledWith(turnOffErrorReporting.key, turnOffErrorReporting.value);
      });

      it('syncs the "Receive newsletter" preference through WebSocket events', async () => {
        const [userRepository, {propertyRepository}] = await buildUserRepository(translateForTest);
        const setPropertyMock = vi.spyOn(propertyRepository, 'setProperty').mockReturnValue(undefined);

        const deletePropertyMock = vi
          .spyOn(userRepository['propertyRepository'], 'deleteProperty')
          .mockReturnValue(undefined);

        const giveOnMarketingConsent = {
          key: PropertiesRepository.CONFIG.WIRE_MARKETING_CONSENT.key,
          type: 'user.properties-set',
          value: ConsentValue.GIVEN,
        };
        const revokeMarketingConsent = {
          key: PropertiesRepository.CONFIG.WIRE_MARKETING_CONSENT.key,
          type: 'user.properties-delete',
        };

        const source = EventRepository.SOURCE.WEB_SOCKET;

        amplify.publish(WebAppEvents.USER.EVENT_FROM_BACKEND, giveOnMarketingConsent, source);

        expect(setPropertyMock).toHaveBeenCalledWith(giveOnMarketingConsent.key, giveOnMarketingConsent.value);

        amplify.publish(WebAppEvents.USER.EVENT_FROM_BACKEND, revokeMarketingConsent, source);

        expect(deletePropertyMock).toHaveBeenCalledWith(revokeMarketingConsent.key);
      });
    });

    describe('Privacy', () => {
      it('syncs the "Read receipts" preference through WebSocket events', async () => {
        const [, {propertyRepository}] = await buildUserRepository(translateForTest);
        const setPropertyMock = vi.spyOn(propertyRepository, 'setProperty').mockReturnValue(undefined);

        const deletePropertyMock = vi.spyOn(propertyRepository, 'deleteProperty').mockReturnValue(undefined);

        const turnOnReceiptMode = {
          key: PropertiesRepository.CONFIG.WIRE_RECEIPT_MODE.key,
          type: 'user.properties-set',
          value: RECEIPT_MODE.ON,
        };
        const turnOffReceiptMode = {
          key: PropertiesRepository.CONFIG.WIRE_RECEIPT_MODE.key,
          type: 'user.properties-delete',
        };
        const source = EventRepository.SOURCE.WEB_SOCKET;

        amplify.publish(WebAppEvents.USER.EVENT_FROM_BACKEND, turnOnReceiptMode, source);

        expect(setPropertyMock).toHaveBeenCalledWith(turnOnReceiptMode.key, turnOnReceiptMode.value);

        amplify.publish(WebAppEvents.USER.EVENT_FROM_BACKEND, turnOffReceiptMode, source);

        expect(deletePropertyMock).toHaveBeenCalledWith(turnOffReceiptMode.key);
      });
    });
  });

  describe('User handling', () => {
    describe('findUserById', () => {
      let user: User;
      let userRepository: UserRepository;

      beforeEach(async () => {
        [userRepository] = await buildUserRepository(translateForTest);
        user = new User(entities.user.john_doe.id, '', translateForTest);
        return userRepository['saveUser'](user);
      });

      it('should find an existing user', () => {
        const userEntity = userRepository.findUserById({id: user.id, domain: ''});

        expect(userEntity).toEqual(user);
      });

      it('should not find an unknown user', () => {
        const userEntity = userRepository.findUserById({id: '1', domain: ''});

        expect(userEntity).toBe(undefined);
      });

      it('uses the injected translate function for local-only deleted users', async () => {
        const translate = vi.fn((translationKey: string) => {
          return `translated:${translationKey}`;
        });
        const [translatedRepository] = await buildUserRepository(translate);

        const deletedUser = await translatedRepository.getUserById({id: createUuid(), domain: ''}, {localOnly: true});

        expect(deletedUser.name()).toBe('translated:deletedUser');
        expect(translate).toHaveBeenCalledWith('deletedUser');
      });
    });

    describe('getUsersByIdsFromDb', () => {
      it('loads cached users without requesting them from the backend', async () => {
        const [userRepository, {userService, userState}] = await buildUserRepository(translateForTest);
        const selfUser = new User('self', 'test.wire.link', translateForTest);
        const departedUser = generateAPIUser(undefined, {name: 'Former Member'});
        userState.self(selfUser);
        vi.spyOn(userService, 'loadUserFromDb').mockResolvedValue(departedUser);
        const backendUsersSpy = vi.spyOn(userService, 'getUsers');

        const users = await userRepository.getUsersByIdsFromDb([requireValueForTest(departedUser.qualified_id)]);

        expect(users).toHaveLength(1);
        expect(users[0].name()).toBe('Former Member');
        expect(userService.loadUserFromDb).toHaveBeenCalledWith(departedUser.qualified_id);
        expect(backendUsersSpy).not.toHaveBeenCalled();
      });

      it('preserves requested federated identities for sparse cached users', async () => {
        const [userRepository, {userService, userState}] = await buildUserRepository(translateForTest);
        const selfUser = new User('self', 'local.test', translateForTest);
        const firstRequestedUserId = {id: 'same-user-id', domain: 'first.remote.test'};
        const secondRequestedUserId = {id: 'same-user-id', domain: 'second.remote.test'};
        const firstSparseUserRecord = {
          id: firstRequestedUserId.id,
          name: 'First Former Member',
        } as UserRecord;
        const secondSparseUserRecord = {
          id: secondRequestedUserId.id,
          name: 'Second Former Member',
        } as UserRecord;
        userState.self(selfUser);
        vi.spyOn(userService, 'loadUserFromDb')
          .mockResolvedValueOnce(firstSparseUserRecord)
          .mockResolvedValueOnce(secondSparseUserRecord);

        const users = await userRepository.getUsersByIdsFromDb([firstRequestedUserId, secondRequestedUserId]);

        expect(
          users.map(user => {
            return user.qualifiedId;
          }),
        ).toEqual([firstRequestedUserId, secondRequestedUserId]);
        expect(
          users.map(user => {
            return user.name();
          }),
        ).toEqual(['First Former Member', 'Second Former Member']);
        expect(
          users.every(user => {
            return user.isFederated;
          }),
        ).toBe(true);
      });

      it('returns a translated deleted user when the cached user is unavailable', async () => {
        const [userRepository, {userService, userState}] = await buildUserRepository(translateForTest);
        const selfUser = new User('self', 'local.test', translateForTest);
        const requestedUserId = {id: 'departed-user', domain: 'remote.test'};
        userState.self(selfUser);
        vi.spyOn(userService, 'loadUserFromDb').mockResolvedValue(undefined);

        const [deletedUser] = await userRepository.getUsersByIdsFromDb([requestedUserId]);

        expect(deletedUser.qualifiedId).toEqual(requestedUserId);
        expect(deletedUser.name()).toBe('nonexistentUser');
        expect(deletedUser.isDeleted).toBe(true);
      });
    });

    describe('saveUser', () => {
      it('saves a user', async () => {
        const [userRepository, {userState}] = await buildUserRepository(translateForTest);
        const user = new User(entities.user.jane_roe.id, '', translateForTest);

        userRepository['saveUser'](user);

        expect(userState.users().length).toBe(1);
        expect(userState.users()[0]).toBe(user);
      });

      it('saves self user', async () => {
        const [userRepository, {userState}] = await buildUserRepository(translateForTest);
        const user = new User(entities.user.jane_roe.id, '', translateForTest);

        userRepository['saveUser'](user, true);

        expect(userState.users().length).toBe(1);
        expect(userState.users()[0]).toBe(user);
        expect(userState.self()).toBe(user);
      });
    });

    describe('loadUsers', () => {
      const localUsers = [
        generateAPIUser(undefined, {assets: []}),
        generateAPIUser(undefined, {assets: []}),
        generateAPIUser(undefined, {assets: []}),
      ];
      let userRepository: UserRepository;
      let userState: UserState;
      let userService: UserService;

      beforeEach(async () => {
        [userRepository, {userState, userService}] = await buildUserRepository(translateForTest);
        vi.resetAllMocks();
        vi.spyOn(userService, 'loadUsersFromDb').mockResolvedValue(localUsers);
        const selfUser = new User('self', '', translateForTest);
        selfUser.isMe = true;
        userState.self(selfUser);
        userState.users([selfUser]);
      });

      it('loads all users from backend even when they are already known locally', async () => {
        const newUsers = [generateAPIUser(undefined, {assets: []}), generateAPIUser(undefined, {assets: []})];
        const users = [...localUsers, ...newUsers];
        const connections = createConnections(users);
        const fetchUserSpy = vi.spyOn(userService, 'getUsers').mockResolvedValue({found: users});

        await userRepository.loadUsers(new User('self', '', translateForTest), connections, [], []);

        expect(userState.users()).toHaveLength(users.length + 1);
        expect(fetchUserSpy).toHaveBeenCalledWith(
          users.map(user => {
            return requireValueForTest(user.qualified_id);
          }),
        );
      });

      it('assigns connections with users', async () => {
        const newUsers = [generateAPIUser(undefined, {assets: []}), generateAPIUser(undefined, {assets: []})];
        const users = [...localUsers, ...newUsers];
        const connections = createConnections(users);
        vi.spyOn(userService, 'getUsers').mockResolvedValue({found: users});

        await userRepository.loadUsers(new User('self', '', translateForTest), connections, [], []);

        expect(userState.users()).toHaveLength(users.length + 1);
        users.forEach(user => {
          const localUser = userState.users().find(u => {
            return matchQualifiedIds(u.qualifiedId, user.qualified_id);
          });
          expect(localUser?.connection()?.userId).toEqual(user.qualified_id);
        });
      });

      it('loads users that are partially stored in the DB and maps availability', async () => {
        const userIds = localUsers.map(user => {
          return requireValueForTest(user.qualified_id);
        });
        const connections = createConnections(localUsers);
        const partialUsers = [
          {
            id: userIds[0].id,
            availability: Availability.Type.AVAILABLE,
            qualified_id: userIds[0],
          },
          {
            id: userIds[1].id,
            availability: Availability.Type.BUSY,
            qualified_id: userIds[1],
          },
        ];

        vi.spyOn(userRepository['userService'], 'loadUsersFromDb').mockResolvedValue(partialUsers as any);
        const fetchUserSpy = vi.spyOn(userService, 'getUsers').mockResolvedValue({found: localUsers});

        await userRepository.loadUsers(new User('self', '', translateForTest), connections, [], []);

        expect(userState.users()).toHaveLength(localUsers.length + 1);
        expect(fetchUserSpy).toHaveBeenCalledWith(userIds);

        const userWithAvailability = userState.users().filter(user => {
          return user.availability() !== Availability.Type.NONE;
        });
        expect(userWithAvailability).toHaveLength(partialUsers.length);
      });

    });

    describe('restoreStoredUsers', () => {
      const localUsers = [
        generateAPIUser(undefined, {assets: []}),
        generateAPIUser(undefined, {assets: []}),
        generateAPIUser(undefined, {assets: []}),
      ];
      let userRepository: UserRepository;
      let userState: UserState;
      let userService: UserService;

      beforeEach(async () => {
        [userRepository, {userState, userService}] = await buildUserRepository(translateForTest);
        vi.resetAllMocks();
        vi.spyOn(userService, 'loadUsersFromDb').mockResolvedValue(localUsers);
        const selfUser = new User('self', '', translateForTest);
        selfUser.isMe = true;
        userState.self(selfUser);
        userState.users([selfUser]);
      });

      it('adds the stored users from the DB without fetching them', async () => {
        const fetchUserSpy = vi.spyOn(userService, 'getUsers');
        const storedUserIds = localUsers.map(user => {
          return requireValueForTest(user.qualified_id);
        });

        await userRepository.restoreStoredUsers(storedUserIds);

        expect(fetchUserSpy).not.toHaveBeenCalled();
        expect(userState.users()).toHaveLength(localUsers.length + 1);
        localUsers.forEach(storedUser => {
          const restoredUser = userState.users().find(user => {
            return matchQualifiedIds(user.qualifiedId, storedUser.qualified_id);
          });
          expect(restoredUser?.name()).toBe(storedUser.name);
        });
      });

      it('keeps users that are already known', async () => {
        const [loadedUser, ...storedUsers] = localUsers;
        vi.spyOn(userService, 'getUsers').mockResolvedValue({found: [loadedUser]});
        await userRepository.loadUsers(
          new User('self', '', translateForTest),
          createConnections([loadedUser]),
          [],
          [],
        );
        const knownUser = userState.users().find(user => {
          return matchQualifiedIds(user.qualifiedId, loadedUser.qualified_id);
        });

        await userRepository.restoreStoredUsers(
          [loadedUser, ...storedUsers].map(user => {
            return requireValueForTest(user.qualified_id);
          }),
        );

        expect(userState.users()).toHaveLength(localUsers.length + 1);
        expect(
          userState.users().find(user => {
            return matchQualifiedIds(user.qualifiedId, loadedUser.qualified_id);
          }),
        ).toBe(knownUser);
      });
    });

    describe('getStoredTeamMemberIds', () => {
      it('returns the stored members of the given team except the self user and deleted users', async () => {
        const [userRepository, {userState, userService}] = await buildUserRepository(translateForTest);
        const selfUser = new User('self', 'self-domain', translateForTest);
        userState.self(selfUser);
        const teamMember = generateAPIUser({id: 'member', domain: 'self-domain'}, {team: 'team-id'});
        const deletedMember = generateAPIUser({id: 'deleted', domain: 'self-domain'}, {team: 'team-id', deleted: true});
        const otherTeamUser = generateAPIUser({id: 'other', domain: 'self-domain'}, {team: 'other-team-id'});
        const storedSelf = generateAPIUser({id: 'self', domain: 'self-domain'}, {team: 'team-id'});
        vi.spyOn(userService, 'loadUsersFromDb').mockResolvedValue([
          teamMember,
          deletedMember,
          otherTeamUser,
          storedSelf,
        ]);

        const storedTeamMemberIds = await userRepository.getStoredTeamMemberIds('team-id');

        expect(storedTeamMemberIds).toEqual([{id: 'member', domain: 'self-domain'}]);
      });
    });

    describe('assignAllClients', () => {
      it('assigns all available clients to the users', async () => {
        const [userRepository, {clientRepository}] = await buildUserRepository(translateForTest);
        const userJaneRoe = new User(entities.user.jane_roe.id, '', translateForTest);
        const userJohnDoe = new User(entities.user.john_doe.id, '', translateForTest);

        userRepository['saveUsers']([userJaneRoe, userJohnDoe]);
        const permanent_client = ClientMapper.mapClient(entities.clients.john_doe.permanent, false);
        const plain_client = ClientMapper.mapClient(entities.clients.jane_roe.plain, false);
        const temporary_client = ClientMapper.mapClient(entities.clients.john_doe.temporary, false);
        const recipients = {
          [entities.user.john_doe.id]: [permanent_client, temporary_client],
          [entities.user.jane_roe.id]: [plain_client],
        };

        vi.spyOn(clientRepository, 'getAllClientsFromDb').mockResolvedValue(recipients);

        return userRepository.assignAllClients().then(() => {
          expect(clientRepository.getAllClientsFromDb).toHaveBeenCalled();
          expect(userJaneRoe.devices().length).toBe(1);
          expect(userJaneRoe.devices()[0].id).toBe(entities.clients.jane_roe.plain.id);
          expect(userJohnDoe.devices().length).toBe(2);
          expect(userJohnDoe.devices()[0].id).toBe(entities.clients.john_doe.permanent.id);
          expect(userJohnDoe.devices()[1].id).toBe(entities.clients.john_doe.temporary.id);
        });
      });
    });

    describe('verify_username', () => {
      it('resolves with username when username is not taken', async () => {
        const [userRepository, {userService}] = await buildUserRepository(translateForTest);
        const expectedUsername = 'john_doe';
        const notFoundError = new Error('not found') as any;
        notFoundError.response = {status: HTTP_STATUS.NOT_FOUND};
        vi.spyOn(userService, 'checkUserHandle').mockRejectedValue(notFoundError);

        const actualUsername = await userRepository.verifyUserHandle(expectedUsername);
        expect(actualUsername).toBe(expectedUsername);
      });

      it('rejects when username is taken', async () => {
        const [userRepository, {userService}] = await buildUserRepository(translateForTest);
        const username = 'john_doe';
        vi.spyOn(userService, 'checkUserHandle').mockResolvedValue(undefined);

        await expect(userRepository.verifyUserHandle(username)).rejects.toMatchObject({
          message: 'User related backend request failure',
          name: 'UserError',
          type: 'REQUEST_FAILURE',
        });
      });
    });
  });
  describe('updateUsers', () => {
    it('should update local users', async () => {
      const [userRepository, {userService, userState}] = await buildUserRepository(translateForTest);
      userState.self(new User('', '', translateForTest));
      const user = new User(entities.user.jane_roe.id, '', translateForTest);
      user.name('initial name');
      user.isMe = true;
      userRepository['saveUser'](user);

      vi.spyOn(userService, 'getUsers').mockResolvedValue({found: [entities.user.jane_roe]});

      expect(userRepository.findUserById(user.qualifiedId)?.name()).toBe('initial name');
      await Promise.all(await userRepository.refreshUsers([user.qualifiedId]));

      expect(userRepository.findUserById(user.qualifiedId)?.name()).toBe(entities.user.jane_roe.name);
    });

    it('returns before fetching completes and reports each failed user update independently', async () => {
      const [userRepository, {userService, userState, fireAndForgetInvoker}] =
        await buildUserRepository(translateForTest);
      const selfUser = new User('self', '', translateForTest);
      const apiUsers = [generateAPIUser(), generateAPIUser()];
      const localUsers = apiUsers.map(apiUser => {
        const userId = requireValueForTest(apiUser.qualified_id);
        return new User(userId.id, userId.domain, translateForTest);
      });
      userState.self(selfUser);
      userState.users(localUsers);

      const fetchCompletion = Promise.withResolvers<Awaited<ReturnType<UserService['getUsers']>>>();
      const getUsers = vi.spyOn(userService, 'getUsers').mockReturnValue(fetchCompletion.promise);
      const firstUpdateCompletion = Promise.withResolvers<void>();
      const secondUpdateCompletion = Promise.withResolvers<void>();
      const updateCompletions = [firstUpdateCompletion, secondUpdateCompletion];
      const bothUserUpdatesStarted = Promise.withResolvers<void>();
      let updateCount = 0;
      const updateUser = vi.spyOn(userService, 'updateUser').mockImplementation(() => {
        const updateCompletion = updateCompletions.at(updateCount);
        updateCount += 1;

        if (updateCompletion === undefined) {
          throw new Error('Unexpected additional user update');
        }

        if (updateCount === updateCompletions.length) {
          bothUserUpdatesStarted.resolve();
        }

        return updateCompletion.promise;
      });
      const firstUpdateError = new Error('First user persistence failed');
      const secondUpdateError = new Error('Second user persistence failed');

      try {
        await userRepository.refreshAllKnownUsers();

        expect(getUsers).toHaveBeenCalledTimes(1);
        expect(updateUser).not.toHaveBeenCalled();

        fetchCompletion.resolve({found: apiUsers});
        await bothUserUpdatesStarted.promise;

        expect(updateUser).toHaveBeenCalledTimes(2);

        firstUpdateCompletion.reject(firstUpdateError);
        secondUpdateCompletion.reject(secondUpdateError);

        await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [firstUpdateError, secondUpdateError]);
      } finally {
        fetchCompletion.resolve({found: []});
        updateCompletions.forEach(updateCompletion => {
          updateCompletion.resolve();
        });
        await fireAndForgetInvoker.waitUntilAllSettled();
      }
    });
  });

  describe('supportedProtocols', () => {
    afterEach(() => {
      vi.clearAllMocks();
    });

    it("should update user's supportedProtocols", async () => {
      const [userRepository, {userState}] = await buildUserRepository(translateForTest);
      const user = new User(createUuid(), '', translateForTest);
      userState.users.push(user);
      userState.self(user);
      const initialSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS];
      const newSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];
      user.supportedProtocols(initialSupportedProtocols);
      const userUpdateEvent: UserUpdateEvent = {
        type: USER_EVENT.UPDATE,
        user: {
          supported_protocols: newSupportedProtocols,
          id: user.id,
        },
      };

      const source = EventRepository.SOURCE.WEB_SOCKET;

      await userRepository['onUserEvent'](userUpdateEvent, source);

      expect(user.supportedProtocols()).toEqual(newSupportedProtocols);
    });

    it("should emit supportedProtocolsUpdate event after user's supported protocols were updated", async () => {
      const [userRepository, {userState}] = await buildUserRepository(translateForTest);
      const user = new User(createUuid(), '', translateForTest);
      const selfUser = new User(createUuid(), '', translateForTest);

      userState.users.push(user);
      userState.self(selfUser);

      const initialSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS];
      const newSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      user.supportedProtocols(initialSupportedProtocols);

      const userUpdateEvent: UserUpdateEvent = {
        type: USER_EVENT.UPDATE,
        user: {
          supported_protocols: newSupportedProtocols,
          id: user.id,
        },
      };

      vi.spyOn(userRepository, 'emit');
      const source = EventRepository.SOURCE.WEB_SOCKET;

      await userRepository['onUserEvent'](userUpdateEvent, source);

      expect(userRepository.emit).toHaveBeenCalledWith('supportedProtocolsUpdated', {
        user,
        supportedProtocols: newSupportedProtocols,
      });
      expect(user.supportedProtocols()).toEqual(newSupportedProtocols);
    });

    it("should not emit supportedProtocolsUpdate event if user's supported protocols remain unchanged", async () => {
      const [userRepository, {userState}] = await buildUserRepository(translateForTest);
      const user = new User(createUuid(), '', translateForTest);
      userState.users.push(user);

      const selfUser = new User(createUuid(), '', translateForTest);
      userState.self(selfUser);

      const initialSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];
      const newSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      user.supportedProtocols(initialSupportedProtocols);

      const userUpdateEvent: UserUpdateEvent = {
        type: USER_EVENT.UPDATE,
        user: {
          supported_protocols: newSupportedProtocols,
          id: user.id,
        },
      };

      vi.spyOn(userRepository, 'emit');
      const source = EventRepository.SOURCE.WEB_SOCKET;

      await userRepository['onUserEvent'](userUpdateEvent, source);

      expect(userRepository.emit).not.toHaveBeenCalled();
      expect(user.supportedProtocols()).toEqual(newSupportedProtocols);
    });

    it('should not emit supportedProtocolsUpdate event if the event did not contain supported protocols', async () => {
      const [userRepository, {userState}] = await buildUserRepository(translateForTest);
      const user = new User(createUuid(), '', translateForTest);
      userState.users.push(user);

      const selfUser = new User(createUuid(), '', translateForTest);
      userState.self(selfUser);

      const initialSupportedProtocols = [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS];

      user.supportedProtocols(initialSupportedProtocols);

      const userUpdateEvent: UserUpdateEvent = {
        type: USER_EVENT.UPDATE,
        user: {
          id: user.id,
        },
      };

      vi.spyOn(userRepository, 'emit');
      const source = EventRepository.SOURCE.WEB_SOCKET;

      await userRepository['onUserEvent'](userUpdateEvent, source);

      expect(userRepository.emit).not.toHaveBeenCalled();
      expect(user.supportedProtocols()).toEqual(initialSupportedProtocols);
    });
  });
});
