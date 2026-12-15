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

import React, {useEffect, useState, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {connect} from 'react-redux';
import {useLocation} from 'react-router';

import {Page} from './page';

import {BackendErrorLabel, SyntheticErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {ConsentType} from '../../apiClient/self/consentType';
import {Runtime} from '../../commons/util/runtime';
import {useApplicationContext} from '../../page/rootProvider';
import {StorageKey} from '../../repositories/storage/storageKey';
import {navigate} from '../../router/router';
import {Button} from '../../uiKit/inputs/button/button';
import {Form} from '../../uiKit/inputs/form/form';
import {Input} from '../../uiKit/inputs/input/input';
import {InputBlock} from '../../uiKit/inputs/inputBlock/inputBlock';
import {InputSubmitCombo} from '../../uiKit/inputs/inputSubmitCombo/inputSubmitCombo';
import {ContainerXS} from '../../uiKit/layout/container/container';
import {Text} from '../../uiKit/typography/text/text';
import {storeValue} from '../../util/storageUtil';
import {isBackendError} from '../../util/typePredicateUtil';
import {AcceptNewsModal} from '../component/acceptNewsModal';
import {AccountRegistrationLayout} from '../component/accountRegistrationLayout';
import {EXTERNAL_ROUTE} from '../externalRoute';
import {actionRoot as ROOT_ACTIONS} from '../module/action';
import {RootState, ThunkDispatch} from '../module/reducer';
import * as SelfSelector from '../module/selector/selfSelector';
import {QUERY_KEY, ROUTE} from '../route';
import {parseError} from '../util/errorUtil';
import {createSuggestions} from '../util/handleUtil';
import {PageView, resetTelemetrySession, trackTelemetryPageView} from '../util/trackingUtil';
import {pathWithParams} from '../util/urlUtil';

const minimumHandleLength = 2;

type Props = React.HTMLProps<HTMLDivElement>;

const SetHandleComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  doGetConsents,
  doSetConsent,
  doSetHandle,
  hasSelfHandle,
  hasUnsetMarketingConsent,
  checkHandles,
  isFetching,
  name,
  removeLocalStorage,
}: Props & ConnectedProps & DispatchProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [error, setError] = useState<unknown>(null);
  const [handle, setHandle] = useState('');
  const {state} = useLocation();
  const isNewAccount = state?.isNewAccount ?? false;

  useEffect(() => {
    if (hasSelfHandle) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await removeLocalStorage(QUERY_KEY.JOIN_EXPIRES);
      });
      if (isNewAccount !== true) {
        window.location.replace(pathWithParams(EXTERNAL_ROUTE.WEBAPP));
      }
    }
  }, [hasSelfHandle, fireAndForgetInvoker]);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await doGetConsents();
    });
    fireAndForgetInvoker.fireAndForget(async () => {
      try {
        const suggestions = createSuggestions(name ?? '');
        const handle = await checkHandles(suggestions);
        setHandle(handle);
      } catch (error: unknown) {
        setError(error);
      }
    });

    trackTelemetryPageView(PageView.ACCOUNT_USERNAME_SCREEN_3);
  }, [fireAndForgetInvoker]);

  const updateConsent = (consentType: ConsentType, value: number): Promise<void> => {
    return doSetConsent(consentType, value);
  };

  const onSetHandle = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      await doSetHandle(handle.trim());
      if (Runtime.isDesktopApp() || isNewAccount !== true) {
        resetTelemetrySession();
        window.location.replace(pathWithParams(EXTERNAL_ROUTE.WEBAPP));
      } else {
        navigate(ROUTE.SUCCESS);
      }
    } catch (error: unknown) {
      if (
        isBackendError(error) &&
        error.label === BackendErrorLabel.INVALID_HANDLE &&
        handle.trim().length < minimumHandleLength
      ) {
        error.label = SyntheticErrorLabel.HANDLE_TOO_SHORT;
      }
      setError(error);
    }
  };

  const onHandleChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setError(null);
    setHandle(event.target.value);
  };

  const handleAcceptNewletterConsent = (): void => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await updateConsent(ConsentType.MARKETING, 1);
    });
    storeValue(StorageKey.INITIAL_MAKRETING_CONSENT_ACCEPTED, true);
  };

  const handleDeclineNewletterConsent = (): void => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await updateConsent(ConsentType.MARKETING, 0);
    });
    storeValue(StorageKey.INITIAL_MAKRETING_CONSENT_ACCEPTED, false);
  };

  if (hasSelfHandle) {
    return null;
  }

  return (
    <Page>
      <AccountRegistrationLayout>
        <ContainerXS centerText verticalCenter style={{display: 'flex', flexDirection: 'column', padding: '16px'}}>
          <Text fontSize="24px" css={{fontWeight: '500', marginBottom: '8px'}} center>
            {translate('chooseHandle.headline')}
          </Text>
          <Text block center>
            {translate('chooseHandle.subhead')}
          </Text>
          <Form style={{marginTop: 24}} onSubmit={onSetHandle}>
            <InputBlock>
              <InputSubmitCombo style={{paddingLeft: 0}}>
                <Text center style={{minWidth: 38}} bold>
                  {'@'}
                </Text>
                <Input
                  id="handle"
                  name="handle"
                  placeholder={translate('chooseHandle.handlePlaceholder')}
                  type="text"
                  onChange={onHandleChange}
                  value={handle}
                  data-uie-name="enter-handle"
                />
              </InputSubmitCombo>
            </InputBlock>
            <Button
              disabled={!isNonEmptyString(handle) || isFetching}
              type="submit"
              data-uie-name="do-send-handle"
              block
            >
              {translate('chooseHandle.submitButton')}
            </Button>
          </Form>
          {error !== null ? parseError(error) : null}
        </ContainerXS>
        {!isFetching && hasUnsetMarketingConsent && (
          <AcceptNewsModal onConfirm={handleAcceptNewletterConsent} onDecline={handleDeclineNewletterConsent} />
        )}
      </AccountRegistrationLayout>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {
  hasSelfHandle: boolean;
  hasUnsetMarketingConsent: boolean;
  isFetching: boolean;
  name: string | undefined;
};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    hasSelfHandle: SelfSelector.hasSelfHandle(state),
    hasUnsetMarketingConsent: SelfSelector.hasUnsetConsent(state, ConsentType.MARKETING) ?? false,
    isFetching: SelfSelector.isFetching(state),
    name: SelfSelector.getSelfName(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  checkHandles: (handles: string[]) => Promise<string>;
  doGetConsents: () => Promise<void>;
  doSetConsent: (consentType: ConsentType, value: number) => Promise<void>;
  doSetHandle: (handle: string) => Promise<void>;
  removeLocalStorage: (key: string) => Promise<void>;
};
const mapDispatchToProps = (dispatch: ThunkDispatch): MapDispatchToPropsResult => {
  return {
    checkHandles: (...args: Parameters<typeof ROOT_ACTIONS.userAction.checkHandles>) => {
      return dispatch(ROOT_ACTIONS.userAction.checkHandles(...args));
    },
    doGetConsents: (...args: Parameters<typeof ROOT_ACTIONS.selfAction.doGetConsents>) => {
      return dispatch(ROOT_ACTIONS.selfAction.doGetConsents(...args));
    },
    doSetConsent: (...args: Parameters<typeof ROOT_ACTIONS.selfAction.doSetConsent>) => {
      return dispatch(ROOT_ACTIONS.selfAction.doSetConsent(...args));
    },
    doSetHandle: (...args: Parameters<typeof ROOT_ACTIONS.selfAction.setHandle>) => {
      return dispatch(ROOT_ACTIONS.selfAction.setHandle(...args));
    },
    removeLocalStorage: (...args: Parameters<typeof ROOT_ACTIONS.localStorageAction.deleteLocalStorage>) => {
      return dispatch(ROOT_ACTIONS.localStorageAction.deleteLocalStorage(...args));
    },
  };
};

const SetHandle = connect(mapStateToProps, mapDispatchToProps)(SetHandleComponent);

export {SetHandle};
