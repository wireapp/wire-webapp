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

/** @vitest-environment jsdom */

import '../../../../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../../../../../../test/vitest/reactTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import React from 'react';

import {render, act, fireEvent, waitFor} from '@testing-library/react';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../../../util/test/translateForTest';

import {MessageReactions, MessageReactionsProps} from './messageReactions';

import {MessageActionsId} from '../messageActions';
import {registerTestIdAttributeForEachTest} from '../../../../../../util/test/registerTestIdAttributeForEachTest';

const thumbsUpEmoji = '👍';
const likeEmoji = '❤️';
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

function createMessageReactionsTestProps(): MessageReactionsProps {
  return {
    translate: translateForTest,
    handleReactionClick: vi.fn(),
    messageFocusedTabIndex: 0,
    currentMsgActionName: '',
    toggleActiveMenu: vi.fn(),
    handleKeyDown: vi.fn(),
    handleCurrentMsgAction: vi.fn(),
    resetActionMenuStates: vi.fn(),
    wrapperRef: React.createRef<HTMLDivElement>(),
  };
}

describe('MessageReactions', () => {
  registerTestIdAttributeForEachTest({afterEach, beforeEach, testIdAttribute: 'data-uie-name'});

  it('outside click should close the emoji picker', async () => {
    const props = createMessageReactionsTestProps();
    let currentMsgActionName = props.currentMsgActionName;

    const {getByLabelText, getByPlaceholderText, getByTestId, queryByTestId, rerender} = render(
      <div ref={props.wrapperRef}>
        <MessageReactions {...props} />
      </div>,
      {wrapper: rootProviderWrapper},
    );

    const emojiButton = getByLabelText(translateForTest('accessibility.messageActionsMenuEmoji'));

    act(() => {
      fireEvent.click(emojiButton);
      currentMsgActionName = MessageActionsId.EMOJI;
      rerender(
        <div ref={props.wrapperRef}>
          <MessageReactions {...props} currentMsgActionName={currentMsgActionName} />
        </div>,
      );
    });

    const emojiPickerDialogId = 'emoji-picker-dialog';
    await waitFor(() => {
      expect(getByTestId(emojiPickerDialogId)).toBeDefined();
      expect(getByPlaceholderText(translateForTest('accessibility.emojiPickerSearchPlaceholder'))).toBeDefined();
    });

    act(() => {
      fireEvent.click(document);
    });

    expect(queryByTestId(emojiPickerDialogId)).toBeNull();
  });

  it('should call handleReactionClick on reaction click', () => {
    const props = createMessageReactionsTestProps();
    const {getByLabelText} = render(<MessageReactions {...props} />, {wrapper: rootProviderWrapper});

    const thumbsUpButton = getByLabelText(translateForTest('accessibility.messageActionsMenuThumbsUp'));
    const likeButton = getByLabelText(translateForTest('accessibility.messageActionsMenuLike'));

    fireEvent.click(thumbsUpButton);
    fireEvent.click(likeButton);

    expect(props.handleReactionClick).toHaveBeenCalledTimes(2);
    expect(props.handleReactionClick).toHaveBeenCalledWith(thumbsUpEmoji);
    expect(props.handleReactionClick).toHaveBeenCalledWith(likeEmoji);
  });
});
