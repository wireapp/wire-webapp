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

import type {CRUDEngine} from '../../storage/engine/crudEngine';
import {expect} from 'vitest';

const TABLE_NAME = 'the-simpsons';

export const deleteSpec = {
  'deletes a record.': async (engine: CRUDEngine) => {
    const homer = {
      entity: {
        firstName: 'Homer',
        lastName: 'Simpson',
      },
      primaryKey: 'homer-simpson',
    };

    const lisa = {
      entity: {
        firstName: 'Lisa',
        lastName: 'Simpson',
      },
      primaryKey: 'lisa-simpson',
    };

    const marge = {
      entity: {
        firstName: 'Marge',
        lastName: 'Simpson',
      },
      primaryKey: 'marge-simpson',
    };

    const expectedRemainingEntities = 2;

    await Promise.all([
      engine.create(TABLE_NAME, homer.primaryKey, homer.entity),
      engine.create(TABLE_NAME, lisa.primaryKey, lisa.entity),
      engine.create(TABLE_NAME, marge.primaryKey, marge.entity),
    ]);
    await engine.delete(TABLE_NAME, lisa.primaryKey);
    const primaryKeys = await engine.readAllPrimaryKeys(TABLE_NAME);
    expect(primaryKeys.length).toBe(expectedRemainingEntities);
    expect(primaryKeys.includes(homer.primaryKey)).toBeTruthy();
    expect(primaryKeys.includes(marge.primaryKey)).toBeTruthy();
  },
  'returns the primary key of a deleted record.': async (engine: CRUDEngine) => {
    const PRIMARY_KEY = 'primary-key';

    const entity = {
      some: 'value',
    };

    const primaryKey = await engine.create(TABLE_NAME, PRIMARY_KEY, entity);
    const deletedKey = await engine.delete(TABLE_NAME, primaryKey);
    expect(deletedKey).toBe(PRIMARY_KEY);
  },
};
