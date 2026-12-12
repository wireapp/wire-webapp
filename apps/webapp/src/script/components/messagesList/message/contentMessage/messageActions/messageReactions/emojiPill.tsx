/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {useRef, useState} from 'react';

import type {JSX} from '@emotion/react/jsx-runtime';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNan, isNonEmptyString} from '@sindresorhus/is';
import {task} from 'true-myth';

import {EmojiChar} from './emojiChar';
import {
  getReactionsButtonCSS,
  messageReactionButton,
  messageReactionButtonTooltip,
  messageReactionButtonTooltipImage,
  messageReactionButtonTooltipText,
  messageReactionButtonTooltipTextLink,
  messageReactionCount,
  userBoldStyle,
} from './messageReactions.styles';

import type {QualifiedId} from '../../../../../../apiClient/user/qualifiedId';
import type {User} from '../../../../../../repositories/entity/user/user';
import {Tooltip} from '../../../../../../uiKit/dataDisplay/tooltip/tooltip';
import {ariaDisabledStyle} from '../../../../../../uiKit/inputs/ariaDisabled.styles';
import {getEmojiTitleFromEmojiUnicode} from '../../../../../../util/emojiUtil';
import {isTabKey} from '../../../../../../util/keyboardUtil';
import {replaceReactComponents} from '../../../../../../util/localizerUtil/reactLocalizerUtil';
import type {Translate} from '../../../../../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../../../../../util/qualifiedId';
import {useMessageFocusedTabIndex} from '../../../util';

interface EmojiPillProps {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  translate: Translate;
  emoji: string;
  emojiUnicode: string;
  handleReactionClick: (emoji: string) => void;
  isMessageFocused: boolean;
  onTooltipReactionCountClick: () => void;
  onLastReactionKeyEvent: () => void;
  isRemovedFromConversation: boolean;
  index: number;
  emojiListCount: number;
  emojiCount: number;
  hasUserReacted: boolean;
  reactingUsers: User[];
  reactorIds: QualifiedId[];
  loadUsersByIdsFromDb: (userIds: QualifiedId[]) => Promise<User[]>;
  /** Toggling the reaction is refused: the pill stays focusable, shows the details and says why */
  isChangeRefused?: boolean;
}

const MAX_USER_NAMES_TO_SHOW = 2;

export const EmojiPill = ({
  fireAndForgetInvoker,
  translate,
  emoji,
  emojiUnicode,
  handleReactionClick,
  isMessageFocused,
  onTooltipReactionCountClick,
  onLastReactionKeyEvent,
  isRemovedFromConversation,
  index,
  emojiListCount,
  emojiCount,
  hasUserReacted,
  reactingUsers,
  reactorIds,
  loadUsersByIdsFromDb,
  isChangeRefused = false,
}: EmojiPillProps): false | JSX.Element => {
  const [storedReactingUsers, setStoredReactingUsers] = useState<User[]>([]);
  const isLoadingStoredUsers = useRef(false);
  const messageFocusedTabIndex = useMessageFocusedTabIndex(isMessageFocused);
  const emojiName = getEmojiTitleFromEmojiUnicode(emojiUnicode);
  const isActive = hasUserReacted && !isRemovedFromConversation;

  // Prefer the already-cached conversation members and resolve departed reactors from IndexedDB only on demand.
  const resolvedReactingUsers = [...reactingUsers, ...storedReactingUsers];
  const tooltipReactorIds = reactorIds.slice(0, MAX_USER_NAMES_TO_SHOW);
  const missingReactorIds = tooltipReactorIds.filter(reactorId => {
    return !resolvedReactingUsers.some(user => {
      return matchQualifiedIds(reactorId, user.qualifiedId);
    });
  });

  const reactingUserNames = tooltipReactorIds.map(reactorId => {
    const user = resolvedReactingUsers.find(reactingUser => {
      return matchQualifiedIds(reactorId, reactingUser.qualifiedId);
    });
    const reactingUserName = user?.name();
    return isNonEmptyString(reactingUserName) ? reactingUserName : translate('deletedUser');
  });

  async function loadMissingReactingUsers(): Promise<void> {
    if (missingReactorIds.length === 0 || isLoadingStoredUsers.current) {
      return;
    }

    isLoadingStoredUsers.current = true;
    try {
      const loadResult = await task.tryOrElse(
        () => {
          return 'failedToLoadReactionUsers' as const;
        },
        () => {
          return loadUsersByIdsFromDb(missingReactorIds);
        },
      );

      if (loadResult.isErr) {
        return;
      }

      setStoredReactingUsers(currentUsers => {
        const newUsers = loadResult.value.filter(loadedUser => {
          return !currentUsers.some(user => {
            return matchQualifiedIds(loadedUser.qualifiedId, user.qualifiedId);
          });
        });
        return [...currentUsers, ...newUsers];
      });
    } finally {
      isLoadingStoredUsers.current = false;
    }
  }

  const conversationReactionCaption = (): string => {
    if (emojiCount > MAX_USER_NAMES_TO_SHOW) {
      return translate(
        'conversationLikesCaptionPluralMoreThan2',
        {
          number: (emojiCount - MAX_USER_NAMES_TO_SHOW).toString(),
          userNames: reactingUserNames.join(', '),
        },
        {},
        true,
      );
    }

    if (emojiCount === MAX_USER_NAMES_TO_SHOW) {
      return translate(
        'conversationLikesCaptionPlural',
        {
          firstUser: reactingUserNames[0],
          secondUser: reactingUserNames[1],
        },
        {},
        true,
      );
    }

    const reactingUserName = reactingUserNames[0];
    return translate(
      'conversationLikesCaptionSingular',
      {userName: isNonEmptyString(reactingUserName) ? reactingUserName : ''},
      {},
      true,
    );
  };

  const caption = conversationReactionCaption();
  const detailsLabel =
    emojiCount > 1
      ? translate('accessibility.messageReactionDetailsPlural', {emojiCount: emojiCount.toString(), emojiName})
      : translate('accessibility.messageReactionDetailsSingular', {emojiCount: emojiCount.toString(), emojiName});

  const refusedLabel = translate('featureNotAvailableOffline', {feature: detailsLabel});

  const content = replaceReactComponents(caption, [
    {
      start: '<strong>',
      end: '</strong>',
      render: text => {
        return (
          <strong key={text} css={userBoldStyle}>
            {text}
          </strong>
        );
      },
    },
    {
      start: '[showmore]',
      end: '[/showmore]',
      render: text => {
        return (
          <button key={text} onClick={onTooltipReactionCountClick} css={messageReactionButtonTooltipTextLink}>
            {text}
          </button>
        );
      },
    },
  ]);

  return (
    emojiCount !== 0 &&
    !isNan(emojiCount) && (
      <Tooltip
        body={
          <div css={messageReactionButtonTooltip}>
            <EmojiChar styles={messageReactionButtonTooltipImage} emoji={emoji} />
            <p css={messageReactionButtonTooltipText}>
              {content}{' '}
              {emojiCount > 1
                ? translate('conversationLikesCaptionReactedPlural', {emojiName})
                : translate('conversationLikesCaptionReactedSingular', {emojiName})}
            </p>
            {isChangeRefused && <p css={messageReactionButtonTooltipText}>{refusedLabel}</p>}
          </div>
        }
      >
        <button
          css={{
            ...messageReactionButton,
            ...getReactionsButtonCSS(isActive, isRemovedFromConversation),
            ...ariaDisabledStyle,
          }}
          aria-label={isChangeRefused ? refusedLabel : detailsLabel}
          aria-disabled={isChangeRefused || undefined}
          title={emojiName}
          aria-pressed={isActive}
          type="button"
          tabIndex={messageFocusedTabIndex}
          className="button-reset-default"
          data-uie-name="emoji-pill"
          onMouseEnter={() => {
            fireAndForgetInvoker.fireAndForget(async () => {
              await loadMissingReactingUsers();
            });
          }}
          onFocus={() => {
            fireAndForgetInvoker.fireAndForget(async () => {
              await loadMissingReactingUsers();
            });
          }}
          onClick={() => {
            handleReactionClick(emoji);
          }}
          onKeyDown={event => {
            // is last reaction then on tab key press it should hide the reaction menu
            if (index === emojiListCount - 1) {
              if (!event.shiftKey && isTabKey(event)) {
                onLastReactionKeyEvent();
              }
            }
          }}
        >
          <EmojiChar emoji={emoji} />
          <span css={messageReactionCount(isActive)}>{emojiCount}</span>
        </button>
      </Tooltip>
    )
  );
};
