/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {isTruthy, isUndefined} from '@sindresorhus/is';

import {CONVERSATION_EVENT, ConversationMemberJoinEvent} from '../../../apiClient/event/conversationEvent';
import {type QualifiedId} from '../../../apiClient/user/qualifiedId';
import {UserType} from '../../../apiClient/user/user';
import type {Logger} from '../../../logger/logger';
import {getLogger} from '../../../util/logger';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import type {ConversationRepository} from '../../conversation/conversationRepository';
import type {MemberJoinEvent, OneToOneCreationEvent} from '../../conversation/eventBuilder/eventBuilder';
import {User} from '../../entity/user/user';
import type {UserRepository} from '../../user/userRepository';
import {ClientEvent} from '../client';
import {EventMiddleware, IncomingEvent} from '../eventProcessor';

/**
 * will detect member join event that contain a service and add a flag to it
 */
export class ServiceMiddleware implements EventMiddleware {
  private readonly logger: Logger;

  constructor(
    private readonly conversationRepository: ConversationRepository,
    private readonly userRepository: UserRepository,
    private readonly selfUser: User,
  ) {
    this.logger = getLogger('ServiceMiddleware');
  }

  processEvent(event: IncomingEvent): Promise<IncomingEvent> {
    switch (event.type) {
      case ClientEvent.CONVERSATION.ONE2ONE_CREATION:
        return this.process1To1ConversationCreationEvent(event);

      case CONVERSATION_EVENT.MEMBER_JOIN:
        return this.processMemberJoinEvent(event);

      default:
        return Promise.resolve(event);
    }
  }

  private async processMemberJoinEvent(event: MemberJoinEvent | ConversationMemberJoinEvent): Promise<IncomingEvent> {
    this.logger.info(`Preprocessing event of type ${event.type}`);

    const {conversation: conversationId, qualified_conversation, data: eventData} = event;
    const qualifiedConversation = isTruthy(qualified_conversation)
      ? qualified_conversation
      : {domain: '', id: conversationId};
    const userQualifiedIds = this.extractQualifiedUserIds(eventData);
    const containsSelfUser = userQualifiedIds.find((user: QualifiedId) => {
      return matchQualifiedIds(user, this.selfUser);
    });

    const userIds: QualifiedId[] = !isUndefined(containsSelfUser)
      ? await this.conversationRepository.getConversationById(qualifiedConversation).then(conversationEntity => {
          return conversationEntity.participating_user_ids();
        })
      : userQualifiedIds;

    const hasService = await this.containsService(userIds);
    return hasService ? this.decorateWithHasServiceFlag(event) : event;
  }

  private extractQualifiedUserIds(data: MemberJoinEvent['data'] | ConversationMemberJoinEvent['data']): QualifiedId[] {
    const users = 'users' in data ? data.users : undefined;
    const userIds = isTruthy(users)
      ? users.map(user => {
          return isTruthy(user.qualified_id) ? user.qualified_id : {domain: '', id: user.id};
        })
      : data.user_ids.map(id => {
          return {domain: '', id};
        });
    return userIds;
  }

  private async process1To1ConversationCreationEvent(event: OneToOneCreationEvent): Promise<IncomingEvent> {
    this.logger.info(`Preprocessing event of type ${event.type}`);
    const hasService = await this.containsService(event.data.userIds);
    return hasService ? this.decorateWithHasServiceFlag(event) : event;
  }

  private async containsService(users: QualifiedId[]): Promise<boolean> {
    const userEntities = await this.userRepository.getUsersById(users);
    return userEntities.some(userEntity => {
      return userEntity.isService || userEntity.type === UserType.APP;
    });
  }

  private decorateWithHasServiceFlag(
    event: MemberJoinEvent | ConversationMemberJoinEvent | OneToOneCreationEvent,
  ): IncomingEvent {
    const updatedData = {...event.data, has_service: true};
    return {...event, data: updatedData} as IncomingEvent;
  }
}
