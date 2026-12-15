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

import {type ReactElement, type ReactNode, useCallback, useId, useRef, useState} from 'react';

import {isUndefined} from '@sindresorhus/is';

import {MeetingEmailInvitees} from './meetingEmailInvitees';
import {
  inviteeItemsStyles,
  inviteesCloseStyles,
  inviteesEmailTitleStyles,
  inviteesHeadStyles,
  inviteesListStyles,
  inviteesRootStyles,
  inviteesTitleStyles,
  inviteesTriggerStyles,
} from './meetingInvitees.styles';

import {useCloseOnEscapeOrOutsidePress} from '../../../hooks/useCloseOnEscapeOrOutsidePress';
import {CloseIcon} from '../../../uiKit/dataDisplay/icon/closeIcon';
import {useMeetingsPremiumFeatureFlag} from '../../../util/useMeetingsPremiumFeatureFlag';

interface MeetingInviteesPopoverProps {
  title: string;
  closeLabel: string;
  trigger: ReactNode;
  children: ReactNode;
  emailSection?: {title: string; emails: readonly string[]};
}

export const MeetingInviteesPopover = ({
  title,
  closeLabel,
  trigger,
  children,
  emailSection,
}: MeetingInviteesPopoverProps): ReactElement => {
  const isMeetingsPremiumEnabled = useMeetingsPremiumFeatureFlag();
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const closeList = useCallback((): void => {
    setIsOpen(false);
    triggerRef.current?.focus();
  }, []);
  const dismissList = useCallback((): void => {
    setIsOpen(false);
  }, []);

  useCloseOnEscapeOrOutsidePress(rootRef, isOpen, closeList, dismissList, {
    captureEscapeWhenFocused: true,
    closeOnFocusOut: true,
  });

  return (
    <div ref={rootRef} tabIndex={-1} css={inviteesRootStyles}>
      <button
        ref={triggerRef}
        type="button"
        css={inviteesTriggerStyles}
        aria-label={title}
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={() => {
          triggerRef.current?.focus();
          setIsOpen(open => {
            return !open;
          });
        }}
        data-uie-name="meeting-invitees"
      >
        {trigger}
      </button>

      {isOpen && (
        <div
          id={listId}
          role="region"
          aria-labelledby={`${listId}-title`}
          css={inviteesListStyles}
          data-uie-name="meeting-invitee-list"
        >
          <div css={inviteesHeadStyles}>
            <h3 id={`${listId}-title`} css={inviteesTitleStyles}>
              {title}
            </h3>
            <button type="button" css={inviteesCloseStyles} aria-label={closeLabel} onClick={closeList}>
              <CloseIcon color="var(--foreground-fade-56)" width={12} height={12} aria-hidden="true" />
            </button>
          </div>
          <ul css={inviteeItemsStyles} aria-labelledby={`${listId}-title`}>
            {children}
          </ul>
          {isMeetingsPremiumEnabled && !isUndefined(emailSection) && (
            <>
              <h3 id={`${listId}-email-title`} css={inviteesEmailTitleStyles}>
                {emailSection.title}
              </h3>
              <ul css={inviteeItemsStyles} aria-labelledby={`${listId}-email-title`}>
                <MeetingEmailInvitees emails={emailSection.emails} />
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
};
