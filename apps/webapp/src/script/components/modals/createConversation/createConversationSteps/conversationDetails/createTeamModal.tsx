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
  salesModalBodyButtonCss,
  salesModalBodyCss,
  salesModalBodyHeaderCss,
  salesModalBodyTextCss,
  salesModalBodyWrapperCss,
  salesModalWrapperCss,
} from './conversationDetails.styles';

import {useTeamCreationModal} from '../../../../../page/leftSidebar/panels/conversations/conversationTabs/teamCreation/useTeamCreationModal';
import {useApplicationContext} from '../../../../../page/rootProvider';
import {Button} from '../../../../../uiKit/inputs/button/button';
import {Text} from '../../../../../uiKit/typography/text/text';
import {handleEscDown, handleKeyDown, KEY} from '../../../../../util/keyboardUtil';
import {ModalComponent} from '../../../modalComponent/modalComponent';
import {useCreateConversationModal} from '../../hooks/useCreateConversationModal';

export const CreateTeamModal: FunctionComponent = () => {
  const {translate} = useApplicationContext();
  const {
    isCreateTeamModalOpen,
    isSubmitting,
    setIsCreateTeamModalOpen,
    hideModal: hideConversationCreationModal,
  } = useCreateConversationModal();
  const {showModal: showTeamCreationModal} = useTeamCreationModal();

  const onCancel = (): void => {
    setIsCreateTeamModalOpen(false);
  };

  const onSubmit = (): void => {
    if (useCreateConversationModal.getState().isSubmitting) {
      return;
    }

    setIsCreateTeamModalOpen(false);
    hideConversationCreationModal();
    showTeamCreationModal();
  };

  return (
    <ModalComponent
      wrapperCSS={salesModalWrapperCss}
      id="custom-history-modal"
      isShown={isCreateTeamModalOpen}
      data-uie-name="custom-history-modal"
      onKeyDown={event => {
        return handleEscDown(event, onCancel);
      }}
      onBgClick={onCancel}
    >
      <div css={salesModalBodyCss}>
        <div css={salesModalBodyWrapperCss}>
          <p css={salesModalBodyHeaderCss} className="paragraph-body-3">
            {translate('createConversationTeamCreationModalHeader')}
          </p>
          <Text block css={salesModalBodyTextCss}>
            {translate('createConversationTeamCreationModalText')}
          </Text>
        </div>
        <Button
          css={salesModalBodyButtonCss}
          type="button"
          onClick={onSubmit}
          disabled={isSubmitting}
          data-uie-name="do-create-team"
          onKeyDown={event => {
            return handleKeyDown({event, callback: onSubmit, keys: [KEY.ENTER, KEY.SPACE]});
          }}
        >
          {translate('createConversationTeamCreationModalButton')}
        </Button>
      </div>
    </ModalComponent>
  );
};
