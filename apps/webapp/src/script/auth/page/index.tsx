/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import React, {useCallback, useEffect, useState, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {FormattedMessage} from 'react-intl';
import {connect} from 'react-redux';
import {Navigate, useNavigate} from 'react-router';
import {bindActionCreators, type AnyAction, type Dispatch} from 'redux';
import {Maybe, result} from 'true-myth';
import {container} from 'tsyringe';

import {Page} from './page';

import {getURLParameter} from '../../commons/util/urlUtil';
import {LogoFullIcon} from '../../components/icon';
import {Config} from '../../config';
import {ClientRemovedError} from '../../core/client/clientRemovedError';
import {useSingleInstance} from '../../hooks/useSingleInstance';
import '../../localization/localizer';
import {useApplicationContext} from '../../page/rootProvider';
import {Core} from '../../service/coreSingleton';
import {Button, ButtonVariant} from '../../uiKit/inputs/button/button';
import {ErrorMessage} from '../../uiKit/inputs/errorMessage/errorMessage';
import {ContainerXS} from '../../uiKit/layout/container/container';
import {Text} from '../../uiKit/typography/text/text';
import {isDataDogEnabled} from '../../util/dataDog';
import {getWebEnvironment} from '../../util/environment';
import {actionRoot} from '../module/action';
import {RootState, type ThunkAction} from '../module/reducer';
import * as AuthSelector from '../module/selector/authSelector';
import {QUERY_KEY, ROUTE} from '../route';
import {getEnterpriseLoginV2FF} from '../util/helpers';
import {logoutReasonStrings} from '../util/logoutUtil';
import {getPrefixedSSOCode} from '../util/urlUtil';

type Props = React.HTMLProps<HTMLDivElement>;

const IndexComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  defaultSSOCode,
  doInit,
}: Props & ConnectedProps & DispatchProps) => {
  const {clock, fireAndForgetInvoker, translate} = useApplicationContext();
  const navigate = useNavigate();
  const {hasOtherInstance} = useSingleInstance(clock);
  const core = container.resolve(Core);
  const [logoutReason, setLogoutReason] = useState<string>();

  const isEnterpriseLoginV2Enabled = getEnterpriseLoginV2FF();

  useEffect(() => {
    const queryLogoutReason = getURLParameter(QUERY_KEY.LOGOUT_REASON);
    if (isNonEmptyString(queryLogoutReason)) {
      setLogoutReason(queryLogoutReason);
    }
  }, []);

  const immediateLogin = useCallback(async () => {
    await doInit({isImmediateLogin: true, shouldValidateLocalClient: true});
    // Check if the user is already logged in
    if (!hasOtherInstance) {
      const localClientResult = await core.getLocalClient().orElse(error => {
        if (error instanceof ClientRemovedError) {
          return result.ok(Maybe.nothing());
        }

        return result.err(error);
      });
      if (localClientResult.isErr) {
        throw localClientResult.error;
      }
      if (localClientResult.value.isJust) {
        navigate(ROUTE.HISTORY_INFO);
      }
    }
  }, [core, doInit, navigate, hasOtherInstance]);

  useEffect(() => {
    if (Config.getConfig().FEATURE.ENABLE_AUTO_LOGIN) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await immediateLogin();
      });
    }
  }, [immediateLogin, fireAndForgetInvoker]);

  if (isNonEmptyString(defaultSSOCode) || isEnterpriseLoginV2Enabled) {
    // Redirect to prefilled SSO login if default SSO code is set on backend
    // or if enterprise login v2 is enabled
    return <Navigate to={`${ROUTE.SSO}/${getPrefixedSSOCode(defaultSSOCode)}`} />;
  }

  const features = Config.getConfig().FEATURE;
  if (!features.ENABLE_DOMAIN_DISCOVERY && !features.ENABLE_SSO && !features.ENABLE_ACCOUNT_REGISTRATION) {
    // Navigate directly to email login because it's the only available option on the index page
    return <Navigate to={ROUTE.LOGIN} />;
  }

  return (
    <Page>
      <ContainerXS centerText verticalCenter style={{width: '380px'}}>
        <LogoFullIcon
          aria-hidden="true"
          width={102}
          height={33}
          style={{marginBottom: '80px'}}
          data-uie-name="ui-wire-logo"
        />
        <Text
          block
          center
          style={{fontSize: '2rem', fontWeight: 300, marginBottom: '48px'}}
          data-uie-name="welcome-text"
        >
          {translate('index.welcome', {brandName: Config.getConfig().BACKEND_NAME})}
        </Text>

        {!getWebEnvironment().isProduction && isDataDogEnabled() && (
          <Text
            block
            center
            style={{fontSize: '0.75rem', fontWeight: 300, marginBottom: '48px'}}
            data-uie-name="disclaimer"
          >
            <FormattedMessage
              id="index.disclaimer"
              values={{
                link: (
                  <a href="https://app.wire.com" rel="noopener noreferrer">
                    wire.com
                  </a>
                ),
              }}
            />
          </Text>
        )}

        {features.ENABLE_ACCOUNT_REGISTRATION && (
          <Button
            type="button"
            onClick={() => {
              return navigate(ROUTE.SET_ACCOUNT_TYPE);
            }}
            block
            data-uie-name="go-set-account-type"
          >
            {translate('index.createAccount')}
          </Button>
        )}
        <Button
          type="button"
          onClick={() => {
            return navigate(ROUTE.LOGIN);
          }}
          block
          data-uie-name="go-login"
        >
          {translate('index.login')}
        </Button>
        {isNonEmptyString(logoutReason) && (
          <ErrorMessage data-uie-name="status-logout-reason">
            <FormattedMessage
              id={logoutReasonStrings[logoutReason]}
              values={{
                newline: <br />,
              }}
            />
          </ErrorMessage>
        )}
        {(features.ENABLE_SSO || features.ENABLE_DOMAIN_DISCOVERY) && (
          <Button
            type="button"
            variant={ButtonVariant.SECONDARY}
            onClick={() => {
              return navigate(ROUTE.SSO);
            }}
            block
            style={{marginTop: '120px'}}
            data-uie-name="go-sso-login"
          >
            {translate(features.ENABLE_DOMAIN_DISCOVERY ? 'index.enterprise' : 'index.ssoLogin')}
          </Button>
        )}
      </ContainerXS>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {defaultSSOCode: string | undefined};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    defaultSSOCode: AuthSelector.getDefaultSSOCode(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  doInit: (options?: {isImmediateLogin: boolean; shouldValidateLocalClient: boolean}) => ThunkAction;
};
const mapDispatchToProps = (dispatch: Dispatch<AnyAction>): MapDispatchToPropsResult => {
  return bindActionCreators(
    {
      doInit: actionRoot.authAction.doInit,
    },
    dispatch,
  );
};

const Index = connect(mapStateToProps, mapDispatchToProps)(IndexComponent);

export {Index};
