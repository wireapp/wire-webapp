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

import type {ReactNode, FunctionComponent} from 'react';
import {useCallback, useEffect, useMemo, useRef} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import cx from 'classnames';
import {container} from 'tsyringe';

import {pendingOfflineMessagesFeatureToggleName} from '../../featureToggles/startupFeatureToggleNames';
import {useConversationCall} from '../../hooks/useConversationCall';
import {useNoInternetCallGuard} from '../../hooks/useNoInternetCallGuard/useNoInternetCallGuard';
import {RightSidebarParams} from '../../page/appMain';
import {PanelState} from '../../page/rightSidebar/rightSidebar';
import {useApplicationContext} from '../../page/rootProvider';
import {useAppMainState, ViewType} from '../../page/state';
import {ContentState} from '../../page/useAppState';
import {CallState} from '../../repositories/calling/callState';
import {ConversationFilter} from '../../repositories/conversation/conversationFilter';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {TeamState} from '../../repositories/team/teamState';
import {createNavigate} from '../../router/routerBindings';
import {CallIcon} from '../../uiKit/dataDisplay/icon/callIcon';
import {ariaDisabledStyle} from '../../uiKit/inputs/ariaDisabled.styles';
import {IconButton, IconButtonVariant} from '../../uiKit/inputs/iconButton/iconButton';
import {useMatchMedia} from '../../uiKit/layout/matchMedia/matchMedia';
import {TabIndex} from '../../uiKit/utils/enums';
import {QUERY} from '../../uiKit/utils/mediaQueries';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {handleKeyDown, KEY} from '../../util/keyboardUtil';
import {createReactTranslationMarker, renderReactTranslation} from '../../util/localizerUtil/reactLocalizerUtil';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {CallActions} from '../../viewModel/callingViewModel';
import {ViewModelRepositories} from '../../viewModel/mainViewModel';
import {useNoInternetState} from '../../viewModel/warningsContainer/noInternetState';
import {WebAppEvents} from '../../webAppEvents';
import {ConversationVerificationBadges} from '../badge/components/verificationBadges/verificationBadges';
import {useCallAlertState} from '../calling/useCallAlertState';
import * as Icon from '../icon';
import {LegalHoldDot} from '../legalHoldDot/legalHoldDot';

interface TitleBarProps {
  callActions: CallActions;
  conversation: Conversation;
  openRightSidebar: (panelState: PanelState, params: RightSidebarParams, compareEntityId?: boolean) => void;
  repositories: ViewModelRepositories;
  selfUser: User;
  teamState: TeamState;
  isRightSidebarOpen?: boolean;
  callState?: CallState;
  isReadOnlyConversation?: boolean;
  withBottomDivider: boolean;
  isSharedDriveSearchViewOpen?: boolean;
  onCloseSharedDriveSearchView?: () => void;
}

export const TitleBar: FunctionComponent<TitleBarProps> = ({
  conversation,
  callActions,
  selfUser,
  openRightSidebar,
  isRightSidebarOpen = false,
  callState = container.resolve(CallState),
  isReadOnlyConversation = false,
  withBottomDivider,
  isSharedDriveSearchViewOpen = false,
  onCloseSharedDriveSearchView,
}: TitleBarProps) => {
  const {isFeatureToggleEnabled, translate} = useApplicationContext();
  const {
    is1to1,
    isRequest,
    isActiveParticipant,
    isGroupOrChannel,
    isMeeting,
    hasExternal,
    hasDirectGuest,
    hasService,
    hasApps,
    hasFederatedUsers,
    firstUserEntity,
    hasLegalHold,
    display_name: displayName,
  } = useKoSubscribableChildren(conversation, [
    'is1to1',
    'isRequest',
    'isActiveParticipant',
    'isGroupOrChannel',
    'isMeeting',
    'hasExternal',
    'hasDirectGuest',
    'hasService',
    'hasApps',
    'hasFederatedUsers',
    'firstUserEntity',
    'hasLegalHold',
    'display_name',
  ]);

  const guardCall = useNoInternetCallGuard({
    description: translate('callNotEstablishedDescription'),
    descriptionPoints: [
      translate('callNotEstablishedDescriptionPoint1'),
      translate('callNotEstablishedDescriptionPoint2'),
      translate('callNotEstablishedDescriptionPoint3'),
    ],
    title: translate('callNotEstablishedTitle'),
    translate,
  });
  const {isCallConnecting, isCallActive} = useConversationCall(conversation);

  const {isActivatedAccount} = useKoSubscribableChildren(selfUser, ['isActivatedAccount']);
  const {joinedCall, activeCalls} = useKoSubscribableChildren(callState, ['joinedCall', 'activeCalls']);

  const currentFocusedElementRef = useRef<HTMLButtonElement | null>(null);

  // using ref for immediate double-click protection
  const isStartingCallRef = useRef(false);

  // Reset local state when a call becomes active or cleared
  if (isStartingCallRef.current && (isCallActive || activeCalls.length === 0)) {
    isStartingCallRef.current = false;
  }

  // Button is disabled if starting, connecting, or already active
  const isCallButtonDisabled = isReadOnlyConversation || isStartingCallRef.current || isCallConnecting || isCallActive;

  // Offline the call button stays focusable and explains itself, instead of being disabled
  const hasNoInternet = useNoInternetState(state => {
    return state.hasNoInternet;
  });
  const isOffline = isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName) && hasNoInternet;
  const callLabel = isOffline
    ? translate('featureNotAvailableOffline', {feature: translate('tooltipConversationCall')})
    : translate('tooltipConversationCall');

  const badgeTranslationKey = useMemo(() => {
    if (is1to1 && isRequest) {
      return '';
    }

    return generateWarningBadgeKey({
      hasExternal,
      hasFederated: hasFederatedUsers,
      hasGuest: hasDirectGuest,
      hasService: hasService || hasApps,
    });
  }, [hasApps, hasDirectGuest, hasExternal, hasFederatedUsers, hasService, is1to1, isRequest]);

  const hasCall = useMemo(() => {
    const hasEntities = !isNullOrUndefined(joinedCall);
    return hasEntities && matchQualifiedIds(conversation.qualifiedId, joinedCall.conversation.qualifiedId);
  }, [conversation, joinedCall]);

  const showCallControls = ConversationFilter.showCallControls(conversation, hasCall);

  const conversationSubtitle = is1to1 && firstUserEntity?.isFederated === true ? (firstUserEntity?.handle ?? '') : '';

  const conversationDetailsTooltip = translate('tooltipConversationPeople', {displayName});

  // To be changed when design chooses a breakpoint, the conditional can be integrated to the ui-kit directly
  const mdBreakpoint = useMatchMedia('max-width: 1000px');
  const smBreakpoint = useMatchMedia(QUERY.tabletSMDown);

  const {close: closeRightSidebar} = useAppMainState(state => {
    return state.rightSidebar;
  });

  const {setCurrentView: setView} = useAppMainState(state => {
    return state.responsiveView;
  });

  const setLeftSidebar = (): void => {
    setView(ViewType.MOBILE_LEFT_SIDEBAR);
    closeRightSidebar();
  };

  const showDetails = useCallback(
    (addParticipants: boolean): void => {
      const panelId = addParticipants ? PanelState.ADD_PARTICIPANTS : PanelState.CONVERSATION_DETAILS;

      openRightSidebar(panelId, {entity: conversation});
    },
    [conversation, openRightSidebar],
  );

  const showAddParticipant = useCallback(() => {
    if (is1to1 || isMeeting) {
      return;
    }

    if (!isActiveParticipant) {
      return showDetails(false);
    }

    if (isGroupOrChannel) {
      showDetails(true);
    } else {
      amplify.publish(WebAppEvents.CONVERSATION.CREATE_GROUP, 'conversation_details', firstUserEntity);
    }
  }, [firstUserEntity, isActiveParticipant, isGroupOrChannel, isMeeting, showDetails, is1to1]);

  useEffect(() => {
    // TODO remove the titlebar for now to ensure that buttons are clickable in macOS wrappers
    window.setTimeout(() => {
      return document.querySelector('.titlebar')?.remove();
    }, TIME_IN_MILLIS.SECOND);

    amplify.subscribe(WebAppEvents.SHORTCUT.PEOPLE, () => {
      return showDetails(false);
    });
    amplify.subscribe(WebAppEvents.SHORTCUT.ADD_PEOPLE, () => {
      if (isActivatedAccount) {
        showAddParticipant();
      }
    });

    return () => {
      amplify.unsubscribeAll(WebAppEvents.SHORTCUT.PEOPLE);
      amplify.unsubscribeAll(WebAppEvents.SHORTCUT.ADD_PEOPLE);
    };
  }, [isActivatedAccount, showAddParticipant, showDetails]);

  const onClickCollectionButton = (): boolean => {
    return amplify.publish(WebAppEvents.CONTENT.SWITCH, ContentState.COLLECTION);
  };

  const onClickDetails = (): void => {
    return showDetails(false);
  };

  const startCallAndShowAlert = (): void => {
    if (isStartingCallRef.current || isCallButtonDisabled || isOffline) {
      return;
    }

    isStartingCallRef.current = true;

    guardCall(async () => {
      try {
        await callActions.startAudio(conversation);
        isStartingCallRef.current = false;
        showStartedCallAlert(isGroupOrChannel);
      } catch {
        // Re-enable on error
        isStartingCallRef.current = false;
      }
    });
  };

  const onClickStartAudio = (): void => {
    startCallAndShowAlert();

    if (smBreakpoint) {
      setLeftSidebar();
    }
  };

  useEffect(() => {
    if (activeCalls.length === 0 && !isNullOrUndefined(currentFocusedElementRef.current)) {
      currentFocusedElementRef.current.focus();
      currentFocusedElementRef.current = null;
    }
  }, [activeCalls.length]);

  const {showStartedCallAlert} = useCallAlertState();

  return (
    <ul
      id="conversation-title-bar"
      className={cx('conversation-title-bar', {
        'is-right-panel-open': isRightSidebarOpen,
        'conversation-title-bar--with-bottom-divider': withBottomDivider,
      })}
    >
      <li className="conversation-title-bar-library">
        {isMeeting && (
          <IconButton
            variant={IconButtonVariant.SECONDARY}
            className="conversation-title-bar-icon icon-back"
            css={{marginBottom: 0}}
            onClick={createNavigate('/meetings')}
            title={translate('meetings.chat.back')}
            aria-label={translate('meetings.chat.back')}
            data-uie-name="do-close-meeting-chat"
          />
        )}

        {smBreakpoint && !isMeeting && (
          <IconButton
            variant={IconButtonVariant.SECONDARY}
            className="conversation-title-bar-icon icon-back"
            css={{marginBottom: 0}}
            onClick={setLeftSidebar}
            aria-label={translate('index.goBack')}
          />
        )}

        {isSharedDriveSearchViewOpen && (
          <button
            className="conversation-title-bar-icon conversation-title-bar-icon--borderless"
            type="button"
            title={translate('fullsearchCancelLabel')}
            aria-label={translate('fullsearchCancelLabel')}
            onClick={onCloseSharedDriveSearchView}
            data-uie-name="do-close-shared-drive-search"
          >
            <Icon.CloseIcon />
          </button>
        )}

        {isActivatedAccount && !mdBreakpoint && !isSharedDriveSearchViewOpen && (
          <button
            className="conversation-title-bar-icon icon-search"
            type="button"
            title={translate('tooltipConversationSearch')}
            aria-label={translate('tooltipConversationSearch')}
            onClick={onClickCollectionButton}
            data-uie-name="do-collections"
          >
            <span className="visually-hidden">{translate('tooltipConversationSearch')}</span>
          </button>
        )}
      </li>

      <li className="conversation-title-bar-name">
        <div
          id="show-participants"
          onClick={onClickDetails}
          title={conversationDetailsTooltip}
          aria-label={conversationDetailsTooltip}
          onKeyDown={event => {
            return handleKeyDown({
              event,
              callback: onClickDetails,
              keys: [KEY.ENTER, KEY.SPACE],
            });
          }}
          data-placement="bottom"
          role="button"
          tabIndex={TabIndex.FOCUSABLE}
          data-uie-name="do-participants"
        >
          <div className="conversation-title-bar-name-label--wrapper">
            {hasLegalHold && (
              <LegalHoldDot
                dataUieName="status-legal-hold-conversation"
                className="conversation-title-bar-legal-hold"
                conversation={conversation}
                isInteractive
              />
            )}

            <span className="conversation-title-bar-name-label" data-uie-name="status-conversation-title-bar-label">
              {displayName}
            </span>

            <ConversationVerificationBadges conversation={conversation} />
          </div>

          {isNonEmptyString(conversationSubtitle) ? (
            <div className="conversation-title-bar-name--subtitle">{conversationSubtitle}</div>
          ) : (
            conversationSubtitle
          )}
        </div>
      </li>

      <li className="conversation-title-bar-icons">
        {!isSharedDriveSearchViewOpen && (
          <>
            {showCallControls && !mdBreakpoint && (
              <button
                type="button"
                className="conversation-title-bar-icon"
                title={callLabel}
                aria-label={callLabel}
                aria-disabled={isOffline || undefined}
                onClick={event => {
                  currentFocusedElementRef.current = event.currentTarget;
                  startCallAndShowAlert();
                }}
                data-uie-name="do-call"
                disabled={isCallButtonDisabled}
              >
                <CallIcon />
              </button>
            )}

            {mdBreakpoint ? (
              <>
                <IconButton
                  className="icon-search"
                  css={{marginBottom: 0}}
                  title={translate('tooltipConversationSearch')}
                  aria-label={translate('tooltipConversationSearch')}
                  onClick={onClickCollectionButton}
                  data-uie-name="do-collections"
                >
                  <span className="visually-hidden">{translate('tooltipConversationSearch')}</span>
                </IconButton>
                {showCallControls && (
                  <IconButton
                    title={callLabel}
                    aria-label={callLabel}
                    aria-disabled={isOffline || undefined}
                    css={{marginBottom: 0, ...ariaDisabledStyle}}
                    onClick={onClickStartAudio}
                    data-uie-name="do-call"
                    disabled={isCallButtonDisabled}
                  >
                    <CallIcon />
                  </IconButton>
                )}
              </>
            ) : (
              <button
                type="button"
                title={translate('tooltipConversationInfo')}
                aria-label={translate('tooltipConversationInfo')}
                onClick={onClickDetails}
                className={cx('conversation-title-bar-icon', {active: isRightSidebarOpen})}
                data-uie-name="do-open-info"
              >
                <Icon.InfoIcon />
              </button>
            )}
          </>
        )}
      </li>

      {renderWarningBadge({
        badgeTranslationKey,
        translate,
      })}
    </ul>
  );
};

type BadgeKeys =
  | 'External'
  | 'ExternalAndGuest'
  | 'ExternalAndGuestAndApps'
  | 'ExternalAndApps'
  | 'Federated'
  | 'FederatedAndExternal'
  | 'FederatedAndExternalAndGuest'
  | 'FederatedAndExternalAndGuestAndApps'
  | 'FederatedAndExternalAndApps'
  | 'FederatedAndGuest'
  | 'FederatedAndGuestAndApps'
  | 'FederatedAndApps'
  | 'GuestAndApps'
  | 'Apps';

type WarningBadgeKey = '' | 'guestRoomConversationBadge' | `${'guestRoomConversationBadge'}${BadgeKeys}`;
type NonEmptyWarningBadgeKey = Exclude<WarningBadgeKey, ''>;

type RenderWarningBadgeOptions = {
  readonly badgeTranslationKey: WarningBadgeKey;
  readonly translate: Translate;
};

const warningBadgeBoldMarker = createReactTranslationMarker('title-bar-warning-badge-bold');

function getWarningBadgeTranslatedText(translationKey: NonEmptyWarningBadgeKey, translate: Translate): string {
  const translatedText = translate(translationKey, undefined, {
    bold: warningBadgeBoldMarker.start,
    '/bold': warningBadgeBoldMarker.end,
  });

  if (translationKey === 'guestRoomConversationBadgeFederated') {
    return translatedText.replace('/bold]', warningBadgeBoldMarker.end);
  }

  return translatedText;
}

function renderWarningBadgeTranslation(translationKey: NonEmptyWarningBadgeKey, translate: Translate): ReactNode[] {
  return renderReactTranslation({
    translatedText: getWarningBadgeTranslatedText(translationKey, translate),
    componentReplacements: [
      {
        start: warningBadgeBoldMarker.start,
        end: warningBadgeBoldMarker.end,
        render(children): ReactNode {
          return <strong>{children}</strong>;
        },
      },
    ],
    nodeReplacements: [],
    valueReplacements: [],
  });
}

function renderWarningBadge(options: RenderWarningBadgeOptions): ReactNode {
  const {badgeTranslationKey, translate} = options;

  if (!isNonEmptyString(badgeTranslationKey)) {
    return null;
  }

  const nonEmptyBadgeTranslationKey = badgeTranslationKey as NonEmptyWarningBadgeKey;

  return (
    <li className="conversation-title-bar-indication-badge" data-uie-name="status-indication-badge">
      {renderWarningBadgeTranslation(nonEmptyBadgeTranslationKey, translate)}
    </li>
  );
}

export function generateWarningBadgeKey({
  hasFederated,
  hasExternal,
  hasGuest,
  hasService,
}: {
  hasExternal?: boolean;
  hasFederated?: boolean;
  hasGuest?: boolean;
  hasService?: boolean;
}): WarningBadgeKey {
  const baseKey = 'guestRoomConversationBadge';
  const extras = [];
  if (hasGuest === true && hasExternal !== true && hasService !== true && hasFederated !== true) {
    return baseKey;
  }
  if (hasFederated === true) {
    extras.push('Federated');
  }
  if (hasExternal === true) {
    extras.push('External');
  }
  if (hasGuest === true) {
    extras.push('Guest');
  }
  if (hasService === true) {
    extras.push('Apps');
  }
  if (extras.length === 0) {
    return '';
  }
  return `${baseKey}${extras.join('And')}` as WarningBadgeKey;
}
