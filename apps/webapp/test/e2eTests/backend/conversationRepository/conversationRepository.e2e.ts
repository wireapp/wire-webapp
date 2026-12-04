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

import {createGroupConversationData, createGroupConversationDataParams} from './conversationRepository.mocks';

import {CONVERSATION_CELLS_STATE} from '../../../../src/script/apiClient/conversation/conversation';
import {BackendClientE2E} from '../backendClient.e2e';

type Conversation = {
  qualified_id: {id: string; domain?: string};
  members: {
    others: {
      conversation_role: string;
      id: string;
    }[];
  };
  protocol: 'proteus' | 'mls';
  name: string;
};

type GetAuthHeadersResult = {headers: {Authorization: string; 'Content-Type': string}};
export class ConversationRepositoryE2E extends BackendClientE2E {
  private getAuthHeaders(token: string): GetAuthHeadersResult {
    return {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    };
  }

  private async listAllConversations(token: string, getRemainingTimeoutMs?: () => number): Promise<Conversation[]> {
    const idRequestTimeoutMs = getRemainingTimeoutMs?.();
    if (idRequestTimeoutMs !== undefined && idRequestTimeoutMs <= 0) {
      throw new Error('Conversation lookup exceeded its readiness deadline');
    }

    const {data: idData} = await this.axiosInstance.post(
      'conversations/list-ids',
      {},
      {...this.getAuthHeaders(token), ...(idRequestTimeoutMs === undefined ? {} : {timeout: idRequestTimeoutMs})},
    );

    const qualifiedIds = idData.qualified_conversations;
    if (!qualifiedIds) throw new Error('No qualified conversations found');

    const listRequestTimeoutMs = getRemainingTimeoutMs?.();
    if (listRequestTimeoutMs !== undefined && listRequestTimeoutMs <= 0) {
      throw new Error('Conversation lookup exceeded its readiness deadline');
    }

    const {data: listData} = await this.axiosInstance.post(
      'conversations/list',
      {qualified_ids: qualifiedIds},
      {...this.getAuthHeaders(token), ...(listRequestTimeoutMs === undefined ? {} : {timeout: listRequestTimeoutMs})},
    );

    return listData.found as Conversation[];
  }
  async inviteToConversation(
    inviteeIds: string | string[],
    inviterToken: string,
    teamId: string,
    conversationName?: string,
  ): Promise<void> {
    await this.axiosInstance.post(
      'conversations',
      {
        access: ['invite', 'code'],
        conversation_role: 'wire_member',
        access_role_v2: ['team_member', 'non_team_member', 'guest', 'service'],
        ...(conversationName && {name: conversationName}),
        team: {
          managed: false,
          teamid: teamId,
        },
        qualified_users: [],
        users: [inviteeIds].flat(),
      },
      this.getAuthHeaders(inviterToken),
    );
  }

  async createGroupConversation(token: string, data: createGroupConversationDataParams): Promise<any> {
    const conversationData = createGroupConversationData(data);
    try {
      const response = await this.axiosInstance.post('conversations', conversationData, this.getAuthHeaders(token));

      return response.data;
    } catch (error: unknown) {
      console.error('Error creating group conversation:', error);
      throw error;
    }
  }

  /**
   * Creates an MLS channel the same way Team Management does (wire-team-settings `useCreateChannel`):
   * the channel is created empty with `skip_creator`, then the members are added with a separate request.
   * The creator is therefore never a member of the channel.
   */
  async createChannelWithoutCreator(
    token: string,
    data: {name: string; teamId: string; qualifiedUsers: {domain: string; id: string}[]},
  ): Promise<{qualified_id: {id: string; domain: string}}> {
    const {data: conversation} = await this.axiosInstance.post(
      'conversations',
      {
        name: data.name,
        receipt_mode: null,
        protocol: 'mls',
        group_conv_type: 'channel',
        add_permission: 'everyone',
        conversation_role: 'wire_member',
        team: {managed: true, teamid: data.teamId},
        skip_creator: true,
      },
      this.getAuthHeaders(token),
    );

    await this.setChannelMembers(token, conversation.qualified_id, data.qualifiedUsers);

    return conversation;
  }

  /**
   * Sets the full member list of a channel the way Team Management does (create and edit dialogs).
   * Users not in `qualifiedUsers` are removed. Works for team admins who aren't members of the channel.
   */
  async setChannelMembers(
    token: string,
    conversationId: {id: string; domain: string},
    qualifiedUsers: {domain: string; id: string}[],
  ): Promise<void> {
    await this.axiosInstance.put(
      `conversations/${conversationId.domain}/${conversationId.id}/members`,
      {conversation_role: 'wire_member', qualified_users: qualifiedUsers},
      this.getAuthHeaders(token),
    );
  }

  /** Renames a conversation. Team admins can rename a channel without being a member of it. */
  async renameConversation(token: string, qualifiedId: {id: string; domain: string}, name: string): Promise<void> {
    await this.axiosInstance.put(
      `conversations/${qualifiedId.domain}/${qualifiedId.id}/name`,
      {name},
      this.getAuthHeaders(token),
    );
  }

  async getConversation(token: string, qualifiedId: {id: string; domain: string}): Promise<any> {
    const response = await this.axiosInstance.get(
      `conversations/${qualifiedId.domain}/${qualifiedId.id}`,
      this.getAuthHeaders(token),
    );
    return response.data;
  }

  async getConversationWithUser(
    token: string,
    conversationPartnerId: string,
    options?: {protocol?: 'proteus' | 'mls'},
  ): Promise<string | undefined> {
    const conversations = await this.listAllConversations(token);

    const conversation = conversations.find(conversation => {
      return conversation.members.others.some(member => {
        return (
          member.id === conversationPartnerId &&
          // If a specific protocol to use was provided also filter by it
          (options?.protocol ? conversation.protocol === options.protocol : true)
        );
      });
    });

    return conversation?.qualified_id.id;
  }

  async getGroupConversation(token: string, conversationName: string): Promise<string | undefined> {
    const conversations = await this.listAllConversations(token);
    return conversations.find(conv => {
      return conv.name === conversationName;
    })?.qualified_id.id;
  }

  async getQualifiedGroupConversation(
    token: string,
    conversationName: string,
    memberId: string,
    getRemainingTimeoutMs: () => number,
  ): Promise<string | undefined> {
    const conversations = await this.listAllConversations(token, getRemainingTimeoutMs);
    const conversation = conversations.find(conv => {
      return (
        conv.name === conversationName &&
        conv.members.others.some(member => {
          return member.id === memberId;
        })
      );
    });

    if (!conversation) return undefined;

    const {domain, id} = conversation.qualified_id;
    return domain ? `${domain}/${id}` : id;
  }

  async getCellsState(token: string, conversationId: string, timeoutMs: number): Promise<CONVERSATION_CELLS_STATE> {
    const response = await this.axiosInstance.get<{cells_state: CONVERSATION_CELLS_STATE}>(
      `conversations/${conversationId}`,
      {...this.getAuthHeaders(token), timeout: timeoutMs},
    );
    return response.data.cells_state;
  }
}
