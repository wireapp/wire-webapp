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

import {CSSProperties, useEffect, useMemo, useRef, useState, type FunctionComponent} from 'react';

import {CSSObject} from '@emotion/react';
import {isNullOrUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {stringifyQualifiedId} from '../../../../core/util/qualifiedIdUtil';
import {WireIdentity} from '../../../../e2eIdentity/e2eIdentityVerification';
import {MLSStatuses} from '../../../../e2eIdentity/mlsStatus';
import {useUserIdentity} from '../../../../hooks/useDeviceIdentities';
import {RootContextValue, useApplicationContext} from '../../../../page/rootProvider';
import {ClientEntity} from '../../../../repositories/client/clientEntity';
import {ConversationVerificationState} from '../../../../repositories/conversation/conversationVerificationState';
import {checkUserHandle} from '../../../../repositories/conversation/conversationVerificationStateHandler/mls/mlsStateHandler';
import {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {UserState} from '../../../../repositories/user/userState';
import {CertificateExpiredIcon} from '../../../../uiKit/dataDisplay/icon/certificateExpired';
import {CertificateRevoked} from '../../../../uiKit/dataDisplay/icon/certificateRevoked';
import {ExpiresSoon} from '../../../../uiKit/dataDisplay/icon/expiresSoon';
import {MLSVerified} from '../../../../uiKit/dataDisplay/icon/mlsVerified';
import {ProteusVerified} from '../../../../uiKit/dataDisplay/icon/proteusVerified';
import {Tooltip} from '../../../../uiKit/dataDisplay/tooltip/tooltip';
import {TabIndex} from '../../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {waitFor} from '../../../../util/waitFor';

type VerificationBadgeContext = 'user' | 'conversation' | 'device';

interface VerificationBadgesProps {
  conversationProtocol?: CONVERSATION_PROTOCOL;
  isProteusVerified?: boolean;
  MLSStatus?: MLSStatuses;
  displayTitle?: boolean;
  context: VerificationBadgeContext;
}

const badgeWrapper: CSSObject = {
  display: 'flex',
  alignItems: 'center',
};

const iconStyles: CSSObject = {
  display: 'flex',
  alignItems: 'center',
};

const title = (isMLSConversation = false): CSSProperties => {
  return {
    color: isMLSConversation ? 'var(--success-color)' : 'var(--blue-500)',
    fontSize: '12px',
    lineHeight: '14px',
    marginRight: '4px',
  };
};

type UseConversationVerificationStateResult = {MLS: MLSStatuses | undefined; proteus: ConversationVerificationState};
const useConversationVerificationState = (conversation: Conversation): UseConversationVerificationStateResult => {
  const {verification_state: proteusVerificationState, mlsVerificationState} = useKoSubscribableChildren(conversation, [
    'verification_state',
    'mlsVerificationState',
  ]);
  const mlsState = mlsVerificationState === ConversationVerificationState.VERIFIED ? MLSStatuses.VALID : undefined;
  return {MLS: mlsState, proteus: proteusVerificationState};
};

const getMLSStatuses = ({identities, user}: {identities?: WireIdentity[]; user?: User}): MLSStatuses[] | undefined => {
  if (isNullOrUndefined(identities) || isNullOrUndefined(user)) {
    return undefined;
  }

  return identities.map(identity => {
    const matchingName = identity.x509Identity?.displayName === user.name();
    const matchingHandle = checkUserHandle(identity, user);

    if (!matchingName || !matchingHandle) {
      return MLSStatuses.NOT_ACTIVATED;
    }
    return identity.status;
  });
};

export const UserVerificationBadges: FunctionComponent<{
  user: User;
  groupId?: string;
  isSelfUser?: boolean;
}> = ({user, groupId, isSelfUser}: {user: User; groupId?: string; isSelfUser?: boolean}) => {
  const {fireAndForgetInvoker} = useApplicationContext();
  const {is_verified: isProteusVerified} = useKoSubscribableChildren(user, ['is_verified']);
  const {deviceIdentities} = useUserIdentity({
    userId: user.qualifiedId,
    groupId,
    updateAfterEnrollment: isSelfUser,
    fireAndForgetInvoker,
  });

  const mlsStatuses = getMLSStatuses({
    identities: deviceIdentities,
    user,
  });

  let status: MLSStatuses | undefined = undefined;
  if (
    !isNullOrUndefined(mlsStatuses) &&
    mlsStatuses.length > 0 &&
    mlsStatuses.every(status => {
      return status === MLSStatuses.VALID;
    })
  ) {
    status = MLSStatuses.VALID;
  }

  return <VerificationBadges context="user" isProteusVerified={isProteusVerified} MLSStatus={status} />;
};

export const DeviceVerificationBadges: FunctionComponent<{
  device: ClientEntity;
  getIdentity?: (deviceId: string) => WireIdentity | undefined;
  isE2EIEnabled?: boolean;
}> = ({
  device,
  getIdentity,
  isE2EIEnabled = false,
}: {
  device: ClientEntity;
  getIdentity?: (deviceId: string) => WireIdentity | undefined;
  isE2EIEnabled?: boolean;
}) => {
  const userState = useRef(container.resolve(UserState));
  const {fireAndForgetInvoker} = useApplicationContext();
  const identity = useMemo(() => {
    return getIdentity?.(device.id);
  }, [device, getIdentity]);
  const [user, setUser] = useState<User | undefined>(undefined);

  useEffect(() => {
    // using active flag in combination with the cleanup to prevent race conditions
    let active = true;
    fireAndForgetInvoker.fireAndForget(loadUser);
    return () => {
      active = false;
    };

    async function loadUser(): Promise<void> {
      if (isNullOrUndefined(identity)) {
        return;
      }
      const userEntity = await waitFor(() => {
        return userState.current.users().find(user => {
          return stringifyQualifiedId(user.qualifiedId) === stringifyQualifiedId(identity.qualifiedUserId);
        });
      });
      if (!active) {
        return;
      }
      setUser(userEntity);
    }
  }, [fireAndForgetInvoker, identity]);

  let status: MLSStatuses | undefined = undefined;
  if (isE2EIEnabled && !isNullOrUndefined(identity) && !isNullOrUndefined(user)) {
    const mlsStatuses = getMLSStatuses({identities: [identity], user});
    status = mlsStatuses?.[0];
  }

  return <VerificationBadges context="device" isProteusVerified={!!device.meta?.isVerified?.()} MLSStatus={status} />;
};

type ConversationVerificationBadgeProps = {
  conversation: Conversation;
  displayTitle?: boolean;
};

export const ConversationVerificationBadges: FunctionComponent<ConversationVerificationBadgeProps> = ({
  conversation,
  displayTitle,
}: ConversationVerificationBadgeProps) => {
  const {MLS, proteus} = useConversationVerificationState(conversation);

  return (
    <VerificationBadges
      context="conversation"
      conversationProtocol={conversation.protocol}
      MLSStatus={MLS}
      displayTitle={displayTitle}
      isProteusVerified={proteus === ConversationVerificationState.VERIFIED}
    />
  );
};

const MLSVerificationBadge: FunctionComponent<{
  MLSStatus?: MLSStatuses;
  context: VerificationBadgeContext;
  tooltipId: string;
  translate: RootContextValue['translate'];
}> = ({
  context,
  MLSStatus,
  tooltipId,
  translate,
}: {
  MLSStatus?: MLSStatuses;
  context: VerificationBadgeContext;
  tooltipId: string;
  translate: RootContextValue['translate'];
}) => {
  const mlsVerificationProps = {
    css: iconStyles,
    'data-uie-name': `mls-${context}-status`,
    'data-uie-value': MLSStatus,
  };

  const TooltipIcon: FunctionComponent<{body: string; children: React.ReactNode}> = ({
    children,
    body,
    ...props
  }: {
    body: string;
    children: React.ReactNode;
  }) => {
    return (
      <>
        <div id={tooltipId} role="tooltip" aria-label={body}></div>
        <Tooltip {...props} body={body}>
          {children}
        </Tooltip>
      </>
    );
  };

  switch (MLSStatus) {
    case MLSStatuses.VALID:
      const translationKeys = {
        conversation: 'E2EI.conversationVerified',
        user: 'E2EI.userDevicesVerified',
        device: 'E2EI.deviceVerified',
      } as const;

      return (
        <TooltipIcon {...mlsVerificationProps} body={translate(translationKeys[context])}>
          <MLSVerified />
        </TooltipIcon>
      );
    case MLSStatuses.NOT_ACTIVATED:
      return (
        <TooltipIcon {...mlsVerificationProps} body={translate('E2EI.certificateNotDownloaded')}>
          <CertificateExpiredIcon />
        </TooltipIcon>
      );
    case MLSStatuses.EXPIRED:
      return (
        <TooltipIcon {...mlsVerificationProps} body={translate('E2EI.certificateExpired')}>
          <CertificateExpiredIcon />
        </TooltipIcon>
      );
    case MLSStatuses.REVOKED:
      return (
        <TooltipIcon {...mlsVerificationProps} body={translate('E2EI.certificateRevoked')}>
          <CertificateRevoked />
        </TooltipIcon>
      );
    case MLSStatuses.EXPIRES_SOON:
      return (
        <TooltipIcon {...mlsVerificationProps} body={translate('E2EI.certificateExpiresSoon')}>
          <ExpiresSoon />
        </TooltipIcon>
      );
  }
  return null;
};

export const VerificationBadges: FunctionComponent<VerificationBadgesProps> = ({
  conversationProtocol,
  isProteusVerified = false,
  MLSStatus,
  displayTitle = false,
  context,
}: VerificationBadgesProps) => {
  const id = useRef(new Date().getTime());
  const {translate} = useApplicationContext();

  if (MLSStatus === undefined && !isProteusVerified) {
    return null;
  }

  const conversationHasProtocol = conversationProtocol !== undefined;

  const showMLSBadge = conversationHasProtocol
    ? conversationProtocol === CONVERSATION_PROTOCOL.MLS && MLSStatus !== undefined
    : MLSStatus !== undefined;

  const showProteusBadge = conversationHasProtocol
    ? conversationProtocol === CONVERSATION_PROTOCOL.PROTEUS && isProteusVerified
    : isProteusVerified;

  const mlsTooltipId = `mls-verified-tooltip_${id.current}`;
  const proteusTooltipId = `proteus-verified-tooltip_${id.current}`;

  return (
    <div className="conversation-badges" css={{display: 'flex', alignItems: 'center', gap: '6px'}}>
      {showMLSBadge && (
        <div css={badgeWrapper} tabIndex={TabIndex.FOCUSABLE} aria-describedby={mlsTooltipId}>
          {displayTitle && <span style={title(true)}>{translate('E2EI.verified')}</span>}

          <MLSVerificationBadge
            MLSStatus={MLSStatus}
            context={context}
            tooltipId={mlsTooltipId}
            translate={translate}
          />
        </div>
      )}

      {showProteusBadge && (
        <div css={badgeWrapper} tabIndex={TabIndex.FOCUSABLE} aria-describedby={proteusTooltipId}>
          {displayTitle && <span style={title(false)}>{translate('proteusVerifiedDetails')}</span>}

          <div id={proteusTooltipId} role="tooltip" aria-label={translate('proteusDeviceVerified')}></div>
          <Tooltip body={translate('proteusDeviceVerified')} css={iconStyles} data-uie-name="proteus-verified">
            <ProteusVerified data-uie-name={`proteus-${context}-verified`} />
          </Tooltip>
        </div>
      )}
    </div>
  );
};
