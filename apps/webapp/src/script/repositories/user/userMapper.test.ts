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

/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {UserAsset, UserAssetType} from '../../apiClient/user/userAsset';

import {Availability} from '@wireapp/protocol-messaging';

import {User} from '../entity/user/user';
import {ACCENT_ID} from '../../config';
import {serverTimeHandler} from '../../time/serverTimeHandler';
import {entities, payload} from '../../../../test/api/payloads';
import {translate} from '../../util/localizerUtil/translate';
import {createUuid} from '../../util/uuid';

import {UserMapper} from './userMapper';
import type {UserRecord} from '../storage/record/userRecord';
import {translateForTest} from '../../util/test/translateForTest';

describe('User Mapper', () => {
  const mapper = new UserMapper(serverTimeHandler, translate);

  let self_user_payload: any = null;

  beforeEach(() => {
    self_user_payload = JSON.parse(JSON.stringify(payload.self.get));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('mapUserFromJson', () => {
    it('can convert JSON into a single user entity', () => {
      const user_et = mapper.mapUserFromJson(self_user_payload, '');

      expect(user_et.email()).toBe('jd@wire.com');
      expect(user_et.name()).toBe('John Doe');
      expect(user_et.isMe).toBeFalsy();
      expect(user_et.accent_id()).toBe(ACCENT_ID.BLUE);
    });

    it.each([
      ['local.test', false],
      ['federated.test', true],
    ])('can detect if a user is a federated user (%s)', (domain, expected) => {
      const user = mapper.mapUserFromJson(
        {
          id: 'id',
          locale: '',
          name: 'user',
          qualified_id: {domain: domain, id: 'id'},
        } as unknown as UserRecord,
        'local.test',
      );

      expect(user.isFederated).toBe(expected);
    });

    // @SF.Federation @SF.Separation @TSFI.UserInterface @S0.2
    it('Detects that user is not in the team if teamId is the same but domain is different', () => {
      const teamId = 'team1';

      const user = mapper.mapUserFromJson(
        {
          id: 'id',
          name: 'guest',
          qualified_id: {domain: 'otherdomain.test', id: 'id'},
          team: teamId,
        } as unknown as UserRecord,
        'local.domain',
      );

      expect(user.isFederated).toBe(true);
    });

    it('can convert users with profile images marked as non public', () => {
      self_user_payload.picture[0].info.public = false;
      self_user_payload.picture[1].info.public = false;
      const user_et = mapper.mapUserFromJson(self_user_payload, '');

      expect(user_et.name()).toBe('John Doe');
    });

    it('will return default accent color if null/undefined', () => {
      self_user_payload.accent_id = null;
      const user_et = mapper.mapUserFromJson(self_user_payload, '');

      expect(user_et.name()).toBe('John Doe');
      expect(user_et.accent_id()).toBe(ACCENT_ID.BLUE);
    });

    it('will return default accent color if backend returns 0', () => {
      self_user_payload.accent_id = 0;
      const user_et = mapper.mapUserFromJson(self_user_payload, '');

      expect(user_et.name()).toBe('John Doe');
      expect(user_et.accent_id()).toBe(ACCENT_ID.BLUE);
    });
  });

  describe('mapSelfUserFromJson', () => {
    it('can convert JSON into a single user entity', () => {
      const user_et = mapper.mapSelfUserFromJson(self_user_payload);

      expect(user_et.email()).toBe('jd@wire.com');
      expect(user_et.name()).toBe('John Doe');
      expect(user_et.isMe).toBeTruthy();
      expect(user_et.locale).toBe('en');
      expect(user_et.accent_id()).toBe(ACCENT_ID.BLUE);
    });
  });

  describe('mapUsersFromJson', () => {
    it('can convert JSON into multiple user entities', () => {
      const user_ets = mapper.mapUsersFromJson(payload.users.get.many, '');

      expect(user_ets.length).toBe(2);
      expect(user_ets[0].email()).toBe('jd@wire.com');
      expect(user_ets[1].name()).toBe('Jane Roe');
    });

    it('returns an empty array if input was undefined', () => {
      const user_ets = mapper.mapUsersFromJson(undefined as unknown as UserRecord[], '');

      expect(user_ets).toBeDefined();
      expect(user_ets.length).toBe(0);
    });

    it('returns an empty array if input was an empty array', () => {
      const user_ets = mapper.mapUsersFromJson([], '');

      expect(user_ets).toBeDefined();
      expect(user_ets.length).toBe(0);
    });
  });

  describe('updateUserFromObject', () => {
    it('can update the accent color', () => {
      const user_et = new User('', '', translateForTest);
      user_et.id = entities.user.john_doe.id;
      const data = {accent_id: 1, id: entities.user.john_doe.id};
      const updated_user_et = mapper.updateUserFromObject(user_et, data, '');

      expect(updated_user_et.accent_id()).toBe(ACCENT_ID.BLUE);
    });

    it('can update the user name', () => {
      const user_et = new User('', '', translateForTest);
      user_et.id = entities.user.john_doe.id;
      const data = {id: entities.user.john_doe.id, name: entities.user.jane_roe.name};
      const updated_user_et = mapper.updateUserFromObject(user_et, data, '');

      expect(updated_user_et.name()).toBe(entities.user.jane_roe.name);
    });

    it('can update the user handle', () => {
      const user_et = new User('', '', translateForTest);
      user_et.id = entities.user.john_doe.id;
      const data = {handle: entities.user.jane_roe.handle, id: entities.user.john_doe.id};
      const updated_user_et = mapper.updateUserFromObject(user_et, data, '');

      expect(updated_user_et.username()).toBe(entities.user.jane_roe.handle);
    });

    it('marks the user as pending onboarding when they are not contactable', () => {
      const userEntity = new User('', '', translateForTest);
      userEntity.id = entities.user.john_doe.id;
      const data: Partial<UserRecord> = {contact_status: {state: 'non-contactable'}, id: userEntity.id};
      mapper.updateUserFromObject(userEntity, data, '');

      expect(userEntity.isPendingOnboarding()).toBe(true);
    });

    it('clears the pending onboarding state when the user becomes contactable', () => {
      const userEntity = new User('', '', translateForTest);
      userEntity.id = entities.user.john_doe.id;
      userEntity.isPendingOnboarding(true);
      const data: Partial<UserRecord> = {contact_status: {state: 'contactable'}, id: userEntity.id};
      mapper.updateUserFromObject(userEntity, data, '');

      expect(userEntity.isPendingOnboarding()).toBe(false);
    });

    it('keeps the pending onboarding state when the contact status is missing', () => {
      const userEntity = new User('', '', translateForTest);
      userEntity.id = entities.user.john_doe.id;
      userEntity.isPendingOnboarding(true);
      const data = {id: userEntity.id, name: entities.user.jane_roe.name};
      mapper.updateUserFromObject(userEntity, data, '');

      expect(userEntity.isPendingOnboarding()).toBe(true);
    });

    it("converts user's expiration date to local timestamp", () => {
      const userEntity = new User('', '', translateForTest);
      userEntity.id = entities.user.john_doe.id;
      const expirationDate = new Date('2018-10-16T09:16:41.294Z');
      const adjustedExpirationDate = new Date('2018-10-16T09:16:59.294Z');
      const originalTimeOffset = serverTimeHandler.timeOffset();

      vi.spyOn(mapper['serverTimeHandler'], 'toLocalTimestamp').mockReturnValue(adjustedExpirationDate.getTime());
      vi.spyOn(userEntity, 'setGuestExpiration').mockImplementation(timestamp => {
        expect(timestamp).toEqual(adjustedExpirationDate.getTime());
      });

      try {
        const data = {expires_at: expirationDate.toISOString(), id: userEntity.id};
        mapper.updateUserFromObject(userEntity, data, '');

        expect(mapper['serverTimeHandler'].toLocalTimestamp).not.toHaveBeenCalledWith();
        mapper['serverTimeHandler'].timeOffset(10);

        expect(mapper['serverTimeHandler'].toLocalTimestamp).toHaveBeenCalledWith(expirationDate.getTime());
      } finally {
        mapper['serverTimeHandler'].timeOffset(originalTimeOffset);
      }
    });

    it('cannot update the user name of a wrong user', () => {
      const user_et = new User('', '', translateForTest);
      user_et.id = entities.user.john_doe.id;
      const data = {id: entities.user.jane_roe.id, name: entities.user.jane_roe.name};
      const functionCall = (): User => {
        return mapper.updateUserFromObject(user_et, data, '');
      };

      expect(functionCall).toThrow();
    });

    it.each([
      [Availability.Type.AVAILABLE, Availability.Type.NONE],
      [Availability.Type.NONE, Availability.Type.AVAILABLE],
    ])('updates the availability (from %s to %s)', (from, to) => {
      const user = new User('', '', translateForTest);
      user.availability(from);
      mapper.updateUserFromObject(user, {availability: to}, '');
      expect(user.availability()).toBe(to);
    });

    it('can update user with assets', async () => {
      const user_et = new User('', '', translateForTest);
      user_et.id = entities.user.john_doe.id;
      const previewPictureResourceUpdate = Promise.withResolvers<void>();
      const mediumPictureResourceUpdate = Promise.withResolvers<void>();
      const previewPictureSubscription = user_et.previewPictureResource.subscribe(() => {
        previewPictureResourceUpdate.resolve();
      });
      const mediumPictureSubscription = user_et.mediumPictureResource.subscribe(() => {
        mediumPictureResourceUpdate.resolve();
      });
      const data = {
        assets: [
          {key: createUuid(), size: UserAssetType.PREVIEW, type: 'image' as UserAsset['type']},
          {key: createUuid(), size: UserAssetType.COMPLETE, type: 'image' as UserAsset['type']},
        ],
        id: entities.user.john_doe.id,
        name: entities.user.jane_roe.name,
      };

      try {
        const updated_user_et = mapper.updateUserFromObject(user_et, data, '');

        expect(updated_user_et.previewPictureResource()).toBeDefined();
        expect(updated_user_et.mediumPictureResource()).toBeDefined();
        await Promise.all([previewPictureResourceUpdate.promise, mediumPictureResourceUpdate.promise]);
      } finally {
        previewPictureSubscription.dispose();
        mediumPictureSubscription.dispose();
      }
    });
  });
});
