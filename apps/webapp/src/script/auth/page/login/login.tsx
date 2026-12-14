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

import React, {useCallback, useEffect, useMemo, useRef, useState, type FunctionComponent} from 'react';

import {isNonEmptyArray, isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {StatusCodes} from 'http-status-codes';
import {FormattedMessage} from 'react-intl';
import {connect} from 'react-redux';
import {useLocation, useNavigate} from 'react-router';

import {separator} from './login.styles';

import {LoginData} from '../../../apiClient/auth/loginData';
import {ClientType} from '../../../apiClient/client/clientType';
import type {ConversationJoinData} from '../../../apiClient/conversation/data/conversationJoinData';
import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel, SyntheticErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {Runtime} from '../../../commons/util/runtime';
import {getURLParameter, hasURLParameter} from '../../../commons/util/urlUtil';
import {LogoFullIcon} from '../../../components/icon';
import {Config} from '../../../config';
import {useApplicationContext} from '../../../page/rootProvider';
import {Loading} from '../../../uiKit/dataDisplay/loading/loading';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {Checkbox, CheckboxLabel} from '../../../uiKit/inputs/checkbox/checkbox';
import {CodeInput} from '../../../uiKit/inputs/codeInput/codeInput';
import {Form} from '../../../uiKit/inputs/form/form';
import {Column, Columns} from '../../../uiKit/layout/column/column';
import {Container, ContainerXS} from '../../../uiKit/layout/container/container';
import {FlexBox} from '../../../uiKit/layout/flexBox/flexBox';
import {IsMobile, useMatchMedia} from '../../../uiKit/layout/matchMedia/matchMedia';
import {ActionLinkButton} from '../../../uiKit/typography/actionLink/actionLink';
import {Heading} from '../../../uiKit/typography/heading/heading';
import {Label} from '../../../uiKit/typography/label/label';
import {Link, LinkVariant} from '../../../uiKit/typography/link/link';
import {Text} from '../../../uiKit/typography/text/text';
import {QUERY, QueryKeys} from '../../../uiKit/utils/mediaQueries';
import {getLogger} from '../../../util/logger';
import {isBackendError} from '../../../util/typePredicateUtil';
import {AccountAlreadyExistsModal} from '../../component/accountAlreadyExistsModal';
import {AppAlreadyOpen} from '../../component/appAlreadyOpen';
import {BackButton} from '../../component/backButton';
import {Exception} from '../../component/exception';
import {JoinGuestLinkPasswordModal} from '../../component/joinGuestLinkPasswordModal';
import {LoginForm} from '../../component/loginForm';
import {EXTERNAL_ROUTE} from '../../externalRoute';
import {useRouteA11y} from '../../hooks/useRouteA11Y';
import {actionRoot} from '../../module/action';
import {MeetingAdmissionError} from '../../module/action/authAction';
import {joinLinkAction} from '../../module/action/joinLinkAction';
import {LabeledError} from '../../module/action/labeledError';
import {ValidationError} from '../../module/action/validationError';
import {RootState, ThunkDispatch} from '../../module/reducer';
import type {LoginDataState, RegistrationDataState} from '../../module/reducer/authReducer';
import * as AuthSelector from '../../module/selector/authSelector';
import * as ConversationSelector from '../../module/selector/conversationSelector';
import {QUERY_KEY, ROUTE} from '../../route';
import {parseError, parseValidationErrors} from '../../util/errorUtil';
import {getEnterpriseLoginV2FF} from '../../util/helpers';
import {getJoinLink, isJoinLinkPasswordError} from '../../util/joinLink';
import type {MeetingLink} from '../../util/joinLink';
import {getOAuthQueryString, withOAuthQuery} from '../../util/oauthUtil';
import {getPrefixedSSOCode} from '../../util/urlUtil';
import {EntropyContainer} from '../entropyContainer';
import {useVerifiedMeetingLink} from '../meetingLinkGate';
import {Page} from '../page';
import {styles} from '../verifyEmailCode.styles';

type Props = React.HTMLProps<HTMLDivElement> & {
  embedded?: boolean;
};

const logger = getLogger('Login');

const LoginComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  authError,
  resetAuthError,
  doCheckConversationCode,
  doInit,
  doSetLocalStorage,
  doInitializeClient,
  doLoginAndJoin,
  doLogin,
  conversationError,
  pushEntropyData,
  doSendTwoFactorCode,
  isFetching,
  pushLoginData,
  loginData,
  defaultSSOCode,
  isSendingTwoFactorCode,
  conversationInfo,
  conversationHasPassword,
  conversationInfoFetching,
  embedded,
  account,
}: Props & ConnectedProps & DispatchProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const verifiedMeetingLink = useVerifiedMeetingLink();
  const millisecondsPerSecond = 1000;
  const secondsPerMinute = 60;
  const twoFactorExpiryMinutes = 10;
  const twoFactorExpiryMilliseconds = millisecondsPerSecond * secondsPerMinute * twoFactorExpiryMinutes;
  const navigate = useNavigate();
  const location = useLocation();
  const isTablet = useMatchMedia(QUERY[QueryKeys.TABLET_DOWN]);

  const {accountCreationEnabled, shouldDisplayWarning} = account;

  const [conversationCode, setConversationCode] = useState<string | null>(null);
  const [conversationKey, setConversationKey] = useState<string | null>(null);
  const [conversationSubmitData, setConversationSubmitData] = useState<Partial<LoginData> | null>(null);
  const [isLinkPasswordModalOpen, setIsLinkPasswordModalOpen] = useState<boolean>(false);
  const [validationErrors, setValidationErrors] = useState<Error[]>([]);
  const [isAccountAlreadyExistsModalOpen, setIsAccountAlreadyExistsModalOpen] = useState(false);

  const [twoFactorSubmitError, setTwoFactorSubmitError] = useState<string | Error>('');
  const [twoFactorLoginData, setTwoFactorLoginData] = useState<LoginData>();
  const [verificationCode, setVerificationCode] = useState('');
  const [twoFactorSubmitFailedOnce, setTwoFactorSubmitFailedOnce] = useState(false);
  const isEnterpriseLoginV2Enabled = getEnterpriseLoginV2FF();

  const isOauth = hasURLParameter(QUERY_KEY.SCOPE, getOAuthQueryString(window.location));
  const shouldEnterSSO = isOauth && isEnterpriseLoginV2Enabled && location.pathname !== ROUTE.PASSWORD_LOGIN;

  const [routeAction, setRouteAction] = useState<'login' | 'verify'>('login');

  // this triggers the hook every time screen changes under the same route
  useRouteA11y(routeAction);

  const {
    ENABLE_ACCOUNT_REGISTRATION: isAccountRegistrationEnabled,
    ENABLE_DOMAIN_DISCOVERY: isDomainDiscoveryEnabled,
    ENABLE_EXTRA_CLIENT_ENTROPY: isEntropyRequired,
    ENABLE_SSO: isSSOEnabled,
  } = Config.getConfig().FEATURE;

  const showBackButton =
    embedded !== true && (isDomainDiscoveryEnabled || isSSOEnabled || isAccountRegistrationEnabled);

  const [showEntropyForm, setShowEntropyForm] = useState(false);
  const onEntropyGenerated = useRef<((entropy: Uint8Array) => void) | undefined>(undefined);
  const entropy = useRef<Uint8Array | undefined>(undefined);

  const getEntropy = useMemo(() => {
    if (!isEntropyRequired) {
      return undefined;
    }

    return () => {
      // This is somewhat hacky. When the login action detects a new device and that entropy is required, then we give back a promise to the login action.
      // This way we can just halt the login process, wait for the user to generate entropy and then give back the resulting entropy to the login action.
      setShowEntropyForm(true);
      return new Promise<Uint8Array>(resolve => {
        // we need to keep a reference to the resolve function of the promise as it's going to be called by the entropyContainer callback
        onEntropyGenerated.current = entropyData => {
          entropy.current = entropyData;
          resolve(entropyData);
        };
      });
    };
  }, [isEntropyRequired]);

  useEffect(() => {
    const queryClientType = getURLParameter(QUERY_KEY.CLIENT_TYPE);
    if (queryClientType === ClientType.TEMPORARY) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await pushLoginData({clientType: ClientType.TEMPORARY});
      });
    }
  }, [pushLoginData, fireAndForgetInvoker]);

  useEffect(() => {
    // Redirect to prefilled SSO login if default SSO code is set on backend unless we're following the guest link flow
    if (isNonEmptyString(defaultSSOCode) && embedded !== true && isUndefined(verifiedMeetingLink)) {
      navigate(withOAuthQuery(`${ROUTE.SSO}/${getPrefixedSSOCode(defaultSSOCode)}`), {replace: true});
    }
  }, [defaultSSOCode, embedded, navigate, verifiedMeetingLink]);

  useEffect(() => {
    if (!isUndefined(verifiedMeetingLink)) {
      return;
    }
    const {code: queryConversationCode, key: queryConversationKey} = getJoinLink();

    const keyAndCodeExistent = isNonEmptyString(queryConversationKey) && isNonEmptyString(queryConversationCode);
    if (keyAndCodeExistent) {
      setConversationCode(queryConversationCode);
      setConversationKey(queryConversationKey);
      doCheckConversationCode(queryConversationKey, queryConversationCode).catch((error: unknown) => {
        logger.warn('Invalid conversation code', {error});
      });
    }
  }, [doCheckConversationCode, verifiedMeetingLink]);

  const immediateLogin = useCallback(async () => {
    try {
      await doInit({isImmediateLogin: true, shouldValidateLocalClient: false});
      const entropyData = await getEntropy?.();
      await doInitializeClient(ClientType.PERMANENT, undefined, undefined, entropyData);

      if (isOauth) {
        const queryString = getOAuthQueryString(window.location);
        return navigate(`${ROUTE.AUTHORIZE}/${queryString}`);
      }
      return navigate(ROUTE.HISTORY_INFO);
    } catch (error: unknown) {
      logger.error('Unable to login immediately', {error});
      setShowEntropyForm(false);
      if (isBackendError(error) && error.label === BackendErrorLabel.TOO_MANY_CLIENTS) {
        return navigate(withOAuthQuery(ROUTE.CLIENTS));
      }
      // Reuse an existing session before asking the user to authenticate with email or SSO.
      if (shouldEnterSSO) {
        navigate(withOAuthQuery(`${ROUTE.SSO}/${getPrefixedSSOCode(defaultSSOCode)}`), {replace: true});
      }
    }
  }, [defaultSSOCode, doInit, doInitializeClient, getEntropy, isOauth, navigate, shouldEnterSSO]);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await resetAuthError();
    });
    return () => {
      fireAndForgetInvoker.fireAndForget(async () => {
        await resetAuthError();
      });
    };
  }, [resetAuthError, fireAndForgetInvoker]);

  useEffect(() => {
    const isImmediateLogin = hasURLParameter(QUERY_KEY.IMMEDIATE_LOGIN);
    const is2FAEntropy = hasURLParameter(QUERY_KEY.TWO_FACTOR) && isEntropyRequired;

    if (isUndefined(verifiedMeetingLink) && ((isImmediateLogin && !is2FAEntropy) || isOauth)) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await immediateLogin();
      });
    }
  }, [fireAndForgetInvoker, immediateLogin, isEntropyRequired, isOauth, verifiedMeetingLink]);

  const handleSubmit = async (
    formLoginData: Partial<LoginData>,
    validationErrors: Error[] = [],
    conversationPassword?: string,
  ): Promise<void> => {
    setValidationErrors(validationErrors);

    if (
      isUndefined(verifiedMeetingLink) &&
      !isLinkPasswordModalOpen &&
      (conversationHasPassword || isJoinLinkPasswordError(conversationError))
    ) {
      setConversationSubmitData(formLoginData);
      setIsLinkPasswordModalOpen(true);
      return;
    }

    const finishLogin = (): void => {
      if (isOauth) {
        const queryString = getOAuthQueryString(window.location);
        verifiedMeetingLink?.clear();
        navigate(`${ROUTE.AUTHORIZE}/${queryString}`);
        return;
      }
      if (shouldDisplayWarning) {
        setIsAccountAlreadyExistsModalOpen(true);
        return;
      }
      verifiedMeetingLink?.clear();
      navigate(ROUTE.HISTORY_INFO);
    };

    try {
      const login: LoginData = {...formLoginData, clientType: loginData.clientType};
      if (isNonEmptyArray(validationErrors)) {
        throw validationErrors[0];
      }

      const hasKeyAndCode = isNonEmptyString(conversationKey) && isNonEmptyString(conversationCode);
      if (!isUndefined(verifiedMeetingLink)) {
        const {link, password} = verifiedMeetingLink;
        await doLoginAndJoin(login, link.key, link.code, undefined, getEntropy, password, link);
      } else if (hasKeyAndCode) {
        try {
          await doLoginAndJoin(login, conversationKey, conversationCode, undefined, getEntropy, conversationPassword);
        } catch (error: unknown) {
          if (isBackendError(error) && isJoinLinkPasswordError(error)) {
            await resetAuthError();
            setConversationSubmitData(formLoginData);
            setIsLinkPasswordModalOpen(true);
            return;
          }
          throw error;
        }
      } else {
        await doLogin(login, getEntropy);
      }

      finishLogin();
    } catch (error: unknown) {
      if (!isUndefined(verifiedMeetingLink) && error instanceof MeetingAdmissionError) {
        const resume = error.resume;
        if (isUndefined(resume)) {
          throw error;
        }
        const retryAdmission = async (password?: string): Promise<void> => {
          try {
            await resume(password);
            finishLogin();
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
      if (isBackendError(error)) {
        switch (error.label) {
          case BackendErrorLabel.INVALID_CONVERSATION_PASSWORD: {
            setConversationSubmitData(formLoginData);
            setIsLinkPasswordModalOpen(true);
            break;
          }
          case BackendErrorLabel.TOO_MANY_CLIENTS: {
            await resetAuthError();
            if (isNonEmptyString(formLoginData.verificationCode)) {
              await doSetLocalStorage(QUERY_KEY.CONVERSATION_CODE, formLoginData.verificationCode);
            }
            if (!isUndefined(entropy.current)) {
              await pushEntropyData(entropy.current);
            }
            navigate(withOAuthQuery(ROUTE.CLIENTS));
            break;
          }

          case BackendErrorLabel.CODE_AUTHENTICATION_REQUIRED: {
            await resetAuthError();
            const login: LoginData = {...formLoginData, clientType: loginData.clientType};
            let twoFactorTarget: string | undefined;
            if (isNonEmptyString(login.email)) {
              twoFactorTarget = login.email;
            } else if (isNonEmptyString(login.handle)) {
              twoFactorTarget = login.handle;
            }
            if (!isUndefined(twoFactorTarget)) {
              await doSendTwoFactorCode(twoFactorTarget);
              setTwoFactorLoginData(login);
              setRouteAction('verify');
              await doSetLocalStorage(QUERY_KEY.JOIN_EXPIRES, Date.now() + twoFactorExpiryMilliseconds);
            }
            break;
          }

          case BackendErrorLabel.CODE_AUTHENTICATION_FAILED: {
            setTwoFactorSubmitError(error);
            setTwoFactorSubmitFailedOnce(true);
            break;
          }
          case BackendErrorLabel.INVALID_CREDENTIALS:
          case BackendErrorLabel.ACCOUNT_SUSPENDED:
          case LabeledError.GENERAL_ERRORS.LOW_DISK_SPACE:
          case LabeledError.GENERAL_ERRORS.SYSTEM_KEYCHAIN_ACCESS:
          case LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN: {
            break;
          }
          default: {
            const backendError = error;
            const isValidationError = Object.values(ValidationError.ERROR).some(errorType => {
              return backendError.label.endsWith(errorType);
            });
            if (!isValidationError) {
              throw error;
            }
          }
        }
      } else {
        throw error;
      }
    }
  };

  const resendTwoFactorCode = async (): Promise<void> => {
    try {
      const email = twoFactorLoginData?.email;
      if (isNonEmptyString(email)) {
        await doSendTwoFactorCode(email);
      }
    } catch {
      setTwoFactorSubmitError(
        new BackendError('', SyntheticErrorLabel.TOO_MANY_REQUESTS, StatusCodes.TOO_MANY_REQUESTS),
      );
    }
  };

  const submitTwoFactorLogin = (code?: string): void => {
    setVerificationCode(code ?? '');
    setTwoFactorSubmitError('');
    // Do not auto submit if already failed once
    if (!twoFactorSubmitFailedOnce) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await handleSubmit({...twoFactorLoginData, verificationCode: code}, []);
      });
    }
  };

  const storeEntropy = async (entropyData: Uint8Array): Promise<void> => {
    onEntropyGenerated.current?.(entropyData);
  };

  const submitJoinCodeWithPassword = async (password: string): Promise<void> => {
    if (isNullOrUndefined(conversationSubmitData)) {
      setIsLinkPasswordModalOpen(false);
      return;
    }
    await handleSubmit(conversationSubmitData, [], password);
  };

  const hideAccountAlreadyExistsModal = (): void => {
    setIsAccountAlreadyExistsModalOpen(false);
    if (!isUndefined(verifiedMeetingLink)) {
      verifiedMeetingLink.clear();
    }
    return navigate(ROUTE.HISTORY_INFO);
  };

  return (
    <Page withSideBar={isEnterpriseLoginV2Enabled && embedded !== true}>
      {isAccountAlreadyExistsModalOpen && <AccountAlreadyExistsModal onClose={hideAccountAlreadyExistsModal} />}
      {showBackButton && (
        <IsMobile>
          <div style={{margin: 16}}>
            <BackButton />
          </div>
        </IsMobile>
      )}
      {isEntropyRequired && showEntropyForm ? (
        <EntropyContainer onSetEntropy={storeEntropy} />
      ) : (
        <Container centerText verticalCenter style={{width: '100%'}}>
          {isEnterpriseLoginV2Enabled && isTablet && (
            <LogoFullIcon
              aria-hidden="true"
              width={102}
              height={33}
              style={{marginBottom: '80px'}}
              data-uie-name="ui-wire-logo"
            />
          )}
          {embedded !== true && <AppAlreadyOpen />}
          {isLinkPasswordModalOpen && (
            <JoinGuestLinkPasswordModal
              onClose={() => {
                setIsLinkPasswordModalOpen(false);
                fireAndForgetInvoker.fireAndForget(async () => {
                  await resetAuthError();
                });
                setValidationErrors([]);
              }}
              error={conversationError}
              conversationName={conversationInfo?.name}
              isLoading={isFetching || conversationInfoFetching}
              onSubmitPassword={submitJoinCodeWithPassword}
            />
          )}
          <Columns>
            {embedded !== true && (
              <IsMobile not>
                <Column style={{display: 'flex'}}>
                  {showBackButton && (
                    <div style={{margin: isEnterpriseLoginV2Enabled ? '0.75rem 0px auto auto' : 'auto'}}>
                      <BackButton />
                    </div>
                  )}
                </Column>
              </IsMobile>
            )}
            <Column style={{flexBasis: 384, flexGrow: 0, padding: 0}}>
              <ContainerXS
                centerText
                style={{display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '16px'}}
              >
                {!isUndefined(twoFactorLoginData) ? (
                  <div>
                    <Text
                      fontSize="1.5rem"
                      css={{fontWeight: '500'}}
                      center
                      block
                      role="heading"
                      aria-level={1}
                      data-page-title
                      tabIndex={-1}
                    >
                      {translate('login.twoFactorLoginTitle')}
                    </Text>
                    <Text block data-uie-name="label-with-email" fontSize="1rem" css={styles.subhead}>
                      <FormattedMessage
                        id="login.twoFactorLoginSubHead"
                        values={{
                          email: twoFactorLoginData.email as string,
                          newline: <br />,
                        }}
                      />
                    </Text>
                    <Label markInvalid={twoFactorSubmitError !== ''}>
                      <CodeInput
                        disabled={isFetching}
                        style={{marginTop: '1rem'}}
                        onCodeComplete={submitTwoFactorLogin}
                        data-uie-name="enter-code"
                        codeInputLabel={translate('verify.codeLabel')}
                        codePlaceholder={translate('verify.codePlaceholder')}
                      />
                    </Label>
                    <div style={{display: 'flex', justifyContent: 'center', marginTop: 10}}>
                      {twoFactorSubmitError !== '' && parseError(twoFactorSubmitError)}
                    </div>
                    <div style={{marginTop: '1rem'}}>
                      {isSendingTwoFactorCode ? (
                        <Loading size={20} />
                      ) : (
                        <ActionLinkButton
                          onClick={resendTwoFactorCode}
                          data-uie-name="do-resend-code"
                          css={styles.resendLink}
                        >
                          {translate('verify.resendCode')}
                        </ActionLinkButton>
                      )}
                    </div>
                    <FlexBox justify="center">
                      <Button
                        disabled={twoFactorSubmitError !== '' || isFetching}
                        type="submit"
                        css={{marginTop: '1rem'}}
                        onClick={() => {
                          return handleSubmit({...twoFactorLoginData, verificationCode}, []);
                        }}
                      >
                        {translate('login.submitTwoFactorButton')}
                      </Button>
                    </FlexBox>
                  </div>
                ) : (
                  <>
                    <div>
                      {isEnterpriseLoginV2Enabled ? (
                        <div
                          css={{fontWeight: '500', fontSize: '1.5rem', marginBottom: '2rem'}}
                          role="heading"
                          aria-level={1}
                          data-page-title
                          tabIndex={-1}
                        >
                          {translate('index.welcome', {brandName: Config.getConfig().BACKEND_NAME})}
                        </div>
                      ) : (
                        <Heading level={embedded === true ? '2' : '1'} center data-page-title tabIndex={-1}>
                          {translate('login.headline')}
                        </Heading>
                      )}
                      <Text>
                        {isEnterpriseLoginV2Enabled ? translate('login.subheadsso') : translate('login.subhead')}
                      </Text>
                      <Form style={{marginTop: 30}} data-uie-name="login">
                        <LoginForm isFetching={isFetching || conversationInfoFetching} onSubmit={handleSubmit} />
                        {validationErrors.length > 0
                          ? parseValidationErrors(validationErrors)
                          : !isNullOrUndefined(authError) && <Exception errors={[authError]} />}

                        {!Runtime.isDesktopApp() && (
                          <Checkbox
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                              fireAndForgetInvoker.fireAndForget(async () => {
                                await pushLoginData({
                                  clientType: event.target.checked ? ClientType.TEMPORARY : ClientType.PERMANENT,
                                });
                              });
                            }}
                            checked={loginData.clientType === ClientType.TEMPORARY}
                            data-uie-name="enter-public-computer-sign-in"
                            style={{justifyContent: 'center', marginBottom: '16px'}}
                            aligncenter
                          >
                            <CheckboxLabel htmlFor="enter-public-computer-sign-in">
                              {translate('login.publicComputer')}
                            </CheckboxLabel>
                          </Checkbox>
                        )}
                      </Form>
                    </div>
                    <Link
                      variant={LinkVariant.PRIMARY}
                      style={{textAlign: 'center'}}
                      href={EXTERNAL_ROUTE.WIRE_ACCOUNT_PASSWORD_RESET}
                      target="_blank"
                      data-uie-name="go-forgot-password"
                    >
                      {translate('login.forgotPassword')}
                    </Link>
                    {embedded === true && (isDomainDiscoveryEnabled || isSSOEnabled) && (
                      <Button
                        type="button"
                        variant={ButtonVariant.SECONDARY}
                        onClick={() => {
                          return navigate(withOAuthQuery(`${ROUTE.SSO}/${getPrefixedSSOCode(defaultSSOCode)}`));
                        }}
                        style={{marginTop: '16px'}}
                        data-uie-name="go-sso-login"
                      >
                        {translate(isDomainDiscoveryEnabled ? 'index.enterprise' : 'index.ssoLogin')}
                      </Button>
                    )}
                    {isUndefined(verifiedMeetingLink) && isEnterpriseLoginV2Enabled && accountCreationEnabled && (
                      <>
                        <div css={separator}>
                          <span>{translate('index.or')}</span>
                        </div>

                        <div>
                          <Button
                            css={{width: '100%'}}
                            variant={ButtonVariant.SECONDARY}
                            onClick={async () => {
                              await resetAuthError();
                              navigate(ROUTE.SET_ACCOUNT_TYPE);
                            }}
                            data-uie-name="go-create-account"
                          >
                            {translate('index.createAccount')}
                          </Button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </ContainerXS>
            </Column>
            {embedded !== true && <Column />}
          </Columns>
        </Container>
      )}
      <IsMobile>
        <div style={{minWidth: 48}} />
      </IsMobile>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {
  defaultSSOCode: string | undefined;
  isFetching: boolean;
  conversationError: (Error & {label?: string; code?: number; message?: string}) | null;
  isSendingTwoFactorCode: boolean;
  loginData: LoginDataState;
  authError: Error | null;
  conversationInfo: ConversationJoinData | null;
  conversationHasPassword: boolean;
  conversationInfoFetching: boolean;
  account: RegistrationDataState;
};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    defaultSSOCode: AuthSelector.getDefaultSSOCode(state),
    isFetching: AuthSelector.isFetching(state) || ConversationSelector.isFetching(state),
    conversationError: ConversationSelector.getError(state),
    isSendingTwoFactorCode: AuthSelector.isSendingTwoFactorCode(state),
    loginData: AuthSelector.getLoginData(state),
    authError: AuthSelector.getError(state),
    conversationInfo: ConversationSelector.conversationInfo(state),
    conversationHasPassword: ConversationSelector.hasPassword(state),
    conversationInfoFetching: ConversationSelector.conversationInfoFetching(state),
    account: AuthSelector.getAccount(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  doCheckConversationCode: (key: string, code: string, uri?: string | undefined) => Promise<void>;
  doInit: (options?: {isImmediateLogin: boolean; shouldValidateLocalClient: boolean} | undefined) => Promise<void>;
  doInitializeClient: (
    clientType: ClientType,
    password?: string | undefined,
    verificationCode?: string | undefined,
    entropyData?: Uint8Array<ArrayBufferLike> | undefined,
  ) => Promise<void>;
  doLogin: (loginData: LoginData, getEntropy?: (() => Promise<Uint8Array>) | undefined) => Promise<void>;
  doLoginAndJoin: (
    loginData: LoginData,
    key: string,
    code: string,
    uri?: string | undefined,
    getEntropy?: (() => Promise<Uint8Array>) | undefined,
    password?: string | undefined,
    meetingLink?: MeetingLink,
  ) => Promise<void>;
  doSendTwoFactorCode: (email: string) => Promise<void>;
  doSetLocalStorage: (key: string, value: any) => Promise<void>;
  pushEntropyData: (entropy: Uint8Array<ArrayBufferLike>) => Promise<void>;
  pushLoginData: (loginData: Partial<LoginDataState>) => Promise<void>;
  resetAuthError: () => Promise<void>;
};
const mapDispatchToProps = (dispatch: ThunkDispatch): MapDispatchToPropsResult => {
  return {
    doCheckConversationCode: (...args: Parameters<typeof actionRoot.conversationAction.doCheckConversationCode>) => {
      return dispatch(joinLinkAction.doCheckJoinLink(...args));
    },
    doInit: (...args: Parameters<typeof actionRoot.authAction.doInit>) => {
      return dispatch(actionRoot.authAction.doInit(...args));
    },
    doInitializeClient: (...args: Parameters<typeof actionRoot.clientAction.doInitializeClient>) => {
      return dispatch(actionRoot.clientAction.doInitializeClient(...args));
    },
    doLogin: (...args: Parameters<typeof actionRoot.authAction.doLogin>) => {
      return dispatch(actionRoot.authAction.doLogin(...args));
    },
    doLoginAndJoin: (loginData, key, code, uri, getEntropy, password, meetingLink) => {
      return dispatch(
        actionRoot.authAction.doLoginAndJoin(
          loginData,
          key,
          code,
          uri,
          getEntropy,
          password,
          joinLinkAction,
          meetingLink,
        ),
      );
    },
    doSendTwoFactorCode: (...args: Parameters<typeof actionRoot.authAction.doSendTwoFactorLoginCode>) => {
      return dispatch(actionRoot.authAction.doSendTwoFactorLoginCode(...args));
    },
    doSetLocalStorage: (...args: Parameters<typeof actionRoot.localStorageAction.setLocalStorage>) => {
      return dispatch(actionRoot.localStorageAction.setLocalStorage(...args));
    },
    pushEntropyData: (...args: Parameters<typeof actionRoot.authAction.pushEntropyData>) => {
      return dispatch(actionRoot.authAction.pushEntropyData(...args));
    },
    pushLoginData: (...args: Parameters<typeof actionRoot.authAction.pushLoginData>) => {
      return dispatch(actionRoot.authAction.pushLoginData(...args));
    },
    resetAuthError: (...args: Parameters<typeof actionRoot.authAction.resetAuthError>) => {
      return dispatch(actionRoot.authAction.resetAuthError(...args));
    },
  };
};

const Login = connect(mapStateToProps, mapDispatchToProps)(LoginComponent);

export {Login};
