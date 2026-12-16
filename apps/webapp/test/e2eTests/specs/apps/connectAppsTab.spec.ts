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

import {expect} from '@playwright/test';

import {PageManager} from '../../pageManager';
import {test, withLogin} from '../../test.fixtures';

test.describe('Apps in Connect', () => {
  test(
    'Team apps are listed in an Apps tab when connecting in an MLS team',
    {tag: ['@regression']},
    async ({createTeam, createUser, createPage, api}) => {
      const appName = 'Reminder App';
      const members = await Promise.all([createUser(), createUser(), createUser()]);
      const team = await createTeam('Apps Team', {users: members, features: {mls: true, apps: true}});
      await api.team.createApp(team.owner, {name: appName, description: 'Sends reminders'});

      const {pages, components} = PageManager.from(await createPage(withLogin(team.owner))).webapp;

      await test.step('Team owner opens Connect', async () => {
        await components.conversationSidebar().clickConnectButton();
        await expect(pages.startUI().component).toBeVisible();
      });

      await test.step('Apps tab is shown next to the people tab', async () => {
        await expect(pages.startUI().peopleTab).toBeVisible();
        await expect(pages.startUI().appsTab).toBeVisible();
        // The apps are not repeated after the last contact
        await expect(pages.startUI().inlineAppsSection).toBeHidden();
      });

      await test.step('Apps tab lists the team app', async () => {
        await pages.startUI().appsTab.click();
        await expect(pages.startUI().getApp(appName)).toBeVisible();
      });

      await test.step('Selecting the app offers to open a conversation with it', async () => {
        // Opening the 1:1 itself is not covered: an app created via the API has no client and thus no MLS key packages
        await pages.startUI().getApp(appName).click();
        await expect(pages.startUI().openAppButton).toBeVisible();
      });
    },
  );
});
