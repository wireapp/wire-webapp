import {User} from '../../data/user';
import {PageManager} from '../../pageManager';
import {interceptNotifications} from '../../utils/mockNotifications.util';
import {expect} from '@playwright/test';
import {test, withLogin} from '../../test.fixtures';
import {connectWithUser, createGroup, sendConnectionRequest} from '../../utils/userActions';
import {getAudioFilePath, getTextFilePath, getVideoFilePath, shareAssetHelper} from '../../utils/asset.util';
import {getImageFilePath} from '../../utils/sendImage.util';

test.describe('Notifications', () => {
  let userA: User;
  let userB: User;

  test.beforeEach(async ({createTeam, createUser}) => {
    userB = await createUser();
    const team = await createTeam('Test Team', {users: [userB]});
    userA = team.owner;
  });

  test('I want to receive notifications for mentions', {tag: ['@TC-3499', '@regression']}, async ({createPage}) => {
    const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
    await connectWithUser(userAPage, userB);
    const userAPages = PageManager.from(userAPage).webapp.pages;

    // Start intercepting notifications
    const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

    // Send message from A to B in 1on1 conversation
    await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
    await userAPages.conversation().sendMessageWithUserMention(userB.fullName, 'Hello');

    // Check the notifications B received to contain the message from A
    await expect
      .poll(() => {
        return getUserBNotifications();
      })
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            title: userA.fullName,
            body: `Mention: @${userB.fullName} Hello`,
          }),
        ]),
      );
  });

  // WPB-21966 - This test is currently broken as the user receives notifications even for archived conversations
  test.fixme(
    'I should not receive notifications for archived conversations',
    {tag: ['@TC-8760', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const {pages: userBPages, components: userBComponents} = PageManager.from(userBPage).webapp;

      // Start intercepting notifications
      const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

      // Archive conversation for user B
      const conversation = await userBPages
        .conversationList()
        .getConversation(userA.fullName, {protocol: 'mls'})
        .open();
      const contextMenu = await conversation.openContextMenu();
      await contextMenu.archiveButton.click();

      // Send message from A to B in 1on1 conversation
      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().sendMessage('Hello');

      // Open the archived conversation and ensure the message was received
      await userBComponents.conversationSidebar().clickArchive();
      await conversation.open();
      await expect(userBPages.conversation().getMessage({sender: userA})).toBeVisible();

      // Check that B did not receive any more notifications
      await expect
        .poll(() => {
          return getUserBNotifications();
        })
        .toHaveLength(0);
    },
  );

  test(
    'I want to mute 1on1 conversations via recent view',
    {tag: ['@TC-1437', '@regression']},
    async ({createPage}) => {
      const [page] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(page, userB);
      const pages = PageManager.from(page).webapp.pages;

      const conversation = await pages.conversationList().getConversation(userB.fullName).open();
      const contextMenu = await conversation.openContextMenu();
      await contextMenu.notificationsButton.click();
      await pages.conversationDetails().selectNotificationsLevel('Nothing');

      await expect(conversation.mutedIndicator).toBeVisible();
    },
  );

  test(
    'I want to unmute 1on1 conversations via recent view',
    {tag: ['@TC-1438', '@regression']},
    async ({createPage}) => {
      const [page] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(page, userB);
      const pages = PageManager.from(page).webapp.pages;

      const conversation = pages.conversationList().getConversation(userB.fullName);

      await test.step('Mute conversation', async () => {
        const contextMenu = await conversation.openContextMenu();
        await contextMenu.notificationsButton.click();
        await pages.conversationDetails().selectNotificationsLevel('Nothing');

        await expect(conversation.mutedIndicator).toBeVisible();
      });

      await test.step('Unmute conversation', async () => {
        const contextMenu = await conversation.openContextMenu();
        await contextMenu.notificationsButton.click();
        await pages.conversationDetails().selectNotificationsLevel('Everything');

        await expect(conversation.mutedIndicator).not.toBeVisible();
      });
    },
  );

  [
    {testId: '@TC-1439', conversationType: 'group'} as const,
    {testId: '@TC-1440', conversationType: '1on1'} as const,
  ].forEach(({testId, conversationType}) => {
    test(
      `I want to mute the ${conversationType} conversation via conversation details`,
      {tag: [testId, '@regression']},
      async ({createPage}) => {
        const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
        await connectWithUser(userAPage, userB);

        const userAPages = PageManager.from(userAPage).webapp.pages;
        const userBPages = PageManager.from(userBPage).webapp.pages;
        await createGroup(userAPages, 'Test Group', [userB]);

        // Depending on the current test case mute either the group or the 1on1
        await userBPages
          .conversationList()
          .getConversation(conversationType === 'group' ? 'Test Group' : userA.fullName)
          .open();
        await userBPages.conversation().clickConversationInfoButton();
        await expect(userBPages.conversationDetails().notificationsButton).toContainText('Everything');

        // Verify the changed setting is reflected
        await userBPages.conversationDetails().setNotifications('Nothing');
        await expect(userBPages.conversationDetails().notificationsButton).toContainText('Nothing');

        // Start intercepting notifications for User B
        const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

        // User A sends a message to the muted conversation
        await userAPages
          .conversationList()
          .getConversation(conversationType === 'group' ? 'Test Group' : userB.fullName)
          .open();
        await userAPages.conversation().sendMessage('Test Message');
        await expect
          .poll(() => {
            return getUserBNotifications();
          })
          .toHaveLength(0);
      },
    );
  });

  test(
    'I want to see join button on muted conversation when someone is trying to call me',
    {tag: ['@TC-1443', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      // User B mutes the conversation with User A
      const conversation = await userBPages
        .conversationList()
        .getConversation(userA.fullName, {protocol: 'mls'})
        .open();
      const contextMenu = await conversation.openContextMenu();
      await contextMenu.notificationsButton.click();
      await userBPages.conversationDetails().selectNotificationsLevel('Nothing');

      // User A initiates a call to User B
      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().clickCallButton();

      // Verify that User B sees a "Join" button on the muted conversation
      await expect(conversation.joinCallButton).toBeVisible();
    },
  );

  test(
    'I should not receive notifications for muted 1:1 conversations',
    {tag: ['@TC-1444', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      // Open 1on1 conversation between users
      const userAConversation = await userAPages
        .conversationList()
        .getConversation(userB.fullName, {protocol: 'mls'})
        .open();
      const userBConversation = await userBPages
        .conversationList()
        .getConversation(userA.fullName, {protocol: 'mls'})
        .open();

      // User B mutes the conversation with User A via recent view
      const contextMenu = await userBConversation.openContextMenu();
      await contextMenu.notificationsButton.click();
      await userBPages.conversationDetails().selectNotificationsLevel('Nothing');

      // Create group and open it for user B so the message won't be read immediately
      await createGroup(userAPages, 'Test Group', [userB]);
      await userBPages.conversationList().getConversation('Test Group').open();

      // Start intercepting notifications for User B
      const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

      // User A sends message to User B and B received it
      await userAConversation.open();
      await userAPages.conversation().sendMessage('Test Message');
      await expect(userBConversation).toContainText('1 message');

      // Verify User B did not receive any notifications for the second message
      await expect
        .poll(() => {
          return getUserBNotifications();
        })
        .toHaveLength(0);
    },
  );

  test(
    "Verify notification for ephemeral messages does not contain the message, sender's name or image",
    {tag: ['@TC-1448', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;

      // Start intercepting notifications for User B
      const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

      // User A sends an ephemeral message
      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().enableSelfDeletingMessages();
      await userAPages.conversation().sendMessage('Ephemeral Message');

      // Verify User B receives a notification, but it does not contain the message or sender's name
      await expect
        .poll(() => {
          return getUserBNotifications();
        })
        .toEqual([expect.objectContaining({title: 'Someone', body: 'Sent a message'})]);
    },
  );

  type ExpectedNotification = {
    title: string;
    body: string;
    icon?: unknown;
  };

  (
    [
      {
        testId: '@TC-1450',
        title:
          "Sender name and a message are shown in notification when 'Show sender and message' item is selected in preferences",
        notificationPreference: 'Show sender and message',
        getExpectedNotifications: (conversationType: '1on1' | 'group'): ExpectedNotification[] => {
          const expectedTitle = conversationType === '1on1' ? userA.fullName : `${userA.fullName} in Test Group`;
          return [
            {title: expectedTitle, body: 'Test Message'},
            {title: expectedTitle, body: 'Pinged'},
            {title: expectedTitle, body: 'https://lidl.de'},
            {title: expectedTitle, body: 'Shared a picture'},
            {title: expectedTitle, body: 'Shared an audio message'},
            {title: expectedTitle, body: 'Shared a video'},
            {title: expectedTitle, body: 'Shared a file'},
          ];
        },
      },
      {
        testId: '@TC-1451',
        title: "No message content is written on notification when 'Show sender' item is selected in preferences",
        notificationPreference: 'Show sender',
        getExpectedNotifications: (conversationType: '1on1' | 'group'): ExpectedNotification[] => {
          const expectedTitle = conversationType === '1on1' ? userA.fullName : `${userA.fullName} in Test Group`;
          return [
            {title: expectedTitle, body: 'Sent a message'},
            {title: expectedTitle, body: 'Sent a message'},
            {title: expectedTitle, body: 'Sent a message'},
            {title: expectedTitle, body: 'Sent a message'},
            {title: expectedTitle, body: 'Sent a message'},
            {title: expectedTitle, body: 'Sent a message'},
            {title: expectedTitle, body: 'Sent a message'},
          ];
        },
      },
      {
        testId: '@TC-1452',
        title:
          "No sender name, profile image or message content is written on notification when choose 'Hide details' in preferences",
        notificationPreference: 'Hide details',
        getExpectedNotifications: (): ExpectedNotification[] => {
          return [
            // The default wire icon is called "notification.png", if it is set the users profile picture isn't shown
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
            {title: 'Someone', body: 'Sent a message', icon: expect.stringMatching(/notification\.png$/)},
          ];
        },
      },
      {
        testId: '@TC-1453',
        title: "No notification shown when selecting 'Off' in preferences",
        notificationPreference: 'Off',
        getExpectedNotifications: (): ExpectedNotification[] => {
          return [];
        },
      },
    ] as const
  ).forEach(({testId, title, notificationPreference, getExpectedNotifications}) => {
    test(title, {tag: [testId, '@regression']}, async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const {pages: userAPages, components: userAComponents} = PageManager.from(userAPage).webapp;
      const {pages: userBPages, components: userBComponents} = PageManager.from(userBPage).webapp;

      await test.step('User A uploads a profile picture which should not be shown in the notification', async () => {
        await userAComponents.conversationSidebar().preferencesButton.click();
        await userAPages.settings().accountButton.click();
        await userAPages.account().uploadProfilePicture(getImageFilePath());
        await userAComponents.conversationSidebar().allConversationsButton.click();
      });

      await test.step(`User B navigates to preferences and sets "${notificationPreference}"`, async () => {
        await userBComponents.conversationSidebar().clickPreferencesButton();
        await userBPages.settings().optionsButton.click();
        await userBPages.options().setNotifications(notificationPreference);
      });

      // Start intercepting notifications for User B
      const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

      for (const conversation of ['1on1', 'group'] as const) {
        await test.step(`User A opens the ${conversation} conversation`, async () => {
          if (conversation === '1on1') {
            await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
          } else {
            await createGroup(userAPages, 'Test Group', [userB]);
            await userAPages.conversationList().getConversation('Test Group').open();
          }
        });

        await test.step('User A sends a text message, ping, link, picture, audio, video and file to User B', async () => {
          await userAPages.conversation().sendMessage('Test Message');
          await userAPages.conversation().sendPing();
          await userAPages.conversation().sendMessage('https://lidl.de');
          await shareAssetHelper(getImageFilePath(), userAPage, userAPage.getByRole('button', {name: 'Add picture'}));
          await shareAssetHelper(getAudioFilePath(), userAPage, userAPage.getByRole('button', {name: 'Add file'}));
          await shareAssetHelper(getVideoFilePath(), userAPage, userAPage.getByRole('button', {name: 'Add file'}));
          await shareAssetHelper(getTextFilePath(), userAPage, userAPage.getByRole('button', {name: 'Add file'}));
        });

        await test.step('UserB should have received a notification for each message', async () => {
          const expectedNotifications = getExpectedNotifications(conversation).map(notification => {
            return expect.objectContaining(notification);
          });
          await expect
            .poll(() => {
              return getUserBNotifications();
            })
            .toEqual(expectedNotifications.length ? expect.arrayContaining(expectedNotifications) : []);
        });
      }
    });
  });

  test(
    'Verify I can click ping notification while other conversation is opened',
    {tag: ['@TC-1455', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await createGroup(userBPages, 'Test Group', [userA]);
      await userBPages.conversationList().getConversation('Test Group').open();

      // Start intercepting notifications
      const {clickNotification} = await interceptNotifications(userBPage);

      // User A pings User B
      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().sendPing();

      await clickNotification({title: userA.fullName, body: 'Pinged'});

      // After clicking the notification B should show the 1on1 conversation instead of the group
      await expect(userBPages.conversation().conversationTitle).toContainText(userA.fullName);
    },
  );

  test(
    'Verify I can click calling notification while other conversation is opened',
    {tag: ['@TC-1456', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await createGroup(userBPages, 'Test Group', [userA]);
      await userBPages.conversationList().getConversation('Test Group').open();

      const {clickNotification} = await interceptNotifications(userBPage);

      // User A initiates a call to User B
      await userAPages.conversationList().getConversation(userB.fullName, {protocol: 'mls'}).open();
      await userAPages.conversation().clickCallButton();

      // Verify user B receives the call
      await expect(userBPages.calling().acceptCallButton).toBeVisible();

      // User B clicks the calling notification
      await clickNotification({title: userA.fullName, body: 'Calling'});

      // Verify clicking the notification opens the calls conversation
      await expect(userBPages.conversation().conversationTitle).toContainText(userA.fullName);
    },
  );

  test(
    'Verify clicking a notification of a group conversation opens this conversation',
    {tag: ['@TC-1458', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await createGroup(userAPages, 'Test Group', [userB]);
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      // Start intercepting notifications
      const {clickNotification} = await interceptNotifications(userBPage);

      // User A sends message in group
      await userAPages.conversationList().getConversation('Test Group').open();
      await userAPages.conversation().sendMessage('Test Message');

      await clickNotification({title: `${userA.fullName} in Test Group`, body: 'Test Message'});

      // After clicking the notification B should show the 1on1 conversation instead of the group
      await expect(userBPages.conversation().conversationTitle).toContainText('Test Group');
    },
  );

  test(
    'Verify I see notification when someone creates a group',
    {tag: ['@TC-1459', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      const {getNotifications} = await interceptNotifications(userBPage);

      const groupName = 'Test Group';
      await createGroup(userAPages, groupName, [userB]);

      // Verify User B receives a notification about the new group
      await expect
        .poll(() => {
          return getNotifications();
        })
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              title: `${userA.fullName} in ${groupName}`,
              body: expect.stringContaining(`${userA.fullName} started a conversation`),
            }),
          ]),
        );
    },
  );

  test(
    'Verify I see notification when group name is changed',
    {tag: ['@TC-1461', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      // User A creates a group with User B
      const originalGroupName = 'Original Group Name';
      const newGroupName = 'New Group Name';
      await createGroup(userAPages, originalGroupName, [userB]);

      // Start intercepting notifications for User B
      const {getNotifications: getUserBNotifications} = await interceptNotifications(userBPage);

      // User A opens ConversationDetailsPage and changes the group name
      await userAPages.conversationList().getConversation(originalGroupName).open();
      await userAPages.conversation().clickConversationInfoButton();
      await userAPages.conversationDetails().changeConversationName(newGroupName);

      // Verify User B receives a notification about the group name change
      await expect
        .poll(() => {
          return getUserBNotifications();
        })
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              title: `${userA.fullName} in ${newGroupName}`, // Assuming the new group name is in the title
              body: `${userA.fullName} renamed the conversation to ${newGroupName}`,
            }),
          ]),
        );
    },
  );

  test(
    'Verify I see notification when I receive a connection request',
    {tag: ['@TC-1462', '@regression']},
    async ({createPage, createUser}) => {
      // Create User C as member outside the team
      const userC = await createUser();

      // Users A and C are created, but not connected for this test
      const [userAPage, userCPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userC))]);
      const userAPageManager = PageManager.from(userAPage);

      // Start intercepting notifications for User C
      const {getNotifications} = await interceptNotifications(userCPage);

      // User A sends a connection request to User C
      await sendConnectionRequest(userAPageManager, userC);

      // Verify User C receives a notification about the connection request
      await expect
        .poll(() => {
          return getNotifications();
        })
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              title: userA.fullName,
              body: 'Wants to connect',
            }),
          ]),
        );
    },
  );

  test(
    'Verify I see notification when image is sent to group conversation',
    {tag: ['@TC-1464', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      const groupName = 'Image Group';
      await createGroup(userAPages, groupName, [userB]);
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      // Start intercepting notifications for User B
      const {getNotifications} = await interceptNotifications(userBPage);

      // User A sends an image to the group conversation
      await userAPages.conversationList().getConversation(groupName).open();
      await shareAssetHelper(getImageFilePath(), userAPage, userAPage.getByRole('button', {name: 'Add picture'}));

      await expect
        .poll(() => {
          return getNotifications();
        })
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              title: `${userA.fullName} in ${groupName}`,
              body: 'Shared a picture',
            }),
          ]),
        );
    },
  );

  test(
    'Verify I see notification when someone changes the timer',
    {tag: ['@TC-1466', '@regression']},
    async ({createPage}) => {
      const [userAPage, userBPage] = await Promise.all([createPage(withLogin(userA)), createPage(withLogin(userB))]);
      await connectWithUser(userAPage, userB);

      const userAPages = PageManager.from(userAPage).webapp.pages;
      const userBPages = PageManager.from(userBPage).webapp.pages;

      await createGroup(userAPages, 'Test Group', [userB]);
      await userBPages.conversationList().getConversation(userA.fullName, {protocol: 'mls'}).open();

      const {getNotifications} = await interceptNotifications(userBPage);

      // User A changes the conversation timer to 10 seconds
      await userAPages.conversationList().getConversation('Test Group').open();
      await userAPages.conversation().toggleGroupInformation();
      await userAPages.conversationDetails().setSelfDeletingMessages('10 seconds');

      // Verify User B receives a notification about the timer change
      await expect
        .poll(() => {
          return getNotifications();
        })
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              title: `${userA.fullName} in Test Group`,
              body: `${userA.fullName} set the message timer to 10 seconds`,
            }),
          ]),
        );
    },
  );
});
