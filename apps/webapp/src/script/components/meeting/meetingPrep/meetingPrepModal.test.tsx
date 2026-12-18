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
import '../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import '../../../../../test/vitest/teamStateTestSetup';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, type Mock, vi} from 'vitest';
import {Maybe, task} from 'true-myth';

import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {User} from '../../../repositories/entity/user/user';
import {mediaDevicesStore} from '../../../repositories/media/useMediaDevicesStore';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {KEY} from '../../../util/keyboardUtil';
import {translateForTest} from '../../../util/test/translateForTest';

import {MeetingPrepModal} from './meetingPrepModal';
import {meetingPrepPreviewErrors, type RequestMeetingPrepPreview} from './meetingPrepTypes';
import {useMeetingPrepModal, type MeetingPrepSession} from './useMeetingPrepModal';

const session: MeetingPrepSession = {
  meetingTitle: 'Design review',
  meetingStartTime: '2026-06-01T09:00:00.000Z',
  qualifiedMeetingId: {id: 'meeting-id', domain: 'example.com'},
  qualifiedConversationId: {id: 'conversation-id', domain: 'example.com'},
};
const participant = new User('self-id', 'example.com', translateForTest);
participant.name('Ada');

const failedPreview: RequestMeetingPrepPreview = () => {
  return task.reject(meetingPrepPreviewErrors.requestFailed);
};

const expectClosed = async (): Promise<void> => {
  expect(screen.queryByRole('heading', {name: 'Design review'})).not.toBeInTheDocument();
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
};

const renderModal = (
  joinMeeting: Mock = vi.fn().mockResolvedValue(true),
  requestPreviewStream: RequestMeetingPrepPreview = failedPreview,
): void => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: translateForTest,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
    }),
  );

  render(
    <ThemeProvider>
      {rootProviderWrapper({
        children: (
          <MeetingPrepModal
            participant={participant}
            isCallInProgress={false}
            invitees={[]}
            brandName="Wire"
            openTroubleshooting={Maybe.nothing()}
            requestPreviewStream={requestPreviewStream}
            releasePreviewStream={vi.fn()}
            playSpeakerTest={vi.fn()}
            joinMeeting={joinMeeting}
          />
        ),
      })}
    </ThemeProvider>,
  );
};

describe('MeetingPrepModal', () => {
  afterEach(() => {
    act(() => {
      useMeetingPrepModal.getState().close();
      mediaDevicesStore.getState().resetDevices();
      mediaDevicesStore.getState().resetSelections();
      mediaDevicesStore.getState().resetSupport();
    });
  });

  it('stays closed until a meeting is opened', () => {
    renderModal();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the prep surface for the opened meeting', () => {
    renderModal();

    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
  });

  it('focuses the close button and closes on Escape immediately after opening', async () => {
    render(<button type="button">Join from meeting list</button>);
    const joinButton = screen.getByRole('button', {name: 'Join from meeting list'});
    joinButton.focus();
    expect(joinButton).toHaveFocus();
    renderModal();

    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    const closeButton = screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'});
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(closeButton, {key: KEY.ESC});
    await expectClosed();
  });

  it('closes an open device list before closing the prep modal on Escape', () => {
    const store = mediaDevicesStore.getState();
    const audioDevice = (deviceId: string, label: string, kind: MediaDeviceKind): MediaDeviceInfo => {
      return {deviceId, label, kind, groupId: 'group'} as MediaDeviceInfo;
    };
    store.setAudioInputDevices([
      audioDevice('mic-1', 'Mic 1', 'audioinput'),
      audioDevice('mic-2', 'Mic 2', 'audioinput'),
    ]);
    store.setAudioOutputDevices([audioDevice('speaker-1', 'Speaker 1', 'audiooutput')]);
    store.setAudioInputDeviceId('mic-1');
    store.setAudioOutputDeviceId('speaker-1');
    store.setAudioInputSupported(true);
    store.setAudioOutputSupported(true);
    renderModal();

    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceMicrophone/}));
    fireEvent.keyDown(screen.getByRole('listbox'), {key: KEY.ESC});

    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    const content = screen.getByRole('dialog').firstElementChild;
    if (content === null) {
      throw new Error('Expected modal content element');
    }
    fireEvent.keyDown(content, {key: KEY.ESC});
    expect(screen.queryByRole('heading', {name: 'Design review'})).not.toBeInTheDocument();
  });

  it('closes from the close button, Escape, and the overlay', async () => {
    renderModal();
    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    fireEvent.click(screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'}));
    await expectClosed();

    act(() => {
      useMeetingPrepModal.getState().open(session);
    });
    const content = screen.getByRole('dialog').firstElementChild;
    if (content === null) {
      throw new Error('Expected modal content element');
    }
    fireEvent.keyDown(content, {key: KEY.ESC});
    await expectClosed();

    act(() => {
      useMeetingPrepModal.getState().open(session);
    });
    fireEvent.click(screen.getByRole('dialog'));
    await expectClosed();
  });

  it('joins with the chosen camera and microphone, then closes', async () => {
    const joinMeeting = vi.fn().mockResolvedValue(true);
    const preview = Promise.withResolvers<void>();
    renderModal(joinMeeting, () => {
      return task.tryOrElse(
        () => {
          return meetingPrepPreviewErrors.requestFailed;
        },
        async () => {
          await preview.promise;
          throw new Error('Preview request ended after joining');
        },
      );
    });
    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    try {
      fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));
      fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));

      await waitFor(() => {
        expect(joinMeeting).toHaveBeenCalledWith(session.qualifiedConversationId, {
          cameraEnabled: true,
          microphoneEnabled: false,
        });
      });
      await expectClosed();
    } finally {
      preview.resolve();
    }
  });

  it('ignores close, Escape, and the overlay while the join is still running', async () => {
    let finishJoin: (joined: boolean) => void = () => {
      return undefined;
    };
    const joinMeeting = vi.fn(() => {
      return new Promise<boolean>(resolve => {
        finishJoin = resolve;
      });
    });
    renderModal(joinMeeting);
    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));
    await waitFor(() => {
      expect(joinMeeting).toHaveBeenCalledTimes(1);
    });

    const closeButton = screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'});
    expect(closeButton).toBeDisabled();

    fireEvent.click(closeButton);
    const content = screen.getByRole('dialog').firstElementChild;
    if (content === null) {
      throw new Error('Expected modal content element');
    }
    fireEvent.keyDown(content, {key: KEY.ESC});
    fireEvent.click(screen.getByRole('dialog'));

    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
    expect(joinMeeting).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishJoin(true);
    });
    await expectClosed();
  });

  it('allows close again after the join does not start', async () => {
    let finishJoin: (joined: boolean) => void = () => {
      return undefined;
    };
    const joinMeeting = vi.fn(() => {
      return new Promise<boolean>(resolve => {
        finishJoin = resolve;
      });
    });
    renderModal(joinMeeting);
    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));
    await act(async () => {
      finishJoin(false);
    });

    const closeButton = screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'});
    expect(closeButton).toBeEnabled();
    fireEvent.click(closeButton);
    await expectClosed();
  });

  it('stays open when the join does not start', async () => {
    const joinMeeting = vi.fn().mockResolvedValue(false);
    renderModal(joinMeeting);
    act(() => {
      useMeetingPrepModal.getState().open(session);
    });

    fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));

    await waitFor(() => {
      expect(joinMeeting).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
  });
});
