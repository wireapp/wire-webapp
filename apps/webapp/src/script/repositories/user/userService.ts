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

import {isNan, isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import type {QualifiedHandle} from '../../apiClient/user/qualifiedHandle';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {User as APIClientUser} from '../../apiClient/user/user';
import type {UserService as CoreUserService} from '../../core/user/userService';
import {APIClient} from '../../service/apiClientSingleton';
import {Core} from '../../service/coreSingleton';
import {constructUserPrimaryKey} from '../../util/storageUtil';
import type {UserRecord} from '../storage/record/userRecord';
import {StorageSchemata} from '../storage/storageSchemata';
import {StorageService} from '../storage/storageService';

const TEAM_MEMBER_ROLES_KEY = 'z.storage.StorageKey.TEAM.MEMBER_ROLES';

export type StoredTeamMemberRoles<Role extends string = string> = {
  roles: Record<string, Role>;
  inviters: Record<string, string>;
};

type UserDirectoryLookupResult = {
  found: APIClientUser[];
  failed?: QualifiedId[];
  not_found?: QualifiedId[];
};

export class UserService {
  private readonly USER_STORE_NAME: string;

  constructor(
    private readonly storageService = container.resolve(StorageService),
    private readonly apiClient = container.resolve(APIClient),
    private readonly core = container.resolve(Core),
  ) {
    this.USER_STORE_NAME = StorageSchemata.OBJECT_STORE.USERS;
  }

  private get coreUserService(): CoreUserService {
    const userService = this.core.service?.user;

    if (isNullOrUndefined(userService)) {
      throw new Error('User service not available');
    }

    return userService;
  }

  //##############################################################################
  // Database interactions
  //##############################################################################

  /**
   * Loads user states from the local database.
   * @todo There might be more keys which are returned by this function
   * @returns Resolves with all the stored user states
   */
  loadUsersFromDb(): Promise<UserRecord[]> {
    return this.storageService.getAll<UserRecord>(this.USER_STORE_NAME);
  }

  /**
   * Loads user from the local database
   * @returns Resolves to the stored user, if it does not exists resolves to undefined
   */
  loadUserFromDb(qualifiedId: QualifiedId): Promise<UserRecord | undefined> {
    const primaryKey = constructUserPrimaryKey(qualifiedId);

    return this.storageService.load<UserRecord>(this.USER_STORE_NAME, primaryKey);
  }

  /**
   * Will remove all the non-qualified entries in the DB
   */
  async clearNonQualifiedUsers(): Promise<UserRecord[]> {
    const keys = await this.storageService.readAllPrimaryKeys(this.USER_STORE_NAME);
    const nonQualifiedKeys = keys.filter(key => {
      return !key.includes('@');
    });
    const deletedEntries = [];
    for (const key of nonQualifiedKeys) {
      const entry = await this.storageService.load<UserRecord>(this.USER_STORE_NAME, key);
      if (!isNullOrUndefined(entry)) {
        deletedEntries.push(entry);
        await this.storageService.delete(this.USER_STORE_NAME, key);
      }
    }
    return deletedEntries;
  }

  async removeUserFromDb(user: {id: string; domain: string}): Promise<void> {
    const primaryKey = constructUserPrimaryKey(user);
    await this.storageService.delete(this.USER_STORE_NAME, primaryKey);
  }

  loadTeamMemberRolesFromDb<Role extends string>(): Promise<StoredTeamMemberRoles<Role> | undefined> {
    return this.storageService.load<StoredTeamMemberRoles<Role>>(
      StorageSchemata.OBJECT_STORE.AMPLIFY,
      TEAM_MEMBER_ROLES_KEY,
    );
  }

  async saveTeamMemberRolesInDb(teamMemberRoles: StoredTeamMemberRoles): Promise<void> {
    await this.storageService.save(StorageSchemata.OBJECT_STORE.AMPLIFY, TEAM_MEMBER_ROLES_KEY, teamMemberRoles);
  }

  /**
   * Saves a user entity in the local database.
   * @returns Resolves with the conversation entity
   */
  async saveUserInDb(user: UserRecord): Promise<void> {
    const primaryKey = constructUserPrimaryKey(user.qualified_id);

    await this.storageService.save(this.USER_STORE_NAME, primaryKey, user);
  }

  async updateUser(userId: QualifiedId, updates: Partial<UserRecord>): Promise<void> {
    const primaryKey = constructUserPrimaryKey(userId);
    const hasBeenUpdated = await this.storageService.update(this.USER_STORE_NAME, primaryKey, updates);
    if (hasBeenUpdated === 0 || isNan(hasBeenUpdated)) {
      // If the user could not be found, create an entry for it
      await this.storageService.save(this.USER_STORE_NAME, primaryKey, {id: userId.id, ...updates});
    }
  }

  //##############################################################################
  // Backend interactions
  //##############################################################################

  /**
   * Check if a username exists.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/users/checkUserHandle
   */
  checkUserHandle(handle: string): Promise<void> {
    return this.apiClient.api.user.headHandle(handle);
  }

  async getUserByFQN({domain, handle}: QualifiedHandle): Promise<APIClientUser> {
    if (isNonEmptyString(domain)) {
      return this.apiClient.api.user.getUserByHandle({
        domain,
        handle,
      });
    }
    const {user: userId} = await this.apiClient.api.user.getHandle(handle);
    return this.apiClient.api.user.getUser(userId);
  }

  /**
   * Get a set of users for the given usernames.
   *
   * @example ['0bb84213-8cc2-4bb1-9e0b-b8dd522396d5', '15ede065-72b3-433a-9917-252f076ed031']
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/users/checkUserHandles
   */
  checkUserHandles(usernames: string[], amount: number = 1): Promise<string[]> {
    return this.apiClient.api.user.postHandles({
      handles: usernames,
      return: amount,
    });
  }

  /**
   * Get a set of users.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/users/users
   * @example ['0bb84213-8cc2-4bb1-9e0b-b8dd522396d5', '15ede065-72b3-433a-9917-252f076ed031']
   */
  async getUsers(userIds: QualifiedId[]): Promise<UserDirectoryLookupResult> {
    if (userIds.length === 0) {
      return {found: []};
    }
    return this.apiClient.api.user.postListUsers({qualified_ids: userIds});
  }

  /**
   * Get a user by ID.
   *
   * @see https://staging-nginz-https.zinfra.io/swagger-ui/#!/users/user
   */
  getUser(userId: QualifiedId): Promise<APIClientUser> {
    return this.apiClient.api.user.getUser(userId);
  }

  /**
   * Get the list of user's supported protocols.
   */
  public async getUserSupportedProtocols(userId: QualifiedId): Promise<CONVERSATION_PROTOCOL[]> {
    return this.coreUserService.getUserSupportedProtocols(userId);
  }
}
