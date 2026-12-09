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

import {useApplicationContext} from '../../page/rootProvider';
import {Button} from '../../uiKit/inputs/button/button';
import {Form} from '../../uiKit/inputs/form/form';
import {Input} from '../../uiKit/inputs/input/input';
import {ContainerXS} from '../../uiKit/layout/container/container';
import {H1} from '../../uiKit/typography/heading/heading';
import {toError} from '../../util/toError';
import {Exception} from '../component/exception';
import {actionRoot} from '../module/action';
import {ValidationError} from '../module/action/validationError';
import {RootState, type ThunkAction} from '../module/reducer';
import * as SelfSelector from '../module/selector/selfSelector';
import {ROUTE} from '../route';

type Props = React.HTMLProps<HTMLDivElement>;

const SetEmailComponent: FunctionComponent<Props & ConnectedProps & DispatchProps> = ({
  hasSelfEmail,
  isSelfSSOUser,
  doSetEmail,
  isFetching,
}: Props & ConnectedProps & DispatchProps) => {
  const {translate} = useApplicationContext();
  const emailInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<Error | null>(null);
  const [isValidEmail, setIsValidEmail] = useState(true);
  const [email, setEmail] = useState('');
  const navigate = useNavigate();

  const onSetEmail = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    let validationError: ValidationError | null = null;

    const currentInputNode = emailInput.current;
    if (isNull(currentInputNode)) {
      return;
    }

    currentInputNode.value = currentInputNode.value.trim();
    currentInputNode.focus();
    if (!currentInputNode.checkValidity()) {
      validationError = ValidationError.handleValidationState(currentInputNode.name, currentInputNode.validity);
    }
    setIsValidEmail(currentInputNode.validity.valid);
    try {
      if (!isNull(validationError)) {
        throw validationError;
      }
      await doSetEmail(currentInputNode.value);
      navigate(ROUTE.VERIFY_EMAIL_LINK);
    } catch (error: unknown) {
      setError(toError(error));
    }
  };

  if (hasSelfEmail || isSelfSSOUser) {
    return <Navigate to={ROUTE.SET_PASSWORD} />;
  }
  return (
    <Page>
      <ContainerXS
        centerText
        verticalCenter
        style={{display: 'flex', flexDirection: 'column', height: 428, justifyContent: 'space-between'}}
      >
        <Form onSubmit={onSetEmail}>
          <H1 center>{translate('setEmail.headline')}</H1>
          <Input
            name="email"
            placeholder={translate('setEmail.emailPlaceholder')}
            type="email"
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              if (!isNull(emailInput.current)) {
                emailInput.current.setCustomValidity('');
              }

              setEmail(event.target.value);
              setError(null);
              setIsValidEmail(true);
            }}
            autoComplete="email"
            value={email}
            ref={emailInput}
            markInvalid={!isValidEmail}
            maxLength={128}
            required
            data-uie-name="enter-email"
          />
          {isNull(error) ? <>&nbsp;</> : <Exception errors={[error]} />}
          <Button
            block
            showLoading={isFetching}
            disabled={isFetching || isEmptyString(email)}
            formNoValidate
            type="submit"
            data-uie-name="do-verify-email"
          >
            {translate('setEmail.button')}
          </Button>
        </Form>
      </ContainerXS>
    </Page>
  );
};

type ConnectedProps = ReturnType<typeof mapStateToProps>;
type MapStateToPropsResult = {hasSelfEmail: boolean; isFetching: boolean; isSelfSSOUser: boolean};
const mapStateToProps = (state: RootState): MapStateToPropsResult => {
  return {
    hasSelfEmail: SelfSelector.hasSelfEmail(state),
    isFetching: SelfSelector.isFetching(state),
    isSelfSSOUser: SelfSelector.isSSOUser(state),
  };
};

type DispatchProps = ReturnType<typeof mapDispatchToProps>;
type MapDispatchToPropsResult = {doSetEmail: (email: string) => ThunkAction};
const mapDispatchToProps = (dispatch: Dispatch<AnyAction>): MapDispatchToPropsResult => {
  return bindActionCreators(
    {
      doSetEmail: actionRoot.selfAction.doSetEmail,
    },
    dispatch,
  );
};

const SetEmail = connect(mapStateToProps, mapDispatchToProps)(SetEmailComponent);

export {SetEmail};
