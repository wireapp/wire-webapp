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

import {StatusCodes} from 'http-status-codes';
import {describe, expect, it} from 'vitest';

import {getCallGuestsErrorKey, getInvitableUsers} from './callGuestsModalUtil';

import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';

function createUser(id: string, name: string): User {
  const user = new User(id, 'wire.example', translateForTest);
  user.name(name);
  return user;
}

describe('callGuestsModalUtil', () => {
  describe('getInvitableUsers', () => {
    const selfUser = createUser('self', 'Self');
    selfUser.isMe = true;
    const peer = createUser('peer', 'Peer');
    const guest = createUser('guest', 'Guest');
    const candidate = createUser('candidate', 'Candidate');
    const users = [selfUser, peer, guest, candidate];
    const guests = [
      {
        qualified_id: guest.qualifiedId,
        inviter: peer.qualifiedId,
        created_at: '2026-12-22T10:00:00.000Z',
        expires_at: '2026-12-22T11:00:00.000Z',
      },
    ];

    it('excludes the self user, the conversation members and the current guests', () => {
      expect(getInvitableUsers({users, conversationUsers: [peer], guests, query: ''})).toEqual([candidate]);
    });

    it('filters by name', () => {
      expect(getInvitableUsers({users, conversationUsers: [], guests: [], query: '  pe '})).toEqual([peer]);
    });
  });

  describe('getCallGuestsErrorKey', () => {
    it('explains a reached limit', () => {
      const error = new BackendError('limit', BackendErrorLabel.TOO_MANY_CALL_GUESTS, StatusCodes.CONFLICT);
      expect(getCallGuestsErrorKey(error)).toBe('callGuestsErrorLimitReached');
    });

    it('explains a disabled feature', () => {
      const error = new BackendError('disabled', BackendErrorLabel.CALL_INVITATIONS_DISABLED, StatusCodes.FORBIDDEN);
      expect(getCallGuestsErrorKey(error)).toBe('callGuestsInvitationsDisabled');
    });

    it('does not reveal any detail of other failures', () => {
      expect(getCallGuestsErrorKey(new Error('database at 10.0.0.1 is down'))).toBe('callGuestsErrorGeneric');
    });
  });
});
