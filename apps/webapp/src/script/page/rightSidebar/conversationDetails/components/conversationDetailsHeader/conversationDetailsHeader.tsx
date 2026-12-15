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

import {ChangeEvent, FC, KeyboardEvent, useEffect, useRef, useState} from 'react';

import {isNan, isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';

import {ConversationVerificationBadges} from '../../../../../components/badge/components/verificationBadges/verificationBadges';
import * as Icon from '../../../../../components/icon';
import {ConversationRepository} from '../../../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {ServiceEntity} from '../../../../../repositories/integration/serviceEntity';
import {useKoSubscribableChildren} from '../../../../../util/componentUtil';
import {isEnterKey} from '../../../../../util/keyboardUtil';
import {removeLineBreaks} from '../../../../../util/stringUtil';
import {useApplicationContext} from '../../../../rootProvider';
import {GroupDetails} from '../groupDetails/groupDetails';

interface ConversationDetailsHeaderProps {
  isActiveGroupParticipant: boolean;
  canRenameGroup: boolean;
  updateConversationName: (conversationName: string) => void;
  userParticipants: User[];
  serviceParticipants: ServiceEntity[];
  allUsersCount: number;
  isTeam?: boolean;
  conversation: Conversation;
}

const ConversationDetailsHeader: FC<ConversationDetailsHeaderProps> = ({
  isActiveGroupParticipant,
  canRenameGroup,
  updateConversationName,
  userParticipants,
  serviceParticipants,
  allUsersCount,
  isTeam = false,
  conversation,
}) => {
  const {translate} = useApplicationContext();
  const {isGroupOrChannel, display_name: displayName} = useKoSubscribableChildren(conversation, [
    'isGroupOrChannel',
    'display_name',
  ]);
  const {isChannel} = useKoSubscribableChildren(conversation, ['isChannel']);

  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const isEditGroupNameTouched = useRef(false);

  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [groupName, setGroupName] = useState(displayName);

  const clickToEditGroupName = (): void => {
    if (isActiveGroupParticipant) {
      setIsEditingName(true);
    }
  };

  const renameConversation = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const {value: currentValue} = event.target;

    setGroupName(currentValue);
  };

  const handleRenameConversation = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (isEnterKey(event)) {
      event.preventDefault();
      const {value: currentValue} = event.currentTarget;
      const currentConversationName = displayName.trim();
      const newConversationName = removeLineBreaks(currentValue.trim());
      const isNameChanged = newConversationName !== currentConversationName;

      if (isNameChanged) {
        updateConversationName(newConversationName);
        setGroupName(newConversationName);
        setIsEditingName(false);

        isEditGroupNameTouched.current = false;
      }
    }
  };

  useEffect(() => {
    if (isEditingName) {
      if (!isNullOrUndefined(textAreaRef.current)) {
        textAreaRef.current.style.height = `0px`;
        const {scrollHeight} = textAreaRef.current;
        textAreaRef.current.style.height = `${scrollHeight}px`;
      }

      if (!isEditGroupNameTouched.current) {
        setTimeout(() => {
          const currentValue = textAreaRef.current?.value;
          const currentValueLength = currentValue?.length;
          const caretPosition =
            !isNullOrUndefined(currentValueLength) && currentValueLength !== 0 && !isNan(currentValueLength)
              ? currentValueLength
              : 0;

          textAreaRef.current?.setSelectionRange(caretPosition, caretPosition);
          textAreaRef.current?.focus();

          isEditGroupNameTouched.current = true;
        }, 0);
      }
    }
  }, [isEditingName, groupName]);

  return (
    <div className="conversation-details__header">
      {isActiveGroupParticipant ? (
        <>
          {!isEditingName ? (
            <div
              className="conversation-details__name"
              data-uie-name="status-name"
              {...(canRenameGroup && {
                onClick: clickToEditGroupName,
              })}
            >
              {isNonEmptyString(displayName) ? (
                <span className="conversation-details__name">{displayName}</span>
              ) : (
                displayName
              )}

              {canRenameGroup && (
                <button
                  className="conversation-details__name__edit-icon"
                  aria-label={translate('tooltipConversationDetailsRename')}
                >
                  <Icon.EditIcon />
                </button>
              )}
            </div>
          ) : (
            <textarea
              ref={textAreaRef}
              className="conversation-details__name conversation-details__name--input"
              dir="auto"
              spellCheck="false"
              maxLength={ConversationRepository.CONFIG.GROUP.MAX_NAME_LENGTH}
              onChange={renameConversation}
              onKeyDown={handleRenameConversation}
              value={groupName}
              data-uie-name="enter-name"
            />
          )}

          <ConversationVerificationBadges displayTitle conversation={conversation} />
        </>
      ) : (
        <div className="conversation-details__name">
          <div className="conversation-details__flex-row">
            <div data-uie-name="status-name">{displayName}</div>
          </div>
        </div>
      )}

      {isGroupOrChannel && (
        <GroupDetails
          userParticipants={userParticipants}
          serviceParticipants={serviceParticipants}
          allUsersCount={allUsersCount}
          isTeam={isTeam}
          isChannel={isChannel}
        />
      )}
    </div>
  );
};

export {ConversationDetailsHeader};
