/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import '../../../../../../../../test/vitest/reactTestSetup';

import {toBeDisabled, toHaveAttribute, toHaveFocus} from '@testing-library/jest-dom/matchers';
import {fireEvent, render} from '@testing-library/react';
import type {ComponentProps} from 'react';
import ko from 'knockout';

import {CompositeMessage} from '../../../../../../repositories/entity/message/compositeMessage';
import {StyledApp} from '../../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../../uiKit/identity/theme/theme';

import {MessageButton} from './messageButton';
import {requireValueForTest} from '../../../../../../page/testSupport/rootContextTestSupport';
import {describe, expect, it, vi} from 'vitest';

expect.extend({toBeDisabled, toHaveAttribute, toHaveFocus} as unknown as Parameters<typeof expect.extend>[0]);

describe('MessageButton', () => {
  it('shows error message', async () => {
    const messageId = 'id';
    const messageError = 'error';
    const message: Partial<CompositeMessage> = {
      errorButtonId: ko.observable<string | undefined>(messageId),
      errorMessage: ko.observable(messageError),
      selectedButtonId: ko.observable<string | undefined>(''),
      waitingButtonId: ko.observable<string | undefined>(''),
    };

    const props = {
      id: messageId,
      label: 'buttonLabel',
      message: message as CompositeMessage,
    };

    const {queryByText} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <MessageButton {...props} />
      </StyledApp>,
    );
    expect(queryByText(messageError)).not.toBeNull();
  });

  it('renders selected button', async () => {
    const messageId = 'id';
    const message: Partial<CompositeMessage> = {
      errorButtonId: ko.observable<string | undefined>(''),
      errorMessage: ko.observable(''),
      selectedButtonId: ko.observable<string | undefined>(messageId),
      waitingButtonId: ko.observable<string | undefined>(''),
    };

    const props = {
      id: messageId,
      label: 'buttonLabel',
      message: message as CompositeMessage,
    };

    const {container} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <MessageButton {...props} />
      </StyledApp>,
    );

    expect(container.querySelector('[data-uie-name="message-button-error"]')).toBeNull();

    const selectedButton = container.querySelector(`button[data-uie-uid="${messageId}"]`);
    expect(selectedButton).not.toBeNull();

    expect(requireValueForTest(selectedButton).getAttribute('data-uie-selected')).toBe('true');
  });

  describe('offline', () => {
    const createProps = (onClick: () => void): ComponentProps<typeof MessageButton> => {
      const message: Partial<CompositeMessage> = {
        errorButtonId: ko.observable<string | undefined>(''),
        errorMessage: ko.observable(''),
        selectedButtonId: ko.observable<string | undefined>(''),
        waitingButtonId: ko.observable<string | undefined>(''),
      };
      return {id: 'id', label: 'Option', message: message as CompositeMessage, onClick};
    };
    const getOfflineLabel = (label: string): string => {
      return `${label}, not available offline`;
    };

    it('stays focusable, explains why and ignores clicks', () => {
      const onClick = vi.fn();
      const {getByRole} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <MessageButton {...createProps(onClick)} getOfflineLabel={getOfflineLabel} />
        </StyledApp>,
      );

      const button = getByRole('button', {name: 'Option, not available offline'});
      button.focus();
      fireEvent.click(button);

      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).not.toBeDisabled();
      expect(button).toHaveFocus();
      expect(onClick).not.toHaveBeenCalled();
    });

    it('does not change without an offline label', () => {
      const onClick = vi.fn();
      const {getByRole} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <MessageButton {...createProps(onClick)} />
        </StyledApp>,
      );

      const button = getByRole('button', {name: 'Option'});
      fireEvent.click(button);

      expect(button).not.toHaveAttribute('aria-disabled');
      expect(onClick).toHaveBeenCalledTimes(1);
    });
  });
});
