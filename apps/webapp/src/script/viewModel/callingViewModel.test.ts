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

import {clearAllMocks, fn, restoreAllMocks, spyOn, type Mock} from '@vitest/spy';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {STATE} from '@wireapp/avs';

import {GROUP_CONVERSATION_TYPE} from '../apiClient/conversation/conversation';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../commons/util/testUtils';

import {PrimaryModal} from '../components/modals/primaryModal';
import {Call} from '../repositories/calling/call';
import {LEAVE_CALL_REASON} from '../repositories/calling/enum/leaveCallReason';
import {DesktopScreenShareMenu} from '../repositories/calling/callState';
import type {Participant} from '../repositories/calling/participant';
import {Conversation} from '../repositories/entity/conversation';
import type {ElectronDesktopCapturerSource} from '../repositories/media/desktopCapturerSource';
import type {Translate} from '../util/localizerUtil/translationTypes';
import {createUuid} from '../util/uuid';

import {
  buildCall,
  buildCallingViewModel,
  callState,
  disposeCallingViewModelSubscriptionsForTest,
  mockAudioRepository,
  mockCallingRepository,
  mockMediaDevicesHandler,
  mockMediaStreamHandler,
} from './callingViewModel.mocks';
import {AudioType} from '../repositories/audio/audioType';
import {translateForTest} from '../util/test/translateForTest';
import {registerCallCanvasContextForTest} from '../util/test/mock/callCanvas.mock';
import {CONVERSATION_PROTOCOL} from '../apiClient/team/feature/featureList.types';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'runAllTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

describe('CallingViewModel', () => {
  const originalPrimaryModalShow = PrimaryModal.show;
  registerCallCanvasContextForTest({afterEach, beforeEach});

  afterEach(() => {
    testTimerApi.useRealTimers();
    restoreAllMocks();
    disposeCallingViewModelSubscriptionsForTest();
    callState.calls.removeAll();
    callState.selectableScreens([]);
    callState.selectableWindows([]);
    callState.desktopScreenShareMenu(DesktopScreenShareMenu.NONE);
    PrimaryModal.show = originalPrimaryModalShow;
    (mockCallingRepository.findCall as Mock).mockReset();
    (mockCallingRepository.startCall as Mock).mockReset();
    (mockCallingRepository.toggleScreenshare as Mock).mockReset().mockResolvedValue(undefined);
    mockCallingRepository.onChooseScreen = fn();
    (mockAudioRepository.loop as Mock).mockClear();
    (mockMediaDevicesHandler.getScreenSources as Mock).mockReset().mockResolvedValue([]);
    (mockMediaStreamHandler.selectScreenToShare as Mock).mockReset().mockImplementation(async showSelection => {
      await showSelection();
    });
    clearAllMocks();
  });

  describe('answerCall', () => {
    it('answers a call directly if no call is ongoing', async () => {
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const conversation = new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const call = buildCall(conversation);
      await callingViewModel.callActions.answer(call);
      expect(mockCallingRepository.answerCall).toHaveBeenCalledWith(call);
    });

    it('lets the user leave previous call before answering a new one', async () => {
      testTimerApi.useFakeTimers();
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const joinedCall = buildCall(
        new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      );
      joinedCall.state(STATE.MEDIA_ESTAB);
      callState.calls.push(joinedCall);

      spyOn(PrimaryModal, 'show').mockImplementation((_, payload) => {
        return payload.primaryAction?.action?.();
      });
      const newCall = buildCall(new Conversation('conversation2', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      Promise.resolve().then(() => {
        testTimerApi.runAllTimers();
      });
      await callingViewModel.callActions.answer(newCall);
      expect(mockCallingRepository.leaveCall).toHaveBeenCalledWith(
        joinedCall.conversation.qualifiedId,
        LEAVE_CALL_REASON.MANUAL_LEAVE_TO_JOIN_ANOTHER_CALL,
      );
      expect(mockCallingRepository.answerCall).toHaveBeenCalledWith(newCall);
    });
  });

  describe('startCall', () => {
    it('starts a call directly if no call is ongoing', async () => {
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      await callingViewModel.callActions.startAudio(conversation);
      expect(mockCallingRepository.startCall).toHaveBeenCalledWith(conversation);
    });

    it('does not ring for a scheduled meeting call', async () => {
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MLS, translateForTest);
      conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
      const call = buildCall(conversation);
      (mockCallingRepository.startCall as Mock).mockResolvedValue(call);

      await callingViewModel.callActions.startAudio(conversation);

      expect(mockAudioRepository.loop).not.toHaveBeenCalled();
    });

    it('rings for a regular call', async () => {
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const call = buildCall(conversation);
      call.state(STATE.OUTGOING);
      (mockCallingRepository.startCall as Mock).mockResolvedValue(call);

      await callingViewModel.callActions.startAudio(conversation);

      expect(mockAudioRepository.loop).toHaveBeenCalledWith(AudioType.OUTGOING_CALL);
    });

    it('lets the user leave previous call before starting a new one', async () => {
      testTimerApi.useFakeTimers();
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const joinedCall = buildCall(
        new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      );
      joinedCall.state(STATE.MEDIA_ESTAB);
      callState.calls.push(joinedCall);

      spyOn(PrimaryModal, 'show').mockImplementation((_, payload) => {
        return payload.primaryAction?.action?.();
      });
      const conversation = new Conversation('conversation2', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      Promise.resolve().then(() => {
        testTimerApi.runAllTimers();
      });
      await callingViewModel.callActions.startAudio(conversation);
      expect(mockCallingRepository.leaveCall).toHaveBeenCalledWith(
        joinedCall.conversation.qualifiedId,
        LEAVE_CALL_REASON.MANUAL_LEAVE_TO_JOIN_ANOTHER_CALL,
      );
      expect(mockCallingRepository.startCall).toHaveBeenCalledWith(conversation);
    });
  });

  describe('screen sharing', () => {
    function createScreenSource(sourceId: string): ElectronDesktopCapturerSource {
      return {
        display_id: '',
        id: sourceId,
        name: sourceId,
        thumbnail: {} as HTMLCanvasElement,
      };
    }

    function mockCallScreenSharingState(call: Call, isSharingScreen: boolean): void {
      spyOn(call, 'getSelfParticipant').mockReturnValue({
        sharesScreen: () => {
          return isSharingScreen;
        },
      } as unknown as Participant);
    }

    it('starts capture in the microtask after a desktop source is selected', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as Mock).mockResolvedValue([
        createScreenSource('screen:first'),
        createScreenSource('window:first'),
      ]);
      const captureStarted = Promise.withResolvers<void>();
      const captureCompletion = Promise.withResolvers<void>();
      (mockCallingRepository.toggleScreenshare as Mock).mockImplementation(() => {
        captureStarted.resolve();
        return captureCompletion.promise;
      });

      const screenSelectionCompletion = callingViewModel.callActions.toggleScreenshare(
        call,
        DesktopScreenShareMenu.MAIN_WINDOW,
      );
      expect(screenSelectionCompletion).toBeInstanceOf(Promise);
      await screenSelectionCompletion;
      await fireAndForgetInvoker.waitUntilAllSettled();
      mockCallingRepository.onChooseScreen('window:first');

      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();

      await captureStarted.promise;
      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
      captureCompletion.resolve();
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(callState.selectableScreens()).toEqual([]);
      expect(callState.selectableWindows()).toEqual([]);
      expect(callState.desktopScreenShareMenu()).toBe(DesktopScreenShareMenu.MAIN_WINDOW);
    });

    it('automatically selects the only available source, regardless of its identifier', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as Mock).mockResolvedValue([
        createScreenSource('unrecognized-source'),
      ]);
      const captureStarted = Promise.withResolvers<void>();
      (mockCallingRepository.toggleScreenshare as Mock).mockImplementation(() => {
        captureStarted.resolve();
        return Promise.resolve();
      });

      const screenSelectionCompletion = callingViewModel.callActions.toggleScreenshare(
        call,
        DesktopScreenShareMenu.MAIN_WINDOW,
      );
      expect(screenSelectionCompletion).toBeInstanceOf(Promise);
      await screenSelectionCompletion;
      await captureStarted.promise;
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
      expect(callState.hasAvailableScreensToShare()).toBe(false);
      expect(callState.desktopScreenShareMenu()).toBe(DesktopScreenShareMenu.MAIN_WINDOW);
    });

    it('requires a click when multiple raw sources include one valid desktop source', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as Mock).mockResolvedValue([
        createScreenSource('screen:first'),
        createScreenSource('invalid-source'),
      ]);
      const captureStarted = Promise.withResolvers<void>();
      (mockCallingRepository.toggleScreenshare as Mock).mockImplementation(() => {
        captureStarted.resolve();
        return Promise.resolve();
      });

      const screenSelectionCompletion = callingViewModel.callActions.toggleScreenshare(
        call,
        DesktopScreenShareMenu.MAIN_WINDOW,
      );
      expect(screenSelectionCompletion).toBeInstanceOf(Promise);
      await screenSelectionCompletion;
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
      expect(callState.selectableScreens()).toHaveLength(1);

      mockCallingRepository.onChooseScreen('screen:first');
      await captureStarted.promise;
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
    });

    it('reports rejected desktop source enumeration without tracking the pending picker choice', async () => {
      const reportedErrors: unknown[] = [];
      const fireAndForgetInvoker = createFireAndForgetInvoker({
        reportError(error: unknown): void {
          reportedErrors.push(error);
        },
      });
      const [callingViewModel] = buildCallingViewModel(translateForTest, fireAndForgetInvoker);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      const sourceEnumerationError = new Error('Unable to enumerate screens');
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as Mock).mockRejectedValue(sourceEnumerationError);

      const screenSelectionCompletion = callingViewModel.callActions.toggleScreenshare(
        call,
        DesktopScreenShareMenu.MAIN_WINDOW,
      );
      expect(screenSelectionCompletion).toBeInstanceOf(Promise);
      await screenSelectionCompletion;
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(reportedErrors).toEqual([sourceEnumerationError]);
      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
      expect(callState.desktopScreenShareMenu()).toBe(DesktopScreenShareMenu.MAIN_WINDOW);

      mockCallingRepository.onChooseScreen('screen:first');
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    it('reports failures when starting and stopping screen sharing', async () => {
      const reportedErrors: unknown[] = [];
      const fireAndForgetInvoker = createFireAndForgetInvoker({
        reportError(error: unknown): void {
          reportedErrors.push(error);
        },
      });
      const [callingViewModel] = buildCallingViewModel(translateForTest, fireAndForgetInvoker);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      const selfParticipant = {sharesScreen: fn().mockReturnValue(false)};
      spyOn(call, 'getSelfParticipant').mockReturnValue(selfParticipant as unknown as Participant);
      const startError = new Error('Screen capture could not start');
      const stopError = new Error('Screen capture could not stop');
      (mockMediaDevicesHandler.getScreenSources as Mock).mockResolvedValue([createScreenSource('screen:first')]);
      const startCaptureStarted = Promise.withResolvers<void>();
      (mockCallingRepository.toggleScreenshare as Mock).mockImplementationOnce(() => {
        startCaptureStarted.resolve();
        return Promise.reject(startError);
      });

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await startCaptureStarted.promise;
      await fireAndForgetInvoker.waitUntilAllSettled();
      selfParticipant.sharesScreen.mockReturnValue(true);
      (mockCallingRepository.toggleScreenshare as Mock).mockRejectedValueOnce(stopError);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(reportedErrors).toEqual([startError, stopError]);
    });

    it('uses the browser picker and tracks stopping an active share', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      const selfParticipant = {sharesScreen: fn().mockReturnValue(false)};
      spyOn(call, 'getSelfParticipant').mockReturnValue(selfParticipant as unknown as Participant);
      (mockMediaStreamHandler.selectScreenToShare as Mock).mockImplementation(showSelection => {
        const screenSelectionPromise = showSelection();
        mockCallingRepository.onChooseScreen('screen:first');

        return screenSelectionPromise;
      });
      const captureStarted = Promise.withResolvers<void>();
      (mockCallingRepository.toggleScreenshare as Mock).mockImplementation(() => {
        captureStarted.resolve();
        return Promise.resolve();
      });

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await captureStarted.promise;
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockMediaStreamHandler.selectScreenToShare).toHaveBeenCalled();
      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);

      clearAllMocks();
      selfParticipant.sharesScreen.mockReturnValue(true);
      const stopCompletion = Promise.withResolvers<void>();
      (mockCallingRepository.toggleScreenshare as Mock).mockReturnValue(stopCompletion.promise);

      const stopResult = callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      expect(stopResult).toBeInstanceOf(Promise);
      let didFinishStopping = false;
      const stopResultCompletion = Promise.resolve(stopResult).then(() => {
        didFinishStopping = true;
      });
      expect(didFinishStopping).toBe(false);
      stopCompletion.resolve();
      await stopResultCompletion;
      expect(didFinishStopping).toBe(true);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockMediaStreamHandler.selectScreenToShare).not.toHaveBeenCalled();
      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
    });
  });

  describe('MLS conference call', () => {
    beforeAll(() => {
      testTimerApi.useRealTimers();
    });

    it('uses the injected translate function for second-call warning copy', async () => {
      const translate = fn((translationKey: Parameters<Translate>[0]) => {
        return `translated:${translationKey}`;
      }) as Translate;
      const [callingViewModel] = buildCallingViewModel(translate);
      const joinedCall = buildCall(
        new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      );
      const primaryModalShow = fn();
      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

      joinedCall.state(STATE.MEDIA_ESTAB);
      callState.calls.push(joinedCall);
      PrimaryModal.show = primaryModalShow;

      fireAndForgetInvoker.fireAndForget(() => {
        return callingViewModel.callActions.startAudio(
          new Conversation('conversation2', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
        );
      });

      expect(translate).toHaveBeenCalledWith('modalCallSecondOutgoingAction');
      expect(translate).toHaveBeenCalledWith('modalCallSecondOutgoingMessage');
      expect(translate).toHaveBeenCalledWith('modalCallSecondOutgoingHeadline');
      expect(primaryModalShow).toHaveBeenCalledWith(
        PrimaryModal.type.CONFIRM,
        expect.objectContaining({
          primaryAction: expect.objectContaining({text: 'translated:modalCallSecondOutgoingAction'}),
          text: expect.objectContaining({
            message: 'translated:modalCallSecondOutgoingMessage',
            title: 'translated:modalCallSecondOutgoingHeadline',
          }),
        }),
        undefined,
        translate,
      );

      const modalCall = primaryModalShow.mock.lastCall;
      if (modalCall === undefined) {
        throw new Error('Expected the second-call confirmation modal');
      }
      const modalOptions = modalCall[1] as Parameters<typeof PrimaryModal.show>[1];
      const secondaryActions = modalOptions.secondaryAction;
      const cancelAction = Array.isArray(secondaryActions) ? secondaryActions[0]?.action : secondaryActions?.action;
      if (cancelAction === undefined) {
        throw new Error('Expected a cancel action for the second-call confirmation');
      }

      await cancelAction();
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
    });
  });
});
