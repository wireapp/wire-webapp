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
  confirmConversationTypeContainerCss,
  confirmConversationHeaderCss,
  confirmConversationTextCss,
  confirmConversationButtonContainerCss,
  confirmConversationButtonCss,
} from './conversationType.styles';

import {useApplicationContext} from '../../../../page/rootProvider';
import {Button, ButtonVariant} from '../../../../uiKit/inputs/button/button';
import {FlexBox} from '../../../../uiKit/layout/flexBox/flexBox';
import {Text} from '../../../../uiKit/typography/text/text';
import {handleEscDown, handleKeyDown, KEY} from '../../../../util/keyboardUtil';
import {ModalComponent} from '../../modalComponent/modalComponent';
import {useCreateConversationModal} from '../hooks/useCreateConversationModal';

interface ConfirmDiscardModalProps {
  onCancel: () => void;
  onSubmit: () => void;
}

export const ConfirmDiscardModal: FunctionComponent<ConfirmDiscardModalProps> = ({
  onCancel,
  onSubmit,
}: ConfirmDiscardModalProps) => {
  const {translate} = useApplicationContext();
  const {isConfirmDiscardModalOpen, isSubmitting} = useCreateConversationModal();

  return (
    <ModalComponent
      wrapperCSS={confirmConversationTypeContainerCss}
      id="custom-history-modal"
      isShown={isConfirmDiscardModalOpen}
      data-uie-name="custom-history-modal"
      onKeyDown={event => {
        return handleEscDown(event, onCancel);
      }}
    >
      <p css={confirmConversationHeaderCss} className="heading-h2">
        {translate('createConversationConfirmDiscardModalHeader')}
      </p>
      <Text css={confirmConversationTextCss}>{translate('createConversationConfirmDiscardModalText')}</Text>
      <FlexBox css={confirmConversationButtonContainerCss}>
        <Button
          css={confirmConversationButtonCss}
          variant={ButtonVariant.SECONDARY}
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          data-uie-name="do-cancel"
          onKeyDown={event => {
            return handleEscDown(event, onCancel);
          }}
        >
          {translate('createConversationConfirmDiscardModalCancel')}
        </Button>
        <Button
          css={confirmConversationButtonCss}
          type="button"
          onClick={onSubmit}
          disabled={isSubmitting}
          data-uie-name="do-submit"
          onKeyDown={event => {
            return handleKeyDown({event, callback: onSubmit, keys: [KEY.ENTER, KEY.SPACE]});
          }}
        >
          {translate('createConversationConfirmDiscardModalContinue')}
        </Button>
      </FlexBox>
    </ModalComponent>
  );
};
