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

import {PageManager} from '../../pageManager';
import {connectWithUser, createGroup} from '../../utils/userActions';

import {expect} from '@playwright/test';
import {test, withLogin} from '../../test.fixtures';

test(
  'New person joins team and sets up device',
  {tag: ['@TC-8635', '@crit-flow-web']},
  async ({createTeam, createPage, createUser}) => {
    const existingMember = await createUser();
    const team = await createTeam('Test Team', {users: [existingMember]});
    const owner = team.owner;

    const ownerPages = PageManager.from(await createPage(withLogin(owner))).webapp.pages;

    await test.step('Precondition: Team has a group chat with existing members', async () => {
      await createGroup(ownerPages, 'Test Group', [existingMember]);
    });

    const userA = await createUser();
    await test.step('Owner adds user A to team', async () => {
      await team.addTeamMember(userA);
    });

    const userAPage = await createPage(withLogin(userA));
    await connectWithUser(userAPage, owner);
    const userAPages = PageManager.from(userAPage).webapp.pages;

    await test.step('A sends text to owner', async () => {
      await userAPages.conversationList().getConversation(owner.fullName).open();
      await userAPages.conversation().sendMessage('Hello Team Owner!');

      await ownerPages.conversationList().getConversation(userA.fullName).open();
      await expect(ownerPages.conversation().getMessage({content: 'Hello Team Owner!'})).toBeVisible();
    });

    await test.step('Owner sends a text to A', async () => {
      await ownerPages.conversation().sendMessage('Keep up the good work!');
      await expect(userAPages.conversation().getMessage({content: 'Keep up the good work!'})).toBeVisible();
    });

    await test.step('Owner adds A to group chat and mentions him', async () => {
      await ownerPages.conversationList().getConversation('Test Group').open();

      // Add user A to group chat
      await ownerPages.conversation().toggleGroupInformation();
      await ownerPages.conversationDetails().clickAddPeopleButton();
      await ownerPages.conversationDetails().addUsersToConversation([userA.fullName]);
      await ownerPages.conversation().toggleGroupInformation();

      await ownerPages.conversation().sendMessageWithUserMention(userA.fullName);
    });

    await test.step('User A receives mention in group chat', async () => {
      await userAPages.conversationList().getConversation('Test Group').open();
      await expect(userAPages.conversation().getMessage({content: `@${userA.fullName}`})).toBeVisible();
    });
  },
);
