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

import React, {useEffect, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {connect} from 'react-redux';

import {Page} from './page';

import type {RegisteredClient} from '../../apiClient/client/registeredClient';
import {Runtime} from '../../commons/util/runtime';
import {capitalize} from '../../commons/util/stringUtil';
import {hasURLParameter} from '../../commons/util/urlUtil';
import {Config} from '../../config';
import {useApplicationContext} from '../../page/rootProvider';
import {Button, ButtonVariant} from '../../uiKit/inputs/button/button';
import {ContainerXS} from '../../uiKit/layout/container/container';
import {useMatchMedia} from '../../uiKit/layout/matchMedia/matchMedia';
import {Muted, Text} from '../../uiKit/typography/text/text';
import {QUERY} from '../../uiKit/utils/mediaQueries';
import {useTimeout} from '../../uiKit/utils/useTimeout';
import {ClientList} from '../component/clientList';
import {actionRoot as ROOT_ACTIONS} from '../module/action/';
import type {RootState, ThunkDispatch} from '../module/reducer';
import {QUERY_KEY} from '../route';
import {getEnterpriseLoginV2FF} from '../util/helpers';
import {getOAuthQueryString} from '../util/oauthUtil';

type Props = React.HTMLProps<HTMLDivElement>;

const ClientManagerComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  doGetAllClients,
  doLogout,
}: Props & ConnectedProps & DispatchProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const SFAcode = localStorage.getItem(QUERY_KEY.CONVERSATION_CODE);
  const isOauth = hasURLParameter(QUERY_KEY.SCOPE, getOAuthQueryString(window.location));
  const isMobile = useMatchMedia(QUERY.mobile);
  const isEnterpriseLoginV2Enabled = getEnterpriseLoginV2FF();

  const device = capitalize(Runtime.getBrowserName());

  const timeRemaining = JSON.parse(localStorage.getItem(QUERY_KEY.JOIN_EXPIRES) ?? '{}')?.data ?? Date.now();

  // Automatically log the user out if ten minutes passes and they are a 2fa user.
  const {startTimeout} = useTimeout(
    () => {
      localStorage.removeItem(QUERY_KEY.CONVERSATION_CODE);
      localStorage.removeItem(QUERY_KEY.JOIN_EXPIRES);
      fireAndForgetInvoker.fireAndForget(async () => {
        await logout();
      });
    },
    timeRemaining - Date.now() > 0 ? timeRemaining - Date.now() : 0,
  );

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(doGetAllClients);
    if (isNonEmptyString(SFAcode)) {
      startTimeout();
    }
  }, [SFAcode, doGetAllClients, fireAndForgetInvoker, startTimeout]);

  const logout = async (): Promise<void> => {
    try {
      await doLogout();
    } catch {
      // ignore errors on logout
    }
  };

  return (
    <Page withSideBar={isEnterpriseLoginV2Enabled}>
      <ContainerXS
        centerText
        verticalCenter
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-around',
          minHeight: 428,
          marginInline: isMobile ? '20px' : 'auto',
        }}
      >
        <Text center block style={{marginTop: '1rem', fontSize: '1.5rem', fontWeight: '500'}}>
          {translate('clientManager.headline')}
        </Text>
        <Muted
          center
          style={{
            marginBottom: '42px',
          }}
          data-uie-name="status-device-limit-info"
        >
          {isOauth
            ? translate('clientManager.oauth', {device})
            : translate('clientManager.subhead', {brandName: Config.getConfig().BRAND_NAME})}
        </Muted>
        <ClientList />
        <Button
          variant={ButtonVariant.SECONDARY}
          onClick={logout}
          style={{alignSelf: 'center', margin: '48px 0 1rem 0'}}
          data-uie-name="go-sign-out"
        >
          {translate('clientManager.logout')}
        </Button>
      </ContainerXS>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
const mapStateToProps = (): RootState extends never ? never : {} => {
  return {};
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  readonly doGetAllClients: () => Promise<RegisteredClient[]>;
  readonly doLogout: () => Promise<void>;
};
function mapDispatchToProps(dispatch: ThunkDispatch): MapDispatchToPropsResult {
  return {
    doGetAllClients(): Promise<RegisteredClient[]> {
      return dispatch(ROOT_ACTIONS.clientAction.doGetAllClients());
    },
    doLogout(): Promise<void> {
      return dispatch(ROOT_ACTIONS.authAction.doLogout());
    },
  };
}

const ClientManager = connect(mapStateToProps, mapDispatchToProps)(ClientManagerComponent);

export {ClientManager};
