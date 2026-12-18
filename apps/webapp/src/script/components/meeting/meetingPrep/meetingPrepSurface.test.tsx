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
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {Maybe, task} from 'true-myth';

import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {mediaDevicesStore} from '../../../repositories/media/useMediaDevicesStore';
import {User} from '../../../repositories/entity/user/user';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import type {Translate} from '../../../util/localizerUtil/translationTypes';

import {MeetingPrepSurface} from './meetingPrepSurface';
import {
  type MeetingPrepDeviceKind,
  meetingPrepDeviceKinds,
  meetingPrepMediaKinds,
  meetingPrepPreviewErrors,
  type RequestMeetingPrepPreview,
} from './meetingPrepTypes';

const meetingStartTime = '2026-06-01T09:00:00.000Z';

const translateForPrepTest: Translate = (key, substitutions) => {
  return key === 'meetings.prep.time' ? `Starts at ${String(substitutions?.start)}` : key;
};
const participant = new User('self-id', 'example.com', translateForPrepTest);
participant.name('Ada');

const device = (deviceId: string, label: string): MediaDeviceInfo => {
  return {deviceId, label, kind: 'audioinput', groupId: 'group'} as MediaDeviceInfo;
};

const pendingPreview: RequestMeetingPrepPreview = () => {
  return task.tryOrElse(
    () => {
      return meetingPrepPreviewErrors.requestFailed;
    },
    () => {
      return new Promise<MediaStream>(() => {
        return undefined;
      });
    },
  );
};

type RenderSurfaceResult = {
  fireAndForgetInvoker: FireAndForgetInvoker;
  onCancel: (() => void) | Mock;
  onPermissionDenied: ((kind: MeetingPrepDeviceKind) => void) | Mock;
  onJoin: Mock | ((choice: {cameraEnabled: boolean; microphoneEnabled: boolean}) => void | Promise<void>);
};
const renderSurface = (
  overrides: Partial<{
    onCancel: () => void;
    onPermissionDenied: (kind: MeetingPrepDeviceKind) => void;
    onJoin: (choice: {cameraEnabled: boolean; microphoneEnabled: boolean}) => void | Promise<void>;
    requestPreviewStream: RequestMeetingPrepPreview;
  }> = {},
): RenderSurfaceResult => {
  const onCancel = overrides.onCancel ?? vi.fn();
  const onPermissionDenied = overrides.onPermissionDenied ?? vi.fn();
  const onJoin = overrides.onJoin ?? vi.fn();
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForPrepTest, fireAndForgetInvoker}),
  );

  render(
    <ThemeProvider>
      {rootProviderWrapper({
        children: (
          <MeetingPrepSurface
            titleId="meeting-prep"
            meetingTitle="Design review"
            meetingStartTime={meetingStartTime}
            meetingEndTime={Maybe.nothing()}
            isCallInProgress={false}
            invitees={[]}
            organizerId={Maybe.nothing()}
            brandName="Wire"
            onTestConnection={Maybe.nothing()}
            participant={participant}
            onCancel={onCancel}
            onPermissionDenied={onPermissionDenied}
            onJoin={onJoin}
            requestPreviewStream={overrides.requestPreviewStream ?? pendingPreview}
            releasePreviewStream={vi.fn()}
            playSpeakerTest={vi.fn()}
          />
        ),
      })}
    </ThemeProvider>,
  );

  return {fireAndForgetInvoker, onCancel, onJoin, onPermissionDenied};
};

describe('MeetingPrepSurface', () => {
  beforeEach(() => {
    const store = mediaDevicesStore.getState();
    store.resetDevices();
    store.resetSelections();
    store.setAudioInputDevices([device('mic-1', 'Mic 1'), device('mic-2', 'Mic 2')]);
    store.setAudioOutputDevices([device('speaker-1', 'Speaker 1')]);
    store.setVideoInputDevices([device('camera-1', 'Camera 1')]);
    store.setAudioInputDeviceId('mic-1');
    store.setAudioOutputDeviceId('speaker-1');
    store.setVideoInputDeviceId('camera-1');
    store.setAudioInputSupported(true);
    store.setAudioOutputSupported(true);
    store.setVideoInputSupported(true);
  });

  afterEach(() => {
    act(() => {
      const store = mediaDevicesStore.getState();
      store.resetDevices();
      store.resetSelections();
      store.resetSupport();
    });
  });

  it('shows the meeting title, start time, and participant name', () => {
    renderSurface();

    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(screen.getByText(/Starts at /)).toBeInTheDocument();
  });

  it('leaves without joining from close', () => {
    const {onCancel, onJoin} = renderSurface();

    fireEvent.click(screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'}));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onJoin).not.toHaveBeenCalled();
  });

  it('joins with the camera and microphone toggles', async () => {
    const previewStream = {
      getAudioTracks: vi.fn(() => {
        return [];
      }),
      getVideoTracks: vi.fn(() => {
        return [];
      }),
    } as unknown as MediaStream;
    const requestPreviewStream: RequestMeetingPrepPreview = () => {
      return task.tryOrElse(
        () => {
          return meetingPrepPreviewErrors.requestFailed;
        },
        () => {
          return Promise.resolve(previewStream);
        },
      );
    };
    const {fireAndForgetInvoker, onJoin} = renderSurface({requestPreviewStream});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(onJoin).toHaveBeenCalledWith({cameraEnabled: false, microphoneEnabled: false});

    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));
    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVMicrophone'}));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(onJoin).toHaveBeenLastCalledWith({cameraEnabled: true, microphoneEnabled: true});
    expect(screen.getByRole('button', {name: 'callJoin'})).toBeEnabled();
  });

  it('shows the loading indicator while the camera preview is pending', async () => {
    const previewCompletion = Promise.withResolvers<MediaStream>();
    function requestPreviewStream(): ReturnType<RequestMeetingPrepPreview> {
      return task.tryOrElse(
        () => {
          return meetingPrepPreviewErrors.requestFailed;
        },
        () => {
          return previewCompletion.promise;
        },
      );
    }
    const {fireAndForgetInvoker} = renderSurface({requestPreviewStream});
    const previewStream = {
      getVideoTracks(): MediaStreamTrack[] {
        return [];
      },
    } as unknown as MediaStream;

    try {
      fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));

      expect(screen.queryByText('callNoCameraAccess')).not.toBeInTheDocument();
      expect(screen.getByText('Ada')).toBeInTheDocument();
      expect(document.querySelector('[data-uie-name="background-effect-initializing"]')).toBeInTheDocument();
    } finally {
      await act(async () => {
        previewCompletion.resolve(previewStream);
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    }
  });

  it('hides the camera loading indicator after the preview video can play', async () => {
    const previewStream = {
      getVideoTracks: vi.fn(() => {
        return [];
      }),
    } as unknown as MediaStream;
    const requestPreviewStream: RequestMeetingPrepPreview = () => {
      return task.tryOrElse(
        () => {
          return meetingPrepPreviewErrors.requestFailed;
        },
        () => {
          return Promise.resolve(previewStream);
        },
      );
    };

    const {fireAndForgetInvoker} = renderSurface({requestPreviewStream});
    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    const video = await waitFor(() => {
      const element = document.querySelector('video');
      expect(element).toBeInTheDocument();
      return element as HTMLVideoElement;
    });
    expect(document.querySelector('[data-uie-name="background-effect-initializing"]')).toBeInTheDocument();

    fireEvent.canPlay(video);

    await waitFor(() => {
      expect(document.querySelector('[data-uie-name="background-effect-initializing"]')).not.toBeInTheDocument();
    });
  });

  it('shows the loading indicator again after toggling the camera off and on', async () => {
    const previewStream = {
      getVideoTracks: vi.fn(() => {
        return [];
      }),
    } as unknown as MediaStream;
    const requestPreviewStream: RequestMeetingPrepPreview = () => {
      return task.tryOrElse(
        () => {
          return meetingPrepPreviewErrors.requestFailed;
        },
        () => {
          return Promise.resolve(previewStream);
        },
      );
    };

    const {fireAndForgetInvoker} = renderSurface({requestPreviewStream});
    const cameraButton = screen.getByRole('button', {name: 'preferencesAVCamera'});
    fireEvent.click(cameraButton);
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    const video = await waitFor(() => {
      const element = document.querySelector('video');
      expect(element).toBeInTheDocument();
      return element as HTMLVideoElement;
    });
    fireEvent.canPlay(video);
    await waitFor(() => {
      expect(document.querySelector('[data-uie-name="background-effect-initializing"]')).not.toBeInTheDocument();
    });

    fireEvent.click(cameraButton);
    fireEvent.click(cameraButton);
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(document.querySelector('[data-uie-name="background-effect-initializing"]')).toBeInTheDocument();
  });

  it('turns the camera off when the preview request fails', async () => {
    const requestPreviewStream: RequestMeetingPrepPreview = request => {
      return request.mediaKind === meetingPrepMediaKinds.video
        ? task.tryOrElse(
            () => {
              return meetingPrepPreviewErrors.requestFailed;
            },
            () => {
              return Promise.reject(new Error('camera request failed'));
            },
          )
        : pendingPreview(request);
    };
    const {fireAndForgetInvoker, onJoin} = renderSurface({requestPreviewStream});

    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    await waitFor(() => {
      expect(screen.getByRole('button', {name: 'preferencesAVCamera'})).toHaveAttribute('aria-pressed', 'false');
    });
    expect(document.querySelector('[data-uie-name="background-effect-initializing"]')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', {name: 'callJoin'}));
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(onJoin).toHaveBeenCalledWith({cameraEnabled: false, microphoneEnabled: false});
  });

  it('reports a microphone permission failure after enabling the microphone', async () => {
    const onPermissionDenied = vi.fn();
    const requestPreviewStream: RequestMeetingPrepPreview = request => {
      return request.mediaKind === meetingPrepMediaKinds.audio
        ? task.tryOrElse(
            () => {
              return meetingPrepPreviewErrors.microphonePermissionDenied;
            },
            () => {
              return Promise.reject(new Error('microphone permission denied'));
            },
          )
        : pendingPreview(request);
    };

    const {fireAndForgetInvoker} = renderSurface({onPermissionDenied, requestPreviewStream});
    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVMicrophone'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    await waitFor(() => {
      expect(onPermissionDenied).toHaveBeenCalledWith(meetingPrepDeviceKinds.microphone);
    });
    expect(screen.getByRole('button', {name: 'preferencesAVMicrophone'})).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('.input-level')).not.toBeInTheDocument();
  });

  it('ignores another Join click while the first request is still running', async () => {
    let finishJoin: () => void = () => {
      return undefined;
    };
    const onJoin = vi.fn(() => {
      return new Promise<void>(resolve => {
        finishJoin = () => {
          return resolve();
        };
      });
    });
    const {fireAndForgetInvoker} = renderSurface({onJoin});

    const joinButton = screen.getByRole('button', {name: 'callJoin'});
    fireEvent.click(joinButton);
    fireEvent.click(joinButton);

    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(joinButton).toBeDisabled();

    await act(async () => {
      finishJoin();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(joinButton).toBeEnabled();
  });

  it('writes the chosen microphone to the shared device store', () => {
    renderSurface();

    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceMicrophone/}));
    fireEvent.click(screen.getByRole('option', {name: 'Mic 2'}));

    expect(mediaDevicesStore.getState().audio.input.activeId).toBe('mic-2');
  });

  it('closes the device list when the pointer goes outside it', () => {
    renderSurface();

    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceMicrophone/}));
    expect(screen.getByRole('option', {name: 'Mic 2'})).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('heading', {name: 'Design review'}));

    expect(screen.queryByRole('option', {name: 'Mic 2'})).not.toBeInTheDocument();
  });

  it('closes the microphone device list without closing the prep screen on Escape', () => {
    renderSurface();

    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceMicrophone/}));
    fireEvent.keyDown(screen.getByRole('option', {name: 'Mic 1'}), {key: 'Escape'});

    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
    expect(screen.queryByRole('option', {name: 'Mic 2'})).not.toBeInTheDocument();
  });

  it('closes the camera device list without closing the prep screen on Escape', () => {
    renderSurface();

    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceCamera/}));
    fireEvent.keyDown(screen.getByRole('option', {name: 'Camera 1'}), {key: 'Escape'});

    expect(screen.getByRole('heading', {name: 'Design review'})).toBeInTheDocument();
    expect(screen.queryByRole('option', {name: 'Camera 1'})).not.toBeInTheDocument();
  });

  it('keeps only one device list open and removes the preview when the camera is off', async () => {
    const previewStream = {
      getVideoTracks: vi.fn(() => {
        return [];
      }),
    } as unknown as MediaStream;
    function requestPreviewStream(): ReturnType<RequestMeetingPrepPreview> {
      return task.tryOrElse(
        () => {
          return meetingPrepPreviewErrors.requestFailed;
        },
        () => {
          return Promise.resolve(previewStream);
        },
      );
    }
    const {fireAndForgetInvoker} = renderSurface({requestPreviewStream});

    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceMicrophone/}));
    fireEvent.click(screen.getByRole('button', {name: /meetings\.prep\.deviceCamera/}));

    expect(screen.queryByRole('option', {name: 'Mic 2'})).not.toBeInTheDocument();
    expect(screen.getByRole('option', {name: 'Camera 1'})).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));
    fireEvent.click(screen.getByRole('button', {name: 'preferencesAVCamera'}));

    expect(screen.getByText('Ada')).toBeInTheDocument();
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
  });
});
