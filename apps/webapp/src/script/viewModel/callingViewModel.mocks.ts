/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {amplify} from 'amplify';
import ko from 'knockout';
import {container} from 'tsyringe';
import {vi} from 'vitest';

import {CALL_TYPE, CONV_TYPE} from '@wireapp/avs';

import {CallingViewModel} from './callingViewModel';

import {createExecutingFireAndForgetInvokerForTest} from '../commons/util/testUtils';
import type {AudioRepository} from '../repositories/audio/audioRepository';
import {Call} from '../repositories/calling/call';
import {CallingRepository} from '../repositories/calling/callingRepository';
import {CallState} from '../repositories/calling/callState';
import {Conversation} from '../repositories/entity/conversation';
import {MediaDevicesHandler} from '../repositories/media/mediaDevicesHandler';
import type {MediaStreamHandler} from '../repositories/media/mediaStreamHandler';
import {Core} from '../service/coreSingleton';
import type {Translate} from '../util/localizerUtil/translationTypes';
import {WebAppEvents} from '../webAppEvents';

type CallingViewModelSubscription = readonly [topic: string, callback: Function];

const callingViewModelSubscriptions: CallingViewModelSubscription[] = [];

export function disposeCallingViewModelSubscriptionsForTest(): void {
  for (const [topic, callback] of callingViewModelSubscriptions) {
    amplify.unsubscribe(topic, callback);
  }

  callingViewModelSubscriptions.length = 0;
}

export const mockCallingRepository = {
  startCall: vi.fn(),
  answerCall: vi.fn(),
  findCall: vi.fn(),
  onIncomingCall: vi.fn(),
  onRequestClientsCallback: vi.fn(),
  onRequestNewEpochCallback: vi.fn(),
  onCallParticipantChangedCallback: vi.fn(),
  onCallClosed: vi.fn(),
  leaveCall: vi.fn(),
  rejectCall: vi.fn(),
  toggleScreenshare: vi.fn().mockResolvedValue(undefined),
  setEpochInfo: vi.fn(),
  supportsConferenceCalling: true,
} as unknown as CallingRepository;

export const mockAudioRepository = {
  loop: vi.fn().mockResolvedValue(undefined),
  stop: vi.fn(),
} as unknown as AudioRepository;

export const mockMediaDevicesHandler = {
  initializeMediaDevices: vi.fn(() => {
    return Promise.resolve();
  }),
  getScreenSources: vi.fn().mockResolvedValue([]),
} as unknown as MediaDevicesHandler;

export const mockMediaStreamHandler = {
  selectScreenToShare: vi.fn(async (showScreenSelection: () => Promise<void>) => {
    await showScreenSelection();
  }),
} as unknown as MediaStreamHandler;

export const callState = new CallState();

export function buildCall(conversation: Conversation, convType = CONV_TYPE.ONEONONE): Call {
  return new Call({id: 'user1', domain: ''}, conversation, convType, {} as any, CALL_TYPE.NORMAL, {
    currentAvailableDeviceId: {audiooutput: ko.observable()},
  } as any);
}

export function buildCallingViewModel(
  translate: Translate,
  fireAndForgetInvoker: FireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest(),
): readonly [CallingViewModel, {readonly core: Core; readonly fireAndForgetInvoker: FireAndForgetInvoker}] {
  const mockCore = container.resolve(Core);
  const subscriptionSpy = vi.spyOn(amplify, 'subscribe');

  try {
    const callingViewModel = new CallingViewModel(
      mockCallingRepository,
      mockAudioRepository,
      mockMediaDevicesHandler,
      mockMediaStreamHandler,
      {} as any,
      {} as any,
      {} as any,
      translate,
      fireAndForgetInvoker,
      {} as any,
      callState,
      {
        isConferenceCallingEnabled: ko.pureComputed(() => {
          return true;
        }),
      } as any,
    );
    const callStateSubscription = subscriptionSpy.mock.calls.find(([topic]) => {
      return topic === WebAppEvents.CALL.STATE.TOGGLE;
    });
    if (callStateSubscription === undefined) {
      throw new Error('Expected CallingViewModel to subscribe to the call-state toggle event');
    }

    const [topic, contextOrCallback, callbackWithContext] = callStateSubscription;
    const subscriptionCallback = typeof contextOrCallback === 'function' ? contextOrCallback : callbackWithContext;
    if (typeof subscriptionCallback !== 'function') {
      throw new Error('Expected a callback for the call-state toggle event subscription');
    }

    callingViewModelSubscriptions.push([topic, subscriptionCallback]);

    return [callingViewModel, {core: mockCore, fireAndForgetInvoker}] as const;
  } finally {
    subscriptionSpy.mockRestore();
  }
}
