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

import {isNullOrUndefined, isString} from '@sindresorhus/is';
import {StatusCodes as HTTP_STATUS, StatusCodes} from 'http-status-codes';
import {asyncNoop} from 'noop-esm';
import {Maybe, result} from 'true-myth';

import {AuthActionCreator} from './creator/authActionCreator';
import {LabeledError} from './labeledError';
import {LocalStorageAction} from './localStorageAction';
import {LocalStorageKey} from './localStorageKeys';

import type {DomainData} from '../../../apiClient/account/domainData';
import type {LoginData} from '../../../apiClient/auth/loginData';
import type {RegisterData} from '../../../apiClient/auth/registerData';
import {VerificationActionType} from '../../../apiClient/auth/verificationActionType';
import {ClientType} from '../../../apiClient/client/clientType';
import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel, SyntheticErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {OAuthBody} from '../../../apiClient/oauth/oAuthBody';
import {OAuthClient} from '../../../apiClient/oauth/oAuthClient';
import type {TeamData} from '../../../apiClient/team/team/teamData';
import {ClientRemovedError} from '../../../core/client/clientRemovedError';
import {isCoreCryptoDatabaseOpenError} from '../../../core/messagingProtocols/proteus/proteusService/cryptoClient/coreCryptoWrapper/coreCryptoDatabaseOpenError';
import {LowDiskSpaceError} from '../../../core/storage/engine/error/lowDiskSpaceError';
import type {JoinLinkResult} from '../../../navigation/meetingJoinDestination';
import {toError} from '../../../util/toError';
import {isAxiosError, isBackendError} from '../../../util/typePredicateUtil';
import {currentLanguage} from '../../localeConfig';
import {clearMeetingJoinParameters, type MeetingLink} from '../../util/joinLink';
import type {Api, RootState, ThunkAction, ThunkDispatch} from '../reducer';
import type {LoginDataState, RegistrationDataState} from '../reducer/authReducer';

type LoginLifecycleFunction = (dispatch: ThunkDispatch, getState: () => RootState, global: Api) => Promise<void>;

export class MeetingAdmissionError extends Error {
  constructor(
    readonly cause: unknown,
    readonly resume?: (password?: string) => Promise<void>,
  ) {
    super('Unable to join meeting', {cause});
  }
}

export type JoinLinkActionOperations = {
  doJoinByLink: (
    key: string,
    code: string,
    uri?: string,
    password?: string,
  ) => ThunkAction<Promise<JoinLinkResult | undefined>>;
  doStoreJoinDestination: (result: JoinLinkResult) => ThunkAction;
  doJoinMeetingLink: (link: MeetingLink, password?: string) => ThunkAction<Promise<JoinLinkResult>>;
};

const isSystemKeychainAccessError = (errorCandidate: unknown): errorCandidate is Error => {
  return errorCandidate instanceof Error && errorCandidate.message.includes('cryption is not available');
};

function labelCoreCryptoDatabaseOpenError(error: unknown): unknown {
  if (isCoreCryptoDatabaseOpenError(error)) {
    return new LabeledError(LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN, error);
  }
  return error;
}

export class AuthAction {
  doLogin = (loginData: LoginData, getEntropy?: () => Promise<Uint8Array>): ThunkAction => {
    const onBeforeLogin: LoginLifecycleFunction = async (dispatch, getState, {actions: {authAction}}) => {
      return dispatch(authAction.doSilentLogout());
    };
    return this.doLoginPlain(loginData, onBeforeLogin, undefined, getEntropy);
  };

  doLoginAndJoin = (
    loginData: LoginData,
    key: string,
    code: string,
    uri?: string,
    getEntropy?: () => Promise<Uint8Array>,
    password?: string,
    joinLinkOperations?: JoinLinkActionOperations,
    meetingLink?: MeetingLink,
  ): ThunkAction => {
    if (joinLinkOperations === undefined) {
      throw new Error('Join link actions are required for login and join');
    }
    const onBeforeLogin: LoginLifecycleFunction = async (dispatch, getState, {actions: {authAction}}) => {
      return dispatch(authAction.doSilentLogout());
    };
    let meetingPassword = password;
    let admissionComplete = false;
    const onAfterLogin: LoginLifecycleFunction = async dispatch => {
      if (admissionComplete) {
        return;
      }
      let result: JoinLinkResult | undefined;
      if (!isNullOrUndefined(meetingLink)) {
        try {
          result = await dispatch(joinLinkOperations.doJoinMeetingLink(meetingLink, meetingPassword));
        } catch (error: unknown) {
          throw new MeetingAdmissionError(error);
        }
      } else {
        result = await dispatch(joinLinkOperations.doJoinByLink(key, code, uri, password));
      }
      if (isNullOrUndefined(result)) {
        return;
      }
      await dispatch(joinLinkOperations.doStoreJoinDestination(result));
      admissionComplete = true;
    };

    return async dispatch => {
      try {
        await dispatch(this.doLoginPlain(loginData, onBeforeLogin, onAfterLogin, getEntropy));
      } catch (error: unknown) {
        if (isBackendError(error) && error.label === BackendErrorLabel.TOO_MANY_CLIENTS) {
          clearMeetingJoinParameters();
        }
        if (error instanceof MeetingAdmissionError && !isNullOrUndefined(error.resume)) {
          throw new MeetingAdmissionError(error.cause, async updatedPassword => {
            meetingPassword = updatedPassword;
            await error.resume?.();
            clearMeetingJoinParameters();
          });
        }
        throw error;
      }
      clearMeetingJoinParameters();
    };
  };

  doLoginPlain = (
    loginData: LoginData,
    onBeforeLogin: LoginLifecycleFunction = asyncNoop,
    onAfterLogin: LoginLifecycleFunction = asyncNoop,
    getEntropy?: () => Promise<Uint8Array>,
  ): ThunkAction => {
    return async (dispatch, getState, global) => {
      const {
        core,
        actions: {clientAction, selfAction, localStorageAction},
      } = global;
      dispatch(AuthActionCreator.startLogin());
      try {
        await onBeforeLogin(dispatch, getState, global);
        await core.login(loginData);
        await this.persistClientData(loginData.clientType, dispatch, localStorageAction);
        await dispatch(selfAction.fetchSelf());
        let entropyData: Uint8Array | undefined = undefined;
        if (getEntropy !== undefined) {
          const existingClientResult = await core.getLocalClient().orElse(error => {
            if (error instanceof ClientRemovedError) {
              return result.ok(Maybe.nothing());
            }

            return result.err(error);
          });
          if (existingClientResult.isErr) {
            throw existingClientResult.error;
          }
          entropyData = existingClientResult.value.isNothing ? await getEntropy() : undefined;
        }
        const completeLogin = async (): Promise<void> => {
          await onAfterLogin(dispatch, getState, global);
          await dispatch(
            clientAction.doInitializeClient(
              loginData.clientType,
              isString(loginData.password) ? loginData.password : undefined,
              loginData.verificationCode,
              entropyData,
            ),
          );
          dispatch(AuthActionCreator.successfulLogin());
        };
        try {
          await completeLogin();
        } catch (error: unknown) {
          if (error instanceof MeetingAdmissionError) {
            throw new MeetingAdmissionError(error.cause, async () => {
              dispatch(AuthActionCreator.startLogin());
              await completeLogin();
            });
          }
          throw error;
        }
      } catch (error: unknown) {
        if (isBackendError(error) && error.label === BackendErrorLabel.TOO_MANY_CLIENTS) {
          dispatch(AuthActionCreator.successfulLogin());
        } else {
          error = labelCoreCryptoDatabaseOpenError(error);
          if (error instanceof LowDiskSpaceError) {
            error = new LabeledError(LabeledError.GENERAL_ERRORS.LOW_DISK_SPACE, error);
          }
          if (isSystemKeychainAccessError(error)) {
            error = new LabeledError(LabeledError.GENERAL_ERRORS.SYSTEM_KEYCHAIN_ACCESS, error);
          }
          dispatch(AuthActionCreator.failedLogin(toError(error)));
        }
        throw error;
      }
    };
  };

  doPostOAuthCode = (oauthBody: OAuthBody): ThunkAction<Promise<string>> => {
    return async (dispatch, getState, {apiClient}) => {
      dispatch(AuthActionCreator.startSendOAuthCode());
      try {
        const url = await apiClient.api.oauth.postOAuthCode(oauthBody);
        dispatch(AuthActionCreator.successfulSendOAuthCode());
        return url;
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedSendOAuthCode(toError(error)));
        throw error;
      }
    };
  };

  doSendTwoFactorLoginCode = (email: string): ThunkAction => {
    return async (dispatch, getState, {apiClient}) => {
      dispatch(AuthActionCreator.startSendTwoFactorCode());
      try {
        await apiClient.api.user.postVerificationCode(email, VerificationActionType.LOGIN);
        dispatch(AuthActionCreator.successfulSendTwoFactorCode());
      } catch (error: unknown) {
        /**  The BE can respond quite restrictively to the send code request.
         * We don't want to block the user from logging in if they have already received a code in the last few minutes.
         * Any other error should still be thrown.
         */
        if (isBackendError(error) && SyntheticErrorLabel.TOO_MANY_REQUESTS === error.label) {
          dispatch(AuthActionCreator.successfulSendTwoFactorCode());
          return;
        }
        /**
         * The BE will respond with a 400 if a user tries to use a handle instead of an email.
         */
        if (isBackendError(error) && error.label === BackendErrorLabel.BAD_REQUEST) {
          error = new BackendError(error.message, SyntheticErrorLabel.EMAIL_REQUIRED, StatusCodes.BAD_REQUEST);
        }
        dispatch(AuthActionCreator.failedSendTwoFactorCode(toError(error)));
        throw error;
      }
    };
  };

  doFinalizeSSOLogin = (
    {
      clientType,
      meetingLink,
      password,
    }: {
      clientType: ClientType;
      meetingLink?: MeetingLink;
      password?: string;
    },
    joinLinkOperations?: JoinLinkActionOperations,
  ): ThunkAction => {
    return async (dispatch, getState, {core, actions: {clientAction, selfAction, localStorageAction}}) => {
      dispatch(AuthActionCreator.startLogin());
      try {
        await core.init(clientType);
        await this.persistClientData(clientType, dispatch, localStorageAction);
        await dispatch(selfAction.fetchSelf());
        if (!isNullOrUndefined(meetingLink)) {
          if (joinLinkOperations === undefined) {
            throw new Error('Join link actions are required for SSO meeting join');
          }
          let result: JoinLinkResult;
          try {
            result = await dispatch(joinLinkOperations.doJoinMeetingLink(meetingLink, password));
          } catch (error: unknown) {
            throw new MeetingAdmissionError(error);
          }
          await dispatch(joinLinkOperations.doStoreJoinDestination(result));
        }
        await dispatch(clientAction.doInitializeClient(clientType));
        if (!isNullOrUndefined(meetingLink)) {
          clearMeetingJoinParameters();
        }
        dispatch(AuthActionCreator.successfulLogin());
      } catch (error: unknown) {
        if (isBackendError(error) && error.label === BackendErrorLabel.TOO_MANY_CLIENTS) {
          if (!isNullOrUndefined(meetingLink)) {
            clearMeetingJoinParameters();
          }
          dispatch(AuthActionCreator.successfulLogin());
        } else {
          error = labelCoreCryptoDatabaseOpenError(error);
          dispatch(AuthActionCreator.failedLogin(toError(error)));
        }
        throw error;
      }
    };
  };

  doGetTeamData = (teamId: string): ThunkAction<Promise<TeamData>> => {
    return async (dispatch, getState, {apiClient}) => {
      dispatch(AuthActionCreator.startFetchTeam());
      try {
        const teamData = await apiClient.api.teams.team.getTeam(teamId);
        dispatch(AuthActionCreator.successfulFetchTeam(teamData));
        return teamData;
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedFetchTeam(toError(error)));
        throw error;
      }
    };
  };

  doGetOAuthApplication = (applicationId: string): ThunkAction<Promise<OAuthClient>> => {
    return async (dispatch, getState, {apiClient}) => {
      dispatch(AuthActionCreator.startFetchOAuth());
      try {
        const application = await apiClient.api.oauth.getClient(applicationId);
        dispatch(AuthActionCreator.successfulFetchOAuth(application));
        return application;
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedFetchOAuth(toError(error)));
        throw error;
      }
    };
  };

  validateSSOCode = (code: string): ThunkAction => {
    return async (dispatch, getState, {apiClient}) => {
      const mapError = (errorCandidate: unknown): BackendError => {
        const statusCode = isAxiosError(errorCandidate) ? errorCandidate.response?.status : undefined;
        if (statusCode === HTTP_STATUS.NOT_FOUND) {
          return new BackendError('', BackendErrorLabel.NOT_FOUND, HTTP_STATUS.NOT_FOUND);
        }
        if (statusCode !== undefined && statusCode >= HTTP_STATUS.INTERNAL_SERVER_ERROR) {
          return new BackendError('', BackendErrorLabel.SERVER_ERROR, HTTP_STATUS.INTERNAL_SERVER_ERROR);
        }
        return new BackendError('', SyntheticErrorLabel.SSO_GENERIC_ERROR, HTTP_STATUS.INTERNAL_SERVER_ERROR);
      };

      try {
        return await apiClient.api.auth.headInitiateLogin(code);
      } catch (error: unknown) {
        const mappedError = mapError(error);
        dispatch(AuthActionCreator.failedLogin(mappedError));
        throw mappedError;
      }
    };
  };

  private persistClientData = (
    clientType: ClientType,
    dispatch: ThunkDispatch,
    localStorageAction: LocalStorageAction,
  ): Promise<void> => {
    if (clientType === ClientType.NONE) {
      return Promise.resolve();
    }
    const persist = clientType === ClientType.PERMANENT;
    return dispatch(localStorageAction.setLocalStorage(LocalStorageKey.AUTH.PERSIST, persist));
  };

  pushAccountRegistrationData = (registration: Partial<RegistrationDataState>): ThunkAction => {
    return async dispatch => {
      dispatch(AuthActionCreator.pushAccountRegistrationData(registration));
    };
  };

  pushLoginData = (loginData: Partial<LoginDataState>): ThunkAction => {
    return async dispatch => {
      dispatch(AuthActionCreator.pushLoginData(loginData));
    };
  };

  pushEntropyData = (entropy: Uint8Array): ThunkAction => {
    return async dispatch => {
      dispatch(AuthActionCreator.pushEntropyData(entropy));
    };
  };

  doRegisterPersonal = (registration: RegisterData, entropyData?: Uint8Array): ThunkAction => {
    return async (dispatch, getState, {core, actions: {authAction, clientAction, selfAction, localStorageAction}}) => {
      const clientType = ClientType.PERMANENT;
      registration.locale = currentLanguage();
      registration.name = registration.name.trim();
      registration.email = registration.email?.trim() ?? '';

      dispatch(AuthActionCreator.startRegisterPersonal());
      try {
        await dispatch(authAction.doSilentLogout());
        await core.register(registration, clientType);
        await this.persistClientData(clientType, dispatch, localStorageAction);
        await dispatch(selfAction.fetchSelf());
        await dispatch(clientAction.doInitializeClient(clientType, undefined, undefined, entropyData));
        dispatch(AuthActionCreator.successfulRegisterPersonal(registration));
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedRegisterPersonal(toError(error)));
        throw error;
      }
    };
  };

  doRegisterWireless = (
    registrationData: RegisterData,
    options = {shouldInitializeClient: true},
    entropyData?: Uint8Array,
  ): ThunkAction => {
    return async (dispatch, getState, {core, actions: {authAction, clientAction, selfAction, localStorageAction}}) => {
      const clientType = options.shouldInitializeClient ? ClientType.TEMPORARY : ClientType.NONE;
      registrationData.locale = currentLanguage();
      registrationData.name = registrationData.name.trim();

      dispatch(AuthActionCreator.startRegisterWireless());
      try {
        await dispatch(authAction.doSilentLogout());
        await core.register(registrationData, clientType);
        await this.persistClientData(clientType, dispatch, localStorageAction);
        await dispatch(selfAction.fetchSelf());
        await (clientType !== ClientType.NONE &&
          dispatch(clientAction.doInitializeClient(clientType, undefined, undefined, entropyData)));
        dispatch(AuthActionCreator.successfulRegisterWireless(registrationData));
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedRegisterWireless(toError(error)));
        throw error;
      }
    };
  };

  doInit = (options = {isImmediateLogin: false, shouldValidateLocalClient: false}): ThunkAction => {
    return async (dispatch, getState, {core, actions: {authAction, selfAction, localStorageAction}}) => {
      dispatch(AuthActionCreator.startRefresh());
      try {
        if (options.isImmediateLogin) {
          await dispatch(localStorageAction.setLocalStorage(LocalStorageKey.AUTH.PERSIST, true));
        }

        const persist = await dispatch(localStorageAction.getLocalStorage(LocalStorageKey.AUTH.PERSIST));
        if (persist === undefined) {
          throw new Error(`Could not find value for '${LocalStorageKey.AUTH.PERSIST}'`);
        }
        const clientType = persist === true ? ClientType.PERMANENT : ClientType.TEMPORARY;

        await core.init(clientType);
        await this.persistClientData(clientType, dispatch, localStorageAction);

        await dispatch(selfAction.fetchSelf());
        dispatch(AuthActionCreator.successfulRefresh());
      } catch (error: unknown) {
        const doLogout = options.shouldValidateLocalClient ? dispatch(authAction.doLogout()) : Promise.resolve();
        const deleteClientType = options.isImmediateLogin
          ? dispatch(localStorageAction.deleteLocalStorage(LocalStorageKey.AUTH.PERSIST))
          : Promise.resolve();
        await Promise.all([doLogout, deleteClientType]);
        dispatch(AuthActionCreator.failedRefresh(toError(error)));
      }
    };
  };

  doGetDomainInfo = (domain: string): ThunkAction<Promise<DomainData>> => {
    return async (dispatch, getState, {apiClient}) => {
      return apiClient.api.account.getDomain(domain);
    };
  };

  doGetSSOSettings = (): ThunkAction<Promise<void>> => {
    return async (dispatch, getState, {apiClient}) => {
      dispatch(AuthActionCreator.startGetSSOSettings());
      try {
        const ssoSettings = await apiClient.api.account.getSSOSettings();
        dispatch(AuthActionCreator.successfulGetSSOSettings(ssoSettings));
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedGetSSOSettings(toError(error)));
      }
    };
  };

  doLogout = (): ThunkAction => {
    return async (dispatch, getState, {core}) => {
      try {
        await core.logout();
        dispatch(AuthActionCreator.successfulLogout());
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedLogout(toError(error)));
      }
    };
  };

  doSilentLogout = (): ThunkAction => {
    return async (dispatch, getState, {core}) => {
      try {
        await core.logout();
        dispatch(AuthActionCreator.successfulSilentLogout());
      } catch (error: unknown) {
        dispatch(AuthActionCreator.failedSilentLogout(toError(error)));
      }
    };
  };

  resetAuthError = (): ThunkAction => {
    return async dispatch => {
      dispatch(AuthActionCreator.resetError());
    };
  };
}

export const authAction = new AuthAction();
