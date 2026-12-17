/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import React, {ChangeEvent, useId, type FunctionComponent} from 'react';

import {isEmptyString} from '@sindresorhus/is';

import {pendingOnboardingStatusFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {useApplicationContext} from '../../../../page/rootProvider';
import {User} from '../../../../repositories/entity/user/user';
import {ChevronIcon} from '../../../../uiKit/dataDisplay/icon/chevronIcon';
import {CirclePlusIcon} from '../../../../uiKit/dataDisplay/icon/circlePlusIcon';
import {Checkbox, CheckboxLabel} from '../../../../uiKit/inputs/checkbox/checkbox';
import {TabIndex} from '../../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {capitalizeFirstChar} from '../../../../util/stringUtil';
import {Avatar, AVATAR_SIZE} from '../../../avatar/avatar';
import {UserStatusBadges} from '../../../badge/components/userStatusBadges/userStatusBadges';
import {listItem, listWrapper} from '../../../participantItemContent/participantItem.styles';
import {ParticipantItemContent} from '../../../participantItemContent/participantItemContent';
import {useUserName} from '../../../userName/userName';
import {UserlistMode} from '../../userList';

export interface UserListItemProps {
  groupId?: string;
  canSelect: boolean;
  customInfo?: string;
  external: boolean;
  hideInfo?: boolean;
  isHighlighted: boolean;
  isSelected: boolean;
  isSelfVerified: boolean;
  mode: UserlistMode;
  noInteraction: boolean;
  noUnderline: boolean;
  onClick: (user: User, event: MouseEvent | ChangeEvent) => void;
  onKeyDown: (user: User, event: KeyboardEvent) => void;
  user: User;
  showArrow: boolean;
  showPendingOnboarding?: boolean;
}

export const UserListItem: FunctionComponent<UserListItemProps> = ({
  groupId,
  canSelect,
  customInfo,
  external,
  hideInfo,
  isHighlighted,
  isSelected,
  mode = UserlistMode.DEFAULT,
  noInteraction,
  noUnderline = false,
  showPendingOnboarding = false,
  showArrow,
  user,
  onClick,
  onKeyDown,
}: UserListItemProps) => {
  const {fireAndForgetInvoker, translate, isFeatureToggleEnabled} = useApplicationContext();
  const checkboxId = useId();

  const {isDirectGuest, expirationText, isPendingOnboarding} = useKoSubscribableChildren(user, [
    'isDirectGuest',
    'expirationText',
    'isPendingOnboarding',
  ]);
  const isPendingOnboardingShown =
    showPendingOnboarding && isPendingOnboarding && isFeatureToggleEnabled(pendingOnboardingStatusFeatureToggleName);

  const {isMe: isSelf, isFederated} = user;
  const isTemporaryGuest = user.isTemporaryGuest();
  const isAvailable = user.isAvailable();

  const hasUsernameInfo = hideInfo !== true && (customInfo === undefined || customInfo === '') && !isTemporaryGuest;
  const isOthersMode = mode === UserlistMode.OTHERS;

  const selfString = `(${capitalizeFirstChar(translate('conversationYouNominative'))})`;

  const userName = useUserName(user);

  const getContentInfoText = (): string => {
    if (customInfo !== undefined && customInfo !== '') {
      return customInfo;
    }

    if (hideInfo === true) {
      return '';
    }

    if (isTemporaryGuest) {
      return expirationText;
    }
    if (isPendingOnboardingShown && isEmptyString(user.handle)) {
      return translate('userOnboardingPending');
    }
    if (!isAvailable) {
      return user.domain;
    }

    return user.handle;
  };

  const contentInfoText = getContentInfoText();

  const participantContent = (
    <div css={listItem(noInteraction)} data-uie-name="item-user" data-uie-value={userName}>
      <Avatar
        avatarSize={AVATAR_SIZE.SMALL}
        participant={user}
        fireAndForgetInvoker={fireAndForgetInvoker}
        aria-hidden="true"
        css={{margin: '0 16px'}}
      />

      <ParticipantItemContent
        groupId={groupId}
        participant={user}
        shortDescription={contentInfoText}
        {...(isSelf && {selfString})}
        hasUsernameInfo={hasUsernameInfo}
      />

      <UserStatusBadges
        config={{
          guest: !isOthersMode && isDirectGuest && !isFederated,
          federated: isFederated,
          external,
          pendingOnboarding: isPendingOnboardingShown,
        }}
      />
      {showArrow && <ChevronIcon aria-hidden="true" width={12} height={12} css={{flexShrink: 0, marginLeft: 8}} />}
      {mode === UserlistMode.CONNECT && (
        <CirclePlusIcon
          aria-hidden="true"
          width={20}
          height={20}
          css={{flexShrink: 0, marginLeft: 8, color: 'var(--accent-color)'}}
        />
      )}
    </div>
  );

  const dataUieValues = {
    'data-uie-name': 'highlighted',
    'data-uie-value': isHighlighted,
  };

  return (
    <>
      {canSelect ? (
        <div
          aria-label={translate('accessibility.openConversation', {name: userName})}
          css={listWrapper({isHighlighted, noUnderline, noInteraction})}
        >
          <Checkbox
            checked={isSelected}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              return onClick(user, event);
            }}
            id={checkboxId}
            labelBeforeCheckbox
            aligncenter={false}
            outlineOffset="0"
          >
            <CheckboxLabel htmlFor={checkboxId}>
              <div {...dataUieValues}>{participantContent}</div>
            </CheckboxLabel>
          </Checkbox>
        </div>
      ) : (
        <div
          tabIndex={TabIndex.FOCUSABLE}
          role="button"
          aria-label={translate('accessibility.openConversation', {name: userName})}
          css={listWrapper({isHighlighted, noUnderline})}
          {...(!noInteraction && {
            onClick: event => {
              return onClick(user, event.nativeEvent);
            },
            onKeyDown: event => {
              return onKeyDown(user, event.nativeEvent);
            },
          })}
          {...dataUieValues}
        >
          {participantContent}
        </div>
      )}
    </>
  );
};
