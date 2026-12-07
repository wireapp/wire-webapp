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

import {isNonEmptyString, isUndefined} from '@sindresorhus/is';

import {matchQualifiedIds} from './qualifiedId';

import type {QualifiedId} from '../apiClient/user/qualifiedId';
import type {ReactionMap, UserReactionMap} from '../repositories/storage/record/eventRecord';

function isReactionMap(reactions: UserReactionMap | ReactionMap): reactions is ReactionMap {
  return Array.isArray(reactions);
}

/**
 * Will convert the legacy user reaction map to the new reaction map format.
 * The new map format will allow keeping track of the order the reactions arrived in.
 */
export function userReactionMapToReactionMap(userReactions: UserReactionMap | ReactionMap): ReactionMap {
  if (isReactionMap(userReactions)) {
    return userReactions;
  }
  return Object.entries(userReactions).reduce<ReactionMap>((acc, [userId, reactions]) => {
    reactions.split(',').forEach(reaction => {
      const existingReaction = acc.find(([existingReactionName]) => {
        return existingReactionName === reaction;
      });
      const qualifiedId = {id: userId, domain: ''};
      if (!isUndefined(existingReaction)) {
        existingReaction[1].push(qualifiedId);
      } else {
        acc.push([reaction, [qualifiedId]]);
      }
    });
    return acc;
  }, []);
}

export function addReaction(
  reactions: ReactionMap,
  reactionsStr: string,
  userId: QualifiedId,
): [reaction: string, userIds: {domain: string; id: string}[]][] {
  const userReactions = reactionsStr.split(',');

  // First step is to remove all of this user's reactions
  const filteredReactions = reactions.map<ReactionMap[0]>(([reaction, users]) => {
    return [
      reaction,
      users.filter(user => {
        return !matchQualifiedIds(user, userId);
      }),
    ];
  });

  userReactions
    .filter(([reaction]) => {
      return isNonEmptyString(reaction);
    })
    .forEach(reaction => {
      const existingEntry = filteredReactions.find(([existingReactionName]) => {
        return existingReactionName === reaction;
      });
      if (!isUndefined(existingEntry)) {
        existingEntry[1].push(userId);
      } else {
        filteredReactions.push([reaction, [userId]]);
      }
    });
  return filteredReactions.filter(([, users]) => {
    return users.length > 0;
  });
}
