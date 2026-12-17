/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import '../../../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {describe, expect, it, vi} from 'vitest';

import {render, fireEvent} from '@testing-library/react';
import ko from 'knockout';

import {ContentMessage} from '../../../../../repositories/entity/message/contentMessage';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../page/testSupport/rootContextTestSupport';
import {translate} from '../../../../../util/localizerUtil/translate';
import {translateForTest} from '../../../../../util/test/translateForTest';
import {createUuid} from '../../../../../util/uuid';

import {MessageActionsMenu, MessageActionsMenuProps} from './messageActions';
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

function createMessageActionsTestProps(): MessageActionsMenuProps {
  return {
    isMsgWithHeader: true,
    message: new ContentMessage(createUuid(), translateForTest),
    contextMenu: {entries: ko.observable([{label: 'option1', text: 'option1'}])},
    isMessageFocused: true,
    handleActionMenuVisibility: vi.fn(),
    handleReactionClick: vi.fn(),
    reactionsTotalCount: 0,
    isRemovedFromConversation: false,
    isPendingInOutbox: false,
  };
}

describe('MessageActions', () => {
  it('renders the message actions menu', () => {
    const props = createMessageActionsTestProps();
    const {getByLabelText} = render(<MessageActionsMenu {...props} />, {wrapper: rootProviderWrapper});
    const messageActionsMenu = getByLabelText(translate('accessibility.messageActionsMenuLabel'));
    expect(messageActionsMenu).toBeDefined();
  });

  it('renders the message actions buttons', () => {
    const props = createMessageActionsTestProps();
    const {getByLabelText} = render(<MessageActionsMenu {...props} />, {wrapper: rootProviderWrapper});
    const thumbsUpButton = getByLabelText(translate('accessibility.messageActionsMenuThumbsUp'));
    const likeButton = getByLabelText(translate('accessibility.messageActionsMenuLike'));
    const emojiButton = getByLabelText(translate('accessibility.messageActionsMenuEmoji'));
    const optionsButton = getByLabelText(translate('accessibility.conversationContextMenuOpenLabel'));
    expect(thumbsUpButton).toBeDefined();
    expect(likeButton).toBeDefined();
    expect(emojiButton).toBeDefined();
    expect(optionsButton).toBeDefined();
  });

  it('displays the context menu on options button click', () => {
    const props = createMessageActionsTestProps();
    const {getByLabelText, getByText, queryByText} = render(<MessageActionsMenu {...props} />, {
      wrapper: rootProviderWrapper,
    });
    const optionsButton = getByLabelText(translate('accessibility.conversationContextMenuOpenLabel'));
    fireEvent.click(optionsButton);
    expect(getByText('option1')).toBeDefined();
    expect(queryByText('option2')).toBeNull();
  });

  it('keeps the message actions menu open when context menu is open', () => {
    const props = createMessageActionsTestProps();
    const {getByLabelText, getByText} = render(<MessageActionsMenu {...props} />, {
      wrapper: rootProviderWrapper,
    });
    const optionsButton = getByLabelText(translate('accessibility.conversationContextMenuOpenLabel'));
    fireEvent.click(optionsButton);
    expect(getByText('option1')).toBeDefined();
  });

  it('keeps the reactions in place but disabled, and the reply enabled, when a change is refused', () => {
    const handleReactionClick = vi.fn();
    const {getByTestId} = render(
      <MessageActionsMenu
        {...createMessageActionsTestProps()}
        handleReactionClick={handleReactionClick}
        isChangeRefused
      />,
      {wrapper: rootProviderWrapper},
    );
    const thumbsUpButton = getByTestId('reactwith-thumbsup-messag');
    const emojiButton = getByTestId('reactwith-emoji-message');

    fireEvent.click(thumbsUpButton);
    fireEvent.click(emojiButton);
    fireEvent.keyDown(emojiButton, {key: 'Enter'});

    expect(thumbsUpButton).toHaveAttribute('aria-disabled', 'true');
    expect(thumbsUpButton).toHaveAttribute('title', 'featureNotAvailableOffline');
    expect(emojiButton).toHaveAttribute('aria-disabled', 'true');
    expect(handleReactionClick).not.toHaveBeenCalled();
    expect(getByTestId('do-reply-message')).not.toHaveAttribute('aria-disabled');
  });

  it('toggles the active message action on click of any action button', () => {
    const props = createMessageActionsTestProps();
    const {getByLabelText} = render(<MessageActionsMenu {...props} />, {wrapper: rootProviderWrapper});
    const thumbsUpButton = getByLabelText(translate('accessibility.messageActionsMenuThumbsUp'));
    const likeButton = getByLabelText(translate('accessibility.messageActionsMenuLike'));

    fireEvent.click(thumbsUpButton);
    expect(thumbsUpButton.getAttribute('aria-pressed')).toBe('true');
    expect(likeButton.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(likeButton);
    expect(thumbsUpButton.getAttribute('aria-pressed')).toBe('false');
    expect(likeButton.getAttribute('aria-pressed')).toBe('true');
  });
});
