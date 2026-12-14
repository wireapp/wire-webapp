/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import type {FunctionComponent} from 'react';

import type {ClientRepository} from '../../../../../repositories/client/clientRepository';
import {Button, ButtonVariant} from '../../../../../uiKit/inputs/button/button';
import {TabIndex} from '../../../../../uiKit/utils/enums';
import {useApplicationContext} from '../../../../rootProvider';

interface LogoutSectionProps {
  clientRepository: ClientRepository;
}

const LogoutSection: FunctionComponent<LogoutSectionProps> = ({clientRepository}: LogoutSectionProps) => {
  const {translate} = useApplicationContext();

  return (
    <section className="preferences-section">
      <Button
        tabIndex={TabIndex.FOCUSABLE}
        type="button"
        onClick={() => {
          return clientRepository.logoutClient();
        }}
        data-uie-name="do-logout"
        variant={ButtonVariant.TERTIARY}
      >
        {translate('preferencesAccountLogOut')}
      </Button>
    </section>
  );
};

export {LogoutSection};
