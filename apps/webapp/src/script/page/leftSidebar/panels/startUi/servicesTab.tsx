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

interface ServicesTabProps {
  /** Team apps to list (MLS). When omitted, the whitelisted services are searched on the backend (Proteus). */
  apps?: ServiceEntity[];
  canManageServices: boolean;
  integrationRepository: IntegrationRepository;
  onClickService: (service: ServiceEntity) => void;
  searchQuery: string;
}

export const ServicesTab: FunctionComponent<ServicesTabProps> = ({
  apps,
  searchQuery,
  canManageServices,
  integrationRepository,
  onClickService,
}: ServicesTabProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const isInitial = false;
  const [searchedServices, setSearchedServices] = useState<ServiceEntity[]>(integrationRepository.services());
  const isAppsMode = apps !== undefined;
  const services = apps ?? searchedServices;
  const manageServicesUrl = getManageServicesUrl('client_landing');

  const openManageServices = (): void => {
    if (isUndefined(manageServicesUrl)) {
      throw new Error('The manage services URL is not configured');
    }
    safeWindowOpen(manageServicesUrl);
  };

  const debouncedSearch = useDebouncedCallback(() => {
    if (isAppsMode) {
      return;
    }
    fireAndForgetInvoker.fireAndForget(async () => {
      const results = await integrationRepository.searchForServices(searchQuery);
      if (!isNullOrUndefined(results)) {
        setSearchedServices(results);
      }
    });
  }, SEARCH_DEBOUNCE_MILLISECONDS);

  useEffect(() => {
    debouncedSearch();
  }, [debouncedSearch]);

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
