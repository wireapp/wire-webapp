/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {fireEvent, render} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import '../../../../test/runnerFixtures/groupVideoGrid.mocks';

import {CALL_TYPE, VIDEO_STATE} from '@wireapp/avs';

import {Call} from '../../repositories/calling/call';
import {Participant} from '../../repositories/calling/participant';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {backgroundEffectsStore} from '../../repositories/media/useBackgroundEffectsStore';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {translate} from '../../util/localizerUtil/translate';

import {GroupVideoGrid, GroupVideoGripProps} from './groupVideoGrid';

import {createMediaDevicesHandlerForTest} from '../../repositories/media/testSupport/mediaDevicesHandlerTestSupport';

Object.defineProperty(window, 'matchMedia', {
  value: vi.fn((query: string): MediaQueryList => {
    return {
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    } as MediaQueryList;
  }),
  writable: true,
});
import {translateForTest} from '../../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

const createMockParticipant = (
  userId: string,
  clientId: string,
  {isMuted = false, isAudioEstablished = true}: {isMuted?: boolean; isAudioEstablished?: boolean},
): Participant => {
  const user = new User(userId, '', translateForTest);

  const participant = new Participant(user, clientId);
  participant.isMuted(isMuted);
  participant.isAudioEstablished(isAudioEstablished);

  return participant;
};

const createMockCall = (): Call => {
  return new Call(
    {domain: '', id: ''},
    new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
    0,
    new Participant(new User('', '', translateForTest), ''),
    CALL_TYPE.NORMAL,
    createMediaDevicesHandlerForTest(),
  );
};

const createMediaStream = (): MediaStream => {
  return {
    getVideoTracks: vi.fn(() => {
      return [];
    }),
  } as unknown as MediaStream;
};

describe('GroupVideoGrid', () => {
  registerCallCanvasContextForTest({afterEach, beforeEach});

  beforeEach(() => {
    backgroundEffectsStore.setState({
      isInitializing: false,
    });
  });

  it('renders video grids', async () => {
    const selfParticipant = createMockParticipant('selfUser', 'selfClient', {isMuted: true});
    selfParticipant.user.name('Anton Bertha');

    const participant = createMockParticipant('userId', 'clientId', {isMuted: true});
    participant.user.name('Anot Heruser');

    const props: GroupVideoGripProps = {
      grid: {
        grid: [selfParticipant, participant],
        thumbnail: null,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: selfParticipant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {getByTestId} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});

    const groupVideoGrid = getByTestId('grids-wrapper');

    expect(groupVideoGrid.children.length).toBe(2);
  });

  it('maximizes a grid on double click', async () => {
    const participant = createMockParticipant('user1', 'clientId1', {});
    participant.user.name('Testing User One');

    const participant2 = createMockParticipant('user2', 'clientId2', {});
    participant2.user.name('Testing User Two');

    const props: GroupVideoGripProps = {
      grid: {
        grid: [participant, participant2],
        thumbnail: null,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: participant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {getByTestId} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});

    const groupVideoGrid = getByTestId('grids-wrapper');

    expect(groupVideoGrid.children.length).toBe(2);

    const gridFirstChild = groupVideoGrid.children[0];

    fireEvent.doubleClick(gridFirstChild);
    expect(props.setMaximizedParticipant).toHaveBeenCalledWith(participant);
  });

  it('renders a grid with paused video', async () => {
    const participant = createMockParticipant('userId', 'clientId', {isMuted: true});
    participant.user.name('Anton Bertha');
    participant.videoState(VIDEO_STATE.PAUSED);

    const props: GroupVideoGripProps = {
      grid: {
        grid: [participant],
        thumbnail: null,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: participant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {queryByTestId} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});

    expect(queryByTestId('status-video-paused')).not.toBeNull();
  });

  it('renders thumbnail', async () => {
    const participant = createMockParticipant('userId', 'clientId', {isMuted: true});
    participant.user.name('Anton Bertha');

    const props: GroupVideoGripProps = {
      grid: {
        grid: [],
        thumbnail: participant,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: participant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {getAllByTestId} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});
    const thumbnailElements = getAllByTestId('self-video-thumbnail-wrapper');
    const thumbnailMutedIcons = getAllByTestId('status-call-audio-muted');

    expect(thumbnailElements).not.toHaveLength(0);
    expect(thumbnailMutedIcons).not.toHaveLength(0);
  });

  it('shows and hides the loading overlay while the raw thumbnail video is loading with background effects disabled', () => {
    const participant = createMockParticipant('userId', 'clientId', {});
    const videoStream = createMediaStream();
    participant.videoState(VIDEO_STATE.STARTED);
    participant.videoStream(videoStream);

    const props: GroupVideoGripProps = {
      grid: {
        grid: [],
        thumbnail: participant,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: participant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {container} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});
    const video = requireValueForTest(container.querySelector('[data-uie-name="self-video-thumbnail"]'));

    expect(container.querySelector('[data-uie-name="background-effect-initializing"]')).toBeInTheDocument();

    fireEvent.canPlay(video);

    expect(container.querySelector('[data-uie-name="background-effect-initializing"]')).not.toBeInTheDocument();
  });

  it('does not render muted thumbnail when un-muted', async () => {
    const participant = createMockParticipant('userId', 'clientId', {});

    const props: GroupVideoGripProps = {
      grid: {
        grid: [],
        thumbnail: participant,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: participant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {queryByTestId} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});
    const thumbnailMutedIcon = queryByTestId('status-call-audio-muted');
    expect(thumbnailMutedIcon).toBeNull();
  });

  it('Does render "connecting..." text for users that are in non established audio state', async () => {
    const participant = createMockParticipant('user1', 'clientId1', {});
    const participant2 = createMockParticipant('user2', 'clientId2', {isAudioEstablished: false});
    const participant3 = createMockParticipant('user3', 'clientId3', {isAudioEstablished: false});

    const props: GroupVideoGripProps = {
      grid: {
        grid: [participant, participant2, participant3],
        thumbnail: participant,
      },
      maximizedParticipant: null,
      minimized: false,
      selfParticipant: participant,
      setMaximizedParticipant: vi.fn(),
      call: createMockCall(),
    };

    const {getAllByText} = render(<GroupVideoGrid {...props} />, {wrapper: rootProviderWrapper});
    expect(getAllByText(translate('videoCallParticipantConnecting'))).toHaveLength(2);
  });
});
