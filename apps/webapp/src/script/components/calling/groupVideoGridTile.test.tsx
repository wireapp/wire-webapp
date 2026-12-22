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

import '../../util/test/mock/wireEnvMock';
import '../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactTestSetup';

import {fireEvent, render, type RenderResult} from '@testing-library/react';

import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {VIDEO_STATE} from '@wireapp/avs';

import {Participant} from '../../repositories/calling/participant';
import {User} from '../../repositories/entity/user/user';
import {backgroundEffectsStore} from '../../repositories/media/useBackgroundEffectsStore';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {createUuid} from '../../util/uuid';

import {GroupVideoGridTile} from './groupVideoGridTile';
import {translateForTest} from '../../util/test/translateForTest';

const loadingOverlaySelector = '[data-uie-name="background-effect-initializing"]';
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

const createParticipant = (name: string): Participant => {
  const user = new User(createUuid(), '', translateForTest);
  user.name(name);

  return new Participant(user, `client-${name}`);
};

const createMediaStream = (): MediaStream => {
  return {
    getVideoTracks: vi.fn(() => {
      return [];
    }),
  } as unknown as MediaStream;
};

type CreateProcessedVideoStreamResult = {stream: MediaStream; release: Mock};
const createProcessedVideoStream = (stream: MediaStream): CreateProcessedVideoStreamResult => {
  return {
    stream,
    release: vi.fn(),
  };
};

const renderComponent = ({
  participant = createParticipant('self'),
  selfParticipant = participant,
}: {
  participant?: Participant;
  selfParticipant?: Participant;
} = {}): RenderResult => {
  return render(
    <GroupVideoGridTile
      minimized={false}
      participant={participant}
      selfParticipant={selfParticipant}
      participantCount={1}
      isMaximized={false}
      onTileDoubleClick={vi.fn()}
      isSelfPreviewMinimized={false}
      allowSelfPreviewMinimize={false}
      minimizeSelfPreviewLabel="Minimize self-video preview"
      restoreSelfPreviewLabel="Restore self-video preview"
      onToggleSelfPreviewMinimized={vi.fn()}
    />,
    {wrapper: rootProviderWrapper},
  );
};

describe('GroupVideoGridTile', () => {
  beforeEach(() => {
    backgroundEffectsStore.setState({
      isInitializing: false,
    });
  });

  it('keeps statistics triggers off all video tiles', () => {
    const selfParticipant = createParticipant('self');
    const selfTile = renderComponent({participant: selfParticipant});
    expect(selfTile.queryByRole('button', {name: /Network statistics/})).not.toBeInTheDocument();
    selfTile.unmount();
    const remoteTile = renderComponent({participant: createParticipant('Alice'), selfParticipant});
    expect(remoteTile.queryByRole('button', {name: /Network statistics/})).not.toBeInTheDocument();
  });

  it('should show loading overlay when background effect is initializing', () => {
    backgroundEffectsStore.setState({
      isInitializing: true,
    });

    const {container} = renderComponent();

    expect(container.querySelector(loadingOverlaySelector)).toBeInTheDocument();
  });

  it('should show loading overlay while video is loading', () => {
    const participant = createParticipant('self');
    const videoStream = createMediaStream();

    participant.videoState(VIDEO_STATE.STARTED);
    participant.videoStream(videoStream);
    participant.processedVideoStream(createProcessedVideoStream(videoStream));

    const {container} = renderComponent({participant});

    expect(container.querySelector(loadingOverlaySelector)).toBeInTheDocument();
  });

  it('should hide loading overlay when video is ready', () => {
    const participant = createParticipant('self');
    const videoStream = createMediaStream();

    participant.videoState(VIDEO_STATE.STARTED);
    participant.videoStream(videoStream);
    participant.processedVideoStream(createProcessedVideoStream(videoStream));

    const {container} = renderComponent({participant});

    fireEvent.canPlay(requireValueForTest(container.querySelector('video')));

    expect(container.querySelector(loadingOverlaySelector)).not.toBeInTheDocument();
  });
});
