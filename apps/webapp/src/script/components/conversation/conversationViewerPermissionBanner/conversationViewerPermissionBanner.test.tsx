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

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/reactTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';
import {toBeInTheDocument, toBeVisible, toHaveClass} from '@testing-library/jest-dom/matchers';
import {render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';

import {ConversationViewerPermissionBanner} from './conversationViewerPermissionBanner';

expect.extend({toBeInTheDocument, toBeVisible, toHaveClass} as unknown as Parameters<typeof expect.extend>[0]);

const renderBanner = (restrictionReason: 'viewer' | 'offboarding'): void => {
  render(
    <ThemeProvider>
      <ConversationViewerPermissionBanner conversationId="conversation-1" restrictionReason={restrictionReason} />
    </ThemeProvider>,
    {
      wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest})),
    },
  );
};

describe('ConversationViewerPermissionBanner', () => {
  afterEach(() => {
    sessionStorage.removeItem('conversation-viewer-permission-banner-dismissed:conversation-1');
    sessionStorage.removeItem('conversation-viewer-permission-banner-dismissed:conversation-1:offboarding');
  });
  it('stays visible and can be dismissed when session storage is unavailable', async () => {
    const sessionStorageGetter = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    try {
      renderBanner('viewer');

      expect(screen.getByRole('status')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', {name: 'accessibility.rightPanel.close'}));

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    } finally {
      sessionStorageGetter.mockRestore();
    }
  });
  it('shows the dismissible offboarding message without a Learn more link', async () => {
    sessionStorage.setItem('conversation-viewer-permission-banner-dismissed:conversation-1', 'true');
    renderBanner('offboarding');

    const banner = screen.getByRole('status');
    expect(banner).toHaveClass('conversation-viewer-permission-banner');
    expect(within(banner).getByText('conversationDriveOffboardingHint')).toBeVisible();
    expect(within(banner).queryByText('historyInfo.learnMore', {selector: 'a'})).not.toBeInTheDocument();
    expect(within(banner).queryByText('conversationFileUploadRestrictedOverlayDescription')).not.toBeInTheDocument();

    await userEvent.click(within(banner).getByRole('button', {name: 'accessibility.rightPanel.close'}));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(sessionStorage.getItem('conversation-viewer-permission-banner-dismissed:conversation-1:offboarding')).toBe(
      'true',
    );
  });

  it('preserves the viewer message and Learn more link', () => {
    renderBanner('viewer');
    expect(screen.getByText('conversationFileUploadRestrictedOverlayDescription')).toBeVisible();
    expect(screen.getByText('historyInfo.learnMore', {selector: 'a'})).toBeVisible();
  });
});
