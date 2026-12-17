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

import {
  FC,
  FormEvent,
  MouseEvent,
  useState,
  useRef,
  ChangeEvent,
  useEffect,
  useMemo,
  useCallback,
  createElement,
} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isFunction, isNullOrUndefined} from '@sindresorhus/is';
import {arrayIncludes, objectKeys} from 'ts-extras';

import {CheckboxOption} from './checkboxOption/checkboxOption';
import {MessageContent} from './content/messageContent';
import {GuestLinkPasswordForm} from './guestLinkPasswordForm/guestLinkPasswordForm';
import {InputForm} from './inputForm/inputForm';
import {JoinGuestLinkPasswordForm} from './joinGuestLinkPasswordForm/joinGuestLinkPasswordForm';
import {PasswordAdvancedSecurityForm} from './passwordAdvancedSecurityForm/passwordAdvancedSecurityForm';
import {PasswordForm} from './passwordForm/passwordForm';
import {PrimaryButton} from './primaryButton/primaryButton';
import {PrimaryModalButtons} from './primaryModalButtons/primaryModalButtons';
import {PrimaryModalHeader} from './primaryModalHeader/primaryModalHeader';
import {PrimaryModalLoading} from './primaryModalLoading/primaryModalLoading';
import {PrimaryModalShell} from './primaryModalShell/primaryModalShell';
import {
  usePrimaryModalState,
  showNextModalInQueue,
  defaultContent,
  removeCurrentModal,
  addNewModalToQueue,
} from './primaryModalState';
import {ButtonAction, PrimaryModalType} from './primaryModalTypes';
import {SecondaryButton} from './secondaryButton/secondaryButton';

import {getNewPasswordPattern} from '../../../commons/util/validationUtil';
import {Config} from '../../../config';
import {ErrorMessage} from '../../../uiKit/inputs/errorMessage/errorMessage';
import {isEnterKey, isEscapeKey} from '../../../util/keyboardUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {isValidPassword} from '../../../util/passwordUtil';
import {CopyToClipboardButton} from '../../copyToClipboardButton/copyToClipboardButton';
import {FadingScrollbar} from '../../fadingScrollbar/fadingScrollbar';
import {MeetingLink} from '../../meeting/meetingLink/meetingLink';
import {meetingLinkModalFooterStyles} from '../../meeting/meetingLink/meetingLink.styles';
import {
  MEETING_LINK_CONFIRMATION_MODAL_ID,
  registerMeetingLinkConfirmationHandler,
} from '../../meeting/meetingLink/meetingLinkConfirmation';

registerMeetingLinkConfirmationHandler(({link, hasPassword, translate, onClosed}) => {
  addNewModalToQueue(
    PrimaryModalType.CONFIRM,
    {
      close: onClosed,
      confirmCancelBtnLabel: '',
      hideSecondary: true,
      text: {
        closeBtnLabel: translate('meetings.meetingLink.close'),
        message: createElement(MeetingLink, {
          link,
          hasPassword,
          translate,
          footerStyles: meetingLinkModalFooterStyles,
          showCancel: true,
          onClose: removeCurrentModal,
        }),
        title: translate('meetings.meetingLink.title'),
      },
    },
    MEETING_LINK_CONFIRMATION_MODAL_ID,
    translate,
  );
});

interface PrimaryModalComponentProps {
  readonly translate: Translate;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
}

export const PrimaryModalComponent: FC<PrimaryModalComponentProps> = (properties: PrimaryModalComponentProps) => {
  const {translate, fireAndForgetInvoker} = properties;
  const [inputValue, updateInputValue] = useState<string>('');
  const [passwordValue, setPasswordValue] = useState<string>('');
  const [passwordInput, updatePasswordWithRules] = useState<string>('');
  const [passwordConfirmationValue, setPasswordConfirmationValue] = useState<string>('');
  const [didCopyPassword, setDidCopyPassword] = useState<boolean>(false);
  const [optionChecked, updateOptionChecked] = useState<boolean>(false);
  const content = usePrimaryModalState(state => {
    return state.currentModalContent;
  });
  const errorMessage = usePrimaryModalState(state => {
    return state.errorMessage;
  });
  const updateErrorMessage = usePrimaryModalState(state => {
    return state.updateErrorMessage;
  });
  const updateCurrentModalContent = usePrimaryModalState(state => {
    return state.updateCurrentModalContent;
  });
  const currentId = usePrimaryModalState(state => {
    return state.currentModalId;
  });
  const primaryActionButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const isModalVisible = currentId !== null;
  const passwordValueRef = useRef<HTMLInputElement>(null);
  const [isFormSubmitted, setIsFormSubmitted] = useState(false);
  const isBackupPasswordValid = useMemo(() => {
    return passwordInput === '' || isValidPassword(passwordInput);
  }, [passwordInput]);

  const {
    checkboxLabel,
    closeOnConfirm,
    closeOnSecondaryAction,
    currentType,
    inputPlaceholder,
    message,
    translatedMessage,
    modalUie,
    onBgClick,
    preventClose = false,
    primaryAction,
    secondaryAction,
    titleText,
    closeBtnTitle,
    copyPassword,
    hideCloseBtn = false,
    passwordOptional = false,
    allButtonsFullWidth = false,
    primaryBtnFirst = false,
    size = 'small',
    bodyCSS = {},
    optionPosition = 'before-actions',
    optionVariant = 'default',
    container,
  } = content;

  const isPassword = currentType === PrimaryModalType.PASSWORD;
  const showLoadingIndicator = currentType === PrimaryModalType.LOADING;
  const hasPasswordWithRules = currentType === PrimaryModalType.PASSWORD_ADVANCED_SECURITY;
  const isInput = currentType === PrimaryModalType.INPUT;
  const isOption = currentType === PrimaryModalType.OPTION;
  const hasMultipleSecondary = currentType === PrimaryModalType.MULTI_ACTIONS;
  const isGuestLinkPassword = currentType === PrimaryModalType.GUEST_LINK_PASSWORD;
  const isJoinGuestLinkPassword = currentType === PrimaryModalType.JOIN_GUEST_LINK_PASSWORD;
  const isConfirm = currentType === PrimaryModalType.CONFIRM;

  const isPasswordRequired = hasPasswordWithRules || isGuestLinkPassword;

  const onModalHidden = (): void => {
    updateCurrentModalContent(defaultContent);
    updateInputValue('');
    setPasswordValue('');
    updatePasswordWithRules('');
    updateErrorMessage('');
    updateOptionChecked(false);
    showNextModalInQueue();
    setPasswordConfirmationValue('');
    setDidCopyPassword(false);
    setIsFormSubmitted(false);
  };

  const isPasswordOptional = (): boolean => {
    const skipValidation = passwordOptional && passwordInput.trim().length === 0;
    if (skipValidation) {
      return true;
    }
    return passwordRegex.test(passwordInput);
  };

  const checkGuestLinkPassword = (password: string, passwordConfirm: string): boolean => {
    if (password !== passwordConfirm) {
      return false;
    }
    return isValidPassword(password);
  };

  const passwordRegex = new RegExp(getNewPasswordPattern(Config.getConfig().NEW_PASSWORD_MINIMUM_LENGTH));
  const actionEnabled = isPasswordRequired ? isPasswordOptional() : true;
  const inputActionEnabled = !isInput || inputValue.trim().length > 0;

  const areGuestLinkPasswordsValid = checkGuestLinkPassword(passwordValue, passwordConfirmationValue);

  const passwordGuestLinkActionEnabled =
    (!isGuestLinkPassword || passwordValue.trim().length > 0) && areGuestLinkPasswordsValid;

  const isPrimaryActionDisabled = (disabled: boolean | undefined): boolean => {
    if (disabled === true) {
      return true;
    }
    if (isConfirm) {
      return false;
    }
    if (isInput) {
      return !inputActionEnabled;
    }
    return !inputActionEnabled && !actionEnabled;
  };

  const invokeAction = useCallback(
    (action?: Function): void => {
      if (isFunction(action)) {
        const actionResult: unknown = action();
        fireAndForgetInvoker.fireAndForget(async () => {
          return actionResult;
        });
      }
    },
    [fireAndForgetInvoker],
  );

  const performAction = (action?: Function, closeAfter = true, skipValidation = false) => {
    return (event: FormEvent<HTMLFormElement> | MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();

      if (!skipValidation && !inputActionEnabled) {
        return;
      }

      if (hasPasswordWithRules && !isBackupPasswordValid) {
        setIsFormSubmitted(true);
        return;
      }

      // prevent from submit when validation not passed
      if (!skipValidation && isGuestLinkPassword && !areGuestLinkPasswordsValid) {
        setIsFormSubmitted(true);
        return;
      }

      invokeAction(action);
      if (closeAfter) {
        removeCurrentModal();
      }
    };
  };

  function confirm(): unknown {
    const action = content?.primaryAction?.action;
    if (isNullOrUndefined(action)) {
      return undefined;
    }
    const actions = {
      [PrimaryModalType.OPTION]: () => {
        return action(optionChecked);
      },
      [PrimaryModalType.INPUT]: () => {
        return action(inputValue);
      },
      [PrimaryModalType.PASSWORD]: () => {
        return action(passwordValue);
      },
      [PrimaryModalType.GUEST_LINK_PASSWORD]: () => {
        return action(passwordValue, didCopyPassword);
      },
      [PrimaryModalType.JOIN_GUEST_LINK_PASSWORD]: () => {
        return action(passwordValue);
      },
      [PrimaryModalType.PASSWORD_ADVANCED_SECURITY]: () => {
        return action(passwordInput, isFormSubmitted);
      },
    };

    const currentType = content?.currentType;
    if (arrayIncludes(objectKeys(actions), currentType)) {
      return actions[currentType]();
    }

    return action();
  }

  const onOptionChange = (event: ChangeEvent<HTMLInputElement>): void => {
    updateOptionChecked(event.target.checked);
    if (primaryActionButtonRef.current !== null) {
      primaryActionButtonRef.current.focus();
    }
  };

  const secondaryActions = useMemo(() => {
    return Array.isArray(secondaryAction) ? secondaryAction : [secondaryAction];
  }, [secondaryAction]);

  const closeAction = useCallback(() => {
    if (hasPasswordWithRules) {
      const [closeActionItem] = secondaryActions;
      if (isFunction(closeActionItem?.action)) {
        invokeAction(() => {
          return closeActionItem.action?.();
        });
      }
    }
  }, [hasPasswordWithRules, invokeAction, secondaryActions]);

  // Auto-focus close button when modal opens
  useEffect(() => {
    if (!isModalVisible) {
      return undefined;
    }

    // Use setTimeout to ensure the modal is fully rendered before focusing
    const timeoutId = setTimeout(() => {
      // Focus primary button if it should come first, otherwise focus close button
      const targetElement = primaryBtnFirst ? primaryActionButtonRef.current : closeButtonRef.current;
      const fallbackElement = primaryBtnFirst ? closeButtonRef.current : primaryActionButtonRef.current;

      if (targetElement !== null) {
        targetElement.focus();
      } else if (fallbackElement !== null) {
        fallbackElement.focus();
      }
    }, 0);

    return () => {
      return clearTimeout(timeoutId);
    };
  }, [isModalVisible, primaryBtnFirst]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (isEscapeKey(event) && (!preventClose || showLoadingIndicator)) {
        removeCurrentModal();
        closeAction();
      }

      if (isEnterKey(event) && primaryAction?.runActionOnEnterClick === true) {
        event.preventDefault();
        if (isFunction(primaryAction.action)) {
          invokeAction(() => {
            return primaryAction.action?.();
          });
        }
        removeCurrentModal();
      }
    },
    [closeAction, invokeAction, preventClose, primaryAction, showLoadingIndicator],
  );

  useEffect(() => {
    if (!isModalVisible) {
      return undefined;
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      return document.removeEventListener('keydown', onKeyDown);
    };
  }, [isModalVisible, primaryAction, closeAction, onKeyDown]);

  const secondaryButtons = secondaryActions
    .filter((action): action is ButtonAction => {
      return action !== null && action.text !== undefined && action.text !== '';
    })
    .map(action => {
      return (
        <SecondaryButton
          key={`${action.text}-${action.uieName}`}
          onClick={performAction(action.action, closeOnSecondaryAction ?? false, true)}
          disabled={action.disabled}
          fullWidth={hasMultipleSecondary || allButtonsFullWidth}
          uieName={action.uieName}
        >
          {action.text}
        </SecondaryButton>
      );
    });

  const primaryButton = primaryAction?.text !== undefined && primaryAction.text !== '' && (
    <PrimaryButton
      key="modal-primary-button"
      ref={primaryActionButtonRef}
      onClick={performAction(confirm, closeOnConfirm ?? false)}
      disabled={isPrimaryActionDisabled(primaryAction.disabled)}
      isDestructive={primaryAction.isDestructive}
      fullWidth={hasMultipleSecondary || allButtonsFullWidth}
    >
      {primaryAction.text}
    </PrimaryButton>
  );

  const buttons = primaryBtnFirst ? [primaryButton, ...secondaryButtons] : [...secondaryButtons, primaryButton];
  const isPasswordFieldValid = isFormSubmitted && passwordValueRef.current?.validity.valid === false;

  const backupPasswordHint = translate('backupPasswordHint', {
    minPasswordLength: Config.getConfig().NEW_PASSWORD_MINIMUM_LENGTH.toString(),
  });

  return (
    <PrimaryModalShell
      title={titleText}
      isShown={isModalVisible}
      onClose={onModalHidden}
      onBgClick={onBgClick}
      dataUieName={modalUie}
      size={size}
      container={container}
    >
      <PrimaryModalHeader
        ref={closeButtonRef}
        titleText={titleText}
        closeBtnTitle={closeBtnTitle}
        hideCloseBtn={hideCloseBtn}
        closeAction={closeAction}
      />
      <FadingScrollbar className="modal__body" css={bodyCSS}>
        <MessageContent message={message} translatedMessage={translatedMessage} translate={translate} />

        {isGuestLinkPassword && (
          <GuestLinkPasswordForm
            translate={translate}
            onSubmit={performAction(confirm, closeOnConfirm ?? false)}
            onGeneratePassword={password => {
              setPasswordValue(password);
              setPasswordConfirmationValue(password);
              setIsFormSubmitted(false);
            }}
            passwordValue={passwordValue}
            passwordValueRef={passwordValueRef}
            onPasswordValueChange={setPasswordValue}
            isPasswordInputMarkInvalid={isPasswordFieldValid}
            passwordConfirmationError={translate('ValidationError.FIELD.CONFIRM_PASSWORD.PATTERN_MISMATCH')}
            passwordConfirmationValue={passwordConfirmationValue}
            onPasswordConfirmationChange={setPasswordConfirmationValue}
            isPasswordConfirmationMarkInvalid={isFormSubmitted && passwordValue !== passwordConfirmationValue}
          />
        )}

        {copyPassword === true && (
          <CopyToClipboardButton
            disabled={!passwordGuestLinkActionEnabled}
            textToCopy={passwordValue}
            displayText={translate('guestOptionsPasswordCopyToClipboard')}
            copySuccessText={translate('guestOptionsPasswordCopyToClipboardSuccess')}
            onCopySuccess={() => {
              return setDidCopyPassword(true);
            }}
          />
        )}

        {isPassword && (
          <PasswordForm
            onSubmit={performAction(confirm, closeOnConfirm ?? false)}
            inputPlaceholder={inputPlaceholder}
            inputValue={passwordValue}
            onInputChange={setPasswordValue}
          />
        )}

        {isJoinGuestLinkPassword && (
          <JoinGuestLinkPasswordForm
            translate={translate}
            onSubmit={performAction(confirm, closeOnConfirm ?? false)}
            inputValue={passwordValue}
            onInputChange={setPasswordValue}
          />
        )}

        {hasPasswordWithRules && (
          <PasswordAdvancedSecurityForm
            translate={translate}
            onSubmit={performAction(confirm, closeOnConfirm ?? false)}
            inputValue={passwordInput}
            inputPlaceholder={inputPlaceholder}
            isInputInvalid={isFormSubmitted && !isBackupPasswordValid}
            onInputChange={updatePasswordWithRules}
            inputHelperText={backupPasswordHint}
            {...(isFormSubmitted && !isBackupPasswordValid
              ? {error: <ErrorMessage>{backupPasswordHint}</ErrorMessage>}
              : {})}
          />
        )}

        {isInput && (
          <InputForm
            onSubmit={performAction(confirm, closeOnConfirm ?? false)}
            inputValue={inputValue}
            inputPlaceholder={inputPlaceholder}
            onInputChange={updateInputValue}
          />
        )}

        {errorMessage !== undefined && errorMessage !== '' && <div className="modal__input__error">{errorMessage}</div>}

        {isOption && optionPosition === 'before-actions' && (
          <CheckboxOption
            isChecked={optionChecked}
            onChange={onOptionChange}
            label={checkboxLabel}
            variant={optionVariant}
          />
        )}

        {showLoadingIndicator ? (
          <PrimaryModalLoading />
        ) : (
          <PrimaryModalButtons isColumn={hasMultipleSecondary || allButtonsFullWidth}>{buttons}</PrimaryModalButtons>
        )}
        {isOption && optionPosition === 'after-actions' && (
          <CheckboxOption
            isChecked={optionChecked}
            onChange={onOptionChange}
            label={checkboxLabel}
            variant={optionVariant}
          />
        )}
      </FadingScrollbar>
    </PrimaryModalShell>
  );
};
