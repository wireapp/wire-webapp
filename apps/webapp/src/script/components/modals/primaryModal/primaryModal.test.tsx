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

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {render, fireEvent, act} from '@testing-library/react';

import {withTheme} from '../../../auth/util/test/testUtil';
import {
  createExecutingFireAndForgetInvokerForTest,
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import {PrimaryModalComponent} from './primaryModal';
import {PrimaryModalType} from './primaryModalTypes';

import {PrimaryModal, removeCurrentModal, usePrimaryModalState} from '.';
import {translateForTest} from '../../../util/test/translateForTest';

const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest, fireAndForgetInvoker}),
);

describe('PrimaryModal', () => {
  beforeEach(() => {
    removeCurrentModal();
  });

  it('replaces confirmation with a loading modal and lets Escape dismiss it', () => {
    const close = jest.fn();
    render(
      withTheme(<PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />),
      {wrapper: rootProviderWrapper},
    );
    act(() => {
      PrimaryModal.show(PrimaryModal.type.CONFIRM, {close, text: {title: 'Confirm'}}, 'upload', translateForTest);
      PrimaryModal.replace(
        PrimaryModal.type.LOADING,
        {
          preventClose: true,
          hideCloseBtn: true,
          text: {title: 'Sending'},
        },
        translateForTest,
      );
    });
    expect(usePrimaryModalState.getState().currentModalId).toBe('upload');
    expect(usePrimaryModalState.getState().currentModalContent.currentType).toBe(PrimaryModal.type.LOADING);
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(document, {key: 'Escape'});
    expect(usePrimaryModalState.getState().currentModalId).toBeNull();
  });

  it('places an optional force choice after the actions and submits the selected value', () => {
    const action = jest.fn();
    const {getByTestId, getByRole} = render(
      withTheme(<PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />),
      {wrapper: rootProviderWrapper},
    );
    act(() => {
      PrimaryModal.show(
        PrimaryModal.type.OPTION,
        {
          optionPosition: 'after-actions',
          optionVariant: 'warning',
          text: {title: 'Send logs', option: 'Force export'},
          primaryAction: {text: 'Send', action},
        },
        undefined,
        translateForTest,
      );
    });
    const checkbox = getByRole('checkbox');
    const button = getByTestId('do-action');
    expect(button.compareDocumentPosition(checkbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    fireEvent.click(button);
    expect(action).toHaveBeenCalledWith(true);
  });

  describe('Confirm', () => {
    it('keeps the modal open when the action throws synchronously', () => {
      const actionError = new Error('Modal action threw synchronously');
      const reportedBrowserErrors: unknown[] = [];
      const {getByRole} = render(
        withTheme(<PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />),
        {wrapper: rootProviderWrapper},
      );
      act(() => {
        PrimaryModal.show(
          PrimaryModal.type.CONFIRM,
          {
            closeOnConfirm: true,
            text: {title: 'Confirm'},
            primaryAction: {
              text: 'Run action',
              action() {
                throw actionError;
              },
            },
          },
          'synchronous-action',
          translateForTest,
        );
      });

      function recordBrowserError(event: ErrorEvent): void {
        reportedBrowserErrors.push(event.error);
        event.preventDefault();
      }

      window.addEventListener('error', recordBrowserError);
      try {
        fireEvent.click(getByRole('button', {name: 'Run action'}));
      } finally {
        window.removeEventListener('error', recordBrowserError);
      }

      expect(reportedBrowserErrors).toEqual([actionError]);
      expect(usePrimaryModalState.getState().currentModalId).toBe('synchronous-action');
    });

    it.each(['primaryAction', 'secondaryAction'] as const)(
      'reports a rejected %s while closing the modal immediately',
      async actionName => {
        const reportError = jest.fn();
        const modalInvoker = createFireAndForgetInvoker({reportError});
        const actionCompletion = Promise.withResolvers<void>();
        const action = jest.fn().mockReturnValue(actionCompletion.promise);
        const {getByRole} = render(
          withTheme(<PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={modalInvoker} />),
          {wrapper: rootProviderWrapper},
        );
        act(() => {
          PrimaryModal.show(
            PrimaryModal.type.CONFIRM,
            {
              closeOnConfirm: true,
              closeOnSecondaryAction: true,
              text: {title: 'Confirm'},
              [actionName]: {text: 'Run action', action},
            },
            undefined,
            translateForTest,
          );
        });

        fireEvent.click(getByRole('button', {name: 'Run action'}));

        expect(action).toHaveBeenCalledTimes(1);
        expect(usePrimaryModalState.getState().currentModalId).toBeNull();
        expect(reportError).not.toHaveBeenCalled();

        const actionError = new Error('Modal action failed');
        await act(async () => {
          actionCompletion.reject(actionError);
          await modalInvoker.waitUntilAllSettled();
        });
        expect(reportError.mock.calls).toEqual([[actionError]]);
      },
    );

    it('does not render when no item is in the queue', async () => {
      const {getByTestId} = render(
        <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />,
        {wrapper: rootProviderWrapper},
      );
      const primaryModalWrapper = getByTestId('primary-modals-container');
      expect(primaryModalWrapper.children).toHaveLength(0);
    });

    it('correctly calls action callback', async () => {
      const actionCallback = jest.fn();
      const {getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: actionCallback,
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.CONFIRM,
      });

      fireEvent.click(getPrimaryActionButton());

      expect(actionCallback).toHaveBeenCalledTimes(1);
    });

    it('correctly calls secondary action callback', async () => {
      const secondaryActionCallback = jest.fn();

      const {getSecondaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: jest.fn(),
        secondaryAction: secondaryActionCallback,
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.CONFIRM,
      });

      fireEvent.click(getSecondaryActionButton());

      expect(secondaryActionCallback).toHaveBeenCalledTimes(1);
    });

    it('shows close button by default', async () => {
      const {getCloseButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: jest.fn(),
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.CONFIRM,
      });

      expect(getCloseButton()).toBeTruthy();
    });

    it('hides close button when hideCloseBtn is true', async () => {
      const {getCloseButton} = renderPrimaryModal({
        hideCloseButton: true,
        primaryAction: jest.fn(),
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.CONFIRM,
      });

      expect(getCloseButton()).toBeFalsy();
    });

    it('uses the provided translate function for default secondary action copy', async () => {
      const translate = (translationKey: string): string => {
        return `translated:${translationKey}`;
      };
      const {getSecondaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: jest.fn(),
        secondaryAction: jest.fn(),
        secondaryActionText: null,
        translate,
        type: PrimaryModalType.CONFIRM,
      });

      expect(getSecondaryActionButton()).toHaveTextContent('translated:modalConfirmSecondary');
    });
  });

  describe('Input', () => {
    it('should disable the primary button while the input is empty', async () => {
      const {getPrimaryActionButton, getInput} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: jest.fn(),
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.INPUT,
      });
      expect(getPrimaryActionButton()).toHaveProperty('disabled', true);

      fireEvent.change(getInput(), {target: {value: 'Test'}});
      expect(getPrimaryActionButton()).toHaveProperty('disabled', false);
    });
  });

  describe('GuestLinkPassword', () => {
    const action = jest.fn().mockImplementation();

    it('should show the active primary button', async () => {
      const {getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      expect(getPrimaryActionButton()).toHaveProperty('disabled', false);
    });

    it('should fire validation on submit click', async () => {
      const {getErrorMessages, getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      fireEvent.click(getPrimaryActionButton());

      expect(getErrorMessages()).toHaveLength(1);
    });

    it('should show the password format error only under the password field', () => {
      const {getErrorMessages, getPasswordInput, getConfirmPasswordInput, getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      fireEvent.change(getPasswordInput(), {target: {value: 'wrongPassword'}});
      fireEvent.change(getConfirmPasswordInput(), {target: {value: 'wrongPassword'}});
      fireEvent.click(getPrimaryActionButton());

      expect(getErrorMessages()).toHaveLength(1);
      expect(getErrorMessages()[0]).toHaveTextContent('modalGuestLinkJoinHelperText');
    });

    it('should fill password fields when generate password button clicked', async () => {
      const {getGeneratePasswordButton, getConfirmPasswordInput, getPasswordInput} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      fireEvent.click(getGeneratePasswordButton());

      const password = (getPasswordInput() as HTMLInputElement).value;

      expect(password).not.toBe('');
      expect(getConfirmPasswordInput()).toHaveProperty('value', password);
    });

    it('should call the action when form submitted successfully', async () => {
      const {getGeneratePasswordButton, getPrimaryActionButton, getPasswordInput} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: jest.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      const generatePasswordButton = getGeneratePasswordButton();

      fireEvent.click(generatePasswordButton);
      const password = (getPasswordInput() as HTMLInputElement).value;

      act(() => {
        fireEvent.click(getPrimaryActionButton());
      });

      expect(action).toHaveBeenCalledWith(password, false);
    });
  });

  describe('SessionReset', () => {
    it('uses the provided translate function for generated modal content', async () => {
      const translate = (translationKey: string): string => {
        return `translated:${translationKey}`;
      };
      const {getByText} = render(
        withTheme(<PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />),
        {wrapper: rootProviderWrapper},
      );

      act(() => {
        PrimaryModal.show(PrimaryModalType.SESSION_RESET, {}, undefined, translate);
      });

      expect(getByText('translated:modalSessionResetHeadline')).toBeTruthy();
      expect(getByText('translated:modalAcknowledgeAction')).toBeTruthy();
    });
  });
});

type RenderPrimaryModalParameters = {
  hideCloseButton: boolean;
  primaryAction: () => void;
  secondaryAction: () => void;
  secondaryActionText: string | null;
  translate: (translationKey: string) => string;
  type: PrimaryModalType;
};

type RenderPrimaryModalResult = {
  getPrimaryActionButton: () => HTMLElement;
  getSecondaryActionButton: () => HTMLElement;
  getCloseButton: () => HTMLElement | null;
  getErrorMessages: () => HTMLElement[];
  getPasswordInput: () => HTMLElement;
  getInput: () => HTMLElement;
  getGeneratePasswordButton: () => HTMLElement;
  getConfirmPasswordInput: () => HTMLElement;
};
const renderPrimaryModal = ({
  hideCloseButton,
  primaryAction,
  secondaryAction,
  secondaryActionText,
  translate,
  type,
}: RenderPrimaryModalParameters): RenderPrimaryModalResult => {
  const {getByTestId, getAllByTestId, queryByTestId, getByLabelText} = render(
    withTheme(<PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />),
    {
      wrapper: rootProviderWrapper,
    },
  );
  act(() => {
    PrimaryModal.show(
      type,
      {
        primaryAction: {
          action: primaryAction,
          text: 'test-text2',
        },
        secondaryAction:
          secondaryActionText === null
            ? {
                action: secondaryAction,
              }
            : {
                action: secondaryAction,
                text: secondaryActionText,
              },
        text: {
          message: 'test-message',
          title: 'test-title',
          input: 'test-input',
        },
        hideCloseBtn: hideCloseButton,
        copyPassword: true,
        closeOnConfirm: true,
        preventClose: false,
      },
      undefined,
      translate,
    );
  });

  return {
    getPrimaryActionButton: () => {
      return getByTestId('do-action');
    },
    getSecondaryActionButton: () => {
      return getByTestId('do-secondary');
    },
    getCloseButton: () => {
      return queryByTestId('do-close');
    },
    getErrorMessages: () => {
      return getAllByTestId('primary-modals-error-message');
    },
    getPasswordInput: () => {
      return getByTestId('guest-link-password');
    },
    getInput: () => {
      return getByLabelText('test-input');
    },
    getGeneratePasswordButton: () => {
      return getByTestId('do-generate-password');
    },
    getConfirmPasswordInput: () => {
      return getByTestId('guest-link-password-confirm');
    },
  };
};
