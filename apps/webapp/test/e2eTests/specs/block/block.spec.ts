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

import {connectWithUser, createGroup, sendConnectionRequest} from '../../utils/userActions';

/* ========== Block Utils ========== */
/**
 * Blocks a user from the conversation list
 * @param pageManager PageManager of the blocking user
 * @param userToBlock User object of the user to be blocked
 */
export async function blockUserFromConversationList(pageManager: PageManager, userToBlock: User): Promise<void> {
  const {pages, modals} = pageManager.webapp;

  const conversation = await pages.conversationList().getConversation(userToBlock.fullName).open();
  const contextMenu = await conversation.openContextMenu();
  await contextMenu.blockButton.click();
  await modals.confirm().actionButton.click();
}

/**
 * Blocks a user from their profile view (from a 1:1 conversation)
 * @param pageManager PageManager of the blocking user
 * @param userToBlock User object of the user to be blocked
 */
export async function blockUserFromProfileView(pageManager: PageManager): Promise<void> {
  const {pages, modals} = pageManager.webapp;
  await pages.conversation().clickConversationInfoButton();
  await pages.participantDetails().blockUser();
  await modals.confirm().actionButton.click();
}

/**
 * Blocks a user via the participant details in a group chat
 * Assumes that the group conversation is already open
 * @param pageManager PageManager of the blocking user
 * @param userToBlock User object of the user to be blocked
 */
export async function blockUserFromOpenGroupProfileView(pageManager: PageManager, userToBlock: User): Promise<void> {
  const {pages, modals} = pageManager.webapp;
  await pages.conversation().clickConversationTitle();
  await pages.conversationDetails().getParticipant(userToBlock.fullName).openDetails();
  await pages.participantDetails().blockUser();
  await modals.confirm().actionButton.click();
}

/* ==================================== */

test.describe('User Blocking', () => {
  test.describe('Block: User A and User B are NOT in the same team', () => {
    let userA: User;
    let userB: User;
    let userC: User;

    test.beforeEach(async ({createTeam, createUser}) => {
      userC = await createUser();
      const [teamA, teamB] = await Promise.all([createTeam('Team A', {users: [userC]}), createTeam('Team B')]);
      userA = teamA.owner;
      userB = teamB.owner;
    });

    test(
      'I want to cancel blocking a 1:1 conversation from conversation list',
      {tag: ['@TC-10908', '@regression']},
      async ({createPage}) => {
        // User B needs a client before User A can connect, otherwise they are still pending onboarding
        const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
        const userAPageManager = PageManager.from(userAPage);
        await sendConnectionRequest(userAPageManager, userB);
        const {pages: userAPages, modals: userAModals} = userAPageManager.webapp;

        // Preconditions: User B accepts the connection request
        const userBPages = PageManager.from(userBPage).webapp.pages;
        await userBPages.conversationList().openPendingConnectionRequest();
        await userBPages.connectRequest().clickConnectButton();

        // Step 1: User A opens conversation with User B
        const conversation = await userAPages
          .conversationList()
          .getConversation(userB.fullName, {protocol: 'mls'})
          .open();
        // Step 2: User A opens the options menu for user B
        const contextMenu = await conversation.openContextMenu();
        // Step 3: User A opens modal and clicks 'Block' button
        await contextMenu.blockButton.click();
        // Step 4: User A clicks 'Cancel' button
        await userAModals.confirm().cancelButton.click();
        // Step 5: Conversation is still present, and User A can open it
        await conversation.open();
        // Step 6: User A still can send message to User B
        await expect(userAPages.conversation().messageInput).toBeVisible();
      },
    );

    test(
      'Verify you can block a user who is not in your team',
      {tag: ['@TC-10909', '@regression']},
      async ({createPage}) => {
        const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
        await sendConnectionRequest(userAPage, userB);

        const {pages: userAPages, modals: userAModals} = PageManager.from(userAPage).webapp;
        const {pages: userBPages} = PageManager.from(userBPage).webapp;

        // Preconditions: User B accepts the connection request
        await userBPages.conversationList().openPendingConnectionRequest();
        await userBPages.connectRequest().clickConnectButton();

        // Step 1: User A and B have a 1:1 conversation
        const conversation = await userAPages
          .conversationList()
          .getConversation(userB.fullName, {protocol: 'mls'})
          .open();
        await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

        // Step 2: User A opens conversation info
        await userAPages.conversation().clickConversationInfoButton();
        // Step 3: User A clicks 'Block conversation' button
        await userAPages.conversationDetails().clickBlockConversationButton();
        // Step 4: User A clicks 'Confirm' button
        await userAModals.confirm().actionButton.click();
        // Step 5: User A cannot send message to User B
        await conversation.open();
        await expect(userAPages.conversation().messageInput).not.toBeVisible();
        // Step 6: User B cannot send message to User A
        await userBPages.conversation().sendMessage('Message after block');
        const message = userAPages.conversation().getMessage({sender: userB});
        await expect(message).not.toBeVisible();
        // Step 7: 'Blocked' chip is visible next to the name of User B in the conversation list
        await expect(conversation.blockedIndicator).toBeVisible();
        await expect(conversation.blockedIndicator).toHaveText('Blocked');

        // Step 8: Profile Picture of User B is replaced by 'blocked' picture
        const blockedIcon = conversation.userAvatar.locator('[data-uie-value="blocked"]');
        await expect(blockedIcon).toBeVisible();
      },
    );

    test(
      'Verify you still receive messages from blocked person in a group chat',
      {tag: ['@TC-10910', '@regression']},
      async ({createPage}) => {
        const [userAPageManager, userBPageManager] = await Promise.all([
          PageManager.from(createPage(withLogin(userA))),
          PageManager.from(createPage(withLogin(userB))),
        ]);
        const [userAPages, userBPages] = [userAPageManager, userBPageManager].map(pm => {
          return pm.webapp.pages;
        });

        // Preconditions: User B accepts the connection request
        await sendConnectionRequest(userAPageManager, userB);
        await userBPages.conversationList().openPendingConnectionRequest();
        await userBPages.connectRequest().clickConnectButton();

        const conversationName = 'GroupConversation';

        await expect(userAPages.conversationList().getConversation(userB.fullName)).toBeAttached();
        await expect(userBPages.conversationList().getConversation(userA.fullName)).toBeAttached();
        await createGroup(userAPages, conversationName, [userB]);

        await test.step('Step 1: User B sends message to group chat with User A', async () => {
          await userBPages.conversationList().getConversation(conversationName).open();
          await userBPages.conversation().sendMessage('message before block');
        });

        await test.step('Step 2: User A blocks User B from group conversation', async () => {
          // Ensures User A is in the group before blocking
          await userAPages.conversationList().getConversation(conversationName).open();
          await blockUserFromOpenGroupProfileView(userAPageManager, userB);
        });

        await test.step('Step 3: User B writes second message to the group chat after being blocked by User A', async () => {
          await userBPages.conversationList().getConversation(conversationName).open();
          await userBPages.conversation().sendMessage('message after block');
        });

        await test.step('Step 4: User A receives message from User B in Group Chat even though User B is blocked', async () => {
          await userAPages.conversationList().getConversation(conversationName).open();
          await expect(userAPages.conversation().messages).toHaveCount(2);
        });
      },
    );

    test(
      'Verify you can unblock user from 1on1 conversation details',
      {tag: ['@TC-10911', '@regression']},

      async ({createPage}) => {
        const [userAPageManagerInstance, userBPageManagerInstance] = await Promise.all([
          PageManager.from(createPage(withLogin(userA))),
          PageManager.from(createPage(withLogin(userB))),
        ]);
        await sendConnectionRequest(userAPageManagerInstance, userB);

        const {pages: userAPages, modals: userAModals} = userAPageManagerInstance.webapp;
        const {pages: userBPages} = userBPageManagerInstance.webapp;

        // Preconditions: User B accepts the connection request
        await userBPages.conversationList().openPendingConnectionRequest();
        await userBPages.connectRequest().clickConnectButton();

        // Step 1: User A and B have a 1:1 conversation
        const conversation = await userAPages
          .conversationList()
          .getConversation(userB.fullName, {protocol: 'mls'})
          .open();
        // Step 2: User A blocks User B
        await blockUserFromProfileView(userAPageManagerInstance);
        await expect(userAPages.conversation().messageInput).toBeHidden();
        // Step 3: User A unblocks User B from Conversation Details Options
        const contextMenu = await conversation.openContextMenu();
        await contextMenu.unblockButton.click();
        await userAModals.confirm().clickAction();
        // Step 4: User A send message to User B
        await conversation.open();
        await userAPages.conversation().sendMessage('Message after unblock');
        // Step 5: User B receives message from User A
        await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
        await expect(userBPages.conversation().messages).toHaveCount(1);
        // Step 6: User B writes message to User A
        await userBPages.conversation().sendMessage('Message after being unblocked');
        // Step 7: User A receives message from User B
        const message = userAPages.conversation().getMessage({sender: userB});
        await expect(message).toContainText('Message after being unblocked');
      },
    );

    test(
      'Verify you cannot add a person who blocked you to a group chat',
      {tag: ['@TC-10912', '@regression']},
      async ({createPage}) => {
        // User B and User C need a client before User A can connect, otherwise they are still pending onboarding
        const [userAPageManagerInstance, userBPage] = await Promise.all([
          PageManager.from(createPage(withLogin(userA))),
          createPage(withLogin(userB)),
          createPage(withLogin(userC)),
        ]);
        await sendConnectionRequest(userAPageManagerInstance, userB);
        await connectWithUser(userAPageManagerInstance, userC);
        const {pages: userAPages, modals: userAModals} = userAPageManagerInstance.webapp;

        const conversationName = 'Group Conversation';

        // Preconditions: User B accepts the connection request
        const userBPageManagerInstance = PageManager.from(userBPage);
        const userBPages = userBPageManagerInstance.webapp.pages;
        await userBPages.conversationList().openPendingConnectionRequest();
        await userBPages.connectRequest().clickConnectButton();

        // Step 1: User B blocks User A
        await test.step('User B blocks User A', async () => {
          // Open the conversation with User C to prevent the "Wire cannot open this conversation" modal
          await userAPages.conversationList().getConversation(userC.fullName).open();
          await blockUserFromConversationList(userBPageManagerInstance, userA);
        });

        // Step 2: User A wants to add B to a group chat after being blocked by User B
        await test.step('Users A tries to add B to a group', async () => {
          await userAPages.conversationList().clickCreateGroup();
          await userAPages.groupCreation().setGroupName(conversationName);
          await userAPages.groupCreation().selectGroupMembers(userB.username);
          await userAPages.groupCreation().clickCreateGroupButton();

          // Modal 'modalConversationNotConnectedMessageOne' is visible
          // to ensure User A cannot add B to group conversation
          await expect(userAModals.acknowledge().modal).toBeVisible();
        });
      },
    );

    // TODO: blocked due to Bug-Report [WPB-22119]
    // User B still sees pending connection request even though User A blocked him
    test.skip(
      'Verify you can block a user you sent a connection request from conversation list',
      {tag: ['@TC-10913', '@regression']},
      async ({createPage}) => {
        const userAPageManagerInstance = await PageManager.from(createPage(withLogin(userA)));
        await sendConnectionRequest(userAPageManagerInstance, userB);

        // Preconditions: User B does not accept connection request
        const userBPages = (await PageManager.from(createPage(withLogin(userB)))).webapp.pages;

        // Step 2: User A blocks User B from conversation list
        await blockUserFromConversationList(userAPageManagerInstance, userB);
        // Step 3: User B does not see Connection Request from User A
        await expect(userBPages.conversationList().pendingConnectionRequest).not.toBeVisible();
      },
    );

    test(
      'Verify you can unblock someone from conversation list options',
      {tag: ['@TC-10914', '@regression']},
      async ({createPage}) => {
        // User B and User C need a client before User A can connect, otherwise they are still pending onboarding
        const [userAPageManagerInstance, userBPage] = await Promise.all([
          PageManager.from(createPage(withLogin(userA))),
          createPage(withLogin(userB)),
          createPage(withLogin(userC)),
        ]);
        await sendConnectionRequest(userAPageManagerInstance, userB);
        await connectWithUser(userAPageManagerInstance, userC);
        const {pages: userAPages, modals: userAModals, components: userAComponents} = userAPageManagerInstance.webapp;

        // Preconditions: User B accepts the connection request
        const userBPages = PageManager.from(userBPage).webapp.pages;
        await userBPages.conversationList().openPendingConnectionRequest();
        await userBPages.connectRequest().clickConnectButton();

        await test.step('User A blocks User B', async () => {
          await userAPages.conversationList().getConversation(userC.fullName).open();
          await blockUserFromConversationList(userAPageManagerInstance, userB);
        });

        await test.step('User A unblocks User B from Search List', async () => {
          await userAComponents.conversationSidebar().clickConnectButton();
          await userAPages.startUI().searchInput.fill(userB.username);
          await userAPages.startUI().selectUsers(userB.username);
          await userAModals.userProfile().unblockButton.click();
          await userAModals.confirm().clickAction();
        });

        await test.step('User B receives message sent by User A', async () => {
          await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
          await userAPages.conversation().sendMessage('Message after unblocking');
          await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
          await expect(userBPages.conversation().messages).toHaveCount(1);
        });

        await test.step('User A receives message sent by User B', async () => {
          await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();
          await userBPages.conversation().sendMessage('Message after being unblocked');
          await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
          const message = userAPages.conversation().getMessage({sender: userB});
          await expect(message).toContainText('Message after being unblocked');
        });
      },
    );
  });

  test.describe('Block: User A and User B are in the same team', () => {
    let userA: User;
    let userB: User;

    test.beforeEach(async ({createTeam, createUser}) => {
      userB = await createUser();
      const team = await createTeam('Test Team', {users: [userB]});
      userA = team.owner;
    });

    test(
      'Verify you can not block a user from your team',
      {tag: ['@TC-10915', '@regression']},
      async ({createPage}) => {
        const [userAPageManager] = await Promise.all([
          PageManager.from(createPage(withLogin(userA))),
          createPage(withLogin(userB)),
        ]);
        await connectWithUser(userAPageManager, userB);
        const userAPages = userAPageManager.webapp.pages;

        // Step 1: User A opens conversation with User B
        const conversation = await userAPages.conversationList().getConversation(userB.fullName).open();

        // Step 2: User A opens the options menu for user B
        const contextMenu = await conversation.openContextMenu();

        // Step 3: Block conversation button is not visible for team members
        await expect(contextMenu.blockButton).not.toBeAttached();
      },
    );
  });
});
