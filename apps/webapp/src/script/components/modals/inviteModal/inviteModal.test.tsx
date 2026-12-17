/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/reactTestSetup';

import {render, screen, waitFor} from '@testing-library/react';

import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';

import {InviteModal} from './inviteModal';
import {describe, expect, it} from 'vitest';

describe('InviteModal', () => {
  it('proper render invite modal text', async () => {
    const userName = 'janek';
    const user = new User('', '', translateForTest);

    user.username(userName);

    render(<InviteModal translate={translateForTest} selfUser={user} />);

    const textarea = screen.getByRole('textbox');
    await waitFor(() => {
      return expect((textarea as HTMLTextAreaElement).value).toBe('inviteMessage');
    });
  });
});
