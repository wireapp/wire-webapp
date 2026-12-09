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

import {Locator} from 'playwright-core';
import {User} from '../../data/user';
import {PageManager} from '../../pageManager';
import {expect} from '@playwright/test';
import {test, withLogin} from '../../test.fixtures';
import {connectWithUser} from '../../utils/userActions';

test.describe('Markdown', () => {
  let userA: User;
  let userB: User;

  test.beforeEach(async ({createTeam, createUser}) => {
    userB = await createUser();
    const team = await createTeam('Test Team', {users: [userB]});
    userA = team.owner;
  });

  test(
    'I want to paste text with CRLF (carriage return/ line feed) characters in the message',
    {tag: ['@regression', '@TC-11735']},
    async ({createPage}) => {
      const [userAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      await userAPages.conversationList().getConversation(userB.fullName).open();

      const messageInput = userAPages.conversation().messageInput;
      await messageInput.click();
      await userAPage.evaluate(async pastedText => {
        await navigator.clipboard.writeText(pastedText);
      }, 'first line\r\nsecond line');
      await messageInput.press('ControlOrMeta+v');

      await expect(messageInput).toContainText('first line');
      await expect(messageInput).toContainText('second line');

      const actualEditorText = await messageInput.evaluate((element: HTMLElement): string => {
        return element.innerText;
      });
      const expectedEditorText = 'first line\nsecond line';

      expect(actualEditorText).toBe(expectedEditorText);
    },
  );

  test(
    'I want to paste text with HTML code in the message',
    {tag: ['@regression', '@TC-11736']},
    async ({createPage}) => {
      const [userAPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      await userAPages.conversationList().getConversation(userB.fullName).open();

      const messageInput = userAPages.conversation().messageInput;
      await messageInput.click();
      await userAPage.evaluate(
        async clipboardContents => {
          const clipboardItem = new ClipboardItem({
            'text/html': new Blob([clipboardContents.html], {type: 'text/html'}),
            'text/plain': new Blob([clipboardContents.plainText], {type: 'text/plain'}),
          });

          await navigator.clipboard.write([clipboardItem]);
        },
        {
          html: '<p><strong>Pasted bold</strong> <a href="https://wire.com">Wire</a></p><ul><li>first</li><li>second</li></ul>',
          plainText: 'Pasted bold Wire\nfirst\nsecond',
        },
      );
      await messageInput.press('ControlOrMeta+v');

      await expect(messageInput.locator('strong')).toHaveText('Pasted bold');
      await expect(messageInput.locator('a')).toHaveAttribute('href', 'https://wire.com/');
      await expect(messageInput.locator('a')).toHaveText('Wire');
      await expect(messageInput.locator('ul')).toHaveCount(1);
      await expect(messageInput.locator('li')).toHaveText(['first', 'second']);
    },
  );

  [
    {
      description: 'I want to write a bold message',
      tag: '@TC-1313',
      message: '**Bold Message from User A**',
      getSelector: (locator: Locator) => {
        return locator.getByRole('strong');
      },
      expectedText: 'Bold Message from User A',
    },
    {
      description: 'I want to write strikethrough message',
      tag: '@TC-9481',
      message: '~~Strikethrough Message from User A~~',
      getSelector: (locator: Locator) => {
        return locator.locator('s');
      },
      expectedText: 'Strikethrough Message from User A',
    },
    {
      description: 'I want to write a emphasized message',
      tag: '@TC-1314',
      message: '*Emphasized message from User A*',
      getSelector: (locator: Locator) => {
        return locator.getByRole('emphasis');
      },
      expectedText: 'Emphasized message from User A',
    },
    {
      description: 'I want to write a code message',
      tag: '@TC-1315',
      message: '`Code message from User A`',
      getSelector: (locator: Locator) => {
        return locator.getByRole('code');
      },
      expectedText: 'Code message from User A',
    },
  ].forEach(({description, tag, message, getSelector, expectedText}) => {
    test(description, {tag: [tag, '@regression']}, async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().sendTypedMessage(message);

      for (const pages of [userAPages, userBPages]) {
        const message = pages.conversation().getMessage({sender: userA});
        await expect(message).toBeVisible();
        await expect(getSelector(message)).toHaveText(expectedText);
      }
    });
  });

  test(
    'I want to paste link with "_" symbol in it and verify that it opens correct URL',
    {tag: ['@TC-9482', '@regression']},
    async ({createPage}) => {
      const targetUrl = 'https://example.com/test_path_with_underscores';
      const [userAPageManager] = await Promise.all([
        PageManager.from(createPage(withLogin(userA))),
        createPage(withLogin(userB)),
      ]);
      await connectWithUser(userAPageManager, userB);

      const {pages, modals} = userAPageManager.webapp;

      await pages.conversationList().getConversation(userB.fullName).open();
      await pages.conversation().sendTypedMessage(targetUrl);

      const message = pages.conversation().getMessage({sender: userA});
      const link = message.getByRole('link', {name: targetUrl});

      await expect(link).toHaveAttribute('href', targetUrl);

      const newPagePromise = userAPageManager.getContext().waitForEvent('page');
      await link.click();
      await modals.confirm().clickAction();
      const newPage = await newPagePromise;

      await expect(newPage).toHaveURL(targetUrl);
    },
  );

  test('I want to write a long code message', {tag: ['@TC-1316', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;
    const userBPages = PageManager.from(userBPage).webapp.pages;

    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

    const longCodeMessage = '```\nconst a = 5;\nconst b = 10;\nconsole.log(a + b);\n```';
    await userAPages.conversation().sendMessage(longCodeMessage);

    for (const pages of [userAPages, userBPages]) {
      const message = pages.conversation().getMessage({sender: userA});
      await expect(message).toBeVisible();
      await expect(message.getByRole('code')).toContainText('const a = 5; const b = 10;');
    }
  });

  test('I want to write a mixed markdown message', {tag: ['@TC-1317', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;
    const userBPages = PageManager.from(userBPage).webapp.pages;

    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
    await userAPages.conversation().sendTypedMessage('**Bold**, *Italic* and `Code`');

    for (const pages of [userAPages, userBPages]) {
      const message = pages.conversation().getMessage({sender: userA});
      await expect(message).toBeVisible();
      await expect(message.getByRole('strong')).toContainText('Bold');
      await expect(message.getByRole('emphasis')).toContainText('Italic');
      await expect(message.getByRole('code')).toContainText('Code');
    }
  });

  test('I want to edit a markdown message', {tag: ['@TC-1318', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);

    const userAPages = PageManager.from(userAPage).webapp.pages;
    const userBPages = PageManager.from(userBPage).webapp.pages;

    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
    await userAPages.conversation().sendTypedMessage('Start **Bold** Message');

    const sentMessageA = userAPages.conversation().getMessage({sender: userA});
    const sentMessageB = userBPages.conversation().getMessage({sender: userA});

    await expect(sentMessageA.getByRole('strong')).toHaveText('Bold');
    await expect(sentMessageB.getByRole('strong')).toHaveText('Bold');

    await userAPages.conversation().editMessage(sentMessageA);
    await expect(userAPages.conversation().messageInput).toContainText('Start Bold Message');

    await userAPages.conversation().sendTypedMessage('Edited to *Italic* Message');

    for (const message of [sentMessageA, sentMessageB]) {
      await expect(message).toContainText('Edited to Italic Message');
      await expect(message.getByRole('emphasis')).toHaveText('Italic');
      await expect(message.getByRole('strong')).not.toBeVisible();
    }
  });

  test(
    'I want to write a url with markdown (Mixed with text)',
    {tag: ['@TC-1319', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      const linkText = 'Wire Website';
      const url = 'https://wire.com';
      await userAPages.conversation().sendTypedMessage(`Visit [${linkText}](${url}) for book a demo`);

      for (const pages of [userAPages, userBPages]) {
        const message = pages.conversation().getMessage({sender: userA});
        await expect(message).toBeVisible();
        await expect(message).toContainText(`Visit ${linkText} for book a demo`);

        const linkLocator = message.getByRole('link', {name: linkText});
        await expect(linkLocator).toHaveAttribute('href', url);
      }
    },
  );
});
