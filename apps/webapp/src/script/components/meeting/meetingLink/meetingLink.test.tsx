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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import en from '../../../../i18n/en-US.json';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../util/test/translateForTest';

import {MeetingLink} from './meetingLink';
import {meetingLinkModalFooterStyles} from './meetingLink.styles';

describe('MeetingLink in the confirmation modal', () => {
  it('shows the existing copy-to-clipboard action', () => {
    render(
      <ThemeProvider>
        <MeetingLink
          link="https://wire.example/meeting-link"
          hasPassword={false}
          translate={translateForTest}
          footerStyles={meetingLinkModalFooterStyles}
          showCancel
        />
      </ThemeProvider>,
    );

    expect(screen.getByText('meetings.meetingLink.description')).toBeInTheDocument();
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveTextContent(
      'https://wire.example/meeting-link',
    );
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveAttribute(
      'aria-describedby',
      'meeting-link-description',
    );
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveAttribute('aria-readonly', 'true');
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', {name: 'meetings.meetingLink.copyLink'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'meetings.meetingLink.cancel'})).toBeInTheDocument();
    expect(
      screen.getAllByRole('button').map(button => {
        return button.textContent;
      }),
    ).toEqual(['meetings.meetingLink.cancel', 'meetings.meetingLink.copyLink']);
    expect(window.getComputedStyle(screen.getByTestId('copy-to-clipboard-icon')).fill).toBe('currentcolor');
  });

  it('shows the correct guidance for both password states', () => {
    const {rerender} = render(
      <ThemeProvider>
        <MeetingLink
          link="https://wire.example/meeting-link"
          hasPassword={false}
          translate={translateForTest}
          footerStyles={meetingLinkModalFooterStyles}
          showCancel
        />
      </ThemeProvider>,
    );
    expect(screen.getByRole('note')).toHaveTextContent('meetings.meetingLink.passwordUnprotected');
    rerender(
      <ThemeProvider>
        <MeetingLink
          link="https://wire.example/meeting-link"
          hasPassword
          translate={translateForTest}
          footerStyles={meetingLinkModalFooterStyles}
          showCancel
        />
      </ThemeProvider>,
    );
    expect(screen.getByRole('note')).toHaveTextContent('meetings.meetingLink.passwordProtected');
    expect(screen.getByRole('note')).not.toHaveTextContent('meetings.meetingLink.passwordUnprotected');
  });

  it('uses the meeting link copy from the story', () => {
    expect(en['meetings.meetingLink.description']).toBe('Anyone with the link can access the meeting.');
    expect(en['meetings.meetingLink.passwordProtected']).toBe(
      'The link is password protected. To set a new password, generate a new link.',
    );
    expect(en['meetings.meetingLink.passwordUnprotected']).toBe(
      'This link is not password protected. Make sure to share it only with the right people. To add a password, generate a new link.',
    );
    expect(en['meetings.meetingLink.cancel']).toBe('Cancel');
  });
});
