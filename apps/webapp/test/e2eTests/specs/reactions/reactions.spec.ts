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

import {Page} from 'playwright/test';
import {getRequiredUserId, User} from '../../data/user';
import {PageManager} from '../../pageManager';
import {expect} from '@playwright/test';
import {test, withLogin} from '../../test.fixtures';
import {getAudioFilePath, getTextFilePath, getVideoFilePath, shareAssetHelper} from '../../utils/asset.util';
import {getImageFilePath} from '../../utils/sendImage.util';
import {connectWithUser} from '../../utils/userActions';

test.describe('Reactions', () => {
  let userA: User;
  let userB: User;

  test.beforeEach(async ({createTeam, createUser}) => {
    userB = await createUser();
    const team = await createTeam('Test Team', {users: [userB]});
    userA = team.owner;
  });

  const likeCases = [
    {
      tc: '@TC-1527',
      title: 'link preview in 1:1',
      sendFromUserB: async (page: Page) => {
        const link = 'https://www.kaufland.de/';
        const userBPages = PageManager.from(page).webapp.pages;
        await userBPages.conversation().sendMessage(link);
      },
    },
    {
      tc: '@TC-1528',
      title: 'picture',
      sendFromUserB: async (page: Page) => {
        await shareAssetHelper(getImageFilePath(), page, page.getByRole('button', {name: 'Add picture'}));
      },
    },
    {
      tc: '@TC-1529',
      title: 'audio message',
      sendFromUserB: async (page: Page) => {
        await shareAssetHelper(getAudioFilePath(), page, page.getByRole('button', {name: 'Add file'}));
      },
    },
    {
      tc: '@TC-1530',
      title: 'video message',
      sendFromUserB: async (page: Page) => {
        await shareAssetHelper(getVideoFilePath(), page, page.getByRole('button', {name: 'Add file'}));
      },
    },
    {
      tc: '@TC-1532',
      title: 'shared file',
      sendFromUserB: async (page: Page) => {
        await shareAssetHelper(getTextFilePath(), page, page.getByRole('button', {name: 'Add file'}));
      },
    },
    {
      tc: '@TC-1536',
      title: 'message in 1:1',
      sendFromUserB: async (page: Page) => {
        const userBPages = PageManager.from(page).webapp.pages;
        await userBPages.conversation().sendMessage('Message from User B');
      },
    },
  ];

  for (const c of likeCases) {
    test(`Verify liking someone's ${c.title}`, {tag: [c.tc, '@regression']}, async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
      await c.sendFromUserB(userBPage);

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      const messageFromUserB = userAPages.conversation().getMessage({sender: userB});
      await expect(messageFromUserB).toBeVisible();

      await userAPages.conversation().reactOnMessage(messageFromUserB, 'heart');

      await expect(userAPages.conversation().getReactionOnMessage(messageFromUserB, 'heart')).toBeVisible();
    });
  }

  test("Verify liking someone's location", {tag: ['@TC-1533', '@regression']}, async ({createPage, api}) => {
    const [userAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;

    await test.step('Prerequisite: Send location via TestService', async () => {
      const {instanceId} = await api.testService.createInstance(
        userB.password,
        userB.email,
        'Test Service Device',
        false,
      );
      const conversationId = await api.conversation.getConversationWithUser(userB.token, getRequiredUserId(userA), {
        protocol: 'mls',
      });
      if (conversationId === undefined) throw new Error("Couldn't find MLS conversation of user B with user A");
      await api.testService.sendLocation(instanceId, conversationId, {
        locationName: 'Test Location',
        latitude: 52.5170365,
        longitude: 13.404954,
        zoom: 42,
      });
    });

    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    const messageWithLink = userAPages.conversation().getMessage({sender: userB});
    await userAPages.conversation().reactOnMessage(messageWithLink, 'heart');

    await expect(userAPages.conversation().getReactionOnMessage(messageWithLink, 'heart')).toBeVisible();
  });

  test('Verify liking an own text message', {tag: ['@TC-1534', '@regression']}, async ({createPage}) => {
    const [userAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;

    await userAPages.conversation().sendMessage('Message from User A');
    const messageUserA = userAPages.conversation().getMessage({sender: userA});
    await userAPages.conversation().reactOnMessage(messageUserA, 'heart');

    await expect(userAPages.conversation().getReactionOnMessage(messageUserA, 'heart')).toBeVisible();
  });

  test('Verify you cannot like a system message', {tag: ['@TC-1535', '@regression']}, async ({createPage}) => {
    const [userAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;

    const systemMessage = userAPages.conversation().systemMessages;
    await systemMessage.hover();

    const reactionButtons = systemMessage.getByRole('group').getByRole('button').first();
    await expect(reactionButtons).not.toBeVisible();
  });

  test('Verify likes are reset if you edited message', {tag: ['@TC-1538', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;
    const userBPages = PageManager.from(userBPage).webapp.pages;

    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
    await userBPages.conversation().sendMessage('Message from User B');

    const messageUserB = userAPages.conversation().getMessage({sender: userB});
    await userAPages.conversation().reactOnMessage(messageUserB, 'heart');

    const reaction = userAPages.conversation().getReactionOnMessage(messageUserB, 'heart');
    await expect(reaction).toBeVisible();

    await userBPages.conversation().editMessage(userBPages.conversation().getMessage({sender: userB}));
    await userBPages.conversation().sendMessage('Edited Message');
    const editedMessage = userAPages.conversation().getMessage({content: 'Edited Message'});
    await expect(editedMessage).toBeVisible();

    await expect(reaction).not.toBeVisible();
  });

  test(
    'Verify I can open like list by hovering the link in the tooltip of a reaction pill',
    {tag: ['@TC-1540', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
      await userBPages.conversation().sendMessage('Message from User B');

      const messageUserB = userAPages.conversation().getMessage({sender: userB});
      await userAPages.conversation().reactOnMessage(messageUserB, 'heart');

      const message = userBPages.conversation().getMessage({sender: userB});
      await userBPages.conversation().reactOnMessage(message, 'heart');

      const reaction = userAPages.conversation().getReactionOnMessage(messageUserB, 'heart');
      await reaction.hover();

      const tooltip = userAPage.getByRole('tooltip').filter({hasText: `${userA.fullName} reacted with`});
      await expect(tooltip).toBeVisible();
    },
  );

  test(
    'Verify locally deleted message can be liked by others',
    {tag: ['@TC-1543', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().sendMessage('Message to react to');

      const userBMessage = userBPages.conversation().getMessage({sender: userA});
      await userBPages.conversation().reactOnMessage(userBMessage, 'plus-one');

      const userAMessage = userAPages.conversation().getMessage({sender: userA});
      await userAPages.conversation().deleteMessage(userAMessage, 'Me');

      const reactionPill = userBPages.conversation().getReactionOnMessage(userBMessage, 'plus-one');
      await expect(reactionPill).toBeVisible();
    },
  );

  test(
    'Verify likes are reset if sender edits their message',
    {tag: ['@TC-1544', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().sendMessage('Message to react to');

      const userBMessage = userBPages.conversation().getMessage({sender: userA});
      await userBPages.conversation().reactOnMessage(userBMessage, 'plus-one');

      const userAMessage = userAPages.conversation().getMessage({sender: userA});
      const userAReaction = userAPages.conversation().getReactionOnMessage(userAMessage, 'plus-one');
      const userBReaction = userBPages.conversation().getReactionOnMessage(userBMessage, 'plus-one');
      await expect(userAReaction).toBeVisible();
      await expect(userBReaction).toBeVisible();

      await userAPages.conversation().editMessage(userAMessage);
      await expect(userAPages.conversation().messageInput).toContainText('Message to react to');
      await userAPages.conversation().sendMessage('Message without reaction');

      await expect(userAReaction).not.toBeAttached();
      await expect(userBReaction).not.toBeAttached();
    },
  );

  const toggleReactionCases = [
    {
      tc: '@TC-1548',
      title: 'I want to add/remove a reaction by clicking a reaction pill',
      emoji: 'heart',
    },
    {
      tc: '@TC-1549',
      title: 'I want to add/remove a reaction using emoji picker',
      emoji: 'joy',
    },
  ] as const;

  for (const c of toggleReactionCases) {
    test(c.title, {tag: [c.tc, '@regression']}, async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
      await userBPages.conversation().sendMessage('Message to react to');

      const messageInUserA = userAPages.conversation().getMessage({sender: userB});
      await userAPages.conversation().reactOnMessage(messageInUserA, c.emoji);

      const messageInUserB = userBPages.conversation().getMessage({sender: userB});
      await userBPages.conversation().reactOnMessage(messageInUserB, c.emoji);

      const reactionPill = userAPages.conversation().getReactionOnMessage(messageInUserA, c.emoji);

      await expect(reactionPill).toBeVisible();
      await expect(reactionPill).toHaveText('2');

      await reactionPill.click();
      await expect(reactionPill).toHaveText('1');

      await reactionPill.click();
      await expect(reactionPill).toHaveText('2');
    });
  }
});
