/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';

import {InvitationActionCreator} from './creator/invitationActionCreator';

import {BackendError} from '../../../apiClient/http/backendError';
import {SyntheticErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import type {NewTeamInvitation} from '../../../apiClient/team/invitation/newTeamInvitation';
import {Role} from '../../../apiClient/team/member/role';
import {toError} from '../../../util/toError';
import type {ThunkAction} from '../reducer';
import * as InviteSelector from '../selector/inviteSelector';
import * as languageSelector from '../selector/languageSelector';
import * as selfSelector from '../selector/selfSelector';

export class InvitationAction {
  invite = (invitation: {email: string}): ThunkAction => {
    return async (dispatch, getState, {apiClient}) => {
      dispatch(InvitationActionCreator.startAddInvite());
      const state = getState();
      const inviteList = InviteSelector.getInvites(state);
      const invitationEmail = invitation.email.toLowerCase();
      const alreadyInvited = inviteList.find(inviteItem => {
        return inviteItem.email.toLowerCase() === invitationEmail;
      });
      if (!isUndefined(alreadyInvited)) {
        const error = new BackendError(
          'This email has already been invited',
          SyntheticErrorLabel.ALREADY_INVITED,
          HTTP_STATUS.CONFLICT,
        );
        dispatch(InvitationActionCreator.failedAddInvite(error));
        throw error;
      }

      const newInvite: NewTeamInvitation = {
        email: invitationEmail,
        inviter_name: selfSelector.getSelfName(state) ?? '',
        locale: languageSelector.getLanguage(state),
        role: Role.MEMBER,
      };

      try {
        const teamId = selfSelector.getSelfTeamId(state);
        const ensuredTeamId = teamId ?? '';
        const createdInvite = await apiClient.api.teams.invitation.postInvitation(ensuredTeamId, newInvite);
        dispatch(InvitationActionCreator.successfulAddInvite(createdInvite));
      } catch (error: unknown) {
        dispatch(InvitationActionCreator.failedAddInvite(toError(error)));
        throw error;
      }
    };
  };

  resetInviteErrors = (): ThunkAction => {
    return async dispatch => {
      dispatch(InvitationActionCreator.resetError());
    };
  };
}

export const invitationAction = new InvitationAction();
