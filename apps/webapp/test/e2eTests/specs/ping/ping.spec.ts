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

import {User} from '../../data/user';
import {PageManager} from '../../pageManager';
import {expect} from '@playwright/test';
import {test, withLogin, Team} from '../../test.fixtures';
import {connectWithUser, createGroup} from '../../utils/userActions';

test.describe('Ping', () => {
  let team: Team;
  let userA: User;
  let userB: User;

  test.beforeEach(async ({createTeam, createUser}) => {
    userB = await createUser();
    team = await createTeam('Test Team', {users: [userB]});
    userA = team.owner;
  });

  const pingScenarios = [
    {name: '1:1', isGroup: false, tag: '@TC-1490'},
    {name: 'group conversation', isGroup: true, tag: '@TC-1492'},
  ];

  for (const scenario of pingScenarios) {
    test(
      `Verify I can receive ping in ${scenario.name}`,
      {tag: [scenario.tag, '@regression']},
      async ({createPage}) => {
        const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
        await connectWithUser(userAPage, userB);

        const userAPages = PageManager.from(userAPage).webapp.pages;
        const userBPages = PageManager.from(userBPage).webapp.pages;

        const conversationName = 'Test Group';

        if (scenario.isGroup) {
          await createGroup(userAPages, conversationName, [userB]);
          await userBPages.conversationList().getConversation(conversationName).open();
          await userBPages.conversation().sendPing();
          await userAPages.conversationList().getConversation(conversationName).open();
        } else {
          await userBPages.conversationList().getConversation(userA.fullName).open();
          await userBPages.conversation().sendPing();
          await userAPages.conversationList().getConversation(userB.fullName).open();
        }

        await expect(userAPages.conversation().getPing()).toBeVisible();
      },
    );
  }

  test('Verify I can receive ping several times in a row', {tag: ['@TC-1491', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;
    const userBPages = PageManager.from(userBPage).webapp.pages;

    await userBPages.conversationList().getConversation(userA.fullName).open();
    await userBPages.conversation().sendPing();
    await expect(userBPages.conversation().pingButton).toBeDisabled();
    await userBPages.conversation().sendPing();

    await userAPages.conversationList().getConversation(userB.fullName).open();
    await expect(userAPages.conversation().getPing()).toHaveCount(2);
  });

  test(
    'Verify I see a warning when I ping in a big group',
    {tag: ['@TC-1496', '@regression']},
    async ({createPage, createUser}) => {
      const usersForBigGroup: User[] = [];
      for (let i = 0; i < 4; i++) {
        const newMember = await createUser();
        await team.addTeamMember(newMember);
        usersForBigGroup.push(newMember);
      }

      const [userAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);
      const {pages: userAPages, modals: userAModals} = PageManager.from(userAPage).webapp;

      const conversationName = 'Test Group';
      await createGroup(userAPages, conversationName, [userB, ...usersForBigGroup]);

      await userAPages.conversationList().getConversation(conversationName).open();
      await userAPages.conversation().sendPing();

      await expect(userAModals.confirm().modal).toBeVisible();
      await expect(userAModals.confirm().modalTitle).toContainText('Are you sure you want to ping 5 people?');
    },
  );
});
