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

import {E2eiConversationState} from '@wireapp/core-crypto';

import {CONVERSATION_TYPE} from '../../../../apiClient/conversation/conversation';
import {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import {MLSServiceEvents} from '../../../../core/messagingProtocols/mls/mlsService/mlsService';
import {StringifiedQualifiedId, stringifyQualifiedId} from '../../../../core/util/qualifiedIdUtil';
import {E2EIHandler} from '../../../../e2eIdentity/e2eIdentityEnrollment';
import {
  getActiveWireIdentity,
  getAllGroupUsersIdentities,
  getConversationVerificationState,
  type WireIdentity,
} from '../../../../e2eIdentity/e2eIdentityVerification';
import {MLSStatuses} from '../../../../e2eIdentity/mlsStatus';
import type {Logger} from '../../../../logger/logger';
import {E2EIVerificationMessageType} from '../../../../message/e2eiVerificationMessageType';
import {Core} from '../../../../service/coreSingleton';
import {getLogger} from '../../../../util/logger';
import {waitFor} from '../../../../util/waitFor';
import {Conversation} from '../../../entity/conversation';
import {User} from '../../../entity/user/user';
import {isMLSConversation, MLSCapableConversation, MLSConversation} from '../../conversationSelectors';
import {ConversationState} from '../../conversationState';
import {ConversationVerificationState} from '../../conversationVerificationState';
import type {OnConversationE2EIVerificationStateChange} from '../shared/changeHandler';
import {getConversationByGroupId} from '../shared/conversation';

enum UserVerificationState {
  ALL_VALID = 0,
  SOME_INVALID = 1,
}

type ConversationCredentialVerification = {
  userVerificationState: UserVerificationState;
  userIdentities: Map<string, WireIdentity[]> | undefined;
};

export class MLSConversationVerificationStateHandler {
  private readonly logger: Logger;

  public constructor(
    private readonly onConversationVerificationStateChange: OnConversationE2EIVerificationStateChange,
    private readonly onSelfClientCertificateRevoked: () => Promise<void>,
    private readonly conversationState: ConversationState,
    private readonly core: Core,
  ) {
    this.logger = getLogger('MLSConversationVerificationStateHandler');
    // We need to check if the core account has a valid MLS device and that e2ei is enabled
    if (!this.core.hasMLSDevice || isUndefined(this.core.service?.e2eIdentity)) {
      return;
    }

    // We hook into the newEpoch event of the MLS service to check if the conversation needs to be verified or degraded
    this.core.service?.mls?.on(MLSServiceEvents.NEW_EPOCH, this.onEpochChanged);
    // After CoreCrypto refreshed the CRLs, both the self certificate and every conversation have to be re-evaluated.
    this.core.service.e2eIdentity.on('credentialsChecked', this.handleCredentialsChecked);
  }

  /**
   * Changes mls verification state to "degraded"
   * @param conversation
   */
  private async degradeConversation(
    conversation: MLSConversation,
    userIdentities: Map<string, WireIdentity[]> | undefined,
  ): Promise<void> {
    if (isUndefined(userIdentities)) {
      return;
    }

    const state = ConversationVerificationState.DEGRADED;
    conversation.mlsVerificationState(state);
    const degradedUsers: QualifiedId[] = [];

    for (const [, identities] of userIdentities.entries()) {
      if (
        identities.length > 0 &&
        identities.some(identity => {
          return identity.status !== MLSStatuses.VALID;
        })
      ) {
        degradedUsers.push(identities[0].qualifiedUserId);
      }
    }

    this.onConversationVerificationStateChange({
      conversationEntity: conversation,
      conversationVerificationState: state,
      VerificationMessageType: E2EIVerificationMessageType.NO_LONGER_VERIFIED,
      userIds: degradedUsers,
    });
  }

  /**
   * Changes mls verification state to "verified"
   * @param conversation
   */
  private async verifyConversation(conversation: MLSConversation): Promise<void> {
    const state = ConversationVerificationState.VERIFIED;
    conversation.mlsVerificationState(state);
    this.onConversationVerificationStateChange({
      conversationEntity: conversation,
      conversationVerificationState: state,
    });
  }

  /**
   * CoreCrypto finished a credentials check, so the CRLs it uses are up to date.
   *
   * The event has no payload: V11 no longer tells us which domain changed. Only an actually
   * revoked self certificate is acted on. CoreCrypto V11 reports an invalid own credential as an
   * error after completing the check, so that specific outcome also reaches this handler. A check
   * that failed before refreshing state (for example an unreachable CRL) does not.
   */
  private handleCredentialsChecked = async (): Promise<void> => {
    const activeIdentity = await getActiveWireIdentity();
    if (activeIdentity?.status === MLSStatuses.REVOKED) {
      await this.onSelfClientCertificateRevoked();
    }
    await this.checkAllConversationsVerificationState();
  };

  private checkAllUserCredentialsInConversation = async (
    conversation: MLSCapableConversation,
  ): Promise<ConversationCredentialVerification> => {
    const userIdentities = await getAllGroupUsersIdentities(conversation.groupId);
    const processedUserIds: Set<StringifiedQualifiedId> = new Set();
    let userVerificationState = UserVerificationState.ALL_VALID;

    if (!isUndefined(userIdentities)) {
      for (const [stringifiedQualifiedId, identities] of userIdentities.entries()) {
        if (processedUserIds.has(stringifiedQualifiedId)) {
          continue;
        }
        processedUserIds.add(stringifiedQualifiedId);

        /**
         * We need to wait for the user entity to be available
         * There is a race condition when adding a new user to a conversation, the host will receive the epoch update before the user entity is available
         */
        const user = await waitFor(() => {
          return conversation.allUserEntities().find(user => {
            return stringifyQualifiedId(user.qualifiedId) === stringifiedQualifiedId;
          });
        });
        const identity = identities.at(0);

        if (isUndefined(identity) || isUndefined(user)) {
          this.logger.warn(`Could not find user or identity for userId: ${stringifiedQualifiedId}`);
          userVerificationState = UserVerificationState.SOME_INVALID;
          break;
        }

        const matchingName = identity.x509Identity?.displayName === user.name();
        const matchingHandle = checkUserHandle(identity, user);
        if (!matchingHandle || !matchingName) {
          this.logger.warn(`User identity and user entity do not match for userId: ${stringifiedQualifiedId}`);
          userVerificationState = UserVerificationState.SOME_INVALID;
          break;
        }
      }
    }

    return {
      userVerificationState,
      userIdentities,
    };
  };

  /**
   * This function checks all conversations if they are verified or degraded and updates them accordingly
   */
  private checkAllConversationsVerificationState = async (): Promise<void> => {
    const conversations = this.conversationState.conversations();
    await Promise.all(
      conversations.map(conversation => {
        return this.checkConversationVerificationState(conversation);
      }),
    );
  };
  private onEpochChanged = async ({groupId, epoch: newEpoch}: {groupId: string; epoch: bigint}): Promise<void> => {
    // There could be a race condition where we would receive an epoch update for a conversation that is not yet known by the webapp.
    // We just wait for it to be available and then check the verification state
    const conversation = await waitFor(() => {
      return getConversationByGroupId({conversationState: this.conversationState, groupId});
    });

    if (isUndefined(conversation)) {
      return this.logger.warn(`Epoch changed but conversation could not be found after waiting for 5 seconds`);
    }

    conversation.epoch = Number(newEpoch);
    return this.checkConversationVerificationState(conversation);
  };

  public checkConversationVerificationState = async (conversation: Conversation): Promise<void> => {
    // Is the E2EI feature enabled?
    const isE2EIEnabled = E2EIHandler.getInstance().isE2EIEnabled();

    if (!isE2EIEnabled) {
      return;
    }

    // Is the feature supported and enabled?
    const isMLSAndE2EIEnabled = await this.core.isMLSActiveForClient();
    // We only want to check MLS conversations that are not self conversations
    const isMLSAndNotSelfConversation =
      isMLSConversation(conversation) && conversation.type() !== CONVERSATION_TYPE.SELF;
    if (!isMLSAndE2EIEnabled || !isMLSAndNotSelfConversation) {
      return;
    }

    const conversationExists = await this.core.service?.mls?.conversationExists(conversation.groupId);
    if (conversationExists !== true) {
      conversation.mlsVerificationState(ConversationVerificationState.UNVERIFIED);
      return;
    }

    const verificationState = await getConversationVerificationState(conversation.groupId);
    const {userIdentities, userVerificationState} = await this.checkAllUserCredentialsInConversation(conversation);

    const isConversationStateAndAllUsersVerified =
      verificationState === E2eiConversationState.Verified && userVerificationState === UserVerificationState.ALL_VALID;

    if (
      !isConversationStateAndAllUsersVerified &&
      conversation.mlsVerificationState() === ConversationVerificationState.VERIFIED
    ) {
      return this.degradeConversation(conversation, userIdentities);
    } else if (
      isConversationStateAndAllUsersVerified &&
      conversation.mlsVerificationState() !== ConversationVerificationState.VERIFIED
    ) {
      return this.verifyConversation(conversation);
    }
  };
}

export const checkUserHandle = (identity: WireIdentity, user: User): boolean => {
  if (isUndefined(identity.x509Identity)) {
    return false;
  }
  // WireIdentity handle format is "{scheme}%40{username}@{domain}"
  // Example: wireapp://%40hans.wurst@elna.wire.link
  const {handle: identityHandle} = identity.x509Identity;
  // We only want to check the username part of the handle
  const {username, domain} = user;
  return identityHandle.includes(`${username()}@${domain}`);
};
