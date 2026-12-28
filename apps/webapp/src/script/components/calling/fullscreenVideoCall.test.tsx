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
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import '../../../../test/vitest/teamStateTestSetup';
import '../../../../test/vitest/reactActTestSetup';

import '../../../../test/runnerFixtures/fullscreenVideoCall.mocks';

import {act, cleanup, fireEvent, render} from '@testing-library/react';
import {createStore} from 'zustand/vanilla';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import type {JSX} from '@emotion/react/jsx-runtime';

vi.mock('../../uiKit/layout/matchMedia/matchMedia', async importOriginal => {
  return {
    ...(await importOriginal<typeof import('../../uiKit/layout/matchMedia/matchMedia')>()),
    useMatchMedia: vi.fn(),
  };
});

import {QUERY} from '../../uiKit/utils/mediaQueries';
import {useMatchMedia} from '../../uiKit/layout/matchMedia/matchMedia';
import {noop} from 'noop-esm';

import {Call} from '../../repositories/calling/call';
import {Participant} from '../../repositories/calling/participant';
import type {CallingRepository} from '../../repositories/calling/callingRepository';
import {Grid} from '../../repositories/calling/videoGridHandler';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {PropertiesRepository} from '../../repositories/properties/propertiesRepository';
import {PropertiesService} from '../../repositories/properties/propertiesService';
import {SelfService} from '../../repositories/self/selfService';
import {createMediaDevicesHandlerForTest} from '../../repositories/media/testSupport/mediaDevicesHandlerTestSupport';
import {BackgroundEffectsController} from '../../repositories/media/backgroundEffects/backgroundEffectsController';
import {BackgroundEffectsHandler} from '../../repositories/media/backgroundEffectsHandler';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import {translateForTest} from '../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import type {MeetingStoreState} from '../meeting/meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../meeting/meetingStore/meetingStoreProvider';
import {FullscreenVideoCall, FullscreenVideoCallProps} from './fullscreenVideoCall';
import {CallingViewMode, CallState} from '../../repositories/calling/callState';
import {minimizeSelfViewFeatureToggleName} from '../../featureToggles/startupFeatureToggleNames';
import {useCallAlertState} from './useCallAlertState';
import {KEY} from '../../util/keyboardUtil';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';

import {observable} from 'knockout';

const useMatchMediaMock = useMatchMedia as Mock;

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

function createCallingRepositoryForTest(): CallingRepository {
  const backgroundEffectsController: BackgroundEffectsController = {
    getQuality: vi.fn(),
    getCapabilityInfo: vi.fn(),
  } as unknown as BackgroundEffectsController;
  const backgroundEffectsHandler = new BackgroundEffectsHandler(
    backgroundEffectsController,
    createExecutingFireAndForgetInvokerForTest(),
  );

  return {
    getBackgroundEffectsHandler: () => {
      return backgroundEffectsHandler;
    },
    isSuperhighQualityTierAllowed: vi.fn(),
  } as unknown as CallingRepository;
}

const meetingStore = createStore<MeetingStoreState>(() => {
  return {
    meetingSeries: [],
    isLoading: false,
    hasLoadError: false,
    loadMeetings: vi.fn(),
    scheduleMeeting: vi.fn(),
    meetNowMeeting: vi.fn(),
    updateMeeting: vi.fn(),
    rotateMeetingLink: vi.fn(),
    deleteMeetingForMe: vi.fn(),
    deleteMeetingForAll: vi.fn(),
    removeMeetingByQualifiedId: vi.fn(),
    syncMeetingByQualifiedId: vi.fn(),
    loadMeetingForEdit: vi.fn(),
  };
});

const FullscreenVideoCallWithMeetingStore = (props: FullscreenVideoCallProps): JSX.Element => {
  return (
    <MeetingStoreProvider store={meetingStore}>
      <FullscreenVideoCall {...props} />
    </MeetingStoreProvider>
  );
};

describe('connection statistics integration', () => {
  registerCallCanvasContextForTest({afterEach, beforeEach});

  describe('fullscreenVideoCall', () => {
    const createProps = (): FullscreenVideoCallProps => {
      const conversation = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      vi.spyOn(conversation, 'supportsVideoCall').mockReturnValue(true);
      const selfUser = new User('', '', translateForTest);
      selfUser.isMe = true;
      const call = new Call(
        {domain: '', id: ''},
        new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
        0,
        new Participant(selfUser, ''),
        0,
        createMediaDevicesHandlerForTest(),
      );
      const props: Partial<FullscreenVideoCallProps> = {
        call,
        canShareScreen: false,
        conversation: conversation,
        isChoosingScreen: false,
        isMuted: false,
        propertiesRepository: new PropertiesRepository(
          {} as PropertiesService,
          {} as SelfService,
          translateForTest,
          createExecutingFireAndForgetInvokerForTest(),
        ),
        mediaDevicesHandler: createMediaDevicesHandlerForTest(),
        callingRepository: createCallingRepositoryForTest(),
        videoGrid: {grid: [], thumbnail: null} as Grid,
      };
      return props as FullscreenVideoCallProps;
    };

    beforeEach(() => {
      vi.useFakeTimers();
      useMatchMediaMock.mockImplementation(query => {
        return query === QUERY.desktop;
      });
    });

    afterEach(() => {
      cleanup();
      act(() => {
        vi.runOnlyPendingTimers();
      });
      act(() => {
        useCallAlertState.setState({isGroupCall: false});
      });
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('opens statistics from the header and switches between details and participants', () => {
      const props = createProps();
      const view = render(<ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>, {
        wrapper: rootProviderWrapper,
      });
      const stats = view.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsGood'});
      fireEvent.click(stats);
      expect(stats).toHaveAttribute('aria-expanded', 'true');
      expect(view.getByRole('dialog', {name: 'videoCallStatsTitle'})).toBeInTheDocument();
      fireEvent.click(view.getByRole('button', {name: 'redirectShowDetails'}));
      expect(stats).toHaveAttribute('aria-expanded', 'false');
      expect(view.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view.getByRole('complementary', {name: 'videoCallStatsTitle'})).toBeInTheDocument();
      expect(view.getByRole('combobox', {name: 'videoCallStatsInterval'})).toHaveValue('10');
      expect(view.container.querySelector('.call-ui__participant-list__wrapper')).toBeNull();
      const participants = view.getByTestId('do-toggle-call-participants-list');
      fireEvent.click(participants);
      expect(view.queryByRole('complementary')).not.toBeInTheDocument();
      expect(participants).toHaveAttribute('aria-checked', 'true');
      expect(view.container.querySelectorAll('.call-ui__participant-list__wrapper')).toHaveLength(1);
      fireEvent.click(stats);
      expect(participants).toHaveAttribute('aria-checked', 'false');
      expect(stats).toHaveAttribute('aria-expanded', 'true');
      expect(view.container.querySelector('.call-ui__participant-list__wrapper')).toBeNull();
      fireEvent.click(view.getByRole('button', {name: 'redirectShowDetails'}));
      fireEvent.click(view.getByRole('button', {name: 'modalCloseButton'}));
      expect(view.queryByRole('complementary')).not.toBeInTheDocument();
    });

    it.each([false, true])('opens the header statistics and their details when Off (mobile=%s)', mobile => {
      useMatchMediaMock.mockImplementation(query => {
        return mobile ? query === QUERY.mobile : query === QUERY.desktop;
      });
      const props = createProps();
      Object.defineProperty(props.callingRepository, 'networkQualityIntervalSeconds', {value: observable(0)});
      const view = render(<ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>, {
        wrapper: rootProviderWrapper,
      });
      fireEvent.click(view.getByRole('button', {name: 'videoCallStatsTitle: videoCallStatsOff'}));
      expect(view.getByRole('heading', {name: 'videoCallStatsConnectionOffTitle'})).toBeInTheDocument();
      fireEvent.click(view.getByRole('button', {name: 'redirectShowDetails'}));
      expect(view.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view.getByRole('complementary', {name: 'videoCallStatsTitle'})).toBeInTheDocument();
      expect(view.getByRole('heading', {name: 'videoCallStatsYourConnectionStats'})).toBeInTheDocument();
      expect(view.getByRole('combobox', {name: 'videoCallStatsInterval'})).toHaveValue('0');
      fireEvent.click(view.getByRole('button', {name: 'modalCloseButton'}));
      expect(view.queryByRole('complementary')).not.toBeInTheDocument();
    });

    it('always shows the security line in the timer', () => {
      const {getByTestId} = render(
        <ThemeProvider>
          {rootProviderWrapper({children: <FullscreenVideoCallWithMeetingStore {...createProps()} />})}
        </ThemeProvider>,
      );

      expect(getByTestId('video-timer').contains(getByTestId('call-security-line'))).toBe(true);
    });

    it('keeps the one-on-one self preview unchanged when minimization is disabled by default', () => {
      const props = createProps();
      props.videoGrid = {grid: [], thumbnail: props.call.getSelfParticipant()};

      const {container, queryByRole} = render(
        <ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(queryByRole('button', {name: 'videoCallOverlayMinimizeSelfVideo'})).toBeNull();
      expect(container.querySelector('[data-uie-name="self-preview-minimized-controls"]')).toBeNull();
      expect(container.querySelector('[data-uie-name="self-video-thumbnail-wrapper"]')).toBeInTheDocument();
    });

    it('keeps the remote group tile visible without self-preview controls by default', () => {
      const props = createProps();
      const remoteParticipant = new Participant(new User('remote', '', translateForTest), 'remote-client');
      props.videoGrid = {grid: [props.call.getSelfParticipant(), remoteParticipant], thumbnail: null};

      const {getByRole, queryByRole, container} = render(
        <ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(queryByRole('button', {name: 'videoCallOverlayMinimizeSelfVideo'})).toBeNull();
      expect(container.querySelector('[data-user-id="remote"]')).toBeInTheDocument();
      expect(container.querySelector('[data-uie-name="self-preview-minimized-controls"]')).toBeNull();
      expect(getByRole('button', {name: 'Focus video remote'})).toBeVisible();
    });

    it('shows the self-preview control when enabled even if the call alert state is stale', () => {
      act(() => {
        useCallAlertState.setState({isGroupCall: true});
      });
      const props = createProps();
      props.videoGrid = {grid: [], thumbnail: props.call.getSelfParticipant()};
      const featureEnabledWrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          isFeatureToggleEnabled: featureName => {
            return featureName === minimizeSelfViewFeatureToggleName;
          },
        }),
      );

      const {getByRole} = render(<ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>, {
        wrapper: featureEnabledWrapper,
      });

      expect(getByRole('button', {name: 'videoCallOverlayMinimizeSelfVideo'})).toBeInTheDocument();
    });

    it('shows the self-tile control without hiding the remote tile when enabled in a group call', () => {
      const props = createProps();
      const remoteParticipant = new Participant(new User('remote', '', translateForTest), 'remote-client');
      props.videoGrid = {grid: [props.call.getSelfParticipant(), remoteParticipant], thumbnail: null};
      const featureEnabledWrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          isFeatureToggleEnabled: featureName => {
            return featureName === minimizeSelfViewFeatureToggleName;
          },
        }),
      );

      const {getByRole} = render(<ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>, {
        wrapper: featureEnabledWrapper,
      });

      expect(getByRole('button', {name: 'videoCallOverlayMinimizeSelfVideo'})).toBeInTheDocument();
      expect(getByRole('button', {name: 'Focus video remote'})).toBeVisible();
    });

    it('has no active speaker toggle for calls with more less than 3 participants', () => {
      const props = createProps();
      const {queryByTestId} = render(
        <ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>,
        {
          wrapper: rootProviderWrapper,
        },
      );

      expect(queryByTestId('do-call-controls-video-call-view')).toBeNull();
    });

    it('resets the maximized participant on active speaker switch', async () => {
      useMatchMediaMock.mockImplementation(mediaQuery => {
        return mediaQuery === QUERY.desktop;
      });
      const setMaximizedSpy = vi.fn();
      const props = createProps();
      props.setMaximizedParticipant = setMaximizedSpy;
      props.setActiveCallViewTab = noop;
      props.call.addParticipant(new Participant(new User('a', '', translateForTest), 'a'));
      props.call.addParticipant(new Participant(new User('b', '', translateForTest), 'b'));
      props.call.addParticipant(new Participant(new User('c', '', translateForTest), 'd'));
      props.call.addParticipant(new Participant(new User('e', '', translateForTest), 'f'));

      const {getByTestId, getByText} = render(
        <ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>,
        {
          wrapper: rootProviderWrapper,
        },
      );
      const callViewToggleButton = getByTestId('do-call-controls-video-call-view');

      act(() => {
        callViewToggleButton.click();
      });

      expect(getByText('videoCallOverlayViewModeLabel')).toBeDefined();

      const viewModeAllSpeakersOption = getByText('videoCallOverlayViewModeSpeakers');
      act(() => {
        viewModeAllSpeakersOption.click();
      });

      expect(setMaximizedSpy).toHaveBeenCalledWith(props.call, null);
    });

    it('traps focus when Tab key is pressed', () => {
      const props = createProps();
      const callState = new CallState();
      callState.viewMode(CallingViewMode.FULL_SCREEN);
      props.callState = callState;

      render(<ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>, {
        wrapper: rootProviderWrapper,
      });

      const wrapper = document.querySelector('[data-uie-name="fullscreen-video-call"]') as HTMLElement;

      const event = new KeyboardEvent('keydown', {
        key: KEY.TAB,
        bubbles: true,
        cancelable: true,
      });

      const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
      const stopPropagationSpy = vi.spyOn(event, 'stopPropagation');

      act(() => {
        wrapper.dispatchEvent(event);
      });

      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(stopPropagationSpy).toHaveBeenCalled();
    });

    it('does not trap focus when pressed key is not Tab', () => {
      const props = createProps();
      const callState = new CallState();
      callState.viewMode(CallingViewMode.FULL_SCREEN);
      props.callState = callState;

      render(<ThemeProvider>{<FullscreenVideoCallWithMeetingStore {...props} />}</ThemeProvider>, {
        wrapper: rootProviderWrapper,
      });

      const wrapper = document.querySelector('[data-uie-name="fullscreen-video-call"]') as HTMLElement;

      const event = new KeyboardEvent('keydown', {
        key: KEY.SPACE,
        bubbles: true,
        cancelable: true,
      });

      const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
      const stopPropagationSpy = vi.spyOn(event, 'stopPropagation');

      act(() => {
        wrapper.dispatchEvent(event);
      });

      expect(preventDefaultSpy).not.toHaveBeenCalled();
      expect(stopPropagationSpy).not.toHaveBeenCalled();
    });
  });
});
