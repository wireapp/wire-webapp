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

import {type FormEvent, useEffect, useMemo, useRef, type FunctionComponent} from 'react';

import {isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {MEET_NOW_FORM_ID, MeetNowForm} from './meetNowForm';
import {meetNowModalWrapperStyles} from './meetNowModal.styles';
import {wasMeetNowMeetingCreated} from './meetNowTypes';
import {hasMeetNowFormErrors, useMeetNowModal} from './useMeetNowModal';
import {useMeetNowSubmit} from './useMeetNowSubmit';

import {useApplicationContext} from '../../../page/rootProvider';
import {UserState} from '../../../repositories/user/userState';
import {CallIcon} from '../../../uiKit/dataDisplay/icon/callIcon';
import {CloseIcon} from '../../../uiKit/dataDisplay/icon/closeIcon';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {handleEscDown} from '../../../util/keyboardUtil';
import {useMeetingsPremiumFeatureFlag} from '../../../util/useMeetingsPremiumFeatureFlag';
import {ModalComponent} from '../../modals/modalComponent/modalComponent';
import {
  bodyStyles,
  closeButtonStyles,
  footerStyles,
  headerStyles,
  headerTitleStyles,
  modalWrapperStyles,
  submitButtonIconStyles,
  submitButtonStyles,
  wrapperStyles,
} from '../shared/styles/meetingModalShell.styles';
import {translateMeetingPasswordError} from '../shared/validation/meetingPasswordValidation';

export const MeetNowModal: FunctionComponent = () => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    isOpen,
    formState,
    errors,
    close,
    reset,
    setTitle,
    setSelectedUsers,
    setParticipantsFilter,
    setPassword,
    setPasswordConfirmation,
    validate,
  } = useMeetNowModal();
  const {isSubmitting, submit} = useMeetNowSubmit();
  const isMeetingsPremiumEnabled = useMeetingsPremiumFeatureFlag();
  const selfUser = container.resolve(UserState).self();
  const submitGenerationRef = useRef(0);

  useEffect(() => {
    if (!isMeetingsPremiumEnabled) {
      setPassword('');
      setPasswordConfirmation('');
    }
  }, [isMeetingsPremiumEnabled, setPassword, setPasswordConfirmation]);

  const titleError = useMemo(() => {
    return isUndefined(errors.title) ? undefined : translate(errors.title);
  }, [errors.title, translate]);
  const passwordError = useMemo(() => {
    return translateMeetingPasswordError(translate, errors.password);
  }, [errors.password, translate]);
  const passwordConfirmationError = useMemo(() => {
    return translateMeetingPasswordError(translate, errors.passwordConfirmation);
  }, [errors.passwordConfirmation, translate]);

  const dismissModal = (): void => {
    close();
    reset();
  };

  const handleClose = (): void => {
    if (isSubmitting) {
      return;
    }

    submitGenerationRef.current += 1;
    dismissModal();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (!isMeetingsPremiumEnabled) {
      setPassword('');
      setPasswordConfirmation('');
    }
    const validationErrors = validate();
    if (hasMeetNowFormErrors(validationErrors)) {
      return;
    }

    const submitGeneration = submitGenerationRef.current;

    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      const submitResult = await submit(
        isMeetingsPremiumEnabled ? formState : {...formState, password: '', passwordConfirmation: ''},
      );

      if (submitGeneration !== submitGenerationRef.current) {
        return;
      }

      if (wasMeetNowMeetingCreated(submitResult)) {
        dismissModal();
      }
    });
  };

  return (
    <ModalComponent
      id="meet-now-modal"
      data-uie-name="meet-now-modal"
      wrapperCSS={{...modalWrapperStyles, ...meetNowModalWrapperStyles}}
      isShown={isOpen}
      onClosed={handleClose}
      onKeyDown={event => {
        return handleEscDown(event, handleClose);
      }}
    >
      <div css={wrapperStyles}>
        <header css={headerStyles}>
          <button
            type="button"
            css={closeButtonStyles}
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label={translate('meetings.meetNowModal.closeAriaLabel')}
          >
            <CloseIcon aria-hidden="true" />
          </button>
          <h2 css={headerTitleStyles}>{translate('meetings.meetNowModal.title')}</h2>
        </header>

        <div css={bodyStyles}>
          <MeetNowForm
            isOpen={isOpen}
            formState={formState}
            titleError={titleError}
            passwordError={passwordError}
            passwordConfirmationError={passwordConfirmationError}
            onTitleChange={setTitle}
            onSelectedUsersChange={setSelectedUsers}
            onParticipantsFilterChange={setParticipantsFilter}
            onPasswordChange={setPassword}
            onPasswordConfirmationChange={setPasswordConfirmation}
            onSubmit={handleSubmit}
            selfUser={selfUser}
          />
        </div>

        <footer css={footerStyles}>
          <Button
            type="submit"
            form={MEET_NOW_FORM_ID}
            variant={ButtonVariant.PRIMARY}
            css={submitButtonStyles}
            disabled={isSubmitting}
            showLoading={isSubmitting}
          >
            <CallIcon aria-hidden="true" css={submitButtonIconStyles} />
            {translate('meetings.meetNowModal.startMeeting')}
          </Button>
        </footer>
      </div>
    </ModalComponent>
  );
};
