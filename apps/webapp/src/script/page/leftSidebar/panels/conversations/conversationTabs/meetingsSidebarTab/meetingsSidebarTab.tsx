/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import type {FunctionComponent, KeyboardEvent, PointerEvent, Ref} from 'react';

import cx from 'classnames';
import {type Maybe, maybe} from 'true-myth';

import {
  labelStyles,
  labelTextStyles,
  meetingsTabStyles,
  pillTextStyles,
  plateStyles,
  railCountStyles,
  railLabelStyles,
  railPillStyles,
  railSlotStyles,
  rowCountStyles,
  rowPillStyles,
  rowTrailingStyles,
} from './meetingsSidebarTab.styles';
import type {MeetingsSidebarPill, MeetingsSidebarTabText} from './meetingsSidebarTab.types';

import {CallIcon} from '../../../../../../uiKit/dataDisplay/icon/callIcon';

export interface MeetingsSidebarTabPeek {
  readonly id: string;
  readonly isOpen: boolean;
}

export interface MeetingsSidebarTabProps {
  readonly text: MeetingsSidebarTabText;
  readonly isActive: boolean;
  readonly conversationTabIndex: number;
  readonly onOpen: () => void;
  /** The peek this entry opens, when there is one: its id and whether it is open. */
  readonly peek: Maybe<MeetingsSidebarTabPeek>;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  readonly onPointerEnter?: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly onPointerLeave?: (event: PointerEvent<HTMLButtonElement>) => void;
}

/** Meetings entry of the sidebar: the label, the count of meetings left today and the status pill. */
export const MeetingsSidebarTab: FunctionComponent<MeetingsSidebarTabProps> = ({
  text,
  isActive,
  conversationTabIndex,
  onOpen,
  peek,
  ref,
  onKeyDown,
  onPointerEnter,
  onPointerLeave,
}: MeetingsSidebarTabProps) => {
  const {countText, pill} = text;
  const isPeekOpen = peek.mapOr(false, ({isOpen}): boolean => {
    return isOpen;
  });
  const peekId = peek.mapOr(undefined, ({id}): string => {
    return id;
  });
  const pillKind = pill.map(({kind}): MeetingsSidebarPill['kind'] => {
    return kind;
  });

  return (
    <button
      ref={ref}
      id={`tab-${conversationTabIndex}`}
      type="button"
      role="tab"
      className={cx('conversations-sidebar-btn', {active: isActive})}
      css={meetingsTabStyles}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      title={isPeekOpen ? undefined : text.accessibleName}
      aria-label={text.accessibleName}
      aria-expanded={peek.isJust ? isPeekOpen : undefined}
      aria-controls={isPeekOpen ? peekId : undefined}
      aria-keyshortcuts={peek.isJust ? 'ArrowRight' : undefined}
      aria-selected={isActive}
      data-uie-name="go-meetings"
      data-uie-status={isActive ? 'active' : 'inactive'}
      data-uie-value={pillKind.unwrapOr('none')}
    >
      <span className="conversations-sidebar-btn--text-wrapper">
        <span css={plateStyles}>
          <CallIcon />
          {maybe.isJust(countText) && (
            <span css={railCountStyles} aria-hidden="true">
              {countText.value}
            </span>
          )}
        </span>
        <span className="conversations-sidebar-btn--text" css={labelStyles}>
          <span css={labelTextStyles}>{text.label}</span>
          {(maybe.isJust(countText) || maybe.isJust(pill)) && (
            <span css={rowTrailingStyles} aria-hidden="true">
              {maybe.isJust(countText) && <span css={rowCountStyles}>{countText.value}</span>}
              {maybe.isJust(pill) && <span css={rowPillStyles(pill.value)}>{pill.value.text}</span>}
            </span>
          )}
        </span>
      </span>
      <span css={railSlotStyles} aria-hidden="true">
        {maybe.isJust(pill) ? (
          <span css={railPillStyles(pill.value)}>
            <span css={pillTextStyles}>{pill.value.text}</span>
          </span>
        ) : (
          <span css={railLabelStyles}>{text.label}</span>
        )}
      </span>
    </button>
  );
};
