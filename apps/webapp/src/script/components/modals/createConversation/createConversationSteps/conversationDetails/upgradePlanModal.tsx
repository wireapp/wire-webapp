/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {
  salesModalWrapperCss,
  salesModalBodyCss,
  salesModalBodyWrapperCss,
  salesModalBodyHeaderCss,
  salesModalBodyTextCss,
  salesModalBodyButtonCss,
} from './conversationDetails.styles';

import {Config} from '../../../../../config';
import {useApplicationContext} from '../../../../../page/rootProvider';
import {Button} from '../../../../../uiKit/inputs/button/button';
import {Text} from '../../../../../uiKit/typography/text/text';
import {handleEscDown, handleKeyDown, KEY} from '../../../../../util/keyboardUtil';
import {safeWindowOpen} from '../../../../../util/sanitizationUtil';
import {ModalComponent} from '../../../modalComponent/modalComponent';
import {useCreateConversationModal} from '../../hooks/useCreateConversationModal';

export const UpgradePlanModal: FunctionComponent = () => {
  const {translate} = useApplicationContext();
  const {isUpgradeTeamModalOpen, setIsUpgradeTeamModalOpen} = useCreateConversationModal();

  const onCancel = (): void => {
    setIsUpgradeTeamModalOpen(false);
  };

  const onSubmit = (): void => {
    setIsUpgradeTeamModalOpen(false);
    safeWindowOpen(Config.getConfig().URL.TEAMS_BASE);
  };

  return (
    <ModalComponent
      wrapperCSS={salesModalWrapperCss}
      id="custom-history-modal"
      isShown={isUpgradeTeamModalOpen}
      data-uie-name="custom-history-modal"
      onKeyDown={event => {
        return handleEscDown(event, onCancel);
      }}
      onBgClick={onCancel}
    >
      <div css={salesModalBodyCss}>
        <div css={salesModalBodyWrapperCss}>
          <p css={salesModalBodyHeaderCss} className="paragraph-body-3">
            {translate('createConversationUpgradePlanModalHeader')}
          </p>
          <Text block css={salesModalBodyTextCss}>
            {translate('createConversationUpgradePlanModalText')}
          </Text>
        </div>
        <Button
          css={salesModalBodyButtonCss}
          type="button"
          onClick={onSubmit}
          data-uie-name="do-submit"
          onKeyDown={event => {
            return handleKeyDown({event, callback: onSubmit, keys: [KEY.ENTER, KEY.SPACE]});
          }}
        >
          {translate('createConversationUpgradePlanModalButton')}
        </Button>
      </div>
    </ModalComponent>
  );
};
