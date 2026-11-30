/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {useState, useEffect, type FunctionComponent} from 'react';

import {isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {useDebouncedCallback} from 'use-debounce';

import * as Icon from '../../../../components/icon';
import {ServiceList} from '../../../../components/serviceList/serviceList';
import {getManageServicesUrl} from '../../../../externalRoute';
import {IntegrationRepository} from '../../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../../repositories/integration/serviceEntity';
import {Button, ButtonVariant} from '../../../../uiKit/inputs/button/button';
import {safeWindowOpen} from '../../../../util/sanitizationUtil';
import {useApplicationContext} from '../../../rootProvider';

const SEARCH_DEBOUNCE_MILLISECONDS = 300;

export const ServicesTab: FunctionComponent<{
  canManageServices: boolean;
  integrationRepository: IntegrationRepository;
  onClickService: (service: ServiceEntity) => void;
  searchQuery: string;
}> = ({
  searchQuery,
  canManageServices,
  integrationRepository,
  onClickService,
}: {
  canManageServices: boolean;
  integrationRepository: IntegrationRepository;
  onClickService: (service: ServiceEntity) => void;
  searchQuery: string;
}) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const isInitial = false;
  const [services, setServices] = useState<ServiceEntity[]>(integrationRepository.services());
  const manageServicesUrl = getManageServicesUrl('client_landing');

  const openManageServices = (): void => {
    if (isUndefined(manageServicesUrl)) {
      throw new Error('The manage services URL is not configured');
    }
    safeWindowOpen(manageServicesUrl);
  };

  const debouncedSearch = useDebouncedCallback(async () => {
    const results = await integrationRepository.searchForServices(searchQuery);
    if (!isNullOrUndefined(results)) {
      setServices(results);
    }
  }, SEARCH_DEBOUNCE_MILLISECONDS);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await debouncedSearch();
    });
  }, [debouncedSearch, fireAndForgetInvoker]);

  return (
    <>
      {services.length > 0 && (
        <>
          {canManageServices && isNonEmptyString(manageServicesUrl) && (
            <ul className="start-ui-manage-services left-list-items">
              <li className="left-list-item">
                <button
                  className="left-list-item-button"
                  type="button"
                  onClick={openManageServices}
                  data-uie-name="go-manage-services"
                >
                  <span className="left-column-icon">
                    <Icon.ServiceIcon />
                  </span>
                  <span className="column-center">{translate('searchManageApps')}</span>
                </button>
              </li>
            </ul>
          )}

          <ServiceList onServiceClick={onClickService} services={services} />
        </>
      )}
      {services.length === 0 && !isInitial && (
        <div className="search__no-services">
          <span className="search__no-services__icon">
            <Icon.ServiceIcon />
          </span>

          {canManageServices && isNonEmptyString(manageServicesUrl) ? (
            <>
              <div className="search__no-services__info" data-uie-name="label-no-services-enabled-manager">
                {translate('searchNoAppsManager')}
              </div>

              <Button
                variant={ButtonVariant.TERTIARY}
                type="button"
                onClick={openManageServices}
                data-uie-name="go-enable-services"
                style={{marginTop: '1em'}}
              >
                {translate('searchManageAppsNoResults')}
              </Button>
            </>
          ) : (
            <div className="search__no-services__info" data-uie-name="label-no-services-enabled">
              {translate('searchNoAppsMember')}
            </div>
          )}
        </div>
      )}
    </>
  );
};
