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

import React, {type FunctionComponent, useCallback, useEffect, useRef, useState} from 'react';

import {isError, isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {FormattedMessage} from 'react-intl';
import {connect, useDispatch} from 'react-redux';
import {Navigate, useNavigate} from 'react-router';
import {container} from 'tsyringe';

import {buildDomainRedirectUrl, handleEnterpriseLogin, handleSSOBackendError, requiresPasswordModal} from './util';

import type {DomainData} from '../../../apiClient/account/domainData';
import {ClientType} from '../../../apiClient/client/clientType';
import type {ConversationJoinData} from '../../../apiClient/conversation/data/conversationJoinData';
import {BackendError} from '../../../apiClient/http/backendError';
import {Runtime} from '../../../commons/util/runtime';
import * as UrlUtil from '../../../commons/util/urlUtil';
import {isValidEmail, PATTERN} from '../../../commons/util/validationUtil';
import {Config} from '../../../config';
import type {JoinLinkResult} from '../../../navigation/meetingJoinDestination';
import {useApplicationContext} from '../../../page/rootProvider';
import {APIClient} from '../../../service/apiClientSingleton';
import {Loading} from '../../../uiKit/dataDisplay/loading/loading';
import {Button} from '../../../uiKit/inputs/button/button';
import {Checkbox, CheckboxLabel} from '../../../uiKit/inputs/checkbox/checkbox';
import {ErrorMessage} from '../../../uiKit/inputs/errorMessage/errorMessage';
import {Form} from '../../../uiKit/inputs/form/form';
import {Input} from '../../../uiKit/inputs/input/input';
import {InputBlock} from '../../../uiKit/inputs/inputBlock/inputBlock';
import {isBackendError} from '../../../util/typePredicateUtil';
import {JoinGuestLinkPasswordModal} from '../../component/joinGuestLinkPasswordModal';
import {actionRoot as ROOT_ACTIONS} from '../../module/action';
import {MeetingAdmissionError} from '../../module/action/authAction';
import {joinLinkAction} from '../../module/action/joinLinkAction';
import {ValidationError} from '../../module/action/validationError';
import {RootState, ThunkDispatch} from '../../module/reducer';
import type {LoginDataState, RegistrationDataState} from '../../module/reducer/authReducer';
import * as AuthSelector from '../../module/selector/authSelector';
import * as ConversationSelector from '../../module/selector/conversationSelector';
import {QUERY_KEY, ROUTE} from '../../route';
import {parseError, parseValidationErrors} from '../../util/errorUtil';
import {getEnterpriseLoginV2FF} from '../../util/helpers';
import {getJoinLink, isJoinLinkPasswordError, JOIN_LINK_KIND, type MeetingLink} from '../../util/joinLink';
import {logoutReasonStrings} from '../../util/logoutUtil';
import {withOAuthQuery} from '../../util/oauthUtil';
import {getSearchParams, removeURLParameterFromCurrentUrl, SSO_CODE_PREFIX} from '../../util/urlUtil';
import {useVerifiedMeetingLink} from '../meetingLinkGate';

interface SingleSignOnFormProps {
  doLogin: (code: string) => Promise<void>;
  initialCode?: string;
}

type RenderStatusMessageResult = ReturnType<typeof parseError> | ReturnType<typeof parseValidationErrors>;

const SSO_CODE_PREFIX_REGEX = '[wW][iI][rR][eE]-';

type AutomaticLoginSubmissionState = {
  readonly shouldAutoLogin: boolean;
  readonly hasConsumedAutoLogin: boolean;
  readonly isFetching: boolean;
  readonly conversationInfoFetching: boolean;
  readonly initialCode: string | undefined;
  readonly codeOrMail: string;
};

function shouldSubmitAutomaticLoginRequest({
  shouldAutoLogin,
  hasConsumedAutoLogin,
  isFetching,
  conversationInfoFetching,
  initialCode,
  codeOrMail,
}: AutomaticLoginSubmissionState): boolean {
  return (
    shouldAutoLogin &&
    !hasConsumedAutoLogin &&
    !isFetching &&
    !conversationInfoFetching &&
    isNonEmptyString(initialCode) &&
    initialCode === codeOrMail
  );
}

type AutomaticLoginRequestControls = {
  readonly shouldAutoLogin: boolean;
  readonly hasConsumedAutoLogin: React.MutableRefObject<boolean>;
  readonly setShouldAutoLogin: React.Dispatch<React.SetStateAction<boolean>>;
};

function consumeAutomaticLoginRequest(automaticLoginRequestControls: AutomaticLoginRequestControls): void {
  const hasAutomaticLoginRequest =
    automaticLoginRequestControls.shouldAutoLogin || UrlUtil.hasURLParameter(QUERY_KEY.SSO_AUTO_LOGIN);
  if (!hasAutomaticLoginRequest) {
    return;
  }

  automaticLoginRequestControls.hasConsumedAutoLogin.current = true;
  automaticLoginRequestControls.setShouldAutoLogin(false);
  removeURLParameterFromCurrentUrl(QUERY_KEY.SSO_AUTO_LOGIN);
}

const SingleSignOnFormComponent: FunctionComponent<SingleSignOnFormProps & ConnectedProps & DispatchProps> = ({
  initialCode,
  isFetching,
  authError,
  conversationError,
  conversationInfo,
  conversationHasPassword,
  conversationInfoFetching,
  resetAuthError,
  validateSSOCode,
  doLogin,
  doFinalizeSSOLogin,
  doGetDomainInfo,
  doCheckConversationCode,
  doJoinConversationByCode,
  doNavigate,
  pushAccountRegistrationData,
  pushLoginData,
  account,
  loginData,
}: SingleSignOnFormProps & ConnectedProps & DispatchProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const verifiedMeetingLink = useVerifiedMeetingLink();
  const codeOrMailInput = useRef<HTMLInputElement>(null);
  const [codeOrMail, setCodeOrMail] = useState(account.email ?? '');
  const [disableInput, setDisableInput] = useState(false);
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const {clientType} = loginData;
  const [ssoError, setSsoError] = useState<BackendError | null>(null);
  const [isCodeOrMailInputValid, setIsCodeOrMailInputValid] = useState(true);
  const [validationError, setValidationError] = useState<unknown>();
  const [logoutReason, setLogoutReason] = useState<string>();
  const [isLoading, setIsLoading] = useState(false);

  const [conversationCode, setConversationCode] = useState<string>();
  const [conversationKey, setConversationKey] = useState<string>();
  const [isValidLink, setIsValidLink] = useState(true);

  const [shouldAutoLogin, setShouldAutoLogin] = useState(false);
  const hasConsumedAutoLogin = useRef(false);

  const [isLinkPasswordModalOpen, setIsLinkPasswordModalOpen] = useState<boolean>(
    requiresPasswordModal(false, conversationHasPassword, conversationError),
  );
  const isEnterpriseLoginV2Enabled = getEnterpriseLoginV2FF();

  const loginWithSSO = useCallback(
    async (code = codeOrMail, password?: string) => {
      setIsLoading(true);
      const strippedCode = stripPrefix(code);
      await validateSSOCode(strippedCode);
      await doLogin(strippedCode);
      const link = verifiedMeetingLink?.link ?? getJoinLink();
      await doFinalizeSSOLogin(
        link.kind === JOIN_LINK_KIND.MEETING
          ? {
              clientType,
              meetingLink: link,
              password: isUndefined(verifiedMeetingLink) ? password : verifiedMeetingLink.password,
            }
          : {clientType},
      );
      const hasKeyAndCode = isNonEmptyString(conversationKey) && isNonEmptyString(conversationCode);
      if (link.kind === JOIN_LINK_KIND.CONVERSATION && hasKeyAndCode) {
        await doJoinConversationByCode(conversationKey, conversationCode, undefined, password);
      }

      verifiedMeetingLink?.clear();
      const authorizationRoute = withOAuthQuery(ROUTE.AUTHORIZE);
      navigate(authorizationRoute === ROUTE.AUTHORIZE ? ROUTE.HISTORY_INFO : authorizationRoute);
    },
    [
      clientType,
      codeOrMail,
      conversationCode,
      conversationKey,
      doFinalizeSSOLogin,
      doJoinConversationByCode,
      doLogin,
      navigate,
      validateSSOCode,
      verifiedMeetingLink,
    ],
  );

  useEffect(() => {
    setIsLinkPasswordModalOpen(
      isUndefined(verifiedMeetingLink) && requiresPasswordModal(false, conversationHasPassword, conversationError),
    );
  }, [conversationError, conversationHasPassword, verifiedMeetingLink]);

  useEffect(() => {
    const queryAutoLogin = UrlUtil.hasURLParameter(QUERY_KEY.SSO_AUTO_LOGIN);
    if (queryAutoLogin && isNonEmptyString(initialCode)) {
      setShouldAutoLogin(true);
    }
  }, [initialCode]);

  useEffect(() => {
    const queryClientType = UrlUtil.getURLParameter(QUERY_KEY.CLIENT_TYPE);
    if (queryClientType === ClientType.TEMPORARY) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await pushLoginData({clientType: ClientType.TEMPORARY});
      });
    }
  }, [fireAndForgetInvoker, pushLoginData]);

  useEffect(() => {
    const queryLogoutReason = UrlUtil.getURLParameter(QUERY_KEY.LOGOUT_REASON);
    if (isNonEmptyString(queryLogoutReason)) {
      setLogoutReason(queryLogoutReason);
    }
  }, []);

  useEffect(() => {
    if (!isUndefined(verifiedMeetingLink)) {
      return;
    }
    const {code: queryConversationCode, key: queryConversationKey} = getJoinLink();

    const keyAndCodeExistent = isNonEmptyString(queryConversationKey) && isNonEmptyString(queryConversationCode);
    if (keyAndCodeExistent) {
      setConversationCode(queryConversationCode);
      setConversationKey(queryConversationKey);
      setIsValidLink(true);
      doCheckConversationCode(queryConversationKey, queryConversationCode).catch((error: unknown) => {
        console.warn('Invalid conversation code', error);
        setIsValidLink(false);
      });
    }
  }, [doCheckConversationCode, verifiedMeetingLink]);

  useEffect(() => {
    if (isNonEmptyString(initialCode) && initialCode !== codeOrMail) {
      setCodeOrMail(initialCode);
      setDisableInput(true);
    }
  }, [codeOrMail, initialCode]);

  const onCodeChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setCodeOrMail(event.target.value);
    setIsCodeOrMailInputValid(true);
  };

  const validateInputElement = (inputElement: HTMLInputElement): {validationError: unknown; isValid: boolean} => {
    const wasDisabled = inputElement.disabled;
    inputElement.disabled = false;
    inputElement.value = inputElement.value.trim();
    const validationError = inputElement.checkValidity()
      ? null
      : ValidationError.handleValidationState(inputElement.name, inputElement.validity);
    const isValid = inputElement.validity.valid;
    inputElement.disabled = wasDisabled;
    return {validationError, isValid};
  };

  const handleSubmit = useCallback(
    async (event?: React.FormEvent, password?: string): Promise<void> => {
      if (!isUndefined(event)) {
        event.preventDefault();
      }
      fireAndForgetInvoker.fireAndForget(async () => {
        await resetAuthError();
      });

      if (isFetching || isNullOrUndefined(codeOrMailInput.current)) {
        return;
      }

      consumeAutomaticLoginRequest({
        shouldAutoLogin,
        hasConsumedAutoLogin,
        setShouldAutoLogin,
      });

      if (
        isUndefined(verifiedMeetingLink) &&
        requiresPasswordModal(isLinkPasswordModalOpen, conversationHasPassword, conversationError)
      ) {
        setIsLinkPasswordModalOpen(true);
        return;
      }

      const {validationError: currentValidationError, isValid} = validateInputElement(codeOrMailInput.current);
      setValidationError(currentValidationError);
      setIsCodeOrMailInputValid(isValid);

      try {
        if (isError(currentValidationError)) {
          throw currentValidationError;
        }
        const email = codeOrMail.trim();
        if (isValidEmail(email)) {
          await pushAccountRegistrationData({email});
          if (isEnterpriseLoginV2Enabled) {
            await handleEnterpriseLogin({
              email,
              password,
              loginWithSSO: loginWithSSO,
              dispatch,
              navigate,
              apiClient: container.resolve(APIClient),
            });
          } else {
            const domain = email.split('@')[1];
            const {webapp_welcome_url} = await doGetDomainInfo(domain);
            const [, query = ''] = webapp_welcome_url.split('?');
            const redirectUrl = buildDomainRedirectUrl(webapp_welcome_url, query, clientType);
            // This refreshes the page as we replace the whole URL.
            // This works for now as we don't need anything from the state anymore at this point.
            // Ideal would be to abandon the HashRouter (in the near future) and use something that
            // allows us to pass search query parameters.
            // https://reacttraining.com/react-router/web/api/HashRouter
            doNavigate(
              `/auth?${getSearchParams({[QUERY_KEY.DESTINATION_URL]: encodeURIComponent(redirectUrl)})}#${ROUTE.CUSTOM_ENV_REDIRECT}`,
            );
          }
        } else {
          await loginWithSSO(codeOrMail, password);
        }
      } catch (error: unknown) {
        setIsLoading(false);
        if (!isUndefined(verifiedMeetingLink) && error instanceof MeetingAdmissionError) {
          const retryAdmission = async (nextPassword?: string): Promise<void> => {
            try {
              await doFinalizeSSOLogin({clientType, meetingLink: verifiedMeetingLink.link, password: nextPassword});
              verifiedMeetingLink.clear();
              const authorizationRoute = withOAuthQuery(ROUTE.AUTHORIZE);
              navigate(authorizationRoute === ROUTE.AUTHORIZE ? ROUTE.HISTORY_INFO : authorizationRoute);
            } catch (retryError: unknown) {
              verifiedMeetingLink.onJoinError(
                retryError instanceof MeetingAdmissionError ? retryError.cause : retryError,
                retryAdmission,
              );
            }
          };
          verifiedMeetingLink.onJoinError(error.cause, retryAdmission);
          return;
        }
        if (isJoinLinkPasswordError(error)) {
          setIsLinkPasswordModalOpen(true);
          return;
        }
        if (isBackendError(error)) {
          handleSSOBackendError(error, {navigate, resetAuthError, setSsoError});
        }
      }
    },
    [
      clientType,
      codeOrMail,
      codeOrMailInput,
      conversationError,
      conversationHasPassword,
      dispatch,
      doFinalizeSSOLogin,
      doGetDomainInfo,
      doNavigate,
      fireAndForgetInvoker,
      isEnterpriseLoginV2Enabled,
      isFetching,
      isLinkPasswordModalOpen,
      loginWithSSO,
      navigate,
      pushAccountRegistrationData,
      resetAuthError,
      shouldAutoLogin,
      verifiedMeetingLink,
    ],
  );

  useEffect(() => {
    const isReadyToSubmit = shouldSubmitAutomaticLoginRequest({
      shouldAutoLogin,
      hasConsumedAutoLogin: hasConsumedAutoLogin.current,
      isFetching,
      conversationInfoFetching,
      initialCode,
      codeOrMail,
    });
    if (isReadyToSubmit && !isLinkPasswordModalOpen && isValidLink) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await handleSubmit();
      });
    }
  }, [
    codeOrMail,
    conversationInfoFetching,
    fireAndForgetInvoker,
    handleSubmit,
    initialCode,
    isFetching,
    isLinkPasswordModalOpen,
    isValidLink,
    shouldAutoLogin,
  ]);

  const stripPrefix = (prefixedCode: string): string => {
    return prefixedCode.trim().toLowerCase().replace(SSO_CODE_PREFIX, '');
  };

  const enableDomainDiscovery = Config.getConfig().FEATURE.ENABLE_DOMAIN_DISCOVERY;

  const inputName = enableDomainDiscovery
    ? ValidationError.FIELD.SSO_EMAIL_CODE.name
    : ValidationError.FIELD.SSO_CODE.name;

  const inputPlaceholder = enableDomainDiscovery
    ? translate('ssoLogin.codeOrMailInputPlaceholder')
    : translate('ssoLogin.codeInputPlaceholder');

  const inputPattern = enableDomainDiscovery
    ? `(${SSO_CODE_PREFIX_REGEX}${PATTERN.UUID_V4}|${PATTERN.EMAIL})`
    : `${SSO_CODE_PREFIX_REGEX}${PATTERN.UUID_V4}`;

  const submitJoinCodeWithPassword = async (password?: string): Promise<void> => {
    await handleSubmit(undefined, password);
  };

  const renderStatusMessage = (): RenderStatusMessageResult => {
    if (!isNullOrUndefined(validationError)) {
      return parseValidationErrors([validationError]);
    }
    if (!isNullOrUndefined(authError)) {
      return parseError(authError);
    }
    if (!isNullOrUndefined(ssoError)) {
      return parseError(ssoError);
    }
    if (isNonEmptyString(logoutReason)) {
      return (
        <ErrorMessage data-uie-name="status-logout-reason">
          <FormattedMessage
            id={logoutReasonStrings[logoutReason]}
            values={{
              newline: <br />,
            }}
          />
        </ErrorMessage>
      );
    }
    return null;
  };

  if (isLoading) {
    return <Loading style={{marginTop: '24px'}} />;
  }

  return (
    <>
      {isUndefined(verifiedMeetingLink) && isLinkPasswordModalOpen && (
        <JoinGuestLinkPasswordModal
          onClose={() => {
            return setIsLinkPasswordModalOpen(false);
          }}
          error={conversationError}
          conversationName={conversationInfo?.name}
          isLoading={isFetching || conversationInfoFetching}
          onSubmitPassword={submitJoinCodeWithPassword}
        />
      )}
      <Form style={{marginTop: 30}} data-uie-name="sso" onSubmit={handleSubmit}>
        {!isValidLink && (
          <Navigate
            to={
              getJoinLink().kind === JOIN_LINK_KIND.MEETING
                ? ROUTE.MEETING_JOIN_INVALID
                : ROUTE.CONVERSATION_JOIN_INVALID
            }
            replace
          />
        )}
        <InputBlock>
          <Input
            id={inputName}
            name={inputName}
            onChange={onCodeChange}
            ref={codeOrMailInput}
            markInvalid={!isCodeOrMailInputValid}
            placeholder={inputPlaceholder}
            value={codeOrMail}
            autoComplete="section-login sso-code"
            maxLength={1024}
            pattern={inputPattern}
            type="text"
            required
            disabled={disableInput}
            data-uie-name="enter-code"
          />
        </InputBlock>
        <Button
          block
          type="submit"
          disabled={isFetching || !isNonEmptyString(codeOrMail)}
          formNoValidate
          onClick={handleSubmit}
          aria-label={translate('login.headline')}
          data-uie-name="do-sso-sign-in"
        >
          {translate('login.headline')}
        </Button>
        {renderStatusMessage()}

        {!Runtime.isDesktopApp() && (
          <Checkbox
            name="enter-public-computer-sso-sign-in"
            id="enter-public-computer-sso-sign-in"
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              const isChecked = event.target.checked;
              fireAndForgetInvoker.fireAndForget(async () => {
                await pushLoginData({clientType: isChecked ? ClientType.TEMPORARY : ClientType.PERMANENT});
              });
            }}
            checked={clientType === ClientType.TEMPORARY}
            data-uie-name="enter-public-computer-sso-sign-in"
            aligncenter
            style={{justifyContent: 'center', marginTop: '2rem'}}
          >
            <CheckboxLabel htmlFor="">{translate('login.publicComputer')}</CheckboxLabel>
          </Checkbox>
        )}
      </Form>
    </>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {
  isFetching: boolean;
  account: RegistrationDataState;
  authError: Error | null;
  conversationError: (Error & {label?: string; code?: number; message?: string}) | null;
  conversationInfo: ConversationJoinData | null;
  conversationHasPassword: boolean;
  conversationInfoFetching: boolean;
  loginData: LoginDataState;
};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    isFetching: AuthSelector.isFetching(state) || ConversationSelector.isFetching(state),
    account: AuthSelector.getAccount(state),
    authError: AuthSelector.getError(state),
    conversationError: ConversationSelector.getError(state),
    conversationInfo: ConversationSelector.conversationInfo(state),
    conversationHasPassword: ConversationSelector.hasPassword(state),
    conversationInfoFetching:
      ConversationSelector.conversationInfoFetching(state) || ConversationSelector.isFetching(state),
    loginData: AuthSelector.getLoginData(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  doCheckConversationCode: (key: string, code: string, uri?: string | undefined) => Promise<void>;
  doFinalizeSSOLogin: (args: {clientType: ClientType; meetingLink?: MeetingLink; password?: string}) => Promise<void>;
  doGetDomainInfo: (domain: string) => Promise<DomainData>;
  doJoinConversationByCode: (
    key: string,
    code: string,
    uri?: string | undefined,
    password?: string | undefined,
  ) => Promise<JoinLinkResult | undefined>;
  doNavigate: (url: string) => void;
  resetAuthError: () => Promise<void>;
  validateSSOCode: (code: string) => Promise<void>;
  pushAccountRegistrationData: (registration: Partial<RegistrationDataState>) => Promise<void>;
  pushLoginData: (loginData: Partial<LoginDataState>) => Promise<void>;
};
const mapDispatchToProps = (dispatch: ThunkDispatch): MapDispatchToPropsResult => {
  return {
    doCheckConversationCode: (...args: Parameters<typeof ROOT_ACTIONS.conversationAction.doCheckConversationCode>) => {
      return dispatch(joinLinkAction.doCheckJoinLink(...args));
    },
    doFinalizeSSOLogin: args => {
      return dispatch(ROOT_ACTIONS.authAction.doFinalizeSSOLogin(args, joinLinkAction));
    },
    doGetDomainInfo: (...args: Parameters<typeof ROOT_ACTIONS.authAction.doGetDomainInfo>) => {
      return dispatch(ROOT_ACTIONS.authAction.doGetDomainInfo(...args));
    },
    doJoinConversationByCode: (
      ...args: Parameters<typeof ROOT_ACTIONS.conversationAction.doJoinConversationByCode>
    ) => {
      return dispatch(joinLinkAction.doJoinByLink(...args));
    },
    doNavigate: (...args: Parameters<typeof ROOT_ACTIONS.navigationAction.doNavigate>) => {
      return dispatch(ROOT_ACTIONS.navigationAction.doNavigate(...args));
    },
    resetAuthError: (...args: Parameters<typeof ROOT_ACTIONS.authAction.resetAuthError>) => {
      return dispatch(ROOT_ACTIONS.authAction.resetAuthError(...args));
    },
    validateSSOCode: (...args: Parameters<typeof ROOT_ACTIONS.authAction.validateSSOCode>) => {
      return dispatch(ROOT_ACTIONS.authAction.validateSSOCode(...args));
    },
    pushAccountRegistrationData: (...args: Parameters<typeof ROOT_ACTIONS.authAction.pushAccountRegistrationData>) => {
      return dispatch(ROOT_ACTIONS.authAction.pushAccountRegistrationData(...args));
    },
    pushLoginData: (...args: Parameters<typeof ROOT_ACTIONS.authAction.pushLoginData>) => {
      return dispatch(ROOT_ACTIONS.authAction.pushLoginData(...args));
    },
  };
};

const SingleSignOnForm = connect(mapStateToProps, mapDispatchToProps)(SingleSignOnFormComponent);

export {SingleSignOnForm};
