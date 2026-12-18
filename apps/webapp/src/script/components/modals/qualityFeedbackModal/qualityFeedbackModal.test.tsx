/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import './../../../../../test/vitest/reactActTestSetup';

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

import '../../../../../test/runnerFixtures/qualityFeedbackModal.mocks';

import {render, cleanup, fireEvent, act, type RenderResult} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {amplify} from 'amplify';
import {container} from 'tsyringe';

import {CALL_TYPE, CONV_TYPE} from '@wireapp/avs';
import {WebAppEvents} from '../../../webAppEvents';

import {TestFactory} from '../../../../../test/helper/testFactory';

import {useCallAlertState} from '../../calling/useCallAlertState';
import {CALL_QUALITY_FEEDBACK_KEY} from './constants';
import {RatingListLabel} from './typings';
import {Call} from '../../../repositories/calling/call';
import {Participant} from '../../../repositories/calling/participant';
import {CallingRepository} from '../../../repositories/calling/callingRepository';
import {User} from '../../../repositories/entity/user/user';
import {EventName} from '../../../repositories/tracking/eventName';
import {Segmentation} from '../../../repositories/tracking/segmentation';
import {UserState} from '../../../repositories/user/userState';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import {QualityFeedbackModal} from './qualityFeedbackModal';
import {translateForTest} from '../../../util/test/translateForTest';
import {registerCallCanvasContextForTest} from '../../../util/test/mock/callCanvas.mock';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import en from '../../../../i18n/en-US.json';
import {setStrings} from '../../../util/localizerUtil/translate';

import {createConversationForTest} from '../../../repositories/entity/testSupport/conversationEntityTestSupport';
import {createMediaDevicesHandlerForTest} from '../../../repositories/media/testSupport/mediaDevicesHandlerTestSupport';

describe('QualityFeedbackModal', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  function translateQualityFeedbackForTest(translationKey: Parameters<typeof translateForTest>[0]): string {
    switch (translationKey) {
      case 'qualityFeedback.skip':
        return 'Skip';
      case 'qualityFeedback.doNotAskAgain':
        return "Don't ask again";
      default:
        return translateForTest(translationKey);
    }
  }

  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );
  let callingRepository: CallingRepository;
  let call: Call;
  const testFactory = new TestFactory();
  const user = new User('userId', 'domain', translateForTest);
  let userState: UserState;
  let originalSelfUser: User;
  let originalQualityFeedback: string | null;

  beforeEach(() => {
    vi.useFakeTimers();
    originalQualityFeedback = localStorage.getItem(CALL_QUALITY_FEEDBACK_KEY);
    localStorage.removeItem(CALL_QUALITY_FEEDBACK_KEY);
    originalSelfUser = userState.self();
    userState.self(user);
  });

  afterEach(async () => {
    try {
      await act(async () => {
        await vi.runAllTimersAsync();
      });
    } finally {
      cleanup();
      vi.useRealTimers();
      vi.restoreAllMocks();
      useCallAlertState.setState(useCallAlertState.getInitialState());
      userState.self(originalSelfUser);
      if (originalQualityFeedback === null) {
        localStorage.removeItem(CALL_QUALITY_FEEDBACK_KEY);
      } else {
        localStorage.setItem(CALL_QUALITY_FEEDBACK_KEY, originalQualityFeedback);
      }
    }
  });

  registerCallCanvasContextForTest({beforeEach: beforeAll, afterEach: afterAll});

  beforeAll(() => {
    return testFactory.exposeCallingActors().then(injectedCallingRepository => {
      callingRepository = injectedCallingRepository;
      userState = container.resolve(UserState);
      const conversation = createConversationForTest();
      const selfUser = new User('', '', translateForTest);
      selfUser.isMe = true;
      const selfParticipant = new Participant(selfUser, 'client1');

      call = new Call(
        user.qualifiedId,
        conversation,
        CONV_TYPE.CONFERENCE,
        selfParticipant,
        CALL_TYPE.NORMAL,
        createMediaDevicesHandlerForTest(),
      );

      callingRepository['conversationState'].conversations.push(conversation);
      callingRepository['callState'].calls([call]);
    });
  });

  const renderQualityFeedbackModal = (): RenderResult => {
    setStrings({en});

    return render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <IntlProvider locale="en" messages={en}>
              <QualityFeedbackModal callingRepository={callingRepository} translate={translateQualityFeedbackForTest} />
            </IntlProvider>
          ),
        })}
      </ThemeProvider>,
    );
  };

  it('should not render if qualityFeedbackModalShown is false', () => {
    renderQualityFeedbackModal();

    act(() => {
      useCallAlertState.getState().setQualityFeedbackModalShown(false);
    });

    expect(useCallAlertState.getState().qualityFeedbackModalShown).toBe(false);
  });

  it('should render correctly when qualityFeedbackModalShown is true', () => {
    renderQualityFeedbackModal();

    act(() => {
      useCallAlertState.getState().setQualityFeedbackModalShown(true);
      useCallAlertState.getState().setConversationId(call.conversation.qualifiedId);
    });

    expect(useCallAlertState.getState().qualityFeedbackModalShown).toBe(true);
  });

  it('should close modal on skip', () => {
    const {getByText} = renderQualityFeedbackModal();

    act(() => {
      useCallAlertState.getState().setQualityFeedbackModalShown(true);
      useCallAlertState.getState().setConversationId(call.conversation.qualifiedId);
    });

    vi.spyOn(amplify, 'publish').mockReturnValue({
      eventKey: WebAppEvents.ANALYTICS.EVENT,
      type: EventName.CALLING.QUALITY_REVIEW,
      value: {
        [Segmentation.CALL.QUALITY_REVIEW_LABEL]: RatingListLabel.DISMISSED,
      },
    } as never);

    fireEvent.click(getByText('Skip'));

    expect(amplify.publish).toHaveBeenCalledWith(WebAppEvents.ANALYTICS.EVENT, EventName.CALLING.QUALITY_REVIEW, {
      [Segmentation.CALL.QUALITY_REVIEW_LABEL]: RatingListLabel.DISMISSED,
      [Segmentation.CALL.DURATION]: 0,
      [Segmentation.CALL.PARTICIPANTS]: 0,
      [Segmentation.CALL.SCREEN_SHARE]: false,
      [Segmentation.CALL.VIDEO]: false,
    });

    expect(useCallAlertState.getState().qualityFeedbackModalShown).toBe(false);
  });

  it('should send quality feedback and close modal on rating click', () => {
    const {getByText} = renderQualityFeedbackModal();

    act(() => {
      useCallAlertState.getState().setQualityFeedbackModalShown(true);
      useCallAlertState.getState().setConversationId(call.conversation.qualifiedId);
    });

    vi.spyOn(amplify, 'publish').mockReturnValue({
      eventKey: WebAppEvents.ANALYTICS.EVENT,
      type: EventName.CALLING.QUALITY_REVIEW,
      value: {
        [Segmentation.CALL.QUALITY_REVIEW_LABEL]: RatingListLabel.ANSWERED,
      },
    } as never);

    fireEvent.click(getByText('5'));

    expect(amplify.publish).toHaveBeenCalledWith(WebAppEvents.ANALYTICS.EVENT, EventName.CALLING.QUALITY_REVIEW, {
      [Segmentation.CALL.SCORE]: 5,
      [Segmentation.CALL.QUALITY_REVIEW_LABEL]: RatingListLabel.ANSWERED,
      [Segmentation.CALL.DURATION]: 0,
      [Segmentation.CALL.PARTICIPANTS]: 0,
      [Segmentation.CALL.SCREEN_SHARE]: false,
      [Segmentation.CALL.VIDEO]: false,
    });

    expect(useCallAlertState.getState().qualityFeedbackModalShown).toBe(false);
  });

  it('should store the doNotAskAgain state in localStorage', () => {
    const {getByText} = renderQualityFeedbackModal();

    act(() => {
      useCallAlertState.getState().setQualityFeedbackModalShown(true);
      useCallAlertState.getState().setConversationId(call.conversation.qualifiedId);
    });

    const checkbox = getByText("Don't ask again");
    fireEvent.click(checkbox);
    fireEvent.click(getByText('5'));

    act(() => {
      const storedQualityFeedbackState = localStorage.getItem(CALL_QUALITY_FEEDBACK_KEY);
      const storedData = JSON.parse(storedQualityFeedbackState ?? '{}');
      expect(storedData['userId']).toBeNull();
    });
  });
});
