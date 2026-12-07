/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import type {E2eiConversationState} from '@wireapp/core-crypto';

import {mapMLSStatus, MLSStatuses} from './mlsStatus';

import type {QualifiedId} from '../apiClient/user/qualifiedId';
import type {ConversationService} from '../core/conversation/conversationService/conversationService';
import type {
  DeviceIdentity,
  E2EIServiceExternal,
} from '../core/messagingProtocols/mls/e2eIdentityService/e2eiServiceExternal';
import {StringifiedQualifiedId, stringifyQualifiedId} from '../core/util/qualifiedIdUtil';
import {ConversationState} from '../repositories/conversation/conversationState';
import {Core} from '../service/coreSingleton';
import {base64ToArray} from '../util/util';

export type WireIdentity = Omit<DeviceIdentity, 'status'> & {
  status: MLSStatuses;
};

export function getE2EIdentityService(): E2EIServiceExternal {
  const e2eIdentityService = container.resolve(Core).service?.e2eIdentity;
  if (isUndefined(e2eIdentityService)) {
    throw new Error('trying to query E2EIdentity data in an non-e2eidentity environment');
  }
  return e2eIdentityService;
}

export function getCoreConversationService(): ConversationService {
  const conversationService = container.resolve(Core).service?.conversation;
  if (isUndefined(conversationService)) {
    throw new Error('Conversation service not available');
  }
  return conversationService;
}

function mapUserIdentities(
  userVerifications: Map<StringifiedQualifiedId, DeviceIdentity[]>,
): Map<StringifiedQualifiedId, WireIdentity[]> {
  const mappedUsers = new Map<StringifiedQualifiedId, WireIdentity[]>();

  for (const [stringifiedQualifiedId, identities] of userVerifications.entries()) {
    mappedUsers.set(
      stringifiedQualifiedId,
      identities.map(identity => {
        return {...identity, status: mapMLSStatus(identity.status)};
      }),
    );
  }

  return mappedUsers;
}

export async function getUsersIdentities(
  groupId: string,
  userIds: QualifiedId[],
): Promise<Map<`${string}@${string}`, WireIdentity[]> | undefined> {
  const userVerifications = await getE2EIdentityService().getUsersIdentities(groupId, userIds);
  return !isUndefined(userVerifications) ? mapUserIdentities(userVerifications) : userVerifications;
}

export async function getAllGroupUsersIdentities(
  groupId: string,
): Promise<Map<`${string}@${string}`, WireIdentity[]> | undefined> {
  const userVerifications = await getE2EIdentityService().getAllGroupUsersIdentities(groupId);
  return !isUndefined(userVerifications) ? mapUserIdentities(userVerifications) : userVerifications;
}

export async function getConversationVerificationState(groupId: string): Promise<E2eiConversationState> {
  return getE2EIdentityService().getConversationState(base64ToArray(groupId));
}

/**
 * Checks if E2EI has active certificate.
 */
const getSelfDeviceIdentity = async (): Promise<WireIdentity | undefined> => {
  const conversationState = container.resolve(ConversationState);

  // Try to get the self MLS conversation from the conversation state
  // If the conversation state is not available, try to get the self MLS conversation from backend
  const selfMLSConversationGroupId =
    conversationState.selfMLSConversation()?.groupId ??
    (await getCoreConversationService().getMLSSelfConversation()).group_id;

  const userIdentities = await getAllGroupUsersIdentities(selfMLSConversationGroupId);

  if (isUndefined(userIdentities)) {
    return undefined;
  }

  const core = container.resolve(Core);

  const currentClientId = core.clientId;
  const userId = {id: core.userId, domain: core.backendFeatures.domain};

  if (!isUndefined(currentClientId)) {
    const identity = userIdentities.get(stringifyQualifiedId(userId))?.find(identity => {
      return identity.deviceId === currentClientId;
    });
    return identity;
  }
  return undefined;
};

export async function hasActiveCertificate(): Promise<boolean> {
  // isE2EIEnabled() is the name of the CC method that tells us if a user has a valid certificate (and is enrolled to E2EI)
  return getE2EIdentityService().isE2EIEnabled();
}

export async function getActiveWireIdentity(): Promise<WireIdentity | undefined> {
  const selfDeviceIdentity = await getSelfDeviceIdentity();

  if (isUndefined(selfDeviceIdentity)) {
    return undefined;
  }

  return selfDeviceIdentity;
}

export async function isFreshMLSSelfClient(): Promise<boolean> {
  const freshnessResult = await getE2EIdentityService().isFreshMLSSelfClient();
  if (freshnessResult.isErr) {
    throw freshnessResult.error;
  }

  return freshnessResult.value;
}
