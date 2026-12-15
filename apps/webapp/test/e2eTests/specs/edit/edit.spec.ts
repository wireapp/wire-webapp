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
import {test, withLogin} from '../../test.fixtures';
import {connectWithUser, createGroup} from '../../utils/userActions';

test.describe('Edit', () => {
  let userA: User;
  let userB: User;

  test.beforeEach(async ({createTeam, createUser}) => {
    userB = await createUser();
    const team = await createTeam('Test Team', {users: [userB]});
    userA = team.owner;
  });

  test('I can edit my message in 1:1', {tag: ['@TC-679', '@regression']}, async ({createPage}) => {
    const [page] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(page, userB);

    const {pages} = PageManager.from(page).webapp;
    await pages.conversation().sendMessage('Test Message');

    const message = pages.conversation().getMessage({sender: userA});
    await expect(message).toContainText('Test Message');

    await pages.conversation().editMessage(message);
    await expect(pages.conversation().messageInput).toContainText('Test Message');

    // Overwrite the text in the message input and send it
    await pages.conversation().sendMessage('Edited Message');
    await expect(message).toContainText('Edited Message');
  });

  test('I can edit my message in a group conversation', {tag: ['@TC-680', '@regression']}, async ({createPage}) => {
    const pages = (await PageManager.from(createPage(withLogin(userA)))).webapp.pages;
    await createGroup(pages, 'Test Group', [userB]);

    await pages.conversationList().getConversation('Test Group').open();
    await pages.conversation().sendMessage('Test Message');

    const message = pages.conversation().getMessage({sender: userA});
    await expect(message).toContainText('Test Message');

    await pages.conversation().editMessage(message);
    await expect(pages.conversation().messageInput).toContainText('Test Message');

    // Overwrite the text in the message input and send it
    await pages.conversation().sendMessage('Edited Message');
    await expect(message).toContainText('Edited Message');
  });

  test(
    'I see changed message if message was edited from another device',
    {tag: ['@TC-682', '@regression']},
    async ({createPage}) => {
      const [deviceAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(deviceAPage, userB);

      const deviceA = PageManager.from(deviceAPage).webapp.pages;

      // Device 2 is intentionally created after device 1 to ensure the history info warning is confirmed
      const deviceB = (await PageManager.from(createPage(withLogin(userA, {confirmNewHistory: true})))).webapp.pages;
      await deviceB.conversationList().getConversation(userB.fullName).open();

      await deviceA.conversation().sendMessage('Message from device 1');

      const messageOnDeviceA = deviceA.conversation().getMessage({sender: userA});
      const messageOnDeviceB = deviceB.conversation().getMessage({sender: userA});
      await expect(messageOnDeviceA).toContainText('Message from device 1');
      await expect(messageOnDeviceB).toContainText('Message from device 1');

      await deviceA.conversation().editMessage(messageOnDeviceA);
      await expect(deviceA.conversation().messageInput).toContainText('Message from device 1');
      await deviceA.conversation().sendMessage('Updated message from device 1');

      await expect(messageOnDeviceA).toContainText('Updated message from device 1');
      await expect(messageOnDeviceB).toContainText('Updated message from device 1');
    },
  );

  test('I cannot edit another users message', {tag: ['@TC-683', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;
    const userBPages = PageManager.from(userBPage).webapp.pages;

    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
    await userAPages.conversation().sendMessage('Test Message');

    const message = userBPages.conversation().getMessage({sender: userA});
    await expect(message).toContainText('Test Message');

    const messageOptions = await userBPages.conversation().openMessageOptions(message);
    await expect(messageOptions).not.toContainText('Edit');
  });

  test(
    'I can edit my last message by pressing the up arrow key',
    {tag: ['@TC-686', '@regression']},
    async ({createPage}) => {
      const [page] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(page, userB);

      const pages = PageManager.from(page).webapp.pages;

      await pages.conversation().sendMessage('Test Message');
      await expect(pages.conversation().getMessage({content: 'Test Message'})).toBeVisible();

      await pages.conversation().messageInput.press('ArrowUp');
      await expect(pages.conversation().messageInput).toContainText('Test Message');
    },
  );

  test(
    'Editing a message does not create unread dot on receiver side',
    {tag: ['@TC-690', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await test.step('Create group as second conversation', async () => {
        // We need to create a second conversation in order to switch to it to ensure the unread marker can be shown on the not open conversation
        await createGroup(userAPages, 'Test Group', [userB]);
        await userBPages.conversationList().getConversation('Test Group').open();
      });

      await test.step('Send message from user A to B', async () => {
        await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
        await userAPages.conversation().sendMessage('Test Message');
      });

      await test.step('Check user B has a unread conversation with A containing the sent message', async () => {
        const conversation = userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'});
        await expect(conversation.unreadIndicator).toBeVisible();

        await conversation.open();
        await expect(conversation).toContainText('Test Message');
        await expect(conversation.unreadIndicator).not.toBeVisible();
      });

      await test.step("Open group conversation to ensure new messages won't be read immediately", async () => {
        await userBPages.conversationList().getConversation('Test Group').open();
        await expect(userBPages.conversation().conversationTitle).toHaveText('Test Group');
      });

      await test.step('Change message sent by A', async () => {
        const message = userAPages.conversation().getMessage({sender: userA});
        await userAPages.conversation().editMessage(message);
        await expect(userAPages.conversation().messageInput).toContainText('Test Message');
        await userAPages.conversation().sendMessage('Edited Message');
      });

      await test.step('Check B received the updated message without marking the conversation as unread', async () => {
        const conversation = userBPages.conversationList().getConversation(userA.fullName);
        await expect(conversation.unreadIndicator).not.toBeVisible();

        await conversation.open();
        await expect(userBPages.conversation().getMessage({sender: userA})).toContainText('Edited Message');
      });
    },
  );

  test(
    'I can see the changed message was edited from another user',
    {tag: ['@TC-692', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      await userAPages.conversation().sendMessage('Test');
      const sentMessage = userAPages.conversation().getMessage({sender: userA});
      await expect(sentMessage).toBeVisible();

      const receivedMessage = userBPages.conversation().getMessage({sender: userA});
      await expect(receivedMessage).toContainText('Test');

      await userAPages.conversation().editMessage(sentMessage);
      await expect(userAPages.conversation().messageInput).toContainText('Test');
      await userAPages.conversation().sendMessage('Edited');

      await expect(receivedMessage).toContainText('Edited');
    },
  );

  test(
    'I want to see the last edited text including a timestamp in message detail view if the message has been edited',
    {tag: ['@TC-3563', '@regression']},
    async ({createPage}) => {
      const pages = await PageManager.from(createPage(withLogin(userA))).then(pm => {
        return pm.webapp.pages;
      });
      await createGroup(pages, 'Test Group', [userB]); // The message detail view is only available for group conversations

      await pages.conversationList().getConversation('Test Group').open();
      await pages.conversation().sendMessage('Test message');

      const message = pages.conversation().getMessage({sender: userA});
      await pages.conversation().openMessageDetails(message);

      const timeEdited = pages.messageDetails().timeEdited;
      await expect(timeEdited).not.toBeAttached();

      await pages.conversation().editMessage(message);
      await expect(pages.conversation().messageInput).toContainText('Test message');
      await pages.conversation().sendMessage('Edited message');

      await expect(timeEdited).toBeVisible();
      await expect(timeEdited).toContainText(/^Edited:/);
    },
  );
});
