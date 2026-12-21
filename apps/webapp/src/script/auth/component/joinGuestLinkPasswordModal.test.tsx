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

import '@testing-library/jest-dom/vitest';

import '../../../../test/vitest/intersectionObserverTestSetup';

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactTestSetup';
import '../../../../test/vitest/testIdAttributeTestSetup';

import {fireEvent, render} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {toBeDisabled, toBeVisible, toHaveAttribute, toHaveValue} from '@testing-library/jest-dom/matchers';

import {setStrings, translate} from '../../util/localizerUtil/translate';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';

import en from '../../../i18n/en-US.json';

import {JoinGuestLinkPasswordModal} from './joinGuestLinkPasswordModal';
import type {JoinGuestLinkPasswordModalProps} from './joinGuestLinkPasswordModal';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translate}),
);

expect.extend({toBeDisabled, toBeVisible, toHaveAttribute, toHaveValue} as unknown as Parameters<
  typeof expect.extend
>[0]);

describe('JoinGuestLinkPasswordModal', () => {
  let onSubmitPasswordMock: (password: string) => void;
  let props: JoinGuestLinkPasswordModalProps;
  let rootProviderWrapper: ReturnType<typeof createRootProviderWrapperForTest>;

  beforeEach(() => {
    setStrings({en});
    onSubmitPasswordMock = vi.fn<(password: string) => void>();
    props = {
      onSubmitPassword: onSubmitPasswordMock,
      onClose: vi.fn(),
      conversationName: 'test group',
      error: null,
    };
    rootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));
  });

  afterEach(() => {
    setStrings({});
  });

  it('renders a dialog and closes when its background is clicked', () => {
    const onClose = vi.fn();
    const {container, getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <JoinGuestLinkPasswordModal {...props} onClose={onClose} />
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );

    expect(getByRole('dialog')).toBeVisible();

    const modalBackground = requireValueForTest(container.querySelector('[data-uie-name="modal-background"]'));
    fireEvent.click(modalBackground);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows and hides the password using the labelled toggle', () => {
    const {getByRole, getByLabelText} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <JoinGuestLinkPasswordModal {...props} />
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );
    const passwordInput = getByLabelText(/Conversation password/);

    fireEvent.change(passwordInput, {target: {value: 'example-password'}});
    expect(passwordInput).toHaveAttribute('type', 'password');

    fireEvent.click(getByRole('button', {name: translate('showTogglePasswordLabel')}));

    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(passwordInput).toHaveValue('example-password');

    fireEvent.click(getByRole('button', {name: translate('hideTogglePasswordLabel')}));

    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(passwordInput).toHaveValue('example-password');
  });

  it('should call onSubmitPassword with the password value when the form is submitted', () => {
    const {getByRole, getByLabelText} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <JoinGuestLinkPasswordModal {...props} />
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );
    const input = getByLabelText(/Conversation password/) as HTMLInputElement;
    const joinConversationButton = getByRole('button', {name: translate('guestLinkPasswordModal.joinConversation')});
    fireEvent.change(input, {target: {value: 'password'}});
    fireEvent.click(joinConversationButton);
    expect(onSubmitPasswordMock).toHaveBeenCalledWith('password');
  });

  it('should disable the join conversation button when the password input is empty', () => {
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <JoinGuestLinkPasswordModal {...props} />
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );
    const joinConversationButton = getByRole('button', {name: translate('guestLinkPasswordModal.joinConversation')});
    expect(joinConversationButton).toBeDisabled();
  });

  it('should enable the join conversation button when the password input is not empty', () => {
    const {getByRole, getByLabelText} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <JoinGuestLinkPasswordModal {...props} />
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );
    const input = getByLabelText(/Conversation password/);
    const joinConversationButton = getByRole('button', {name: translate('guestLinkPasswordModal.joinConversation')});
    fireEvent.change(input, {target: {value: 'password'}});
    expect(joinConversationButton).not.toBeDisabled();
  });

  it('should not call onSubmitPassword with an empty string when the form is submitted with an empty password input', () => {
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <JoinGuestLinkPasswordModal {...props} />
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );
    const joinConversationButton = getByRole('button', {name: translate('guestLinkPasswordModal.joinConversation')});
    joinConversationButton.click();
    expect(onSubmitPasswordMock).toHaveBeenCalledTimes(0);
  });

  it('shows only a new meeting failure after submission and distinguishes password errors from request errors', () => {
    const originalUrl = window.location.href;
    window.history.replaceState(null, '', '?meeting_domain=example.com&meeting_key=key&meeting_code=code');
    try {
      const staleError = new Error('Earlier failure');
      const {getByText, getByLabelText, getByTestId, queryByText, rerender} = render(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <IntlProvider locale="en" messages={en}>
                <JoinGuestLinkPasswordModal {...props} error={staleError} />
              </IntlProvider>
            ),
          })}
        </ThemeProvider>,
      );
      expect(getByText(translate('meetingJoin.passwordHeadline'))).toBeInTheDocument();
      expect(getByLabelText(/Meeting password/)).toBeInTheDocument();
      expect(queryByText(translate('meetingJoin.joinFailed'))).not.toBeInTheDocument();
      fireEvent.change(getByTestId('guest-link-join-password-input'), {target: {value: 'wrong'}});
      fireEvent.click(getByTestId('guest-link-join-submit-button'));
      rerender(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <IntlProvider locale="en" messages={en}>
                <JoinGuestLinkPasswordModal {...props} error={staleError} />
              </IntlProvider>
            ),
          })}
        </ThemeProvider>,
      );
      expect(queryByText(translate('meetingJoin.joinFailed'))).not.toBeInTheDocument();
      rerender(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <IntlProvider locale="en" messages={en}>
                <JoinGuestLinkPasswordModal {...props} error={new Error('Request failed')} />
              </IntlProvider>
            ),
          })}
        </ThemeProvider>,
      );
      expect(getByText(translate('meetingJoin.joinFailed'))).toBeInTheDocument();
      fireEvent.click(getByTestId('guest-link-join-submit-button'));
      expect(queryByText(translate('meetingJoin.joinFailed'))).not.toBeInTheDocument();
      rerender(
        <ThemeProvider>
          {defaultTranslateRootProviderWrapper({
            children: (
              <IntlProvider locale="en" messages={en}>
                <JoinGuestLinkPasswordModal
                  {...props}
                  error={Object.assign(new Error('wrong password'), {label: 'invalid-meeting-password'})}
                />
              </IntlProvider>
            ),
          })}
        </ThemeProvider>,
      );
      expect(getByText(translate('meetingJoin.passwordFailed'))).toBeInTheDocument();
      expect(getByText(translate('guestLinkPasswordModal.learnMoreLink'))).toBeInTheDocument();
    } finally {
      window.history.replaceState(null, '', originalUrl);
    }
  });
});
