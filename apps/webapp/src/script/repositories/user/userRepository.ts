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
import {isEmptyArray, isError, isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {maybe, task, type Maybe, type Task} from 'true-myth';
import {container} from 'tsyringe';
import {flatten, uniq} from 'underscore';

import {Availability} from '@wireapp/protocol-messaging';

import {showAvailabilityModal} from './availabilityModal';
import {ConsentValue} from './consentValue';
import {UserMapper} from './userMapper';
import type {StoredTeamMemberRoles, UserService} from './userService';
import {UserState} from './userState';

import type {PublicClient} from '../../apiClient/client/publicClient';
import type {AddedClient, RegisteredClient} from '../../apiClient/client/registeredClient';
import {
  UserEvent,
  UserLegalHoldDisableEvent,
  UserLegalHoldRequestEvent,
  USER_EVENT,
  UserUpdateEvent,
} from '../../apiClient/event/userEvent';
import type {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import type {TraceState} from '../../apiClient/http/traceState';
import {ConsentType} from '../../apiClient/self/consentType';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import type {QualifiedHandle} from '../../apiClient/user/qualifiedHandle';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {User as APIClientUser} from '../../apiClient/user/user';
import {UserAsset as APIClientUserAsset, UserAssetType as APIClientUserAssetType} from '../../apiClient/user/userAsset';
import {SIGN_OUT_REASON} from '../../auth/signOutReason';
import {TypedEventEmitter} from '../../commons/typedEventEmitter/typedEventEmitter';
import type {AccentColorID} from '../../commons/util/accentColor';
import {useLegalHoldModalState} from '../../components/modals/legalHoldModal/legalHoldModal.state';
import {Config} from '../../config';
import {stringifyQualifiedId} from '../../core/util/qualifiedIdUtil';
import {UserError} from '../../error/userError';
import type {Logger} from '../../logger/logger';
import type {ServerTimeHandler} from '../../time/serverTimeHandler';
import {chunk, partition} from '../../util/arrayUtil';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {getLogger} from '../../util/logger';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {fixWebsocketString} from '../../util/stringUtil';
import {toError} from '../../util/toError';
import {isAxiosError, isBackendError, isErrorWithCode, isErrorWithType} from '../../util/typePredicateUtil';
import {WebAppEvents} from '../../webAppEvents';
import {AssetRepository} from '../assets/assetRepository';
import {ClientEntity} from '../client/clientEntity';
import {ClientMapper} from '../client/clientMapper';
import type {ClientRepository, QualifiedUserClientEntityMap} from '../client/clientRepository';
import type {ConnectionEntity} from '../connection/connectionEntity';
import {flattenUserClientsQualifiedIds} from '../conversation/userClientsUtils';
import {Conversation} from '../entity/conversation';
import {User} from '../entity/user/user';
import {USER} from '../event/client';
import {EventRepository} from '../event/eventRepository';
import type {EventSource} from '../event/eventSource';
import type {PropertiesRepository} from '../properties/propertiesRepository';
import {PROPERTIES_TYPE} from '../properties/propertiesType';
import type {SelfService} from '../self/selfService';
import type {UserRecord} from '../storage/record/userRecord';
import {TeamState} from '../team/teamState';

const connectionUpdateDebounceInMilliseconds = 100;
const maximumUserClients = 8;

type GetUserOptions = {
  /**
   * will only lookup for users that are in memory (will avoid a backend request in case the user is not found locally)
   * Note that it will return a user considered `deleted` if the user is not found in memory
   */
  localOnly?: boolean;
};
type RawUserLookupResult = {found: APIClientUser[]; failed: QualifiedId[]};
type UserDirectoryLookupResult = {
  found: APIClientUser[];
  failed?: QualifiedId[];
  not_found?: QualifiedId[];
};
type UserRepositoryConfig = {
  MAXIMUM_TEAM_SIZE_BROADCAST: number;
  MINIMUM_PICTURE_SIZE: {HEIGHT: number; WIDTH: number};
  MINIMUM_USERNAME_LENGTH: number;
};

function generateQualifiedId(userData: {id: string; qualified_id?: QualifiedId; domain?: string}): QualifiedId {
  if (!isNullOrUndefined(userData.qualified_id)) {
    return userData.qualified_id;
  }
  return {
    domain: userData.domain ?? '',
    id: userData.id,
  };
}

interface UserAvailabilityEvent {
  data: {availability: Availability.Type};
  from: string;
  fromDomain: string | null;
  type: USER.AVAILABILITY;
}

type Events = {supportedProtocolsUpdated: {user: User; supportedProtocols: CONVERSATION_PROTOCOL[]}};
export class UserRepository extends TypedEventEmitter<Events> {
  private readonly logger: Logger;
  public readonly userMapper: UserMapper;
  public getTeamMembersFromUsers: (users: User[]) => Promise<void>;

  static get CONFIG(): UserRepositoryConfig {
    return {
      MAXIMUM_TEAM_SIZE_BROADCAST: 500,
      MINIMUM_PICTURE_SIZE: {
        HEIGHT: 320,
        WIDTH: 320,
      },
      MINIMUM_USERNAME_LENGTH: 2,
    };
  }

  constructor(
    private readonly userService: UserService,
    private readonly assetRepository: AssetRepository,
    private readonly selfService: SelfService,
    private readonly clientRepository: ClientRepository,
    serverTimeHandler: ServerTimeHandler,
    private readonly propertyRepository: PropertiesRepository,
    private readonly translate: Translate,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly userState = container.resolve(UserState),
    private readonly teamState = container.resolve(TeamState),
  ) {
    super();
    this.logger = getLogger('UserRepository');

    this.userMapper = new UserMapper(serverTimeHandler, this.translate);

    this.getTeamMembersFromUsers = async () => {
      return undefined;
    };

    amplify.subscribe(WebAppEvents.CLIENT.ADD, this.addClientToUser);
    amplify.subscribe(WebAppEvents.CLIENT.REMOVE, this.removeClientFromUser);
    amplify.subscribe(WebAppEvents.CLIENT.UPDATE, this.updateClientsFromUser);
    amplify.subscribe(WebAppEvents.USER.SET_AVAILABILITY, this.setAvailability);
    amplify.subscribe(WebAppEvents.USER.EVENT_FROM_BACKEND, this.onUserEvent);
    amplify.subscribe(WebAppEvents.USER.UPDATE, this.refreshUser);
  }

  /**
   * Listener for incoming user events.
   */
  private readonly onUserEvent = async (
    eventJson: UserEvent | UserAvailabilityEvent,
    source: EventSource,
  ): Promise<void> => {
    this.logger.info(`User Event: '${eventJson.type}' (Source: ${source})`);

    switch (eventJson.type) {
      case USER_EVENT.DELETE:
        this.userDelete(eventJson);
        break;
      case USER_EVENT.UPDATE:
        await this.onUserUpdate(eventJson, source);
        break;
      case USER.AVAILABILITY:
        const {from, data, fromDomain} = eventJson;
        const updates = {
          id: from,
          availability: data.availability,
        };
        await this.updateUser({id: from, domain: fromDomain ?? ''}, updates);
        break;
      case USER_EVENT.LEGAL_HOLD_REQUEST: {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.onLegalHoldRequest(eventJson);
        });
        break;
      }
      case USER_EVENT.LEGAL_HOLD_DISABLE: {
        this.onLegalHoldRequestCanceled(eventJson);
        break;
      }
    }

    // Note: We initially fetch the user properties in the properties repository, so we are not interested in updates to it from the notification stream.
    if (source === EventRepository.SOURCE.WEB_SOCKET) {
      switch (eventJson.type) {
        case USER_EVENT.PROPERTIES_DELETE:
          this.propertyRepository.deleteProperty(eventJson.key);
          break;
        case USER_EVENT.PROPERTIES_SET:
          this.propertyRepository.setProperty(eventJson.key, eventJson.value);
          break;
      }
    }
  };

  loadTeamMemberRoles<Role extends string>(): Task<Maybe<StoredTeamMemberRoles<Role>>, Error> {
    return task
      .tryOrElse(
        error => {
          return isError(error) ? error : new Error('Failed to load the team member roles', {cause: error});
        },
        () => {
          return this.userService.loadTeamMemberRolesFromDb<Role>();
        },
      )
      .map(storedRoles => {
        return maybe.of(storedRoles);
      });
  }

  saveTeamMemberRoles(teamMemberRoles: StoredTeamMemberRoles): Promise<void> {
    return this.userService.saveTeamMemberRolesInDb(teamMemberRoles);
  }

  /**
   * Returns the team members already stored in the local database (excluding the self user).
   */
  async getStoredTeamMembers(teamId: string): Promise<UserRecord[]> {
    const selfUser = this.userState.self();
    const dbUsers = await this.userService.loadUsersFromDb();
    return dbUsers.filter(user => {
      return (
        user.team === teamId &&
        user.deleted !== true &&
        !isNullOrUndefined(user.qualified_id) &&
        !matchQualifiedIds(user.qualified_id, selfUser.qualifiedId)
      );
    });
  }

  /**
   * Adds users to the known users from their local database records, without fetching their profiles.
   * Has to run after `loadUsers`, which replaces the known users. Users that are already known are skipped.
   */
  restoreStoredUsers(storedUsers: UserRecord[]): User[] {
    const knownUserIds = new Set(
      this.userState.users().map(user => {
        return stringifyQualifiedId(user.qualifiedId);
      }),
    );
    const unknownUsers = storedUsers.filter(storedUser => {
      return !knownUserIds.has(stringifyQualifiedId(storedUser.qualified_id));
    });
    if (isEmptyArray(unknownUsers)) {
      return [];
    }
    const unknownUserIds = unknownUsers.map(unknownUser => {
      return unknownUser.qualified_id;
    });
    return this.saveUsers(this.mapUserResponse([], unknownUserIds, unknownUsers));
  }

  /**
   * Will load all the users in memory (and save new users to the database).
   * @param selfUser the user currently logged in (will be excluded from fetch)
   * @param connections the connection to other users
   * @param conversations the conversation the user is part of (used to compute extra users that are part of those conversations but not directly connected to the user)
   * @param extraUsers the users that should be loaded additionally
   */
  async loadUsers(
    selfUser: User,
    connections: ConnectionEntity[],
    conversations: Conversation[],
    extraUsers: QualifiedId[],
  ): Promise<User[]> {
    const conversationMembers = flatten(
      conversations.map(conversation => {
        return conversation.participating_user_ids();
      }),
    );
    const allUserIds = connections
      .map(connectionEntity => {
        return connectionEntity.userId;
      })
      .concat(conversationMembers)
      .concat(extraUsers);
    const users = uniq(allUserIds, false, (userId: QualifiedId) => {
      return userId.id;
    });

    // Remove all users that have non-qualified Ids in DB (there could be duplicated entries one qualified and one non-qualified)
    // we want to get rid of the ambiguous entries
    // the entries we get back will be used to feed the availabilities of those users
    const nonQualifiedUsers = await this.userService.clearNonQualifiedUsers();

    const dbUsers = await this.userService.loadUsersFromDb();

    // The self user doesn't need to be re-fetched
    const usersToFetch = users.filter(user => {
      return !matchQualifiedIds(selfUser.qualifiedId, user);
    });

    const {found, failed} = await this.fetchRawUsers(usersToFetch, selfUser.domain);

    const usersWithAvailability = found.map(user => {
      const localUser = dbUsers.find(dbUser => {
        return dbUser.id === user.id || matchQualifiedIds(dbUser.qualified_id, user.qualified_id);
      });

      const userWithAvailability = [...dbUsers, ...nonQualifiedUsers].find(userRecord => {
        return userRecord.id === user.id;
      });

      const userWithEscapedDefaultName = this.replaceDeletedUserNameWithNameInDb(user, localUser);

      if (!isNullOrUndefined(userWithAvailability)) {
        return {
          availability: userWithAvailability.availability,
          ...userWithEscapedDefaultName,
        };
      }

      return userWithEscapedDefaultName;
    });

    // Save all new users to the database
    await Promise.all(
      usersWithAvailability.map(user => {
        return this.saveUserInDb(user);
      }),
    );

    const mappedUsers = this.mapUserResponse(usersWithAvailability, failed, dbUsers);

    // Assign connections to users
    mappedUsers.forEach(user => {
      const connection = connections.find(connection => {
        return matchQualifiedIds(connection.userId, user.qualifiedId);
      });
      if (!isNullOrUndefined(connection)) {
        user.connection(connection);
      }
    });

    // Map self user's availability status
    const {availability: selfUserAvailability} =
      dbUsers.concat(nonQualifiedUsers).find(user => {
        return user.id === selfUser.id;
      }) ?? {};
    if (selfUserAvailability !== undefined) {
      await this.updateUser(selfUser.qualifiedId, {availability: selfUserAvailability});
    }

    this.userState.users([selfUser, ...mappedUsers]);
    return mappedUsers;
  }

  /**
   * Retrieves meta information about all the clients of given users.
   */
  private getClientsByUsers(userIds: QualifiedId[], updateClients: boolean): Promise<QualifiedUserClientEntityMap> {
    return this.clientRepository.getClientsByUserIds(userIds, updateClients);
  }

  /**
   * Persists a conversation state in the database.
   */
  private readonly saveUserInDb = (user: APIClientUser): Promise<void> => {
    return this.userService.saveUserInDb(user);
  };

  /**
   * Event to delete the matching user.
   */
  private userDelete({id}: {id: string}): void {
    // @todo Add user deletion cases for other users
    const isSelfUser = id === this.userState.self().id;
    if (isSelfUser) {
      // Info: Deletion of the user causes a database deletion which may interrupt currently running database operations.
      // That's why we added a timeout, to leave some time for the database to finish running reads/writes before the
      // database connection gets closed and the database gets deleted (WEBAPP-6379).
      window.setTimeout(() => {
        amplify.publish(WebAppEvents.LIFECYCLE.SIGN_OUT, SIGN_OUT_REASON.ACCOUNT_DELETED, true);
      }, connectionUpdateDebounceInMilliseconds);
    }
  }

  private async onUserUpdate(eventJson: UserUpdateEvent, source: EventSource): Promise<void> {
    const user = eventJson.user;
    const userId = generateQualifiedId(user);

    // Check if user's supported protocols were updated, if they were, we need to re-evaluate a 1:1 conversation to use with that user
    const newSupportedProtocols = user.supported_protocols;
    if (!isNullOrUndefined(newSupportedProtocols)) {
      await this.onUserSupportedProtocolsUpdate(userId, newSupportedProtocols);
    }

    await this.updateUser(userId, user, source === EventRepository.SOURCE.WEB_SOCKET);
  }

  private async onUserSupportedProtocolsUpdate(
    userId: QualifiedId,
    newSupportedProtocols: CONVERSATION_PROTOCOL[],
  ): Promise<void> {
    const localSupportedProtocols = this.findUserById(userId)?.supportedProtocols();

    const hasSupportedProtocolsChanged =
      isNullOrUndefined(localSupportedProtocols) ||
      !(
        localSupportedProtocols.length === newSupportedProtocols.length &&
        [...localSupportedProtocols].every(protocol => {
          return newSupportedProtocols.includes(protocol);
        })
      );

    if (hasSupportedProtocolsChanged) {
      const user = await this.getUserById(userId);
      await this.updateUserSupportedProtocols(user, newSupportedProtocols);
      this.emit('supportedProtocolsUpdated', {user, supportedProtocols: newSupportedProtocols});
    }
  }

  /**
   * Will update the user both in database and in memory.
   */
  private async updateUser(userId: QualifiedId, user: Partial<UserRecord>, isWebSocket = false): Promise<User> {
    if (user.deleted === true && isNonEmptyString(user.name)) {
      const dbUser = await this.userService.loadUserFromDb(userId);

      if (!isNullOrUndefined(dbUser) && isNonEmptyString(dbUser.name)) {
        user.name = dbUser.name;
      }
    }

    const selfUser = this.userState.self();
    const isSelfUser = matchQualifiedIds(userId, selfUser.qualifiedId);
    const userEntity = isSelfUser ? selfUser : await this.getUserById(userId);

    if (isWebSocket && isNonEmptyString(user.name)) {
      user.name = fixWebsocketString(user.name);
    }

    this.userMapper.updateUserFromObject(userEntity, user, selfUser.domain);
    // Update the database record
    await this.userService.updateUser(userEntity.qualifiedId, user);
    if (isSelfUser) {
      amplify.publish(WebAppEvents.TEAM.UPDATE_INFO);
    }
    return userEntity;
  }

  /**
   * Update users matching the given connections.
   */
  async updateUsersFromConnections(connectionEntities: ConnectionEntity[]): Promise<User[]> {
    // TODO(Federation): Include domain as soon as connections to federated backends are supported.
    const userIds = connectionEntities.map(connectionEntity => {
      return connectionEntity.userId;
    });

    const userEntities = await this.getUsersById(userIds);

    userEntities.forEach(userEntity => {
      const connectionEntity = connectionEntities.find(({userId}) => {
        return matchQualifiedIds(userId, userEntity);
      });
      if (!isNullOrUndefined(connectionEntity)) {
        userEntity.connection(connectionEntity);
      }
    });
    return this.assignAllClients();
  }

  /**
   * Assign all locally stored clients to the users.
   * @returns Resolves with all user entities where client entities have been assigned to.
   */
  public async assignAllClients(): Promise<User[]> {
    const recipients = await this.clientRepository.getAllClientsFromDb();
    const userIds: QualifiedId[] = Object.entries(recipients).map(([userId, clientEntities]) => {
      return {
        domain: clientEntities[0]?.domain ?? '',
        id: userId,
      };
    });

    const userEntities = await this.getUsersById(userIds);
    userEntities.forEach(userEntity => {
      const clientEntities = recipients[userEntity.id];
      const tooManyClients = clientEntities.length > maximumUserClients;
      if (tooManyClients) {
        this.logger.debug(`Found '${clientEntities.length}' clients for user`);
      }
      userEntity.devices(clientEntities);
    });
    return userEntities;
  }

  /**
   * Method does:
   * - fetch user locally or from backend
   * - map client payload to client entity
   * - attach client entity to user entity
   * - persist client entity to database
   * - trigger "client added" or "legal hold" system messages
   *
   * TODO(SRP): Split up method because it does not follow the single-responsibility principle
   *
   * @returns Resolves with the new client entity when a client has been added
   */
  addClientToUser = async (
    userId: QualifiedId,
    clientPayload: PublicClient | AddedClient | ClientEntity,
    publishClient: boolean = false,
  ): Promise<ClientEntity | undefined> => {
    const userEntity = await this.getUserById(userId);
    const clientEntity =
      clientPayload instanceof ClientEntity
        ? clientPayload
        : ClientMapper.mapClient(clientPayload, userEntity.isMe, userId.domain);
    const wasClientAdded = userEntity.addClient(clientEntity);

    if (wasClientAdded) {
      await this.clientRepository.saveClientInDb(userId, clientEntity.toJson());

      const {showUsers} = useLegalHoldModalState.getState();

      if (clientEntity.isLegalHold()) {
        const isSelfUser = userId.id === this.userState.self().id;
        if (isSelfUser) {
          showUsers(false);
        }
      }

      if (publishClient) {
        amplify.publish(WebAppEvents.USER.CLIENT_ADDED, userId, clientEntity);
      }

      return clientEntity;
    }

    return undefined;
  };

  /**
   * Will sync all the clients of the users given with the backend and add the missing ones.
   * @param userIds - The users which clients should be updated
   * @return resolves with all the client entities that were added
   */
  async updateMissingUsersClients(userIds: QualifiedId[]): Promise<ClientEntity[]> {
    const clients = await this.getClientsByUsers(userIds, false);
    const users = flattenUserClientsQualifiedIds<ClientEntity>(clients);
    const addedClients = flatten(
      await Promise.all(
        users.map(async ({userId, clients}) => {
          return (
            await Promise.all(
              clients.map(client => {
                return this.addClientToUser(userId, client, true);
              }),
            )
          ).filter(client => {
            return !isUndefined(client);
          });
        }),
      ),
    );
    return addedClients;
  }

  /**
   * Removes a stored client and the session connected with it.
   * @deprecated
   * TODO(Federation): This code cannot be used with federation and will be replaced with our core.
   */
  removeClientFromUser = async (userId: QualifiedId, clientId: string): Promise<User> => {
    await this.clientRepository.removeClient(userId, clientId);
    const userEntity = await this.getUserById(userId);
    userEntity.removeClient(clientId);
    amplify.publish(WebAppEvents.USER.CLIENT_REMOVED, userId, clientId);
    return userEntity;
  };

  /**
   * Update clients for given user.
   */
  private readonly updateClientsFromUser = (userId: QualifiedId, clientEntities: ClientEntity[]): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.getUserById(userId).then(userEntity => {
        userEntity.devices(clientEntities);
        amplify.publish(WebAppEvents.USER.CLIENTS_UPDATED, userId);
      });
    });
  };

  private readonly setAvailability = async (availability: Availability.Type): Promise<void> => {
    const selfUser = this.userState.self();
    if (isNullOrUndefined(selfUser)) {
      return;
    }
    const hasAvailabilityChanged = availability !== selfUser.availability();
    if (hasAvailabilityChanged) {
      await this.updateUser(selfUser.qualifiedId, {availability});
      amplify.publish(WebAppEvents.TEAM.UPDATE_INFO);
      showAvailabilityModal(availability, this.translate);
    }
  };

  private onLegalHoldRequestCanceled(eventJson: UserLegalHoldDisableEvent): void {
    if (this.userState.self().id === eventJson.id) {
      this.userState.self().hasPendingLegalHold(false);

      const {closeRequestModal} = useLegalHoldModalState.getState();
      closeRequestModal();
    } else {
      /*
       * TODO:
       * 1) Get User ID from event and check the clients of that user.
       * 2) If there is a legal hold client, remove it (in memory and database).
       * 3) Verify that the removed client is not in the db anymore and not assigned to the user entity.
       */
    }
  }

  private async onLegalHoldRequest(eventJson: UserLegalHoldRequestEvent): Promise<void> {
    if (this.userState.self().id !== eventJson.id) {
      return;
    }
    const self = this.userState.self();
    self.hasPendingLegalHold(true);
    const {
      client: {id: clientId},
      last_prekey,
      id: userId,
    } = eventJson;

    const fingerprint = await this.clientRepository.cryptographyRepository.getRemoteFingerprint(
      {domain: '', id: userId},
      clientId,
      last_prekey,
    );

    const {showRequestModal} = useLegalHoldModalState.getState();
    showRequestModal(false, false, fingerprint);
  }

  /**
   * Request account deletion.
   * @returns Resolves when account deletion process has been initiated
   */
  async deleteMe(): Promise<void> {
    try {
      await this.selfService.deleteSelf();
      this.logger.info('Account deletion initiated');
    } catch (error: unknown) {
      this.logger.error(`Unable to delete self: ${error}`);
    }
  }

  private async fetchRawUsers(userIds: QualifiedId[], defaultDomain: string): Promise<RawUserLookupResult> {
    const chunksOfUserIds = chunk<QualifiedId>(
      userIds.filter(({id}) => {
        return isNonEmptyString(id);
      }),
      Config.getConfig().MAXIMUM_USERS_PER_REQUEST,
    );

    const getChunk = async (chunkOfUserIds: QualifiedId[]): Promise<RawUserLookupResult> => {
      const chunkOfQualifiedUserIds = chunkOfUserIds.map(({id, domain}) => {
        return {
          domain: isNonEmptyString(domain) ? domain : defaultDomain,
          id,
        };
      });

      try {
        const {found, failed = [], not_found = []} = await this.userService.getUsers(chunkOfQualifiedUserIds);
        return {found, failed: [...failed, ...not_found]};
      } catch (error: any) {
        const isNotFound =
          (isAxiosError(error) && error.response?.status === HTTP_STATUS.NOT_FOUND) ||
          Number((error as BackendError).code) === HTTP_STATUS.NOT_FOUND;
        const isBadRequest =
          (isAxiosError(error) && error.response?.status === HTTP_STATUS.BAD_REQUEST) ||
          Number((error as BackendError).code) === HTTP_STATUS.BAD_REQUEST;
        if (isNotFound || isBadRequest) {
          return {found: [], failed: [...chunkOfQualifiedUserIds]};
        }
        throw error;
      }
    };

    const responses = await Promise.all(chunksOfUserIds.map(getChunk));
    return responses.reduce<{found: APIClientUser[]; failed: QualifiedId[]}>(
      (acc, response) => {
        return {found: [...acc.found, ...response.found], failed: [...acc.failed, ...response.failed]};
      },
      {found: [], failed: []},
    );
  }

  // Replaces a deleted user name ("default") with the name from the local database.
  private replaceDeletedUserNameWithNameInDb(user: APIClientUser, localUser?: UserRecord): UserRecord {
    if (user.deleted !== true) {
      return user;
    }

    if (!isNullOrUndefined(localUser) && isNonEmptyString(localUser.name)) {
      return {
        ...user,
        name: localUser.name,
      };
    }

    return {...user, name: this.translate('deletedUser')};
  }

  private mapUserResponse(found: APIClientUser[], failed: QualifiedId[], dbUsers: UserRecord[]): User[] {
    const selfUser = this.userState.self();

    if (isNullOrUndefined(selfUser)) {
      throw new Error('Self user is not defined');
    }

    const selfDomain = selfUser.qualifiedId.domain;

    const failedToLoad = failed.map(userId => {
      // When a federated backend is unreachable, we try to load a user from the local database.
      const dbUserRecord = dbUsers?.find(user => {
        return matchQualifiedIds(user.qualified_id, userId);
      });

      if (!isNullOrUndefined(dbUserRecord) && !isNullOrUndefined(selfUser)) {
        return this.userMapper.mapUserFromJson(dbUserRecord, selfDomain);
      }

      // Otherwise, we generate placeholder users locally with some default values.
      return new User(userId.id, userId.domain, this.translate);
    });

    const mappedUsers = this.userMapper.mapUsersFromJson(found, selfDomain).concat(failedToLoad);

    if (this.teamState.isTeam()) {
      this.mapGuestStatus(mappedUsers);
    }
    return mappedUsers;
  }

  /**
   * Get users from the backend.
   *
   * @param userIds - the users to fetch from backend
   * @param raw - if true, the users will not be mapped to User entities
   */
  private async fetchUsers(userIds: QualifiedId[]): Promise<User[]> {
    const {found, failed} = await this.fetchRawUsers(userIds, this.userState.self().domain);
    const dbUsers = await this.userService.loadUsersFromDb();
    const users = this.mapUserResponse(found, failed, dbUsers);

    let fetchedUserEntities = this.saveUsers(users);
    // If there is a difference then we most likely have a case with a suspended user
    const isAllUserIds = userIds.length === fetchedUserEntities.length;
    if (!isAllUserIds) {
      fetchedUserEntities = this.addSuspendedUsers(userIds, fetchedUserEntities);
    }
    await this.getTeamMembersFromUsers(fetchedUserEntities);

    return fetchedUserEntities;
  }

  findUsersByIds(userIds: QualifiedId[]): User[] {
    return this.userState.users().filter(user => {
      return !isUndefined(
        userIds.find(userId => {
          return matchQualifiedIds(user.qualifiedId, userId);
        }),
      );
    });
  }

  /**
   * Load users from the local database without making a backend request.
   * Users that are no longer cached in IndexedDB are represented as deleted users.
   */
  readonly getUsersByIdsFromDb = async (userIds: QualifiedId[]): Promise<User[]> => {
    const storedUsers = await Promise.all(
      userIds.map(userId => {
        return this.userService.loadUserFromDb(userId);
      }),
    );
    const localDomain = this.userState.self().domain;

    return storedUsers.map((storedUser, index) => {
      if (isNullOrUndefined(storedUser) || !isNonEmptyString(storedUser.name)) {
        return this.createDeletedUser(userIds[index]);
      }

      return this.userMapper.mapUserFromJson(
        {
          ...storedUser,
          qualified_id: storedUser.qualified_id ?? userIds[index],
        },
        localDomain,
      );
    });
  };

  /**
   * Find a local user.
   */
  findUserById(userId: QualifiedId): User | undefined {
    return this.userState.users().find(knownUser => {
      return matchQualifiedIds(knownUser, userId);
    });
  }

  /**
   * Get self user from backend.
   */
  async getSelf(traceStates: TraceState[] = []): Promise<User> {
    try {
      traceStates.push({position: 'UserRepository.getSelf', vendor: 'webapp'});
      const userData = await this.selfService.getSelf(traceStates);
      const userEntity = this.userMapper.mapSelfUserFromJson(userData);
      this.saveUser(userEntity, true);
      await this.initMarketingConsent();
      return userEntity;
    } catch (error: unknown) {
      this.logger.error(`Unable to load self user: ${toError(error).message}`, {error});
      throw error;
    }
  }

  private async fetchUser(userId: QualifiedId): Promise<User> {
    const [userEntity] = await this.fetchUsers([userId]);
    return userEntity;
  }

  /**
   * Check for user locally and fetch it from the server otherwise.
   */
  async getUserById(userId: QualifiedId, {localOnly}: GetUserOptions = {}): Promise<User> {
    const user = this.findUserById(userId);
    if (!isNullOrUndefined(user)) {
      return user;
    }
    if (localOnly === true) {
      const deletedUser = new User(userId.id, userId.domain, this.translate);
      deletedUser.isDeleted = true;
      deletedUser.name(this.translate('deletedUser'));
      return deletedUser;
    }
    try {
      return this.fetchUser(userId);
    } catch (error: unknown) {
      const isNotFound = isErrorWithType(error) && error.type === UserError.TYPE.USER_NOT_FOUND;
      if (!isNotFound) {
        this.logger.warn(
          `Failed to find user with ID '${userId.id}' and domain '${userId.domain}': ${toError(error).message}`,
          {error},
        );
      }
      throw error;
    }
  }

  /**
   * Will refetch supported protocols for the given user and (if they changed) update the local user entity.
   * @param user - the user to fetch the supported protocols for
   */
  private async refreshUserSupportedProtocols(user: User): Promise<void> {
    try {
      const localSupportedProtocols = user.supportedProtocols();
      const supportedProtocols = await this.userService.getUserSupportedProtocols(user.qualifiedId);

      const haveSupportedProtocolsChanged =
        isNullOrUndefined(localSupportedProtocols) ||
        !(
          localSupportedProtocols.length === supportedProtocols.length &&
          [...localSupportedProtocols].every(protocol => {
            return supportedProtocols.includes(protocol);
          })
        );

      if (!haveSupportedProtocolsChanged) {
        return;
      }

      await this.updateUserSupportedProtocols(user.qualifiedId, supportedProtocols);
      this.emit('supportedProtocolsUpdated', {user, supportedProtocols});
    } catch (error: unknown) {
      this.logger.warn(`Failed to refresh supported protocols for user ${user.qualifiedId.id}`, {error});
    }
  }

  /**
   * Check for supported protocols on user entity locally, otherwise fetch them from the backend.
   * @param userId - the user to fetch the supported protocols for
   * @param forceRefetch - if true, the supported protocols will be fetched from the backend even if they are already stored locally
   */
  public async getUserSupportedProtocols(
    userId: QualifiedId,
    shouldRefreshUser = false,
  ): Promise<CONVERSATION_PROTOCOL[]> {
    const localUser = this.findUserById(userId);
    const localSupportedProtocols = localUser?.supportedProtocols();

    if (shouldRefreshUser && !isNullOrUndefined(localUser)) {
      // Trigger a refresh of the supported protocols in the background. No need to await for this one.
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.refreshUserSupportedProtocols(localUser);
      });
    }

    if (!isNullOrUndefined(localSupportedProtocols)) {
      return localSupportedProtocols;
    }

    try {
      const supportedProtocols = await this.userService.getUserSupportedProtocols(userId);

      //update local user entity with new supported protocols
      await this.updateUserSupportedProtocols(userId, supportedProtocols);
      return supportedProtocols;
    } catch (error: unknown) {
      if (!isNullOrUndefined(localSupportedProtocols)) {
        this.logger.warn(
          `Failed when fetching supported protocols of user ${userId.id}, using local supported protocols as fallback: `,
          {localSupportedProtocols},
        );
        return localSupportedProtocols;
      }

      this.logger.error(`Couldn't specify supported protocols of user ${userId.id}.`, {error});
      throw error;
    }
  }

  async getUserByHandle(fqn: QualifiedHandle): Promise<undefined | APIClientUser> {
    try {
      return await this.userService.getUserByFQN(fqn);
    } catch (error: unknown) {
      // When we search for a non-existent handle, the backend will return a HTTP 404, which tells us that there is no user with that handle.
      if (
        !isBackendError(error) ||
        (error.code !== HTTP_STATUS.NOT_FOUND && error.label !== BackendErrorLabel.FEDERATION_NOT_ALLOWED)
      ) {
        throw error;
      }
    }
    return undefined;
  }

  /**
   * Check for users locally and fetch them from the server otherwise.
   */
  async getUsersById(userIds: QualifiedId[] = [], {localOnly}: GetUserOptions = {}): Promise<User[]> {
    if (userIds.length === 0) {
      return [];
    }

    const allUsers = await Promise.all(
      userIds.map(userId => {
        return this.findUserById(userId) ?? userId;
      }),
    );
    const [knownUserEntities, unknownUserIds] = partition(allUsers, item => {
      return item instanceof User;
    }) as [User[], QualifiedId[]];

    if (localOnly === true || unknownUserIds.length === 0) {
      return knownUserEntities;
    }

    const userEntities = await this.fetchUsers(unknownUserIds);
    return knownUserEntities.concat(userEntities);
  }

  getUserListFromBackend(userIds: QualifiedId[]): Promise<UserDirectoryLookupResult> {
    return this.userService.getUsers(userIds);
  }

  /**
   * Is the user the logged in user?
   * @param isMe `true` if self user
   */
  private saveUser(userEntity: User, isMe: boolean = false): User {
    const user = this.findUserById(userEntity.qualifiedId);
    if (isNullOrUndefined(user)) {
      if (isMe) {
        userEntity.isMe = true;
        this.userState.self(userEntity);
      }
      this.userState.users.push(userEntity);
    }
    return userEntity;
  }

  /**
   * Save multiple users at once.
   * @returns Resolves with users passed as parameter
   */
  private saveUsers(userEntities: User[]): User[] {
    const newUsers = userEntities.filter(userEntity => {
      return isNullOrUndefined(this.findUserById(userEntity.qualifiedId));
    });
    this.userState.users.push(...newUsers);
    return userEntities;
  }

  /**
   * Update a local user from the backend by ID.
   */
  refreshUser = async (userId: QualifiedId): Promise<User> => {
    const [user] = await this.refreshUsers([userId]);
    return user;
  };

  async refreshUsers(userIds: QualifiedId[]): Promise<Promise<User>[]> {
    const {found: users} = await this.fetchRawUsers(userIds, this.userState.self().domain);
    return users.map(user => {
      return this.updateSavedUser(user);
    });
  }

  /**
   * Refresh all known users (in local state) from the backend.
   */
  public readonly refreshAllKnownUsers = async (): Promise<void> => {
    const userIds = this.userState.users().map(user => {
      return user.qualifiedId;
    });
    this.fireAndForgetInvoker.fireAndForget(async () => {
      const userUpdates = await this.refreshUsers(userIds);
      for (const userUpdate of userUpdates) {
        this.fireAndForgetInvoker.fireAndForget(() => {
          return userUpdate;
        });
      }
    });
  };

  /**
   * Will update user entity with provided list of supportedProtocols.
   * @param userId - id of the user to update
   * @param supportedProtocols - an array of new supported protocols
   */
  async updateUserSupportedProtocols(userId: QualifiedId, supportedProtocols: CONVERSATION_PROTOCOL[]): Promise<User> {
    return this.updateUser(userId, {supported_protocols: supportedProtocols});
  }

  public async getAllSelfClients(): Promise<RegisteredClient[]> {
    return this.clientRepository.getAllSelfClients();
  }

  /**
   * will update the local user with fresh data from backend
   * @param user user data from backend
   */
  private async updateSavedUser(user: APIClientUser): Promise<User> {
    const localUserEntity = this.findUserById(generateQualifiedId(user));
    if (isNullOrUndefined(localUserEntity)) {
      // If the user could not be found locally, we will get it and save it locally
      return this.getUserById(user.qualified_id);
    }
    const updatedUser = this.userMapper.updateUserFromObject(localUserEntity, user, this.userState.self().domain);
    const {qualifiedId: userId} = updatedUser;

    // update the user in db
    await this.updateUser(userId, user);

    if (this.teamState.isTeam()) {
      this.mapGuestStatus([updatedUser]);
    }
    if (!isNullOrUndefined(updatedUser) && this.teamState.isInTeam(updatedUser) && updatedUser.isDeleted) {
      amplify.publish(WebAppEvents.TEAM.MEMBER_LEAVE, updatedUser.teamId, userId);
    }
    return updatedUser;
  }

  private findMatchingUser(userId: QualifiedId, userEntities: User[]): User | undefined {
    return userEntities.find(userEntity => {
      return matchQualifiedIds(userEntity, userId);
    });
  }

  private createDeletedUser(userId: QualifiedId): User {
    const userEntity = new User(userId.id, userId.domain, this.translate);
    userEntity.isDeleted = true;
    userEntity.name(this.translate('nonexistentUser'));
    return userEntity;
  }

  /**
   * Add user entities for suspended users.
   * @returns User entities
   */
  private addSuspendedUsers(userIds: QualifiedId[], userEntities: User[]): User[] {
    for (const userId of userIds) {
      const matchingUserIds = this.findMatchingUser(userId, userEntities);

      if (isNullOrUndefined(matchingUserIds)) {
        userEntities.push(this.createDeletedUser(userId));
      }
    }
    return userEntities;
  }

  /**
   * Change the accent color.
   */
  async changeAccentColor(accentId: AccentColorID): Promise<User> {
    await this.selfService.putSelf({accent_id: accentId} as any);
    return this.updateUser(this.userState.self().qualifiedId, {accent_id: accentId});
  }

  /**
   * Change name.
   */
  async changeName(name: string): Promise<User> {
    await this.selfService.putSelf({name});
    return this.updateUser(this.userState.self().qualifiedId, {name});
  }

  async changeEmail(email: string): Promise<void> {
    return this.selfService.putSelfEmail(email);
  }

  /**
   * Change username.
   */
  async changeUsername(username: string): Promise<User> {
    if (username.length >= UserRepository.CONFIG.MINIMUM_USERNAME_LENGTH) {
      try {
        await this.selfService.putSelfHandle(username);
        return await this.updateUser(this.userState.self().qualifiedId, {handle: username});
      } catch (error: unknown) {
        if (isErrorWithCode(error) && [HTTP_STATUS.CONFLICT, HTTP_STATUS.BAD_REQUEST].includes(error.code)) {
          throw new UserError(UserError.TYPE.USERNAME_TAKEN, UserError.MESSAGE.USERNAME_TAKEN);
        }
        throw new UserError(UserError.TYPE.REQUEST_FAILURE, UserError.MESSAGE.REQUEST_FAILURE);
      }
    }

    throw new UserError(UserError.TYPE.INVALID_UPDATE, UserError.MESSAGE.INVALID_UPDATE);
  }

  /**
   * Verify a user handle against the backend.
   * @returns handle User handle to verify
   */
  async verifyUserHandle(handle: string): Promise<string> {
    try {
      await this.userService.checkUserHandle(handle);
      throw new UserError(UserError.TYPE.USERNAME_TAKEN, UserError.MESSAGE.USERNAME_TAKEN);
    } catch (error: unknown) {
      const errorCode = isAxiosError(error) ? error.response?.status : undefined;

      if (errorCode === HTTP_STATUS.NOT_FOUND) {
        return handle;
      }

      if (errorCode === HTTP_STATUS.BAD_REQUEST) {
        throw new UserError(UserError.TYPE.USERNAME_TAKEN, UserError.MESSAGE.USERNAME_TAKEN);
      }

      throw new UserError(UserError.TYPE.REQUEST_FAILURE, UserError.MESSAGE.REQUEST_FAILURE);
    }
  }

  /**
   * Change the profile image.
   */
  async changePicture(picture: File): Promise<User> {
    try {
      const selfUser = this.userState.self();
      const {previewImageKey, mediumImageKey} = await this.assetRepository.uploadProfileImage(picture);
      const assets: APIClientUserAsset[] = [
        {domain: previewImageKey.domain, key: previewImageKey.key, size: APIClientUserAssetType.PREVIEW, type: 'image'},
        {domain: mediumImageKey.domain, key: mediumImageKey.key, size: APIClientUserAssetType.COMPLETE, type: 'image'},
      ];
      await this.selfService.putSelf({assets, picture: []} as any);
      return await this.updateUser(selfUser.qualifiedId, {assets});
    } catch (error: unknown) {
      throw new Error(`Error during profile image upload: ${toError(error).message}`);
    }
  }

  mapGuestStatus(userEntities = this.userState.users()): void {
    const selfTeamId = this.userState.self().teamId;
    userEntities.forEach(userEntity => {
      if (!userEntity.isMe && isNonEmptyString(selfTeamId)) {
        const isTeamMember = this.teamState.isInTeam(userEntity);
        const isGuest = !userEntity.isService && !isTeamMember;
        userEntity.isGuest(isGuest);
        userEntity.isTeamMember(isTeamMember);
      }
    });
  }

  private async initMarketingConsent(): Promise<void> {
    if (!Config.getConfig().FEATURE.CHECK_CONSENT) {
      this.logger.warn(
        `Consent check feature is disabled. Defaulting to '${this.propertyRepository.getPreference(PROPERTIES_TYPE.PRIVACY.MARKETING_CONSENT)}'`,
      );
      return;
    }

    try {
      const consents = await this.selfService.getSelfConsent();
      for (const {type: consentType, value: consentValue} of consents) {
        const isMarketingConsent = consentType === ConsentType.MARKETING;
        if (isMarketingConsent) {
          const hasGivenConsent = consentValue === ConsentValue.GIVEN;
          await this.propertyRepository.updateProperty(PROPERTIES_TYPE.PRIVACY.MARKETING_CONSENT, hasGivenConsent);
          return;
        }
      }
    } catch (error: unknown) {
      this.logger.warn(`Failed to retrieve marketing consent: ${toError(error).message}`, {error});
    }
  }
}
