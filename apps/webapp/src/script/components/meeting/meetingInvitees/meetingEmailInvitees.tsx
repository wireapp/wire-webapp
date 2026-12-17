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

import {type ReactElement} from 'react';

import {emailInviteeItemStyles} from './meetingEmailInvitees.styles';

export const getEmailInviteesForDisplay = (emails: readonly string[]): string[] => {
  const seen = new Set<string>();
  return emails.flatMap(value => {
    const email = value.trim();
    const key = email.toLowerCase();
    if (email === '' || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [email];
  });
};

export const MeetingEmailInvitees = ({emails}: {emails: readonly string[]}): ReactElement => {
  return (
    <>
      {emails.map(email => {
        return (
          <li key={email.toLowerCase()} css={emailInviteeItemStyles} data-uie-name="meeting-email-invitee">
            {email}
          </li>
        );
      })}
    </>
  );
};
