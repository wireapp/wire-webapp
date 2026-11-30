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

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isUndefined} from '@sindresorhus/is';
import {STATE} from '@wireapp/avs';

import {GROUP_CONVERSATION_TYPE} from '../apiClient/conversation/conversation';

import {PrimaryModal} from '../components/modals/primaryModal';
import type {QualifiedId} from '../apiClient/user/qualifiedId';
import {Call} from '../repositories/calling/call';
import {LEAVE_CALL_REASON} from '../repositories/calling/enum/leaveCallReason';
import {DesktopScreenShareMenu} from '../repositories/calling/callState';
import type {Participant} from '../repositories/calling/participant';
import {Conversation} from '../repositories/entity/conversation';
import type {ElectronDesktopCapturerSource} from '../repositories/media/mediaDevicesHandler';
import {type Translate} from '../util/localizerUtil';
import {createUuid} from '../util/uuid';
import {matchQualifiedIds} from '../util/qualifiedId';

import {
  buildCall,
  buildCallingViewModel,
  callState,
  mockAudioRepository,
  mockCallingRepository,
  mockMediaDevicesHandler,
  mockMediaStreamHandler,
} from './callingViewModel.mocks';
import {AudioType} from '../repositories/audio/audioType';
import {translateForTest} from '../util/test/translateForTest';
import {CONVERSATION_PROTOCOL} from '../apiClient/team/feature/featureList.types';

describe('CallingViewModel', () => {
  const originalPrimaryModalShow = PrimaryModal.show;

  afterEach(() => {
    callState.calls.removeAll();
    PrimaryModal.show = originalPrimaryModalShow;
    (mockCallingRepository.findCall as jest.Mock).mockReset();
    (mockCallingRepository.startCall as jest.Mock).mockReset();
    (mockCallingRepository.toggleScreenshare as jest.Mock).mockReset().mockResolvedValue(undefined);
    (mockAudioRepository.loop as jest.Mock).mockClear();
    (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockReset().mockResolvedValue([]);
    (mockMediaStreamHandler.selectScreenToShare as jest.Mock).mockReset().mockImplementation(async showSelection => {
      await showSelection();
    });
    jest.clearAllMocks();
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
      jest.useFakeTimers();
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const joinedCall = buildCall(
        new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      );
      joinedCall.state(STATE.MEDIA_ESTAB);
      callState.calls.push(joinedCall);

      jest.spyOn(PrimaryModal, 'show').mockImplementation((_, payload) => {
        return payload.primaryAction?.action?.();
      });
      const newCall = buildCall(new Conversation('conversation2', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      Promise.resolve().then(() => {
        jest.runAllTimers();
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
      (mockCallingRepository.startCall as jest.Mock).mockResolvedValue(call);

      await callingViewModel.callActions.startAudio(conversation);

      expect(mockAudioRepository.loop).not.toHaveBeenCalled();
    });

    it('rings for a regular call', async () => {
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const call = buildCall(conversation);
      call.state(STATE.OUTGOING);
      (mockCallingRepository.startCall as jest.Mock).mockResolvedValue(call);

      await callingViewModel.callActions.startAudio(conversation);

      expect(mockAudioRepository.loop).toHaveBeenCalledWith(AudioType.OUTGOING_CALL);
    });

    it('lets the user leave previous call before starting a new one', async () => {
      jest.useFakeTimers();
      const [callingViewModel] = buildCallingViewModel(translateForTest);
      const joinedCall = buildCall(
        new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      );
      joinedCall.state(STATE.MEDIA_ESTAB);
      callState.calls.push(joinedCall);

      jest.spyOn(PrimaryModal, 'show').mockImplementation((_, payload) => {
        return payload.primaryAction?.action?.();
      });
      const conversation = new Conversation('conversation2', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      Promise.resolve().then(() => {
        jest.runAllTimers();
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
      jest.spyOn(call, 'getSelfParticipant').mockReturnValue({
        sharesScreen: () => {
          return isSharingScreen;
        },
      } as unknown as Participant);
    }

    function registerActiveCall(call: Call): void {
      callState.calls.push(call);
      (mockCallingRepository.findCall as jest.Mock).mockImplementation((conversationId: QualifiedId) => {
        return callState.calls().find(callInState => {
          return matchQualifiedIds(callInState.conversation.qualifiedId, conversationId);
        });
      });
    }

    it('does not keep tracked work pending after the user cancels screen selection', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockResolvedValue([
        createScreenSource('screen:first'),
        createScreenSource('window:first'),
      ]);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(callState.hasAvailableScreensToShare()).toBe(true);

      const staleChooseScreen = mockCallingRepository.onChooseScreen;
      callingViewModel.onCancelScreenSelection();
      staleChooseScreen('screen:first');
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(callState.selectableScreens()).toEqual([]);
      expect(callState.selectableWindows()).toEqual([]);
      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
    });

    it('does not show the picker or start capture when the call ends during source enumeration', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      let resolveScreenSources: ((sources: ElectronDesktopCapturerSource[]) => void) | undefined;
      const pendingScreenSources = new Promise<ElectronDesktopCapturerSource[]>(resolve => {
        resolveScreenSources = resolve;
      });
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockReturnValue(pendingScreenSources);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);

      expect(mockMediaDevicesHandler.getScreenSources).toHaveBeenCalledTimes(1);
      call.endedAt(1);

      const resolveSources = resolveScreenSources;
      if (isUndefined(resolveSources)) {
        throw new Error('Screen source resolution callback was not initialized');
      }
      resolveSources([createScreenSource('screen:first'), createScreenSource('window:first')]);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(callState.selectableScreens()).toEqual([]);
      expect(callState.selectableWindows()).toEqual([]);
      expect(callState.desktopScreenShareMenu()).toBe(DesktopScreenShareMenu.NONE);
      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
    });

    it('ignores a captured selection callback when its call is replaced', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const call = buildCall(conversation);
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockResolvedValue([
        createScreenSource('screen:first'),
        createScreenSource('window:first'),
      ]);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      const staleChooseScreen = mockCallingRepository.onChooseScreen;
      const replacementCall = buildCall(conversation);
      callState.calls.replace(call, replacementCall);
      staleChooseScreen('screen:first');
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(callState.selectableScreens()).toEqual([]);
      expect(callState.selectableWindows()).toEqual([]);
      expect(callState.desktopScreenShareMenu()).toBe(DesktopScreenShareMenu.NONE);
      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
    });

    it('does not start capture when no desktop sources are available', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockResolvedValue([]);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(callState.selectableScreens()).toEqual([]);
      expect(callState.selectableWindows()).toEqual([]);
      expect(callState.desktopScreenShareMenu()).toBe(DesktopScreenShareMenu.NONE);
      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
    });

    it('starts capture after a desktop source is selected', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockResolvedValue([
        createScreenSource('screen:first'),
        createScreenSource('window:first'),
      ]);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();
      mockCallingRepository.onChooseScreen('window:first');
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
      expect(callState.selectableScreens()).toEqual([]);
      expect(callState.selectableWindows()).toEqual([]);
    });

    it('starts capture directly when exactly one raw valid desktop source is available', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockResolvedValue([createScreenSource('screen:first')]);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
      expect(callState.hasAvailableScreensToShare()).toBe(false);
    });

    it('requires a click when multiple raw sources include one valid desktop source', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      mockCallScreenSharingState(call, false);
      (mockMediaDevicesHandler.getScreenSources as jest.Mock).mockResolvedValue([
        createScreenSource('screen:first'),
        createScreenSource('invalid-source'),
      ]);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).not.toHaveBeenCalled();
      expect(callState.selectableScreens()).toHaveLength(1);

      mockCallingRepository.onChooseScreen('screen:first');
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
    });

    it('uses the browser picker and tracks stopping an active share', async () => {
      const [callingViewModel, {fireAndForgetInvoker}] = buildCallingViewModel(translateForTest);
      const call = buildCall(new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest));
      registerActiveCall(call);
      const selfParticipant = {sharesScreen: jest.fn().mockReturnValue(false)};
      jest.spyOn(call, 'getSelfParticipant').mockReturnValue(selfParticipant as unknown as Participant);
      (mockMediaStreamHandler.selectScreenToShare as jest.Mock).mockResolvedValue(undefined);

      callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(mockMediaStreamHandler.selectScreenToShare).toHaveBeenCalled();
      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);

      jest.clearAllMocks();
      selfParticipant.sharesScreen.mockReturnValue(true);

      const stopResult = callingViewModel.callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(stopResult).toBeUndefined();
      expect(mockMediaStreamHandler.selectScreenToShare).not.toHaveBeenCalled();
      expect(mockCallingRepository.toggleScreenshare).toHaveBeenCalledWith(call);
    });
  });

  describe('MLS conference call', () => {
    beforeAll(() => {
      jest.useRealTimers();
    });

    it('uses the injected translate function for second-call warning copy', () => {
      const translate = jest.fn((translationKey: Parameters<Translate>[0]) => {
        return `translated:${translationKey}`;
      }) as Translate;
      const [callingViewModel] = buildCallingViewModel(translate);
      const joinedCall = buildCall(
        new Conversation('conversation1', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      );
      const primaryModalShow = jest.fn();

      joinedCall.state(STATE.MEDIA_ESTAB);
      callState.calls.push(joinedCall);
      PrimaryModal.show = primaryModalShow;

      createFireAndForgetInvoker({reportError: jest.fn()}).fireAndForget(() => {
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
    });
  });
});
