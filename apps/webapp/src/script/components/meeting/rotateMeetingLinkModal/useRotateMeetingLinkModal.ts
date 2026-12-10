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

import {isUndefined} from '@sindresorhus/is';
import {create} from 'zustand';

import {registerRotateMeetingLinkHandler} from './rotateMeetingLinkController';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {getMeetingPasswordErrors, type MeetingPasswordErrors} from '../shared/validation/meetingPasswordValidation';

type RotateMeetingLinkModalState = {
  isOpen: boolean;
  meetingId?: QualifiedId;
  password: string;
  passwordConfirmation: string;
  errors: MeetingPasswordErrors;
  hasSubmitted: boolean;
  isSubmitting: boolean;
  error?: string;
  isWarningShown: boolean;
  warningMeetingId?: QualifiedId;
  open: (meetingId: QualifiedId) => void;
  close: () => void;
  reset: () => void;
  setPassword: (password: string) => void;
  setPasswordConfirmation: (passwordConfirmation: string) => void;
  validate: () => MeetingPasswordErrors;
  startSubmitting: () => void;
  setFailure: (error: string) => void;
  showWarning: (meetingId: QualifiedId) => void;
  cancelWarning: () => void;
  confirmWarning: () => QualifiedId | undefined;
};

const emptyErrors = (): MeetingPasswordErrors => {
  return {password: undefined, passwordConfirmation: undefined};
};

const initialState = {
  isOpen: false,
  meetingId: undefined,
  password: '',
  passwordConfirmation: '',
  errors: emptyErrors(),
  hasSubmitted: false,
  isSubmitting: false,
  error: undefined,
  isWarningShown: false,
  warningMeetingId: undefined,
};

export const useRotateMeetingLinkModal = create<RotateMeetingLinkModalState>((set, get) => {
  return {
    ...initialState,
    open: meetingId => {
      return set({...initialState, isOpen: true, meetingId});
    },
    close: () => {
      return set({isOpen: false});
    },
    reset: () => {
      return set(initialState);
    },
    setPassword: password => {
      return set({
        password,
        errors: getMeetingPasswordErrors(password, get().passwordConfirmation, get().hasSubmitted),
      });
    },
    setPasswordConfirmation: passwordConfirmation => {
      return set({
        passwordConfirmation,
        errors: getMeetingPasswordErrors(get().password, passwordConfirmation, get().hasSubmitted),
      });
    },
    validate: () => {
      const errors = getMeetingPasswordErrors(get().password, get().passwordConfirmation);
      set({errors, hasSubmitted: true});
      return errors;
    },
    startSubmitting: () => {
      return set({isSubmitting: true, error: undefined});
    },
    setFailure: error => {
      return set({isSubmitting: false, error});
    },
    showWarning: meetingId => {
      return set({isWarningShown: true, warningMeetingId: meetingId});
    },
    cancelWarning: () => {
      return set({isWarningShown: false, warningMeetingId: undefined});
    },
    confirmWarning: () => {
      const meetingId = get().warningMeetingId;
      set({isWarningShown: false, warningMeetingId: undefined});
      return meetingId;
    },
  };
});

export const hasRotateMeetingLinkFormErrors = (errors: MeetingPasswordErrors): boolean => {
  return !isUndefined(errors.password) || !isUndefined(errors.passwordConfirmation);
};

registerRotateMeetingLinkHandler(meetingId => {
  useRotateMeetingLinkModal.getState().open(meetingId);
});
