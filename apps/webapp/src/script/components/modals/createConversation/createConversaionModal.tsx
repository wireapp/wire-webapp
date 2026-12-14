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

import {ConfirmDiscardModal} from './conversationType/confirmDiscardModal';
import {createConversationModalWrapperCss} from './createConversation.styles';
import {CreateConversationHeader} from './createConversationHeader';
import {CreateTeamModal} from './createConversationSteps/conversationDetails/createTeamModal';
import {CustomHistoryModal} from './createConversationSteps/conversationDetails/customHistoryModal';
import {UpgradePlanModal} from './createConversationSteps/conversationDetails/upgradePlanModal';
import {CreateConversationSteps} from './createConversationSteps/createConversationSteps';
import {useCreateConversationModal} from './hooks/useCreateConversationModal';
import {ConversationType} from './types';

import {handleEscDown} from '../../../util/keyboardUtil';
import {ModalComponent} from '../modalComponent/modalComponent';

export const CreateConversationModal: FunctionComponent = () => {
  const {isOpen, hideModal, setIsConfirmDiscardModalOpen, setConversationType, gotoPreviousStep, discardTrigger} =
    useCreateConversationModal();

  const onCancel = (): void => {
    if (useCreateConversationModal.getState().isSubmitting) {
      return;
    }

    setIsConfirmDiscardModalOpen(false);
  };

  const onSubmit = (): void => {
    if (useCreateConversationModal.getState().isSubmitting) {
      return;
    }

    if (discardTrigger === 'modalClose') {
      hideModal();
      return;
    }
    setConversationType(ConversationType.Group);
    setIsConfirmDiscardModalOpen(false);
    gotoPreviousStep();
  };

  return (
    <>
      <ModalComponent
        id="create-conversation-modal"
        wrapperCSS={createConversationModalWrapperCss}
        isShown={isOpen}
        data-uie-name="group-creation-label"
        onKeyDown={event => {
          return handleEscDown(event, () => {
            if (useCreateConversationModal.getState().isSubmitting) {
              return;
            }

            hideModal();
          });
        }}
      >
        <CreateConversationHeader />
        <CreateConversationSteps />
      </ModalComponent>
      <CustomHistoryModal />
      <ConfirmDiscardModal onCancel={onCancel} onSubmit={onSubmit} />
      <UpgradePlanModal />
      <CreateTeamModal />
    </>
  );
};
