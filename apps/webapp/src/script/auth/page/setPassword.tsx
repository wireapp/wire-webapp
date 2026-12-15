/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import React, {useRef, useState, type FunctionComponent} from 'react';

import {isEmptyString, isNull} from '@sindresorhus/is';
import {connect} from 'react-redux';
import {Navigate, useNavigate} from 'react-router';
import {bindActionCreators, type AnyAction, type Dispatch} from 'redux';

import {Page} from './page';

import type {ChangePassword} from '../../apiClient/self/changePassword';
import {getNewPasswordPattern} from '../../commons/util/validationUtil';
import {Config} from '../../config';
import {useApplicationContext} from '../../page/rootProvider';
import {Button} from '../../uiKit/inputs/button/button';
import {Form} from '../../uiKit/inputs/form/form';
import {Input} from '../../uiKit/inputs/input/input';
import {ContainerXS} from '../../uiKit/layout/container/container';
import {H1} from '../../uiKit/typography/heading/heading';
import {Small} from '../../uiKit/typography/text/text';
import {toError} from '../../util/toError';
import {Exception} from '../component/exception';
import {actionRoot} from '../module/action';
import {ValidationError} from '../module/action/validationError';
import {RootState, type ThunkAction} from '../module/reducer';
import * as SelfSelector from '../module/selector/selfSelector';
import {ROUTE} from '../route';

type Props = React.HTMLProps<HTMLDivElement>;

const SetPasswordComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  isSelfSSOUser,
  hasSelfPassword,
  doSetPassword,
  isFetching,
}: Props & ConnectedProps & DispatchProps) => {
  const {translate} = useApplicationContext();
  const passwordInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<Error | null>(null);
  const [isValidPassword, setIsValidPassword] = useState(true);
  const [password, setPassword] = useState('');
  const navigate = useNavigate();

  const onSetPassword = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    let validationError: ValidationError | null = null;

    const currentInputNode = passwordInput.current;
    if (isNull(currentInputNode)) {
      return;
    }

    currentInputNode.focus();
    if (!currentInputNode.checkValidity()) {
      validationError = ValidationError.handleValidationState(currentInputNode.name, currentInputNode.validity);
    }
    setIsValidPassword(currentInputNode.validity.valid);
    try {
      if (!isNull(validationError)) {
        throw validationError;
      }
      await doSetPassword({new_password: password});
      navigate(ROUTE.SET_HANDLE);
    } catch (error: unknown) {
      setError(toError(error));
    }
  };

  if (hasSelfPassword || isSelfSSOUser) {
    return <Navigate to={ROUTE.SET_HANDLE} />;
  }

  return (
    <Page>
      <ContainerXS
        centerText
        verticalCenter
        style={{display: 'flex', flexDirection: 'column', height: 428, justifyContent: 'space-between'}}
      >
        <Form onSubmit={onSetPassword}>
          <H1 center>{translate('setPassword.headline')}</H1>
          <Input
            autoComplete="new-password"
            name="password"
            placeholder={translate('setPassword.passwordPlaceholder')}
            type="password"
            showTogglePasswordLabel={translate('showTogglePasswordLabel')}
            hideTogglePasswordLabel={translate('hideTogglePasswordLabel')}
            markInvalid={!isValidPassword}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              if (!isNull(passwordInput.current)) {
                passwordInput.current.setCustomValidity('');
              }

              setError(null);
              setPassword(event.target.value);
              setIsValidPassword(true);
            }}
            ref={passwordInput}
            value={password}
            required
            pattern={getNewPasswordPattern(Config.getConfig().NEW_PASSWORD_MINIMUM_LENGTH)}
            data-uie-name="enter-password"
          />
          <Small
            style={{
              display: !isNull(error) ? 'none' : 'block',
              padding: '0 16px',
            }}
            data-uie-name="element-password-help"
          >
            {translate('accountForm.passwordHelp', {
              minPasswordLength: String(Config.getConfig().NEW_PASSWORD_MINIMUM_LENGTH),
            })}
          </Small>
          {isNull(error) ? <>&nbsp;</> : <Exception errors={[error]} />}
          <Button
            block
            showLoading={isFetching}
            disabled={isFetching || isEmptyString(password)}
            formNoValidate
            type="submit"
            data-uie-name="do-set-password"
          >
            {translate('setPassword.button')}
          </Button>
        </Form>
      </ContainerXS>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {hasSelfPassword: boolean; isFetching: boolean; isSelfSSOUser: boolean};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    hasSelfPassword: SelfSelector.hasSelfPassword(state),
    isFetching: SelfSelector.isFetching(state),
    isSelfSSOUser: SelfSelector.isSSOUser(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {doSetPassword: (changePassword: ChangePassword) => ThunkAction};
const mapDispatchToProps = (dispatch: Dispatch<AnyAction>): MapDispatchToPropsResult => {
  return bindActionCreators(
    {
      doSetPassword: actionRoot.selfAction.doSetPassword,
    },
    dispatch,
  );
};

const SetPassword = connect(mapStateToProps, mapDispatchToProps)(SetPasswordComponent);

export {SetPassword};
