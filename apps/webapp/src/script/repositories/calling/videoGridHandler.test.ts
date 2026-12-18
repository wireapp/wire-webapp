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

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {getGrid, updateVideoGrid} from './videoGridHandler';
import {Call} from './call';
import {CALL_TYPE, CONV_TYPE} from '@wireapp/avs';
import {createMediaDevicesHandlerForTest} from '../../repositories/media/testSupport/mediaDevicesHandlerTestSupport';
import {User} from '../entity/user/user';
import {createUuid} from '../../util/uuid';
import {Conversation} from '../entity/conversation';
import {Participant} from './participant';
import {translateForTest} from '../../util/test/translateForTest';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

describe('videoGridHandler', () => {
  registerCallCanvasContextForTest({afterEach, beforeEach});

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createCall = (): Call => {
    const selfUser = new User(createUuid(), '', translateForTest);

    return new Call(
      {domain: '', id: ''},
      new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      CONV_TYPE.CONFERENCE,
      new Participant(selfUser, ''),
      CALL_TYPE.NORMAL,
      createMediaDevicesHandlerForTest(),
    );
  };

  const createParticipant = (name: string): Participant => {
    const user = new User(createUuid(), '', translateForTest);
    user.name(name);

    return new Participant(user, `client-${name}`);
  };

  describe('getGrid', () => {
    it('does not crash when call is undefined', () => {
      let result;

      expect(() => {
        result = getGrid(undefined);
      }).not.toThrow();

      expect(result).toEqual({
        grid: [],
        thumbnail: null,
      });
    });

    it('returns remote participants and self thumbnail for 1:1 call', () => {
      const call = createCall();

      const selfParticipant = createParticipant('self');
      const remoteParticipant = createParticipant('remote');

      vi.spyOn(call, 'participants').mockReturnValue([selfParticipant, remoteParticipant]);
      vi.spyOn(call, 'getRemoteParticipants').mockReturnValue([remoteParticipant]);
      vi.spyOn(call, 'getSelfParticipant').mockReturnValue(selfParticipant);

      expect(getGrid(call)).toEqual({
        grid: [remoteParticipant],
        thumbnail: selfParticipant,
      });
    });

    it('returns current page participants for group call', () => {
      const call = createCall();

      const participantA = createParticipant('a');
      const participantB = createParticipant('b');
      const participantC = createParticipant('c');

      const page0 = [participantA];
      const page1 = [participantB];

      vi.spyOn(call, 'participants').mockReturnValue([participantA, participantB, participantC]);
      vi.spyOn(call, 'pages').mockReturnValue([page0, page1]);
      vi.spyOn(call, 'currentPage').mockReturnValue(1);

      expect(getGrid(call)).toEqual({
        grid: page1,
        thumbnail: null,
      });
    });

    it('returns empty grid if current page index is out of bounds', () => {
      const call = createCall();

      const participantA = createParticipant('a');
      const participantB = createParticipant('b');
      const participantC = createParticipant('c');

      vi.spyOn(call, 'participants').mockReturnValue([participantA, participantB, participantC]);
      vi.spyOn(call, 'pages').mockReturnValue([]);
      vi.spyOn(call, 'currentPage').mockReturnValue(5);

      expect(getGrid(call)).toEqual({
        grid: [],
        thumbnail: null,
      });
    });

    it('treats missing participants as group call fallback path', () => {
      const call = createCall();

      const fallbackParticipant = createParticipant('fallback');

      vi.spyOn(call, 'participants').mockReturnValue(undefined as unknown as Participant[]);
      vi.spyOn(call, 'pages').mockReturnValue([[fallbackParticipant]]);
      vi.spyOn(call, 'currentPage').mockReturnValue(0);

      expect(getGrid(call)).toEqual({
        grid: [fallbackParticipant],
        thumbnail: null,
      });
    });
  });

  describe('updateVideoGrid', () => {
    it('does nothing when call is undefined', () => {
      const setGrid = vi.fn();

      expect(() => {
        return updateVideoGrid(undefined, setGrid);
      }).not.toThrow();

      expect(setGrid).not.toHaveBeenCalled();
    });

    it('updates pages and sets the latest grid', () => {
      const call = createCall();

      const participantA = createParticipant('a');
      const participantB = createParticipant('b');
      const participantC = createParticipant('c');

      const grid = [participantA];

      vi.spyOn(call, 'updatePages').mockImplementation(vi.fn());
      vi.spyOn(call, 'participants').mockReturnValue([participantA, participantB, participantC]);
      vi.spyOn(call, 'pages').mockReturnValue([grid]);
      vi.spyOn(call, 'currentPage').mockReturnValue(0);

      const setGrid = vi.fn();

      updateVideoGrid(call, setGrid);

      expect(call.updatePages).toHaveBeenCalled();

      expect(setGrid).toHaveBeenCalledWith({
        grid,
        thumbnail: null,
      });
    });
  });
});
