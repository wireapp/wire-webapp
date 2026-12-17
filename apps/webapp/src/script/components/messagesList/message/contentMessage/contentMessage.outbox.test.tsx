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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import type {FunctionComponent, ReactNode} from 'react';

import {act, fireEvent, render} from '@testing-library/react';
import ko from 'knockout';

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {pendingOfflineMessagesFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {StatusType} from '../../../../message/statusType';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {Text} from '../../../../repositories/entity/message/text';
import {User} from '../../../../repositories/entity/user/user';
import {THEME_ID} from '../../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../../uiKit/layout/styledApp/styledApp';
import type {Translate} from '../../../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';
import {useNoInternetState} from '../../../../viewModel/warningsContainer/noInternetState';

import {ContentMessageComponent, ContentMessageProps} from './contentMessage';

describe.each([THEME_ID.LIGHT, THEME_ID.DARK])('content message with the outbox in the %s', themeId => {
  let params: ContentMessageProps;
  let message: ContentMessage;

  function createWrapper(
    isOutboxEnabled: boolean,
    translate: Translate = translateForTest,
  ): FunctionComponent<{children: ReactNode}> {
    const RootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        translate,
        isFeatureToggleEnabled: featureName => {
          return isOutboxEnabled && featureName === pendingOfflineMessagesFeatureToggleName;
        },
      }),
    );

    return function ThemedWrapper({children}) {
      return (
        <StyledApp themeId={themeId}>
          <RootProviderWrapper>{children}</RootProviderWrapper>
        </StyledApp>
      );
    };
  }

  beforeEach(() => {
    message = new ContentMessage(createUuid(), translateForTest);
    message.user(new User(createUuid(), '', translateForTest));
    const textAsset = new Text('', 'hello');
    vi.spyOn(textAsset, 'render').mockReturnValue('<span>hello</span>');
    message.assets.push(textAsset);
    message.timestamp(Date.now());

    params = {
      contextMenu: {entries: ko.observable([])},
      conversation: new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      findMessage: vi.fn(),
      isFocused: true,
      isLastDeliveredMessage: false,
      hideHeader: false,
      message,
      onClickAvatar: vi.fn(),
      onClickButton: vi.fn(),
      onClickCancelRequest: vi.fn(),
      onClickImage: vi.fn(),
      onClickInvitePeople: vi.fn(),
      onClickMessage: vi.fn(),
      onClickParticipants: vi.fn(),
      onClickReaction: vi.fn(),
      onClickReactionDetails: vi.fn(),
      onClickDetails: vi.fn(),
      onClickTimestamp: vi.fn(),
      onRetry: vi.fn(),
      selfId: {domain: '', id: createUuid()},
      isMsgElementsFocusable: true,
      isFileShareRestricted: false,
      loadUsersByIdsFromDb: vi.fn().mockResolvedValue([]),
    };
    message.outboxState('pending');
  });

  describe('waiting for connection', () => {
    it('shows the clock with its label for a pending message', () => {
      message.status(StatusType.SENDING);

      const {getByRole} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(getByRole('img', {name: 'outboxWaitingForConnection'})).toBeInTheDocument();
    });

    it('shows the clock for a message restored after a reload, before the outbox knows it', () => {
      message.status(StatusType.SENDING);
      message.outboxState(undefined);

      const {getByRole} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(getByRole('img', {name: 'outboxWaitingForConnection'})).toBeInTheDocument();
    });

    it('shows no clock while the send is in flight', () => {
      message.status(StatusType.SENDING);
      message.outboxState('sending');

      const {queryByRole} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(queryByRole('img', {name: 'outboxWaitingForConnection'})).not.toBeInTheDocument();
    });

    it.each([StatusType.SENT, StatusType.FAILED])('shows no clock for a %s message', status => {
      message.status(status);

      const {queryByRole} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(queryByRole('img', {name: 'outboxWaitingForConnection'})).not.toBeInTheDocument();
    });

    it('shows nothing of it with the toggle off', () => {
      message.status(StatusType.SENDING);

      const {queryByRole, container} = render(<ContentMessageComponent {...params} />, {
        wrapper: createWrapper(false),
      });

      expect(queryByRole('img', {name: 'outboxWaitingForConnection'})).not.toBeInTheDocument();
      expect(container.querySelector('.message-body-dimmed')).not.toBeInTheDocument();
    });

    it('shows no delivered state for a pending message', () => {
      message.status(StatusType.SENDING);
      message.expectsReadConfirmation = true;

      const {container} = render(<ContentMessageComponent {...params} is1to1 isLastDeliveredMessage />, {
        wrapper: createWrapper(true),
      });

      expect(container.querySelector('[data-uie-name="status-message-read-receipt-delivered"]')).toBeNull();
    });

    it('shows the delivered state of a sent message', () => {
      message.status(StatusType.SENT);
      message.expectsReadConfirmation = true;

      const {container} = render(<ContentMessageComponent {...params} is1to1 isLastDeliveredMessage />, {
        wrapper: createWrapper(true),
      });

      expect(container.querySelector('[data-uie-name="status-message-read-receipt-delivered"]')).not.toBeNull();
    });
  });

  describe('dimming', () => {
    it.each([StatusType.SENDING, StatusType.FAILED, StatusType.FEDERATION_ERROR])(
      'dims the content of a %s message',
      status => {
        message.status(status);

        const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

        expect(container.querySelector('.message-body')).toHaveClass('message-body-dimmed');
      },
    );

    it('does not dim a sent message', () => {
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(container.querySelector('.message-body')).not.toHaveClass('message-body-dimmed');
    });
  });

  describe('when a queued message goes out', () => {
    it('shows the clock again when the send in flight goes back to waiting', () => {
      message.status(StatusType.SENDING);
      message.outboxState('sending');
      const {queryByRole} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});
      expect(queryByRole('img', {name: 'outboxWaitingForConnection'})).not.toBeInTheDocument();

      act(() => {
        message.outboxState('pending');
      });

      expect(queryByRole('img', {name: 'outboxWaitingForConnection'})).toBeInTheDocument();
    });

    it('stops dimming it and showing the clock once it is sent', () => {
      message.status(StatusType.SENDING);
      const {container, queryByRole} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      act(() => {
        message.status(StatusType.SENT);
      });

      expect(container.querySelector('.message-body')).not.toHaveClass('message-body-dimmed');
      expect(queryByRole('img', {name: 'outboxWaitingForConnection'})).not.toBeInTheDocument();
    });
  });

  describe('written time', () => {
    /** Shows the time it is given, which the shared test translation leaves out */
    const translateWithTime = ((key: string, substitutions?: {time?: string}) => {
      return substitutions?.time === undefined ? key : `${key} ${substitutions.time}`;
    }) as Translate;

    function renderWithTime(): ReturnType<typeof render> {
      return render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true, translateWithTime)});
    }

    /** Local time, so that the days match the ones the labels show */
    function at(month: number, day: number, hours: number, minutes: number, year = 2026): number {
      return new Date(year, month, day, hours, minutes).getTime();
    }

    function sentAndWritten(sent: number, written: number): void {
      message.status(StatusType.SENT);
      message.timestamp(sent);
      message.written_time(new Date(written).toISOString());
    }

    const NOVEMBER = 10;
    const DECEMBER = 11;

    beforeEach(() => {
      vi.useFakeTimers({now: at(NOVEMBER, 17, 10, 30)});
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('shows only the time when it was written the day it was sent', () => {
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 17, 9, 30));

      expect(renderWithTime().getByText('outboxWrittenTimeAt 9:30 AM')).toBeInTheDocument();
    });

    it('shows the date when it was written another day', () => {
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 16, 9, 30));

      expect(renderWithTime().getByText('outboxWrittenTimeAt Nov 16, 9:30 AM')).toBeInTheDocument();
    });

    it('shows a clock time even when the sent time is relative', () => {
      vi.setSystemTime(at(NOVEMBER, 17, 10, 5));
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 16, 9, 30));

      const {getByText} = renderWithTime();

      expect(getByText('5 minutes ago')).toBeInTheDocument();
      expect(getByText('outboxWrittenTimeAt Nov 16, 9:30 AM')).toBeInTheDocument();
    });

    it('shows a clock time when the message was sent yesterday', () => {
      vi.setSystemTime(at(NOVEMBER, 18, 12, 0));
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 16, 9, 30));

      const {getByText} = renderWithTime();

      expect(getByText('conversationYesterday 10:00 AM')).toBeInTheDocument();
      expect(getByText('outboxWrittenTimeAt Nov 16, 9:30 AM')).toBeInTheDocument();
    });

    it('shows the year when it was written in another year than this one', () => {
      vi.setSystemTime(at(0, 1, 0, 30, 2027));
      sentAndWritten(at(0, 1, 0, 10, 2027), at(DECEMBER, 31, 23, 30));

      expect(renderWithTime().getByText('outboxWrittenTimeAt Dec 31 2026, 11:30 PM')).toBeInTheDocument();
    });

    it('stays silent when the message was sent within five minutes', () => {
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 17, 9, 55));

      expect(renderWithTime().queryByText(/outboxWrittenTimeAt/)).not.toBeInTheDocument();
    });

    it('stays silent when the sender says it was written after it was sent', () => {
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 17, 11, 0));

      expect(renderWithTime().queryByText(/outboxWrittenTimeAt/)).not.toBeInTheDocument();
    });

    it('stays silent for pending and failed messages, whose header time is the written time', () => {
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 17, 9, 30));

      for (const status of [StatusType.SENDING, StatusType.FAILED]) {
        message.status(status);
        const {queryByText, unmount} = renderWithTime();
        expect(queryByText(/outboxWrittenTimeAt/)).not.toBeInTheDocument();
        unmount();
      }
    });

    it('stays silent with the toggle off', () => {
      sentAndWritten(at(NOVEMBER, 17, 10, 0), at(NOVEMBER, 17, 9, 30));

      const {queryByText} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(false)});

      expect(queryByText(/outboxWrittenTime/)).not.toBeInTheDocument();
    });
  });

  describe('reacting and replying', () => {
    const replyButton = (container: HTMLElement): Element | null => {
      return container.querySelector('[data-uie-name="do-reply-message"]');
    };

    it('offers both on a pending message', () => {
      message.status(StatusType.SENDING);

      const {container, getByRole} = render(<ContentMessageComponent {...params} />, {
        wrapper: createWrapper(true),
      });

      expect(getByRole('group', {name: 'accessibility.messageActionsMenuLabel'})).toBeInTheDocument();
      expect(replyButton(container)).toBeInTheDocument();
    });

    it('offers neither while the send is in flight', () => {
      message.status(StatusType.SENDING);
      message.outboxState('sending');

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(replyButton(container)).not.toBeInTheDocument();
    });

    it('offers neither on a sending message with the toggle off', () => {
      message.status(StatusType.SENDING);
      message.outboxState(undefined);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(false)});

      expect(replyButton(container)).not.toBeInTheDocument();
    });

    it('still offers both on a sent message', () => {
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(false)});

      expect(replyButton(container)).toBeInTheDocument();
    });
  });

  describe('changes while offline', () => {
    const thumbsUp = (container: HTMLElement): Element | null => {
      return container.querySelector('[data-uie-name="reactwith-thumbsup-messag"]');
    };
    const pill = (container: HTMLElement): Element | null => {
      return container.querySelector('[data-uie-name="emoji-pill"]');
    };

    beforeEach(() => {
      message.reactions([['👍', [params.selfId]]]);
    });

    afterEach(() => {
      useNoInternetState.setState({hasNoInternet: false});
    });

    it('disables the reaction buttons and the pills of a sent message, and keeps reply', () => {
      useNoInternetState.setState({hasNoInternet: true});
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});

      expect(thumbsUp(container)).toHaveAttribute('aria-disabled', 'true');
      expect(thumbsUp(container)).toHaveAttribute('aria-label', 'featureNotAvailableOffline');
      expect(thumbsUp(container)).not.toHaveAttribute('disabled');
      expect(container.querySelector('[data-uie-name="reactwith-emoji-message"]')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      expect(pill(container)).toHaveAttribute('aria-disabled', 'true');
      expect(container.querySelector('[data-uie-name="do-reply-message"]')).not.toHaveAttribute('aria-disabled');
    });

    it('does nothing when a disabled reaction button is clicked', () => {
      useNoInternetState.setState({hasNoInternet: true});
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});
      fireEvent.click(thumbsUp(container) as Element);
      fireEvent.click(container.querySelector('[data-uie-name="reactwith-emoji-message"]') as Element);

      expect(params.onClickReaction).not.toHaveBeenCalled();
    });

    it('leaves refusing the click on a disabled pill to the message', () => {
      useNoInternetState.setState({hasNoInternet: true});
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});
      fireEvent.click(pill(container) as Element);

      expect(pill(container)).toHaveAttribute('aria-disabled', 'true');
      expect(params.onClickReaction).toHaveBeenCalledTimes(1);
    });

    it('keeps the reactions of a pending message enabled', () => {
      useNoInternetState.setState({hasNoInternet: true});
      message.status(StatusType.SENDING);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});
      fireEvent.click(thumbsUp(container) as Element);
      fireEvent.click(pill(container) as Element);

      expect(thumbsUp(container)).not.toHaveAttribute('aria-disabled');
      expect(pill(container)).not.toHaveAttribute('aria-disabled');
      expect(params.onClickReaction).toHaveBeenCalledTimes(2);
    });

    it('keeps the reactions of a failed message enabled', () => {
      useNoInternetState.setState({hasNoInternet: true});
      message.status(StatusType.FAILED);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});
      fireEvent.click(thumbsUp(container) as Element);
      fireEvent.click(pill(container) as Element);

      expect(thumbsUp(container)).not.toHaveAttribute('aria-disabled');
      expect(pill(container)).not.toHaveAttribute('aria-disabled');
      expect(params.onClickReaction).toHaveBeenCalledTimes(2);
    });

    it('keeps the reactions of a sent message enabled while online', () => {
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(true)});
      fireEvent.click(thumbsUp(container) as Element);

      expect(thumbsUp(container)).not.toHaveAttribute('aria-disabled');
      expect(pill(container)).not.toHaveAttribute('aria-disabled');
      expect(params.onClickReaction).toHaveBeenCalledWith('👍');
    });

    it('keeps the reactions of a sent message enabled with the toggle off', () => {
      useNoInternetState.setState({hasNoInternet: true});
      message.status(StatusType.SENT);

      const {container} = render(<ContentMessageComponent {...params} />, {wrapper: createWrapper(false)});

      expect(thumbsUp(container)).not.toHaveAttribute('aria-disabled');
      expect(pill(container)).not.toHaveAttribute('aria-disabled');
    });
  });
});
