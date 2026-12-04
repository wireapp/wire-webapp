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
import {PageManager} from '../../pageManager';
import {User} from '../../data/user';
import {sendTextMessageToConversation} from '../../utils/userActions';
import {test, expect, withLogin} from '../../test.fixtures';

const getQualifiedId = (user: User): {domain: string; id: string} => {
  if (user.qualifiedId === undefined) {
    throw new Error(`User ${user.username} does not have a qualified id`);
  }
  return user.qualifiedId;
};

test(
  'Channel created in Team Management without the creator lists only its actual members',
  {tag: ['@regression']},
  async ({api, createUser, createTeam, createPage}) => {
    const channelName = 'Creator not a member';
    const renamedChannelName = 'Renamed by the team owner';

    const member = await createUser();
    const team = await createTeam('Channel Ghost Creator', {
      users: [member],
      features: {channels: true, mls: true},
    });
    const {owner} = team;
    const memberId = getQualifiedId(member);
    const ownerId = getQualifiedId(owner);

    const [ownerPageManager, memberPageManager] = await Promise.all([
      PageManager.from(createPage(withLogin(owner))),
      PageManager.from(createPage(withLogin(member))),
    ]);
    const {pages: ownerPages} = ownerPageManager.webapp;
    const {pages: memberPages} = memberPageManager.webapp;
    const groupMembers = memberPages.conversationDetails().groupMembers;

    let channelId: {id: string; domain: string};

    await test.step('Owner creates a channel with only the member, without adding themself', async () => {
      const channel = await api.conversation.createChannelWithoutCreator(owner.token, {
        name: channelName,
        teamId: team.teamId,
        qualifiedUsers: [memberId],
      });
      channelId = channel.qualified_id;

      const backendConversation = await api.conversation.getConversation(member.token, channelId);
      expect(backendConversation.members.others).toEqual([]);
    });

    await test.step('Member sees only themself in the channel', async () => {
      await memberPages.conversationList().getConversation(channelName).open();
      await memberPages.conversation().toggleGroupInformation();
      await expect(groupMembers.filter({hasText: member.fullName})).toBeVisible();
      await expect(groupMembers.filter({hasText: owner.fullName})).toHaveCount(0);
      await expect(groupMembers).toHaveCount(1);
    });

    await test.step('Owner renames the channel in Team Management without being a member', async () => {
      await api.conversation.renameConversation(owner.token, channelId, renamedChannelName);

      await expect(memberPages.conversationList().getConversation(renamedChannelName)).toBeVisible();
      await expect(
        memberPages.conversation().systemMessages.filter({hasText: `${owner.fullName} renamed the conversation`}),
      ).toBeVisible();
      await expect(groupMembers.filter({hasText: owner.fullName})).toHaveCount(0);
      await expect(groupMembers).toHaveCount(1);
    });

    await test.step('Owner adds themself to the channel in Team Management', async () => {
      await api.conversation.setChannelMembers(owner.token, channelId, [memberId, ownerId]);

      const backendConversation = await api.conversation.getConversation(member.token, channelId);
      const otherMemberIds = backendConversation.members.others.map(({id}: {id: string}) => {
        return id;
      });
      expect(otherMemberIds).toEqual([ownerId.id]);
    });

    await test.step('Member sees the owner join the channel', async () => {
      await expect(
        memberPages.conversation().systemMessages.filter({hasText: `${owner.fullName} joined`}),
      ).toBeVisible();
      await expect(groupMembers.filter({hasText: owner.fullName})).toHaveCount(1);
      await expect(groupMembers).toHaveCount(2);
    });

    await test.step('Owner and member exchange messages in the channel', async () => {
      await sendTextMessageToConversation(ownerPageManager, renamedChannelName, 'Hello from the owner');
      await expect(memberPages.conversation().getMessage({content: 'Hello from the owner'})).toBeVisible();

      await sendTextMessageToConversation(memberPageManager, renamedChannelName, 'Hello from the member');
      await expect(ownerPages.conversation().getMessage({content: 'Hello from the member'})).toBeVisible();
    });
  },
);
