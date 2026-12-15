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

import {container} from 'tsyringe';

import {useApplicationContext} from '../../../page/rootProvider';
import {ConversationState} from '../../../repositories/conversation/conversationState';
import {LegalHoldMessage as LegalHoldMessageEntity} from '../../../repositories/entity/message/legalHoldMessage';
import {LegalHoldDot} from '../../legalHoldDot/legalHoldDot';
import {useLegalHoldModalState} from '../../modals/legalHoldModal/legalHoldModal.state';

interface LegalHoldMessageProps {
  conversationState?: ConversationState;
  message: LegalHoldMessageEntity;
}

const LegalHoldMessage: FunctionComponent<LegalHoldMessageProps> = ({
  message,
  conversationState = container.resolve(ConversationState),
}: LegalHoldMessageProps) => {
  const {translate} = useApplicationContext();
  const {showUsers} = useLegalHoldModalState(state => {
    return state;
  });
  const showLegalHold = (): void => {
    return showUsers(false, conversationState.activeConversation());
  };

  return (
    <div className="message-header">
      <div className="message-header-icon">
        <LegalHoldDot isMessage />
      </div>

      <div className="message-header-label">
        {message.isActivationMessage ? (
          <>
            <p data-uie-name="status-legalhold-activated">{translate('legalHoldActivated')}</p>

            <button
              type="button"
              className="button-reset-default message-header-label__learn-more"
              onClick={showLegalHold}
            >
              {translate('legalHoldActivatedLearnMore')}
            </button>
          </>
        ) : (
          <p className="message-header-label" data-uie-name="status-legalhold-deactivated">
            {translate('legalHoldDeactivated')}
          </p>
        )}
      </div>
    </div>
  );
};

export {LegalHoldMessage};
