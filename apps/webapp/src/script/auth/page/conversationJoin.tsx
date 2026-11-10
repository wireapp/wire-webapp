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

import {FormEvent, type FunctionComponent, useEffect, useRef, useState} from 'react';

import {isNan, isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {noop} from 'noop-esm';
import {connect} from 'react-redux';
import {Navigate} from 'react-router';

import {GuestLoginColumn, IsLoggedInColumn, Separator} from './conversationJoinComponents';
import {ConversationJoinFull} from './conversationJoinInvalid';
import {EntropyContainer} from './entropyContainer';
import {Login} from './login/login';
import {Page} from './page';

import type {RegisterData} from '../../apiClient/auth/registerData';
import type {RegisteredClient} from '../../apiClient/client/registeredClient';
import type {ConversationJoinData} from '../../apiClient/conversation/data/conversationJoinData';
import type {ConversationEvent} from '../../apiClient/event/conversationEvent';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {getURLParameter, pathWithParams} from '../../commons/util/urlUtil';
import {Config} from '../../config';
import type {JoinLinkResult} from '../../navigation/meetingJoinDestination';
import {useApplicationContext} from '../../page/rootProvider';
import {Column, Columns} from '../../uiKit/layout/column/column';
import {H1} from '../../uiKit/typography/heading/heading';
import {Muted} from '../../uiKit/typography/text/text';
import {isBackendError} from '../../util/typePredicateUtil';
import {AppAlreadyOpen} from '../component/appAlreadyOpen';
import {JoinGuestLinkPasswordModal} from '../component/joinGuestLinkPasswordModal';
import {WirelessContainer} from '../component/wirelessContainer';
import {EXTERNAL_ROUTE} from '../externalRoute';
import {actionRoot as ROOT_ACTIONS} from '../module/action';
import {joinLinkAction} from '../module/action/joinLinkAction';
import {ValidationError} from '../module/action/validationError';
import {RootState, ThunkDispatch} from '../module/reducer';
import * as AuthSelector from '../module/selector/authSelector';
import * as ClientSelector from '../module/selector/clientSelector';
import * as ConversationSelector from '../module/selector/conversationSelector';
import * as SelfSelector from '../module/selector/selfSelector';
import {QUERY_KEY, ROUTE} from '../route';
import * as AccentColor from '../util/accentColor';
import {clearMeetingJoinParameters, getJoinLink, isJoinLinkPasswordError, JOIN_LINK_KIND} from '../util/joinLink';

type Props = React.HTMLProps<HTMLDivElement>;

const ConversationJoinComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  doCheckConversationCode,
  doJoinConversationByCode,
  doStoreJoinDestination,
  doInit,
  doRegisterWireless,
  setLastEventDate,
  doLogout,
  selfName,
  isAuthenticatedTemporaryGuest,
  conversationError,
  hasLoadedClients,
  isFetchingAuth,
  isFetchingConversation,
  conversationInfo,
  conversationHasPassword,
  conversationInfoFetching,
  generalError,
  doGetAllClients,
}: Props & ConnectedProps & DispatchProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const nameInput = useRef<HTMLInputElement>(null);
  const registeredGuestName = useRef<string | undefined>(undefined);

  const [accentColor] = useState(AccentColor.STRONG_BLUE);
  const [isJoinGuestLinkPasswordModalOpen, setIsJoinGuestLinkPasswordModalOpen] = useState<boolean>(false);
  const [conversationCode, setConversationCode] = useState<string>();
  const [conversationKey, setConversationKey] = useState<string>();
  const [enteredName, setEnteredName] = useState<string>('');
  const [error, setError] = useState<any>();
  const [expiresIn, setExpiresIn] = useState<number>();
  const [isValidLink, setIsValidLink] = useState(true);
  const [isValidName, setIsValidName] = useState(true);
  const [isSubmitingName, setIsSubmitingName] = useState(false);
  const [showCookiePolicyBanner, setShowCookiePolicyBanner] = useState(true);
  const [showEntropyForm, setShowEntropyForm] = useState(false);
  const [isTemporaryGuest, setIsTemporaryGuest] = useState<boolean>(false);
  const isEntropyRequired = Config.getConfig().FEATURE.ENABLE_EXTRA_CLIENT_ENTROPY;
  const isFetching = isFetchingAuth || isFetchingConversation || conversationInfoFetching;

  const isWirePublicInstance = Config.getConfig().BRAND_NAME === 'Wire';
  const joinLink = getJoinLink();

  useEffect(() => {
    const localConversationCode = joinLink.code;
    const localConversationKey = joinLink.key;
    const parsedExpiresIn = parseInt(getURLParameter(QUERY_KEY.JOIN_EXPIRES), 10);
    const localExpiresIn = parsedExpiresIn !== 0 && !isNan(parsedExpiresIn) ? parsedExpiresIn : undefined;

    setConversationCode(localConversationCode);
    setConversationKey(localConversationKey);
    setExpiresIn(localExpiresIn);
    setIsValidLink(true);
    const guestLinkInitialization = doInit({isImmediateLogin: false, shouldValidateLocalClient: true})
      .catch(noop)
      .then(async () => {
        if (isNonEmptyString(localConversationCode) && isNonEmptyString(localConversationKey)) {
          await doCheckConversationCode(localConversationKey, localConversationCode);
        }
        await doGetAllClients();
      })
      .catch((error: unknown) => {
        if (isBackendError(error) && error.label === BackendErrorLabel.INVALID_CREDENTIALS) {
          return;
        }
        setIsValidLink(false);
      });
    fireAndForgetInvoker.fireAndForget(async () => {
      await guestLinkInitialization;
    });
  }, [doCheckConversationCode, doGetAllClients, doInit, fireAndForgetInvoker, joinLink.code, joinLink.key]);

  const routeToApp = (conversation: string = '', domain: string = ''): void => {
    const conversationPath = isNonEmptyString(conversation)
      ? `#/conversation/${conversation}${isNonEmptyString(domain) ? `/${domain}` : ''}`
      : '';
    const redirectLocation = `${pathWithParams(EXTERNAL_ROUTE.WEBAPP)}${conversationPath}`;
    window.location.replace(redirectLocation);
  };

  const getConversationInfoAndJoin = async (password?: string): Promise<void> => {
    if (!isJoinGuestLinkPasswordModalOpen && conversationHasPassword) {
      setIsJoinGuestLinkPasswordModalOpen(true);
      return;
    }
    try {
      if (!isNonEmptyString(conversationCode) || !isNonEmptyString(conversationKey)) {
        throw Error('Conversation code or key missing');
      }
      const joinedLink = await doJoinConversationByCode(conversationKey, conversationCode, undefined, password);
      if (isNullOrUndefined(joinedLink)) {
        routeToApp();
        return;
      }
      /* When we join a conversation, we create the join event before loading the webapp.
       * That means that when the webapp loads and tries to fetch the notificationStream is will get the join event once again and will try to handle it
       * Here we set the core's lastEventDate so that it knows that this duplicated event should be skipped
       */
      if (isNullOrUndefined(joinedLink.meetingPrep)) {
        await setLastEventDate(isNonEmptyString(joinedLink.eventTime) ? new Date(joinedLink.eventTime) : new Date());
        routeToApp(joinedLink.conversation.id, joinedLink.conversation.domain);
        return;
      }
      await doStoreJoinDestination(joinedLink);
      clearMeetingJoinParameters();
      routeToApp();
    } catch (error: unknown) {
      setIsSubmitingName(false);
      if (isBackendError(error) && isJoinLinkPasswordError(error)) {
        setIsJoinGuestLinkPasswordModalOpen(true);
        return;
      }
      console.warn('Unable to join conversation', error);
      setShowEntropyForm(false);
    }
  };

  const handleSubmit = async (entropyData?: Uint8Array, password?: string): Promise<void> => {
    if (!isJoinGuestLinkPasswordModalOpen && conversationHasPassword) {
      setIsJoinGuestLinkPasswordModalOpen(true);
      return;
    }
    setIsSubmitingName(true);
    try {
      if (!isNonEmptyString(conversationCode) || !isNonEmptyString(conversationKey)) {
        throw Error('Conversation code or key missing');
      }
      const name = enteredName.trim();
      if (registeredGuestName.current !== name || !isAuthenticatedTemporaryGuest) {
        const registrationData = {
          accent_id: accentColor.id,
          expires_in: expiresIn,
          name,
        };
        await doRegisterWireless(
          registrationData as RegisterData,
          {
            shouldInitializeClient: true,
          },
          entropyData,
        );
        registeredGuestName.current = name;
      }
      await getConversationInfoAndJoin(password);
    } catch (error: unknown) {
      setIsSubmitingName(false);
      if (isBackendError(error)) {
        switch (error.label) {
          default: {
            const isValidationError = Object.values(ValidationError.ERROR).some(errorType => {
              return error.label.endsWith(errorType);
            });
            if (!isValidationError) {
              fireAndForgetInvoker.fireAndForget(async () => {
                await doLogout();
              });
              console.warn('Unable to create wireless account', error);
              setShowEntropyForm(false);
            }
          }
        }
      } else {
        await doLogout();
        console.warn('Unable to create wireless account', error);
        setShowEntropyForm(false);
      }
    }
    if (nameInput.current !== null) {
      nameInput.current.focus();
    }
  };

  const checkNameValidity = async (event: FormEvent): Promise<void> => {
    setIsTemporaryGuest(true);
    event.preventDefault();
    if (nameInput.current === null) {
      return;
    }
    nameInput.current.value = nameInput.current.value.trim();
    if (!nameInput.current.checkValidity()) {
      setError(ValidationError.handleValidationState('name', nameInput.current.validity));
      setIsValidName(false);
    } else if (isEntropyRequired) {
      setShowEntropyForm(true);
    } else {
      await handleSubmit();
    }
  };

  const resetErrors = (): void => {
    setError(null);
    setIsValidName(true);
  };

  const onNameChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    resetErrors();
    setEnteredName(event.target.value);
  };

  if (!isValidLink) {
    return (
      <Navigate
        to={joinLink.kind === JOIN_LINK_KIND.MEETING ? ROUTE.MEETING_JOIN_INVALID : ROUTE.CONVERSATION_JOIN_INVALID}
        replace
      />
    );
  }

  const isFullConversation =
    !isNullOrUndefined(conversationError) && conversationError.label === BackendErrorLabel.TOO_MANY_MEMBERS;

  const submitJoinCodeWithPassword = async (password: string): Promise<void> => {
    await handleSubmit(undefined, password);
  };

  if (isFullConversation) {
    return <ConversationJoinFull />;
  }

  return (
    <>
      {isJoinGuestLinkPasswordModalOpen && (
        <JoinGuestLinkPasswordModal
          onClose={() => {
            setIsJoinGuestLinkPasswordModalOpen(false);
            setIsTemporaryGuest(false);
          }}
          error={!isNullOrUndefined(conversationError) ? conversationError : generalError}
          isLoading={isFetching}
          conversationName={conversationInfo?.name}
          onSubmitPassword={!isTemporaryGuest ? getConversationInfoAndJoin : submitJoinCodeWithPassword}
        />
      )}
      <WirelessContainer
        showCookiePolicyBanner={showCookiePolicyBanner}
        onCookiePolicyBannerClose={() => {
          return setShowCookiePolicyBanner(false);
        }}
      >
        <AppAlreadyOpen />
        <div style={{display: 'flex', alignItems: 'center', flexDirection: 'column', marginBottom: '2rem'}}>
          <H1 style={{fontWeight: 500, marginTop: '0', marginBottom: '1rem'}} data-uie-name="status-join-headline">
            {translate(
              joinLink.kind === JOIN_LINK_KIND.MEETING ? 'meetingJoin.joinHeadline' : 'conversationJoin.mainHeadline',
            )}
          </H1>
          {!isWirePublicInstance && joinLink.kind !== JOIN_LINK_KIND.MEETING && (
            <Muted data-uie-name="status-join-subhead">
              {translate('conversationJoin.headline', {domain: window.location.hostname})}
            </Muted>
          )}
        </div>
        <Columns style={{display: 'flex', gap: '2rem', alignSelf: 'center', maxWidth: '100%'}}>
          <Column>
            {isNonEmptyString(selfName) && hasLoadedClients ? (
              <IsLoggedInColumn selfName={selfName} handleLogout={doLogout} handleSubmit={getConversationInfoAndJoin} />
            ) : (
              <Login embedded />
            )}
          </Column>
          <Separator />
          <Column>
            <Page>
              {isEntropyRequired && showEntropyForm ? (
                <EntropyContainer onSetEntropy={handleSubmit} />
              ) : (
                <GuestLoginColumn
                  enteredName={enteredName}
                  nameInput={nameInput}
                  onNameChange={onNameChange}
                  checkNameValidity={checkNameValidity}
                  isSubmitingName={isSubmitingName}
                  isValidName={isValidName}
                  conversationError={conversationError}
                  error={error}
                />
              )}
            </Page>
          </Column>
        </Columns>
      </WirelessContainer>
    </>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {
  isFetchingAuth: boolean;
  hasLoadedClients: boolean;
  isFetchingConversation: boolean;
  isTemporaryGuest: boolean;
  isAuthenticatedTemporaryGuest: boolean;
  selfName: string | false | undefined;
  conversationError: (Error & {label?: string; code?: number; message?: string}) | null;
  conversationInfo: ConversationJoinData | null;
  conversationHasPassword: boolean;
  conversationInfoFetching: boolean;
  generalError: Error | null;
};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    isFetchingAuth: AuthSelector.isFetching(state),
    hasLoadedClients: ClientSelector.hasLoadedClients(state),
    isFetchingConversation: ConversationSelector.isFetching(state),
    isTemporaryGuest: SelfSelector.isTemporaryGuest(state),
    isAuthenticatedTemporaryGuest: AuthSelector.isAuthenticated(state) && SelfSelector.isTemporaryGuest(state),
    selfName: !SelfSelector.isTemporaryGuest(state) && SelfSelector.getSelfName(state),
    conversationError: ConversationSelector.getError(state),
    conversationInfo: ConversationSelector.conversationInfo(state),
    conversationHasPassword: ConversationSelector.hasPassword(state),
    conversationInfoFetching: ConversationSelector.conversationInfoFetching(state),
    generalError: AuthSelector.getError(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  doStoreJoinDestination: (result: JoinLinkResult) => Promise<void>;
  doGetAllClients: () => Promise<RegisteredClient[]>;
  doCheckConversationCode: (key: string, code: string, uri?: string | undefined) => Promise<void>;
  doInit: (options?: {isImmediateLogin: boolean; shouldValidateLocalClient: boolean} | undefined) => Promise<void>;
  doJoinConversationByCode: (
    key: string,
    code: string,
    uri?: string | undefined,
    password?: string | undefined,
  ) => Promise<JoinLinkResult | undefined>;
  doLogout: () => Promise<void>;
  doRegisterWireless: (
    registrationData: RegisterData,
    options?: {shouldInitializeClient: boolean} | undefined,
    entropyData?: Uint8Array<ArrayBufferLike> | undefined,
  ) => Promise<void>;
  setLastEventDate: (lastEventDate: Date) => Promise<void>;
};
const mapDispatchToProps = (dispatch: ThunkDispatch): MapDispatchToPropsResult => {
  return {
    doStoreJoinDestination: result => {
      return dispatch(joinLinkAction.doStoreJoinDestination(result));
    },
    doGetAllClients: (...args: Parameters<typeof ROOT_ACTIONS.clientAction.doGetAllClients>) => {
      return dispatch(ROOT_ACTIONS.clientAction.doGetAllClients(...args));
    },
    doCheckConversationCode: (...args: Parameters<typeof ROOT_ACTIONS.conversationAction.doCheckConversationCode>) => {
      return dispatch(joinLinkAction.doCheckJoinLink(...args));
    },
    doInit: (...args: Parameters<typeof ROOT_ACTIONS.authAction.doInit>) => {
      return dispatch(ROOT_ACTIONS.authAction.doInit(...args));
    },
    doJoinConversationByCode: (
      ...args: Parameters<typeof ROOT_ACTIONS.conversationAction.doJoinConversationByCode>
    ) => {
      return dispatch(joinLinkAction.doJoinByLink(...args));
    },
    doLogout: (...args: Parameters<typeof ROOT_ACTIONS.authAction.doLogout>) => {
      return dispatch(ROOT_ACTIONS.authAction.doLogout(...args));
    },
    doRegisterWireless: (...args: Parameters<typeof ROOT_ACTIONS.authAction.doRegisterWireless>) => {
      return dispatch(ROOT_ACTIONS.authAction.doRegisterWireless(...args));
    },
    setLastEventDate: (...args: Parameters<typeof ROOT_ACTIONS.notificationAction.setLastEventDate>) => {
      return dispatch(ROOT_ACTIONS.notificationAction.setLastEventDate(...args));
    },
  };
};

const ConversationJoin = connect(mapStateToProps, mapDispatchToProps)(ConversationJoinComponent);

export {ConversationJoin};
