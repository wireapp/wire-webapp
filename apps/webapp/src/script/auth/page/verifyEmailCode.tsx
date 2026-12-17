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
import {FormattedMessage} from 'react-intl';
import {connect} from 'react-redux';
import {useNavigate} from 'react-router';
import {bindActionCreators, type AnyAction, type Dispatch} from 'redux';

import {Page} from './page';
import {styles} from './verifyEmailCode.styles';

import type {RegisterData} from '../../apiClient/auth/registerData';
import {useApplicationContext} from '../../page/rootProvider';
import {CodeInput} from '../../uiKit/inputs/codeInput/codeInput';
import {FlexBox} from '../../uiKit/layout/flexBox/flexBox';
import {ActionLinkButton} from '../../uiKit/typography/actionLink/actionLink';
import {Text} from '../../uiKit/typography/text/text';
import {getLogger} from '../../util/logger';
import {AccountRegistrationLayout} from '../component/accountRegistrationLayout';
import {BackButton} from '../component/backButton';
import {actionRoot as ROOT_ACTIONS} from '../module/action';
import {RootState, type ThunkAction} from '../module/reducer';
import type {RegistrationDataState} from '../module/reducer/authReducer';
import * as AuthSelector from '../module/selector/authSelector';
import {ROUTE} from '../route';
import {parseError} from '../util/errorUtil';
import {PageView, trackTelemetryPageView} from '../util/trackingUtil';

type Props = React.HTMLProps<HTMLDivElement>;

const VerifyEmailCodeComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  account,
  authError,
  entropyData,
  doRegisterPersonal,
  doSendActivationCode,
}: Props & ConnectedProps & DispatchProps) => {
  const {translate} = useApplicationContext();
  const navigate = useNavigate();

  const logger = getLogger('VerifyEmailCode');
  const createAccount = async (email_code?: string): Promise<void> => {
    try {
      const validAccount: RegisterData = {
        ...account,
        email_code,
      };
      await doRegisterPersonal(validAccount, entropyData);
      navigate(ROUTE.SET_HANDLE, {state: {isNewAccount: true}});
    } catch (error: unknown) {
      trackTelemetryPageView(PageView.ACCOUNT_VERIFICATION_FAILED_SCREEN_2_5);
      logger.error('Failed to create personal account', {error});
    }
  };

  const resendCode = async (event: React.MouseEvent): Promise<void> => {
    event.preventDefault();
    if (!isNonEmptyString(account.email)) {
      return;
    }

    try {
      await doSendActivationCode(account.email);
    } catch (error: unknown) {
      logger.error('Failed to send email code', {error});
    }
  };

  useEffect(() => {
    trackTelemetryPageView(PageView.ACCOUNT_VERIFICATION_SCREEN_2);
  }, []);

  return (
    <Page hasAccountData>
      <AccountRegistrationLayout>
        <FlexBox css={styles.container}>
          <FlexBox css={styles.header}>
            <BackButton />
            <p css={styles.headline}>{translate('verify.headline')}</p>
          </FlexBox>
          <Text block data-uie-name="label-with-email" css={styles.subhead}>
            <FormattedMessage
              id="verify.subhead"
              values={{
                email: account.email,
                newline: <br />,
              }}
            />
          </Text>
          <CodeInput
            style={styles.codeInput}
            onCodeComplete={createAccount}
            data-uie-name="enter-code"
            codeInputLabel={translate('verify.codeLabel')}
            codePlaceholder={translate('verify.codePlaceholder')}
          />
          {parseError(authError)}
          <ActionLinkButton onClick={resendCode} data-uie-name="do-resend-code" css={styles.resendLink}>
            {translate('verify.resendCode')}
          </ActionLinkButton>
        </FlexBox>
      </AccountRegistrationLayout>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {
  account: RegistrationDataState;
  authError: Error | null;
  entropyData: Uint8Array<ArrayBufferLike> | undefined;
};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    account: AuthSelector.getAccount(state),
    authError: AuthSelector.getError(state),
    entropyData: AuthSelector.getEntropy(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {
  doRegisterPersonal: (registration: RegisterData, entropyData?: Uint8Array) => ThunkAction;
  doSendActivationCode: (email: string) => ThunkAction;
};
const mapDispatchToProps = (dispatch: Dispatch<AnyAction>): MapDispatchToPropsResult => {
  return bindActionCreators(
    {
      doRegisterPersonal: ROOT_ACTIONS.authAction.doRegisterPersonal,
      doSendActivationCode: ROOT_ACTIONS.userAction.doSendActivationCode,
    },
    dispatch,
  );
};

const VerifyEmailCode = connect(mapStateToProps, mapDispatchToProps)(VerifyEmailCodeComponent);

export {VerifyEmailCode};
