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

/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import {User} from '../../repositories/entity/user/user';
import type {TeamState} from '../../repositories/team/teamState';
import type {UserState} from '../../repositories/user/userState';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {translateForTest} from '../../util/test/translateForTest';

import {getScheduleMeetingParticipantPool} from './getScheduleMeetingParticipantPool';
import {describe, expect, it} from 'vitest';

function createUser(qualifiedId: QualifiedId, name: string): User {
  const user = new User(qualifiedId.id, qualifiedId.domain, translateForTest);
  user.name(name);

  return user;
}

describe('getScheduleMeetingParticipantPool', () => {
  it('returns only team members when the host is on a team', () => {
    const teamMember = createUser({id: 'team-member', domain: 'wire.example'}, 'Team Member');
    const connectedContact = createUser({id: 'connected-contact', domain: 'wire.example'}, 'External Contact');

    const teamState = {
      isTeam: () => {
        return true;
      },
      teamMembers: () => {
        return [teamMember];
      },
      teamUsers: () => {
        return [teamMember, connectedContact];
      },
    } as unknown as TeamState;

    const userState = {
      connectedUsers: () => {
        return [connectedContact];
      },
    } as unknown as UserState;

    const participants = getScheduleMeetingParticipantPool(userState, teamState);

    expect(participants).toEqual([teamMember]);
  });

  it('returns connected users when the host is not on a team', () => {
    const connectedContact = createUser({id: 'connected-contact', domain: 'wire.example'}, 'Connected Contact');

    const teamState = {
      isTeam: () => {
        return false;
      },
      teamMembers: () => {
        return [];
      },
    } as unknown as TeamState;

    const userState = {
      connectedUsers: () => {
        return [connectedContact];
      },
    } as unknown as UserState;

    const participants = getScheduleMeetingParticipantPool(userState, teamState);

    expect(participants).toEqual([connectedContact]);
  });
});
