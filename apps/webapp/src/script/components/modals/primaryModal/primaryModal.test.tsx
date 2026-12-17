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

import 'core-js/full/reflect';

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/teamStateTestSetup';

import '../../../../../test/vitest/reactTestSetup';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {render, fireEvent, act, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {toBeChecked, toHaveTextContent} from '@testing-library/jest-dom/matchers';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {THEME_ID} from '../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../uiKit/layout/styledApp/styledApp';

import {PrimaryModalComponent} from './primaryModal';
import {PrimaryModalType} from './primaryModalTypes';

import {PrimaryModal} from '.';
import {removeCurrentModal, usePrimaryModalState} from './primaryModalState';
import {translateForTest} from '../../../util/test/translateForTest';
import {
  showMeetingLinkConfirmation,
  MEETING_LINK_CONFIRMATION_MODAL_ID,
} from '../../meeting/meetingLink/meetingLinkConfirmation';
import {MeetingLinkConfirmationFeatureGuard} from '../../meeting/meetingLink/meetingLinkConfirmationFeatureGuard';
import {FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import {TeamState} from '../../../repositories/team/teamState';
import {container} from 'tsyringe';

expect.extend({toBeChecked, toHaveTextContent} as unknown as Parameters<typeof expect.extend>[0]);

let fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;

describe('PrimaryModal', () => {
  beforeEach(() => {
    removeCurrentModal();
    usePrimaryModalState.setState({queue: []});
    container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.ENABLED}});
    fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  });

  afterEach(() => {
    const activeElement = document.activeElement;

    if (!(activeElement instanceof HTMLElement)) {
      return;
    }

    if (activeElement === document.body) {
      return;
    }

    activeElement.blur();
  });

  it('replaces confirmation with a loading modal and lets Escape dismiss it', () => {
    const close = vi.fn();
    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
      </StyledApp>,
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

  it.each([
    ['keeps a modal that prevents closing open', true, 'reload', 0],
    ['closes a regular modal', false, null, 1],
  ])('%s on Escape', (_, preventClose, expectedModalId, expectedCloseCalls) => {
    const close = vi.fn();
    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
      </StyledApp>,
    );
    act(() => {
      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          close,
          preventClose,
          hideCloseBtn: preventClose,
          primaryAction: {text: 'Reload', action: vi.fn()},
          text: {title: 'Something went wrong'},
        },
        'reload',
        translateForTest,
      );
    });

    fireEvent.keyDown(document, {key: 'Escape'});

    expect(usePrimaryModalState.getState().currentModalId).toBe(expectedModalId);
    expect(close).toHaveBeenCalledTimes(expectedCloseCalls);
  });

  it('closes an active meeting link confirmation when meetingsPremium is disabled', async () => {
    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <>
          <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
          <MeetingLinkConfirmationFeatureGuard />
        </>
      </StyledApp>,
    );

    act(() => {
      showMeetingLinkConfirmation({
        link: 'https://wire.example/meeting',
        hasPassword: false,
        translate: translateForTest,
      });
    });
    expect(usePrimaryModalState.getState().currentModalId).toBe(MEETING_LINK_CONFIRMATION_MODAL_ID);

    act(() => {
      container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.DISABLED}});
    });

    await waitFor(() => {
      expect(usePrimaryModalState.getState().currentModalId).toBeNull();
    });
  });

  it('removes a queued meeting link confirmation when meetingsPremium is disabled', async () => {
    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <>
          <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
          <MeetingLinkConfirmationFeatureGuard />
        </>
      </StyledApp>,
    );
    act(() => {
      PrimaryModal.show(PrimaryModal.type.CONFIRM, {text: {title: 'Other modal'}}, 'other-modal', translateForTest);
      showMeetingLinkConfirmation({
        link: 'https://wire.example/meeting',
        hasPassword: false,
        translate: translateForTest,
      });
    });
    expect(
      usePrimaryModalState.getState().queue.some(item => {
        return item.id === MEETING_LINK_CONFIRMATION_MODAL_ID;
      }),
    ).toBe(true);

    act(() => {
      container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.DISABLED}});
    });

    await waitFor(() => {
      expect(
        usePrimaryModalState.getState().queue.some(item => {
          return item.id === MEETING_LINK_CONFIRMATION_MODAL_ID;
        }),
      ).toBe(false);
    });
  });

  it('places an optional force choice after the actions and submits the selected value', async () => {
    const action = vi.fn();
    const {getByRole, unmount} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
      </StyledApp>,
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
    const button = getByRole('button', {name: 'Send'});
    expect(button.compareDocumentPosition(checkbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    fireEvent.click(button);
    expect(action).toHaveBeenCalledWith(true);

    unmount();
    await act(async () => {
      await new Promise<void>(resolve => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
  });

  describe('Confirm', () => {
    it('keeps the modal open when the action throws synchronously', () => {
      const actionError = new Error('Modal action threw synchronously');
      const reportedBrowserErrors: unknown[] = [];
      const {getByRole} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
        </StyledApp>,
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
        const reportError = vi.fn();
        const modalInvoker = createFireAndForgetInvoker({reportError});
        const actionCompletion = Promise.withResolvers<void>();
        const action = vi.fn().mockReturnValue(actionCompletion.promise);
        const {getByRole} = render(
          <StyledApp themeId={THEME_ID.DEFAULT}>
            <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={modalInvoker} />
          </StyledApp>,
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
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
        </StyledApp>,
      );
      const primaryModalWrapper = container.querySelector('#modals');
      expect(primaryModalWrapper).not.toBeNull();
      if (primaryModalWrapper === null) {
        return;
      }
      expect(primaryModalWrapper.children).toHaveLength(0);
    });

    it('correctly calls action callback', async () => {
      const actionCallback = vi.fn();
      const {getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: actionCallback,
        secondaryAction: vi.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.CONFIRM,
      });

      fireEvent.click(getPrimaryActionButton());

      expect(actionCallback).toHaveBeenCalledTimes(1);
    });

    it('correctly calls secondary action callback', async () => {
      const secondaryActionCallback = vi.fn();

      const {getSecondaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: vi.fn(),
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
        primaryAction: vi.fn(),
        secondaryAction: vi.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.CONFIRM,
      });

      expect(getCloseButton()).toBeTruthy();
    });

    it('hides close button when hideCloseBtn is true', async () => {
      const {getCloseButton} = renderPrimaryModal({
        hideCloseButton: true,
        primaryAction: vi.fn(),
        secondaryAction: vi.fn(),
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
        primaryAction: vi.fn(),
        secondaryAction: vi.fn(),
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
        primaryAction: vi.fn(),
        secondaryAction: vi.fn(),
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
    it('should show the active primary button', async () => {
      const action = vi.fn();
      const {getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: vi.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      expect(getPrimaryActionButton()).toHaveProperty('disabled', false);
    });

    it('should fire validation on submit click', async () => {
      const action = vi.fn();
      const {getErrorMessages, getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: vi.fn(),
        secondaryActionText: 'secondary-text',
        translate: translateForTest,
        type: PrimaryModalType.GUEST_LINK_PASSWORD,
      });

      fireEvent.click(getPrimaryActionButton());

      expect(getErrorMessages()).toHaveLength(1);
    });

    it('should show the password format error only under the password field', () => {
      const action = vi.fn();
      const {getErrorMessages, getPasswordInput, getConfirmPasswordInput, getPrimaryActionButton} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: vi.fn(),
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
      const action = vi.fn();
      const {getGeneratePasswordButton, getConfirmPasswordInput, getPasswordInput} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: vi.fn(),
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
      const action = vi.fn();
      const {getGeneratePasswordButton, getPrimaryActionButton, getPasswordInput} = renderPrimaryModal({
        hideCloseButton: false,
        primaryAction: action,
        secondaryAction: vi.fn(),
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
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
        </StyledApp>,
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
  const {baseElement, getByRole, queryByRole, getByLabelText} = render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
    </StyledApp>,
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
      return getByRole('button', {name: 'test-text2'});
    },
    getSecondaryActionButton: () => {
      return getByRole('button', {name: secondaryActionText ?? translate('modalConfirmSecondary')});
    },
    getCloseButton: () => {
      return queryByRole('button', {name: ''});
    },
    getErrorMessages: () => {
      return Array.from(baseElement.querySelectorAll<HTMLElement>('[data-uie-name="primary-modals-error-message"]'));
    },
    getPasswordInput: () => {
      return getByLabelText(/modalGuestLinkJoinLabel/);
    },
    getInput: () => {
      return getByLabelText('test-input');
    },
    getGeneratePasswordButton: () => {
      return getByRole('button', {name: 'generatePassword'});
    },
    getConfirmPasswordInput: () => {
      return getByLabelText(/modalGuestLinkJoinConfirmLabel/);
    },
  };
};
