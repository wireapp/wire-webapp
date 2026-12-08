/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {beforeEach, describe, expect, it, vi} from 'vitest';

import {RichProfileRepository} from '../../../src/script/repositories/user/richProfileRepository';
import {createUuid} from '../../../src/script/util/uuid';

describe('RichProfileRepository', () => {
  let richProfileRepository;

  beforeEach(() => {
    richProfileRepository = new RichProfileRepository();
  });

  describe('getUserRichProfile', () => {
    it("fetches the user's rich profile if it is not already in cache", () => {
      const userId = createUuid();
      const response = [];
      vi.spyOn(richProfileRepository.apiClient.api.user, 'getRichInfo').mockReturnValue(Promise.resolve(response));

      return richProfileRepository.getUserRichProfile(userId).then(richProfile => {
        expect(richProfileRepository.apiClient.api.user.getRichInfo).toHaveBeenCalledTimes(1);
        expect(richProfile).toBe(response);
      });
    });
  });
});
