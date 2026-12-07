/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {type ReactElement} from 'react';

import {isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {Maybe} from 'true-myth';

import {ConversationDetailsOption} from './conversationDetailsOption';

import {CONVERSATION_CELLS_STATE} from '../../../../../apiClient/conversation/conversation';
import {RECEIPT_MODE} from '../../../../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import {
  CELLS_SELF_USER_DRIVE_ROLE,
  getSelfUserDriveRole,
} from '../../../../../components/conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {getConversationDriveRestriction} from '../../../../../components/conversation/getConversationDriveRestriction';
import * as Icon from '../../../../../components/icon';
import {PanelActions} from '../../../../../components/panel/panelActions/panelActions';
import {ReceiptModeToggle} from '../../../../../components/toggle/receiptModeToggle';
import {driveOffboardingFeatureToggleName} from '../../../../../featureToggles/startupFeatureToggleNames';
import {ConversationRepository} from '../../../../../repositories/conversation/conversationRepository';
import {ConversationRoleRepository} from '../../../../../repositories/conversation/conversationRoleRepository';
import {supportsReadReceipts} from '../../../../../repositories/conversation/conversationSelectors';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {TeamState} from '../../../../../repositories/team/teamState';
import {CollectionIcon} from '../../../../../uiKit/dataDisplay/icon/collectionIcon';
import {HideIcon} from '../../../../../uiKit/dataDisplay/icon/hideIcon';
import {HistoryIcon} from '../../../../../uiKit/dataDisplay/icon/historyIcon';
import {LockClosedIcon} from '../../../../../uiKit/dataDisplay/icon/lockClosedIcon';
import {UnlockedIcon} from '../../../../../uiKit/dataDisplay/icon/unlockedIcon';
import {useKoSubscribableChildren} from '../../../../../util/componentUtil';
import {replaceReactComponents} from '../../../../../util/localizerUtil/reactLocalizerUtil';
import {useChannelsFeatureFlag} from '../../../../../util/useChannelsFeatureFlag';
import {ActionsViewModel} from '../../../../../viewModel/actionsViewModel';
import {WebAppEvents} from '../../../../../webAppEvents';
import {useApplicationContext} from '../../../../rootProvider';
import {PanelEntity, PanelState} from '../../../rightSidebar';
import {getConversationActions} from '../../utils/getConversationActions';
import {ConversationDetailsBottomActions} from '../conversationDetailsBottomActions/conversationDetailsBottomActions';

interface ConversationDetailsOptionsProps {
  actionsViewModel: ActionsViewModel;
  activeConversation: Conversation;
  conversationRepository: ConversationRepository;
  togglePanel: (state: PanelState, entity: PanelEntity, addMode?: boolean, direction?: 'left' | 'right') => void;
  guestOptionsText: string;
  notificationStatusText: string;
  roleRepository: ConversationRoleRepository;
  servicesOptionsText: string;
  timedMessagesText: string;
  selfUser: User;
  teamState: TeamState;
  updateConversationReceiptMode: (receiptMode: RECEIPT_MODE) => void;
  isChannelPublic?: boolean;
}

interface ConversationDetailsOptionsContentProps extends ConversationDetailsOptionsProps {
  readonly firstParticipant?: User;
  readonly isParticipantBlocked?: boolean;
}

interface ConversationDetailsOptionsWithParticipantProps extends ConversationDetailsOptionsProps {
  readonly firstParticipant: User;
}

function ConversationDetailsOptions(props: ConversationDetailsOptionsProps): ReactElement {
  const {firstUserEntity: firstParticipant} = useKoSubscribableChildren(props.activeConversation, ['firstUserEntity']);

  if (isUndefined(firstParticipant)) {
    return <ConversationDetailsOptionsContent {...props} />;
  }

  return <ConversationDetailsOptionsWithParticipant {...props} firstParticipant={firstParticipant} />;
}

function ConversationDetailsOptionsWithParticipant({
  firstParticipant,
  ...props
}: ConversationDetailsOptionsWithParticipantProps): ReactElement {
  const {isBlocked: isParticipantBlocked} = useKoSubscribableChildren(firstParticipant, ['isBlocked']);

  return (
    <ConversationDetailsOptionsContent
      {...props}
      firstParticipant={firstParticipant}
      isParticipantBlocked={isParticipantBlocked}
    />
  );
}

function ConversationDetailsOptionsContent({
  actionsViewModel,
  activeConversation,
  conversationRepository,
  togglePanel,
  guestOptionsText,
  notificationStatusText,
  roleRepository,
  selfUser,
  servicesOptionsText,
  timedMessagesText,
  teamState,
  updateConversationReceiptMode,
  isChannelPublic,
  firstParticipant,
  isParticipantBlocked,
}: ConversationDetailsOptionsContentProps): ReactElement {
  const {fireAndForgetInvoker, isFeatureToggleEnabled, translate} = useApplicationContext();
  const {isMutable, receiptMode, is1to1, isRequest, isSelfUserRemoved, isChannel, isGroupOrChannel, cellsState} =
    useKoSubscribableChildren(activeConversation, [
      'isMutable',
      'receiptMode',
      'is1to1',
      'isRequest',
      'isSelfUserRemoved',
      'isChannel',
      'isGroupOrChannel',
      'cellsState',
    ]);
  const {isCellsEnabled, isSelfDeletingMessagesEnabled, isTeam} = useKoSubscribableChildren(teamState, [
    'isCellsEnabled',
    'isSelfDeletingMessagesEnabled',
    'isTeam',
  ]);
  const {isChannelsHistorySharingEnabled, isChannelsEnabled} = useChannelsFeatureFlag();
  const {isActivatedAccount, teamRole} = useKoSubscribableChildren(selfUser, ['isActivatedAccount', 'teamRole']);

  const teamId = activeConversation.teamId;

  const isSingleUserMode = is1to1 || isRequest;
  const isServiceMode = isSingleUserMode && !isUndefined(firstParticipant) && firstParticipant.isService;

  const conversationActions = getConversationActions({
    conversationEntity: activeConversation,
    actionsViewModel,
    conversationRepository,
    teamRole,
    isServiceMode,
    isTeam,
    isParticipantBlocked,
    translate,
    fireAndForgetInvoker,
  });

  const isActiveGroupParticipant = isGroupOrChannel && !isSelfUserRemoved;
  const isTeamConversation = isNonEmptyString(teamId);
  const isCellsConversation = isNonEmptyString(cellsState) && cellsState !== CONVERSATION_CELLS_STATE.DISABLED;
  const selfUserDriveRole = getSelfUserDriveRole({
    conversationTeamId: teamId,
    selfUserTeamId: selfUser.teamId,
  });
  const driveRestriction = getConversationDriveRestriction({
    conversationTeamId: Maybe.of(teamId),
    selfUserTeamId: Maybe.of(selfUser.teamId),
    selfUserDriveRole,
    cellsState,
    isCellsEnabled: isCellsConversation,
    isCellsEnabledForTeam: isCellsEnabled,
    isDriveOffboardingFeatureEnabled: isFeatureToggleEnabled(driveOffboardingFeatureToggleName),
  });
  const showOptionGuests = isActiveGroupParticipant && isTeamConversation;
  const showOptionNotificationsGroup = isMutable && isGroupOrChannel;
  const showOptionTimedMessages = isActiveGroupParticipant && isSelfDeletingMessagesEnabled;
  const showOptionServices = isActiveGroupParticipant && isTeamConversation;
  const showOptionNotifications1To1 = isMutable && !isGroupOrChannel;
  const showOptionReadReceipts = isTeamConversation && supportsReadReceipts(activeConversation);
  const showChannelOptions = isChannel && isChannelsEnabled;

  const hasReceiptsEnabled = conversationRepository.expectReadReceipt(activeConversation);

  const canEditGuests = roleRepository.canToggleGuests(activeConversation);
  const canEditTimeout = roleRepository.canToggleTimeout(activeConversation) && !isCellsConversation;
  const canEditReadReceipts = roleRepository.canToggleReadReceipts(activeConversation);

  const openNotificationsPanel = (): void => {
    return togglePanel(PanelState.NOTIFICATIONS, activeConversation);
  };

  const openTimedMessagePanel = (): void => {
    return togglePanel(PanelState.TIMED_MESSAGES, activeConversation);
  };

  const openSharedDrivePanel = (): void => {
    return togglePanel(PanelState.SHARED_DRIVE, activeConversation);
  };

  const openGuestPanel = (): void => {
    return togglePanel(PanelState.GUEST_OPTIONS, activeConversation);
  };

  const openServicePanel = (): void => {
    return togglePanel(PanelState.SERVICES_OPTIONS, activeConversation);
  };

  const showNotifications = (): void => {
    return togglePanel(PanelState.NOTIFICATIONS, activeConversation);
  };

  const openAccessPanel = (): void => {
    return togglePanel(PanelState.ACCESS, activeConversation);
  };

  const openConversationHistoryPanel = (): void => {
    return togglePanel(PanelState.CONVERSATION_HISTORY, activeConversation);
  };

  const openParticipantDevices = (): void => {
    if (isUndefined(firstParticipant)) {
      throw new Error('Cannot open participant devices without a participant');
    }
    togglePanel(PanelState.PARTICIPANT_DEVICES, firstParticipant, false, 'left');
  };

  const getSharedDriveStatusTranslationKey = ():
    'cells.sharedDriveAccess.editorAccess' | 'cells.sharedDriveAccess.viewerAccess' => {
    return driveRestriction !== 'offboarding' && selfUserDriveRole === CELLS_SELF_USER_DRIVE_ROLE.EDITOR
      ? 'cells.sharedDriveAccess.editorAccess'
      : 'cells.sharedDriveAccess.viewerAccess';
  };

  return (
    <div className="conversation-details__options">
      {isGroupOrChannel && (
        <h3 className="conversation-details__list-head">{translate('conversationDetailsOptions')}</h3>
      )}

      <ul>
        {showChannelOptions && (
          <>
            <ConversationDetailsOption
              className="conversation-details__access"
              onClick={openAccessPanel}
              dataUieName="go-access"
              icon={isChannelPublic === true ? <UnlockedIcon /> : <LockClosedIcon width={14} height={14} />}
              title={translate('conversationAccessTitle')}
              statusUieName="status-access"
              statusText={
                isChannelPublic === true
                  ? translate('createConversationAccessOptionPublic')
                  : translate('createConversationAccessOptionPrivate')
              }
            />

            {isChannelsHistorySharingEnabled && (
              <ConversationDetailsOption
                className="conversation-details__conversation-history"
                onClick={openConversationHistoryPanel}
                dataUieName="go-conversation-history"
                icon={<HistoryIcon />}
                title={translate('conversationHistoryTitle')}
                statusUieName="status-conversation-history"
                statusText={translate('conversationHistoryOptionDay')}
              />
            )}
          </>
        )}

        {showOptionNotificationsGroup && (
          <ConversationDetailsOption
            className="conversation-details__notifications"
            onClick={openNotificationsPanel}
            dataUieName="go-notifications"
            icon={<Icon.NotificationIcon />}
            title={translate('conversationDetailsActionNotifications')}
            statusUieName="status-notifications"
            statusText={notificationStatusText}
          />
        )}

        {isCellsConversation && (
          <ConversationDetailsOption
            className="conversation-details__cells-info"
            dataUieName="go-shared-drive"
            icon={<CollectionIcon />}
            onClick={openSharedDrivePanel}
            title={translate('conversationDetailsActionCellsTitle')}
            statusUieName="status-cells-info"
            statusText={translate(getSharedDriveStatusTranslationKey())}
          />
        )}

        {showOptionTimedMessages && (
          <ConversationDetailsOption
            className="conversation-details__timed-messages"
            onClick={canEditTimeout ? openTimedMessagePanel : undefined}
            dataUieName="go-timed-messages"
            icon={<Icon.TimerIcon />}
            title={
              isCellsConversation
                ? translate('conversationDetailsActionTimedMessagesDisabled')
                : translate('conversationDetailsActionTimedMessages')
            }
            statusUieName="status-timed-messages"
            statusText={timedMessagesText}
            disabled={!canEditTimeout}
          />
        )}

        {showOptionGuests && (
          <ConversationDetailsOption
            className="conversation-details__guest-options"
            onClick={canEditGuests ? openGuestPanel : undefined}
            dataUieName="go-guest-options"
            icon={<Icon.GuestIcon />}
            title={translate('conversationDetailsActionGuestOptions')}
            statusUieName="status-allow-guests"
            statusText={guestOptionsText}
            disabled={!canEditGuests}
          />
        )}

        {showOptionServices && (
          <ConversationDetailsOption
            className="conversation-details__services-options"
            onClick={canEditGuests ? openServicePanel : undefined}
            dataUieName="go-services-options"
            icon={<Icon.ServiceIcon className="service-icon" />}
            title={translate('conversationDetailsActionAppsOptions')}
            statusUieName="status-allow-services"
            statusText={servicesOptionsText}
            disabled={!canEditGuests}
          />
        )}

        {showOptionReadReceipts && (
          <li className="conversation-details__read-receipts">
            <ReceiptModeToggle
              receiptMode={receiptMode}
              onReceiptModeChanged={updateConversationReceiptMode}
              disabled={!canEditReadReceipts}
            />
          </li>
        )}

        {isActivatedAccount && (
          <>
            <ConversationDetailsBottomActions
              isDeviceActionEnabled={
                isSingleUserMode &&
                !isNullOrUndefined(firstParticipant) &&
                (firstParticipant.isConnected() || teamState.isInTeam(firstParticipant))
              }
              showDevices={openParticipantDevices}
              showNotifications={showNotifications}
              notificationStatusText={notificationStatusText}
              showOptionNotifications1To1={showOptionNotifications1To1}
            />

            {isSingleUserMode && (
              <div className="panel__info-item" data-uie-name="label-1to1-read-receipts">
                <span className="panel__info-item__icon">{hasReceiptsEnabled ? <Icon.ReadIcon /> : <HideIcon />}</span>

                <span>
                  <p className="panel__action-item__status-title">
                    {hasReceiptsEnabled
                      ? translate('conversationDetails1to1ReceiptsHeadEnabled')
                      : translate('conversationDetails1to1ReceiptsHeadDisabled')}
                  </p>
                  <p className="panel__action-item__status">{translate('conversationDetails1to1ReceiptsFirst')}</p>
                  <p className="panel__action-item__status">
                    {replaceReactComponents(translate('conversationDetails1to1ReceiptsSecond'), [
                      {
                        start: '[button]',
                        end: '[/button]',
                        render: text => {
                          return (
                            <button
                              className="button-reset-default"
                              css={{
                                textDecoration: 'underline',
                              }}
                              key={text}
                              onClick={() => {
                                return amplify.publish(WebAppEvents.PREFERENCES.MANAGE_ACCOUNT);
                              }}
                            >
                              {text}
                            </button>
                          );
                        },
                      },
                    ])}
                  </p>
                </span>
              </div>
            )}

            <PanelActions items={conversationActions} />
          </>
        )}
      </ul>
    </div>
  );
}

export {ConversationDetailsOptions};
