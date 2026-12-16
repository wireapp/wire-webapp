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

import {Page, Locator} from '@playwright/test';

export class StartUIPage {
  readonly component: Locator;

  readonly searchInput: Locator;
  readonly searchResults: Locator;

  readonly inviteButton: Locator;

  readonly peopleTab: Locator;
  readonly appsTab: Locator;
  /** Apps listed after the contacts in the people tab (used when apps have no tab of their own) */
  readonly inlineAppsSection: Locator;
  readonly apps: Locator;
  readonly openAppButton: Locator;

  constructor(page: Page) {
    this.component = page.locator('#start-ui');

    this.searchInput = this.component.getByLabel('Search people');
    this.searchResults = this.component.getByRole('list', {name: 'Conversation List'}).getByRole('listitem');

    this.inviteButton = this.component.getByRole('button', {name: 'Invite people'});

    this.peopleTab = this.component.getByTestId('do-add-people');
    this.appsTab = this.component.getByTestId('do-add-services');
    this.inlineAppsSection = this.component.getByTestId('status-search-apps');
    this.apps = this.component.getByTestId('item-service');
    this.openAppButton = page.getByTestId('do-service-confirm');
  }

  getApp(name: string): Locator {
    return this.apps.and(this.component.locator(`[data-uie-value="${name}"]`));
  }

  /** Search and select each of the provided usernames */
  async selectUsers(...usernames: string[]): Promise<void> {
    for (const username of usernames) {
      await this.searchForUser(username);
      await this.searchResults.filter({hasText: username}).click();
    }
  }

  private async searchForUser(username: string): Promise<void> {
    await this.searchInput.fill(username);
  }
}
