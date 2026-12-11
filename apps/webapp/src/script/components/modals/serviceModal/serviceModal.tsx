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

import type {FunctionComponent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {SidebarTabs, useSidebarStore} from '../../../page/leftSidebar/panels/conversations/useSidebarStore';
import {IntegrationRepository} from '../../../repositories/integration/integrationRepository';
import {ServiceEntity} from '../../../repositories/integration/serviceEntity';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {renderElement} from '../../../util/renderElement';
import {ActionsViewModel} from '../../../viewModel/actionsViewModel';
import {Avatar, AVATAR_SIZE} from '../../avatar/avatar';
import * as Icon from '../../icon';
import {ModalComponent} from '../modalComponent/modalComponent';

interface ServiceModalProps {
  translate: Translate;
  readonly service: ServiceEntity;
  readonly integrationRepository: IntegrationRepository;
  readonly actionsViewModel: ActionsViewModel;
  readonly onClose?: () => void;
  readonly avatarSize?: AVATAR_SIZE;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
}

const ServiceModal: FunctionComponent<ServiceModalProps> = ({
  translate,
  service,
  avatarSize = AVATAR_SIZE.LARGE,
  actionsViewModel,
  onClose,
  fireAndForgetInvoker,
}: ServiceModalProps) => {
  const {setCurrentTab: setCurrentSidebarTab} = useSidebarStore();

  const onOpenService = (): void => {
    onClose?.();
    setCurrentSidebarTab(SidebarTabs.RECENT);
    fireAndForgetInvoker.fireAndForget(async () => {
      await actionsViewModel.open1to1ConversationWithService(service);
    });
  };

  const {providerName, name} = useKoSubscribableChildren(service, ['name', 'providerName']);

  return (
    <div className="service-modal" data-uie-name="modal-service">
      <ModalComponent isShown onClosed={onClose} onBgClick={onClose} data-uie-name="group-creation-label">
        <>
          <div className="modal__header">
            <button className="modal__header__button" type="button" onClick={onClose} data-uie-name="do-close">
              <Icon.CloseIcon />
            </button>
          </div>

          <div className="modal__body service-modal__body">
            <div className="service-modal__details">
              <Avatar participant={service} avatarSize={avatarSize} fireAndForgetInvoker={fireAndForgetInvoker} />

              <div className="service-modal__details__content">
                <h2 className="service-modal__name" data-uie-name="status-service-name">
                  {name}
                </h2>

                <div className="service-modal__provider" data-uie-name="status-service-provider">
                  {providerName}
                </div>
              </div>
            </div>

            <div className="service-modal__description" data-uie-name="status-service-description">
              {service.description}
            </div>
          </div>

          <div className="service-modal__footer">
            <button
              className="service-modal__button modal__button--primary"
              onClick={onOpenService}
              data-uie-name="do-service-confirm"
            >
              {translate('searchAppsConfirmButton')}
            </button>
          </div>
        </>
      </ModalComponent>
    </div>
  );
};

export const showServiceModal = renderElement<ServiceModalProps>(ServiceModal);
