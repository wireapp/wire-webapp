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

import {
  isEmptyArray,
  isFunction,
  isNonEmptyArray,
  isNonEmptyString,
  isNullOrUndefined,
  isNumber,
  isUndefined,
} from '@sindresorhus/is';
import {amplify} from 'amplify';
import ko from 'knockout';
import {isDefined} from 'ts-extras';
import {container} from 'tsyringe';
import {debounce} from 'underscore';

import {LegalHoldStatus} from '@wireapp/protocol-messaging';

import {CallMessage} from './message/callMessage';
import type {ContentMessage} from './message/contentMessage';
import type {Message} from './message/message';
import {PingMessage} from './message/pingMessage';
import type {User} from './user/user';

import {
  CONVERSATION_ACCESS_ROLE,
  CONVERSATION_ACCESS,
  CONVERSATION_LEGACY_ACCESS_ROLE,
  CONVERSATION_TYPE,
  GROUP_CONVERSATION_TYPE,
  ADD_PERMISSION,
  CONVERSATION_CELLS_STATE,
} from '../../apiClient/conversation/conversation';
import {DefaultConversationRoleName} from '../../apiClient/conversation/conversationRole';
import {RECEIPT_MODE} from '../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {UserType} from '../../apiClient/user/user';
import {useLegalHoldModalState} from '../../components/modals/legalHoldModal/legalHoldModal.state';
import {Config} from '../../config';
import {ConversationError} from '../../error/conversationError';
import {isContentMessage, isDeleteMessage} from '../../guards/message';
import type {Logger} from '../../logger/logger';
import {StatusType} from '../../message/statusType';
import {ContentState, useAppState} from '../../page/useAppState';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {getLogger} from '../../util/logger';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {truncate} from '../../util/stringUtil';
import {WebAppEvents} from '../../webAppEvents';
import {ClientRepository} from '../client/clientRepository';
import {ConnectionEntity} from '../connection/connectionEntity';
import {ACCESS_STATE} from '../conversation/accessState';
import {ConversationRepository, CONVERSATION_READONLY_STATE} from '../conversation/conversationRepository';
import {isProteusTeam1to1Conversation, isSelfConversation} from '../conversation/conversationSelectors';
import {ConversationStatus} from '../conversation/conversationStatus';
import {ConversationVerificationState} from '../conversation/conversationVerificationState';
import {NOTIFICATION_STATE} from '../conversation/notificationSetting';
import {ConversationRecord} from '../storage/record/conversationRecord';
import {TeamState} from '../team/teamState';

const userSearchDebounceInMilliseconds = 100;
const decimalRadix = 10;

function isUnsent(message: Message): boolean {
  return Conversation.keepUnsentMessagesLast && message.sendingState() !== 'sent';
}

export interface UnreadState {
  allEvents: Message[];
  allMessages: ContentMessage[];
  calls: CallMessage[];
  otherMessages: ContentMessage[];
  pings: PingMessage[];
  selfMentions: ContentMessage[];
  selfReplies: ContentMessage[];
  systemMessages: Message[];
}

enum TIMESTAMP_TYPE {
  ARCHIVED = 'archivedTimestamp',
  CLEARED = 'cleared_timestamp',
  LAST_EVENT = 'last_event_timestamp',
  LAST_READ = 'last_read_timestamp',
  LAST_SERVER = 'last_server_timestamp',
  MUTED = 'mutedTimestamp',
}

export class Conversation {
  private readonly teamState: TeamState;
  public readonly archivedState: ko.Observable<boolean>;
  public readonly readOnlyState: ko.Observable<CONVERSATION_READONLY_STATE | null>;
  private readonly incomingMessages: ko.ObservableArray<Message>;
  public readonly isProteusTeam1to1: ko.PureComputed<boolean>;
  public readonly isConversationWithBlockedUser: ko.PureComputed<boolean>;
  public readonly isConversationWithDeletedUser: ko.PureComputed<boolean>;
  public readonly is1to1ConversationWithDeletedUser: ko.PureComputed<boolean>;
  public readonly isReadOnlyConversation: ko.PureComputed<boolean>;
  public readonly last_server_timestamp: ko.Observable<number>;
  private readonly logger: Logger;
  public readonly mutedState: ko.Observable<number>;
  public readonly mutedTimestamp: ko.Observable<number>;
  private readonly publishPersistState: ReturnType<typeof debounce<() => void>>;
  private shouldPersistStateChanges: boolean;
  public blockLegalHoldMessage: boolean;
  public hasCreationMessage: boolean;
  public readonly accessCode: ko.Observable<string>;
  public readonly accessCodeHasPassword: ko.Observable<boolean | undefined>;
  public readonly accessState: ko.Observable<ACCESS_STATE>;
  public readonly archivedTimestamp: ko.Observable<number>;
  public readonly cleared_timestamp: ko.Observable<number>;
  public readonly connection: ko.Observable<ConnectionEntity | null>;
  // TODO(Federation): Currently the 'creator' just refers to a user id but it has to become a qualified id
  public creator: string;
  public groupId?: string;
  public epoch: number = -1;
  public cipherSuite: number = 1;
  // Initial protocol is a protocol that was known by a webapp before any protocol update happened. For newly created conversations it is the same as protocol.
  public initialProtocol: CONVERSATION_PROTOCOL;
  /** Whether this group has no eligible admins and is scheduled for automatic deletion. */
  public readonly isGhostGroup: ko.Observable<boolean>;
  public readonly display_name: ko.PureComputed<string>;
  public readonly firstUserEntity: ko.PureComputed<User | undefined>;
  public readonly globalMessageTimer: ko.Observable<number | null>;
  public readonly hasContentMessages: ko.Observable<boolean>;
  public readonly hasAdditionalMessages: ko.Observable<boolean>;
  public readonly hasGlobalMessageTimer: ko.PureComputed<boolean>;
  public readonly hasGuest: ko.PureComputed<boolean>;
  public readonly hasDirectGuest: ko.PureComputed<boolean>;
  public readonly hasLegalHold: ko.Computed<boolean>;
  public readonly hasService: ko.PureComputed<boolean>;
  public readonly hasApps: ko.PureComputed<boolean>;
  public readonly hasUnread: ko.PureComputed<boolean>;
  public id: string;
  public readonly inTeam: ko.PureComputed<boolean>;
  public readonly lastDeliveredMessage: ko.PureComputed<Message | undefined>;
  public readonly is_archived: ko.Observable<boolean>;
  public readonly is_cleared: ko.PureComputed<boolean>;
  /** Indicates if the conversation is currently loading messages into its state. */
  public readonly isLoadingMessages: ko.Observable<boolean>;
  public readonly isTextInputReady: ko.Observable<boolean>;
  public readonly is_verified: ko.PureComputed<boolean | undefined>;
  public readonly is1to1: ko.PureComputed<boolean>;
  public readonly isActiveParticipant: ko.PureComputed<boolean>;
  public readonly isClearable: ko.PureComputed<boolean>;
  public readonly isCreatedBySelf: ko.PureComputed<boolean>;
  public readonly isGroup: ko.PureComputed<boolean>;
  public readonly isChannel: ko.PureComputed<boolean>;
  public readonly isMeeting: ko.PureComputed<boolean>;
  public readonly isGroupOrChannel: ko.PureComputed<boolean>;
  public readonly isGuest: ko.Observable<boolean>;
  public readonly isGuestRoom: ko.PureComputed<boolean>;
  public readonly isGuestAndServicesRoom: ko.PureComputed<boolean>;
  public readonly isServicesRoom: ko.PureComputed<boolean>;
  public readonly isLeavable: ko.PureComputed<boolean>;
  public readonly isMutable: ko.PureComputed<boolean>;
  public readonly isRequest: ko.PureComputed<boolean>;
  /** @deprecated use isSelfConversation from conversationSelectors */
  public readonly isSelf: ko.PureComputed<boolean>;
  public readonly isTeamOnly: ko.PureComputed<boolean>;
  public readonly last_event_timestamp: ko.Observable<number>;
  public readonly last_read_timestamp: ko.Observable<number>;
  /** The locally selected message from which this conversation is manually unread. */
  public readonly manualUnreadTimestamp: ko.Observable<number | undefined>;
  /** Read boundary used for local unread presentation and history loading. */
  public readonly effectiveReadTimestamp: ko.PureComputed<number>;
  /** While true, viewing messages does not advance the read marker (in-memory only) */
  public readonly isAutoReadSuppressed: ko.Observable<boolean>;
  public readonly legalHoldStatus: ko.Observable<LegalHoldStatus>;
  public readonly localMessageTimer: ko.Observable<number>;
  public readonly messages_unordered: ko.ObservableArray<Message>;
  /** Sorted messages that are ready to be displayed in the conversation */
  public readonly messages: ko.PureComputed<Message[]>;
  public readonly initialMessage: ko.Observable<Message | undefined>;
  public readonly messageTimer: ko.PureComputed<number>;
  /** The timer that the team or the conversation sets for everyone, without the user's own choice; `undefined` when none */
  public readonly adminEnforcedMessageTimer: ko.PureComputed<number | undefined>;
  /** The timer the user chose for themselves, whether or not an admin enforces one; `undefined` when none or when self-deleting messages are unavailable here */
  public readonly userRequestedMessageTimer: ko.PureComputed<number | undefined>;
  public readonly name: ko.Observable<string>;
  public readonly notificationState: ko.PureComputed<number>;
  public readonly participating_user_ets: ko.ObservableArray<User>;
  public readonly participating_user_ids: ko.ObservableArray<QualifiedId>;
  public readonly allUserEntities: ko.PureComputed<User[]>;
  public readonly receiptMode: ko.Observable<RECEIPT_MODE>;
  public readonly isSelfUserRemoved: ko.PureComputed<boolean>;
  public readonly roles: ko.Observable<Record<string, string>>;
  public readonly selfUser: ko.Observable<User | undefined>;
  // TODO: Remove this when the conversation will be fully migrated to virtualized messages list
  public readonly isLastMessageVisible: ko.Observable<boolean>;
  public readonly servicesCount: ko.PureComputed<number>;
  public readonly showNotificationsEverything: ko.PureComputed<boolean>;
  public readonly showNotificationsMentionsAndReplies: ko.PureComputed<boolean>;
  public readonly showNotificationsNothing: ko.PureComputed<boolean>;
  public readonly protocol: CONVERSATION_PROTOCOL;
  public status: ko.Observable<ConversationStatus>;
  public teamId: string;
  public readonly type: ko.Observable<CONVERSATION_TYPE>;
  public readonly unreadState: ko.PureComputed<UnreadState>;
  public readonly verification_state = ko.observable(ConversationVerificationState.UNVERIFIED);
  public readonly mlsVerificationState = ko.observable(ConversationVerificationState.UNVERIFIED);
  public readonly withAllTeamMembers: ko.Observable<boolean>;
  public readonly hasExternal: ko.PureComputed<boolean>;
  public readonly hasFederatedUsers: ko.PureComputed<boolean>;
  public accessModes?: CONVERSATION_ACCESS[];
  public accessRole?: CONVERSATION_LEGACY_ACCESS_ROLE | CONVERSATION_ACCESS_ROLE[];
  public domain: string;
  public readonly groupConversationType: ko.Observable<GROUP_CONVERSATION_TYPE>;
  public conversationModerator: ko.Observable<ADD_PERMISSION>;
  public cellsState: ko.Observable<CONVERSATION_CELLS_STATE>;

  static get TIMESTAMP_TYPE(): typeof TIMESTAMP_TYPE {
    return TIMESTAMP_TYPE;
  }

  /**
   * Set once at startup, with the outbox: messages that are not sent yet (pending, or failed and waiting for a retry)
   * are listed after all others, so that a message sent meanwhile appears above them.
   */
  static keepUnsentMessagesLast = false;

  constructor(
    conversation_id: string,
    domain: string,
    protocol: CONVERSATION_PROTOCOL,
    private readonly translate: Translate,
    teamState = container.resolve(TeamState),
  ) {
    this.teamState = teamState;
    this.id = conversation_id;

    this.domain = domain;
    this.protocol = protocol;

    this.logger = getLogger('Conversation');
    this.initialProtocol = this.protocol;
    this.accessState = ko.observable(ACCESS_STATE.OTHER.UNKNOWN);
    this.accessCode = ko.observable('');
    this.accessCodeHasPassword = ko.observable();
    this.creator = '';
    this.name = ko.observable('');
    this.teamId = '';
    this.type = ko.observable(CONVERSATION_TYPE.REGULAR);
    this.groupConversationType = ko.observable<GROUP_CONVERSATION_TYPE>(GROUP_CONVERSATION_TYPE.GROUP_CONVERSATION);
    this.conversationModerator = ko.observable<ADD_PERMISSION>(ADD_PERMISSION.ADMINS);
    this.cellsState = ko.observable<CONVERSATION_CELLS_STATE>(CONVERSATION_CELLS_STATE.DISABLED);
    // TODO: Remove this when the conversation will be fully migrated to virtualized messages list
    this.isLastMessageVisible = ko.observable(true);
    this.isLoadingMessages = ko.observable(false);
    this.isTextInputReady = ko.observable(false);

    this.participating_user_ets = ko.observableArray([]); // Does not include self user
    this.participating_user_ids = ko.observableArray([]); // Does not include self user
    this.allUserEntities = ko.pureComputed(() => {
      const selfUser = this.selfUser();
      const selfUserArray = !isUndefined(selfUser) ? [selfUser] : [];
      return selfUserArray.concat(this.participating_user_ets());
    });
    this.selfUser = ko.observable();
    this.roles = ko.observable({});

    this.hasCreationMessage = false;

    this.firstUserEntity = ko.pureComputed(() => {
      return this.participating_user_ets()[0];
    });

    this.isGuest = ko.observable(false);

    this.inTeam = ko.pureComputed(() => {
      const isSameTeam = this.selfUser()?.teamId === this.teamId;
      const isSameDomain = this.domain === this.selfUser()?.domain;
      return isNonEmptyString(this.teamId) && isSameTeam && !this.isGuest() && isSameDomain;
    });
    this.isGuestRoom = ko.pureComputed(() => {
      return this.accessState() === ACCESS_STATE.TEAM.GUEST_ROOM;
    });
    this.isGuestAndServicesRoom = ko.pureComputed(() => {
      return this.accessState() === ACCESS_STATE.TEAM.GUESTS_SERVICES;
    });
    this.isServicesRoom = ko.pureComputed(() => {
      return this.accessState() === ACCESS_STATE.TEAM.SERVICES;
    });
    this.isTeamOnly = ko.pureComputed(() => {
      return this.accessState() === ACCESS_STATE.TEAM.TEAM_ONLY;
    });
    this.withAllTeamMembers = ko.observable(false);

    this.isProteusTeam1to1 = ko.pureComputed(() => {
      return isProteusTeam1to1Conversation({
        name: this.name(),
        protocol: this.protocol,
        type: this.type(),
        inTeam: isNonEmptyString(this.teamId),
        otherMembersLength: this.participating_user_ids().length,
      });
    });

    this.isConversationWithBlockedUser = ko.pureComputed(() => {
      return this.connection()?.isBlocked() === true;
    });

    this.isConversationWithDeletedUser = ko.pureComputed(() => {
      const hasDeletedUser = this.participating_user_ets().some(userEntity => {
        return userEntity.isDeleted;
      });
      return hasDeletedUser;
    });

    this.is1to1ConversationWithDeletedUser = ko.pureComputed(() => {
      return !!this.is1to1() && this.isConversationWithDeletedUser();
    });

    this.isReadOnlyConversation = ko.pureComputed(() => {
      return (
        this.isConversationWithBlockedUser() ||
        this.is1to1ConversationWithDeletedUser() ||
        this.readOnlyState() !== null ||
        this.accessState() === undefined
      );
    });

    this.isGroup = ko.pureComputed(() => {
      const isGroupConversation =
        this.type() === CONVERSATION_TYPE.REGULAR &&
        this.groupConversationType() === GROUP_CONVERSATION_TYPE.GROUP_CONVERSATION;
      return isGroupConversation && !this.isProteusTeam1to1();
    });

    this.isChannel = ko.pureComputed(() => {
      return this.groupConversationType() === GROUP_CONVERSATION_TYPE.CHANNEL;
    });

    this.isMeeting = ko.pureComputed(() => {
      return this.groupConversationType() === GROUP_CONVERSATION_TYPE.MEETING;
    });

    this.isGroupOrChannel = ko.pureComputed(() => {
      return this.isGroup() || this.isChannel();
    });

    this.is1to1 = ko.pureComputed(() => {
      const is1to1Conversation = this.type() === CONVERSATION_TYPE.ONE_TO_ONE;
      return is1to1Conversation || this.isProteusTeam1to1();
    });
    this.isRequest = ko.pureComputed(() => {
      return (
        this.type() === CONVERSATION_TYPE.CONNECT || (this.is1to1() && this.participating_user_ets()[0]?.isRequest())
      );
    });
    this.isSelf = ko.pureComputed(() => {
      return this.type() === CONVERSATION_TYPE.SELF;
    });

    this.hasDirectGuest = ko.pureComputed(() => {
      const hasGuestUser = this.participating_user_ets().some(userEntity => {
        return userEntity.isDirectGuest();
      });
      return hasGuestUser && (this.isGroupOrChannel() || this.isMeeting());
    });
    this.hasGuest = ko.pureComputed(() => {
      const hasGuestUser = this.participating_user_ets().some(userEntity => {
        return userEntity.isGuest();
      });
      return hasGuestUser && (this.isGroupOrChannel() || this.isMeeting());
    });
    this.hasService = ko.pureComputed(() => {
      return this.participating_user_ets().some(userEntity => {
        return userEntity.isService;
      });
    });
    this.hasApps = ko.pureComputed(() => {
      return this.participating_user_ets().some(userEntity => {
        return userEntity.type === UserType.APP;
      });
    });
    this.hasExternal = ko.pureComputed(() => {
      return this.participating_user_ets().some(userEntity => {
        return userEntity.isExternal();
      });
    });
    this.hasFederatedUsers = ko.pureComputed(() => {
      return this.participating_user_ets().some(userEntity => {
        return userEntity.isFederated;
      });
    });
    this.servicesCount = ko.pureComputed(() => {
      return this.participating_user_ets().filter(userEntity => {
        return userEntity.isService;
      }).length;
    });

    // in case this is a one2one conversation this is the connection to that user
    this.connection = ko.observable(null);
    this.connection.subscribe(connectionEntity => {
      const connectedUserId = connectionEntity?.userId;
      if (
        !isUndefined(connectedUserId) &&
        this.participating_user_ids().every(user => {
          return !matchQualifiedIds(user, connectedUserId);
        })
      ) {
        this.participating_user_ids.push(connectedUserId);
      }
    });

    // E2EE conversation states
    this.archivedState = ko.observable(false).extend({notify: 'always'});
    this.mutedState = ko.observable(NOTIFICATION_STATE.EVERYTHING);

    this.archivedTimestamp = ko.observable(0);
    this.cleared_timestamp = ko.observable(0);
    this.last_event_timestamp = ko.observable(0);
    this.last_read_timestamp = ko.observable(0);
    this.manualUnreadTimestamp = ko.observable<number | undefined>(undefined);
    this.effectiveReadTimestamp = ko.pureComputed(() => {
      const manualUnreadTimestamp = this.manualUnreadTimestamp();
      return isUndefined(manualUnreadTimestamp) ? this.last_read_timestamp() : manualUnreadTimestamp - 1;
    });
    this.isAutoReadSuppressed = ko.observable(false);
    this.last_server_timestamp = ko.observable(0);
    this.mutedTimestamp = ko.observable(0);
    this.initialMessage = ko.observable();

    this.readOnlyState = ko.observable<CONVERSATION_READONLY_STATE | null>(null);

    // Conversation states for view
    this.notificationState = ko.pureComputed(() => {
      if (isUndefined(this.selfUser())) {
        return NOTIFICATION_STATE.NOTHING;
      }
      return this.mutedState();
    });

    this.is_archived = this.archivedState;
    this.is_cleared = ko.pureComputed(() => {
      return this.last_event_timestamp() <= this.cleared_timestamp();
    });
    this.is_verified = ko.pureComputed(() => {
      if (!this.hasInitializedUsers()) {
        return undefined;
      }

      return this.allUserEntities().every(userEntity => {
        return userEntity.is_verified();
      });
    });

    this.legalHoldStatus = ko.observable(LegalHoldStatus.DISABLED);
    this.isGhostGroup = ko.observable(false);

    this.hasLegalHold = ko.computed(() => {
      const isInitialized = this.hasInitializedUsers();
      const hasLegalHold =
        isInitialized &&
        this.allUserEntities().some(userEntity => {
          return userEntity.isOnLegalHold();
        });

      if (isInitialized) {
        this.legalHoldStatus(hasLegalHold ? LegalHoldStatus.ENABLED : LegalHoldStatus.DISABLED);
      }

      if (!hasLegalHold) {
        const {closeRequestModal} = useLegalHoldModalState.getState();
        closeRequestModal(this.id);
      }

      return hasLegalHold;
    });

    this.blockLegalHoldMessage = false;

    this.legalHoldStatus.subscribe(legalHoldStatus => {
      if (!this.blockLegalHoldMessage && !isSelfConversation(this) && this.hasInitializedUsers()) {
        const selfUser = this.selfUser();
        if (selfUser === undefined) {
          return;
        }
        amplify.publish(WebAppEvents.CONVERSATION.INJECT_LEGAL_HOLD_MESSAGE, {
          conversationEntity: this,
          legalHoldStatus,
          userId: selfUser.qualifiedId,
        });
      }
    });

    this.isCreatedBySelf = ko.pureComputed(() => {
      return this.selfUser()?.id === this.creator && !this.isSelfUserRemoved();
    });

    this.showNotificationsEverything = ko.pureComputed(() => {
      return this.notificationState() === NOTIFICATION_STATE.EVERYTHING;
    });
    this.showNotificationsNothing = ko.pureComputed(() => {
      return this.notificationState() === NOTIFICATION_STATE.NOTHING;
    });
    this.showNotificationsMentionsAndReplies = ko.pureComputed(() => {
      return this.notificationState() === NOTIFICATION_STATE.MENTIONS_AND_REPLIES;
    });

    this.status = ko.observable(ConversationStatus.CURRENT_MEMBER);
    this.isSelfUserRemoved = ko.pureComputed(() => {
      return this.status() === ConversationStatus.PAST_MEMBER;
    });
    this.isActiveParticipant = ko.pureComputed(() => {
      return !this.isSelfUserRemoved() && !this.isGuest();
    });
    this.isClearable = ko.pureComputed(() => {
      return !this.isRequest() && !this.is_cleared();
    });
    this.isLeavable = ko.pureComputed(() => {
      return this.isGroupOrChannel() && !this.isSelfUserRemoved();
    });
    this.isMutable = ko.pureComputed(() => {
      return !this.isRequest() && !this.isSelfUserRemoved();
    });

    // Messages
    this.localMessageTimer = ko.observable(0);
    this.globalMessageTimer = ko.observable<number | null>(null);

    this.receiptMode = ko.observable(RECEIPT_MODE.OFF);

    // Self-deleting messages are not available for conversations
    // with Cells enabled.
    // Otherwise the team configuration for self-deleting messages has
    // always precedence over conversation or local settings.
    // https://wearezeta.atlassian.net/wiki/spaces/SER/pages/474873953/Tech+spec+Self-deleting+messages+feature+config
    //
    // E.g. If a user is participant of a foreign conversation
    // that enforces self-deleting messages while self-deleting
    // messages are disabled for the users team, the user will
    // send normal messages (not self-deleting) and ignore the
    // setting of the conversation.
    this.messageTimer = ko.pureComputed(() => {
      // If cells is enabled for a conversation, always return 0
      if (isFunction(this.cellsState) && this.cellsState() !== CONVERSATION_CELLS_STATE.DISABLED) {
        return 0;
      }
      // If team does not allow self-deleting messages, return 0
      if (!this.teamState.isSelfDeletingMessagesEnabled()) {
        return 0;
      }
      // If team enforces a timeout, use it
      const enforcedTimeout = this.teamState.getEnforcedSelfDeletingMessagesTimeout();
      if (isNumber(enforcedTimeout) && enforcedTimeout !== 0) {
        return enforcedTimeout;
      }
      // Otherwise, use global or local timer if available
      const globalMessageTimer = this.globalMessageTimer();
      if (globalMessageTimer !== null) {
        return globalMessageTimer;
      }
      const localMessageTimer = this.localMessageTimer();
      if (isNumber(localMessageTimer) && localMessageTimer !== 0) {
        return this.localMessageTimer();
      }
      return 0;
    });
    this.userRequestedMessageTimer = ko.pureComputed(() => {
      if (isFunction(this.cellsState) && this.cellsState() !== CONVERSATION_CELLS_STATE.DISABLED) {
        return undefined;
      }
      if (!this.teamState.isSelfDeletingMessagesEnabled()) {
        return undefined;
      }
      const localMessageTimer = this.localMessageTimer();
      return isNumber(localMessageTimer) && localMessageTimer > 0 ? localMessageTimer : undefined;
    });
    this.adminEnforcedMessageTimer = ko.pureComputed(() => {
      if (isFunction(this.cellsState) && this.cellsState() !== CONVERSATION_CELLS_STATE.DISABLED) {
        return undefined;
      }
      if (!this.teamState.isSelfDeletingMessagesEnabled()) {
        return undefined;
      }
      const enforcedTimeout = this.teamState.getEnforcedSelfDeletingMessagesTimeout();
      if (isNumber(enforcedTimeout) && enforcedTimeout > 0) {
        return enforcedTimeout;
      }
      const globalMessageTimer = this.globalMessageTimer();
      return globalMessageTimer !== null && globalMessageTimer > 0 ? globalMessageTimer : undefined;
    });
    this.hasGlobalMessageTimer = ko.pureComputed(() => {
      const globalMessageTimer = this.globalMessageTimer();
      return globalMessageTimer !== null && globalMessageTimer > 0;
    });

    this.messages_unordered = ko.observableArray();
    this.messages = ko.pureComputed(() => {
      return this.messages_unordered().toSorted((message_a, message_b) => {
        const unsentOrder = Number(isUnsent(message_a)) - Number(isUnsent(message_b));
        return unsentOrder === 0 ? message_a.timestamp() - message_b.timestamp() : unsentOrder;
      });
    });

    this.lastDeliveredMessage = ko.pureComputed(() => {
      return this.getLastDeliveredMessage();
    });

    this.incomingMessages = ko.observableArray();

    this.hasAdditionalMessages = ko.observable(true);

    // Since we release messages from memory when the conversation is not active, we use an observable to keep track of conversations with messages
    this.hasContentMessages = ko.observable(
      [...this.messages(), ...this.incomingMessages()].some(message => {
        return message.isContent();
      }),
    );

    // Calling
    this.unreadState = ko.pureComputed(() => {
      const unreadState: UnreadState = {
        allEvents: [],
        allMessages: [],
        calls: [],
        otherMessages: [],
        pings: [],
        selfMentions: [],
        selfReplies: [],
        systemMessages: [],
      };
      const messages = [...this.messages(), ...this.incomingMessages()];

      for (let index = messages.length - 1; index >= 0; index--) {
        const messageEntity = messages[index];
        if (messageEntity.visible()) {
          const isOwnContentMessage = messageEntity.user().isMe && !messageEntity.isSystem();
          const isReadMessage =
            messageEntity.timestamp() <= this.effectiveReadTimestamp() ||
            (isOwnContentMessage && isUndefined(this.manualUnreadTimestamp()));

          if (isReadMessage) {
            break;
          }

          if (isOwnContentMessage) {
            // Manually marked as unread: own messages are not counted but do not end the unread range
            continue;
          }

          const isMissedCall = messageEntity.isCall() && !messageEntity.wasCompleted();
          const isPing = messageEntity.isPing();
          const isMessage = messageEntity.isContent();
          const selfUser = this.selfUser();
          const isSelfMentioned =
            isMessage &&
            selfUser !== undefined &&
            (messageEntity as ContentMessage).isUserMentioned(selfUser.qualifiedId);
          const isSelfQuoted =
            isMessage && selfUser !== undefined && (messageEntity as ContentMessage).isUserQuoted(selfUser.id);

          const isE2EIVerification = messageEntity.isE2EIVerification();

          if (isMissedCall || isPing || isMessage) {
            unreadState.allMessages.push(messageEntity as ContentMessage);
          }

          if (isSelfMentioned) {
            unreadState.selfMentions.push(messageEntity as ContentMessage);
          } else if (isSelfQuoted) {
            unreadState.selfReplies.push(messageEntity as ContentMessage);
          } else if (isMissedCall) {
            unreadState.calls.push(messageEntity);
          } else if (isPing) {
            unreadState.pings.push(messageEntity);
          } else if (isMessage) {
            unreadState.otherMessages.push(messageEntity as ContentMessage);
          } else if (isE2EIVerification) {
            unreadState.systemMessages.push(messageEntity);
          }

          unreadState.allEvents.push(messageEntity as ContentMessage);
        }
      }

      return unreadState;
    });

    this.hasUnread = ko.pureComputed(() => {
      if (isNumber(this.manualUnreadTimestamp())) {
        return true;
      }

      const isIgnored = this.isRequest() || this.showNotificationsNothing();
      if (isIgnored) {
        return false;
      }
      const {
        allMessages: unreadMessages,
        selfMentions: unreadSelfMentions,
        selfReplies: unreadSelfReplies,
      } = this.unreadState();

      return this.showNotificationsMentionsAndReplies()
        ? unreadSelfMentions.length > 0 || unreadSelfReplies.length > 0
        : unreadMessages.length > 0;
    });

    /**
     * Display name strategy:
     *
     * 'One-to-One Conversations' and 'Connection Requests':
     * We should not use the conversation name received from the backend as fallback as it will always contain the
     * name of the user who received the connection request initially
     *
     * - Name of the other participant
     * - Name of the other user of the associated connection
     * - "Name not available" if neither of those has been attached yet
     *
     * 'Group Conversation':
     * - Conversation name received from backend
     * - If unnamed, we will create a name from the participant names
     * - Join the user's first names to a comma separated list or uses the user's first name if only one user participating
     * - "..." if the user entities have not yet been attached
     */
    this.display_name = ko.pureComputed(() => {
      if (this.isRequest() || this.is1to1()) {
        const [userEntity] = this.participating_user_ets();
        const userName = userEntity?.name();
        return isNonEmptyString(userName) ? userName : this.translate('unavailableUser');
      }

      if (this.isGroupOrChannel()) {
        if (isNonEmptyString(this.name())) {
          return this.name();
        }

        const hasUserEntities = isNonEmptyArray(this.participating_user_ets());
        if (hasUserEntities) {
          const isJustServices = this.participating_user_ets().every(userEntity => {
            return userEntity.isService;
          });
          const joinedNames = this.participating_user_ets()
            .filter(userEntity => {
              return isJustServices || !userEntity.isService;
            })
            .map(userEntity => {
              return userEntity.name();
            })
            .join(', ');

          const maxLength = ConversationRepository.CONFIG.GROUP.MAX_NAME_LENGTH;
          return truncate(joinedNames, maxLength, false);
        }

        const hasUserIds = isNonEmptyArray(this.participating_user_ids());
        if (!hasUserIds) {
          return this.translate('conversationsEmptyConversation');
        }
      }

      if (this.isMeeting()) {
        if (isNonEmptyString(this.name())) {
          return this.name();
        }

        const hasUserEntities = isNonEmptyArray(this.participating_user_ets());
        if (hasUserEntities) {
          const isJustServices = this.participating_user_ets().every(userEntity => {
            return userEntity.isService;
          });
          const joinedNames = this.participating_user_ets()
            .filter(userEntity => {
              return isJustServices || !userEntity.isService;
            })
            .map(userEntity => {
              return userEntity.name();
            })
            .join(', ');

          const maxLength = ConversationRepository.CONFIG.GROUP.MAX_NAME_LENGTH;
          return truncate(joinedNames, maxLength, false);
        }

        const hasUserIds = isNonEmptyArray(this.participating_user_ids());
        if (!hasUserIds) {
          return this.translate('conversationsEmptyConversation');
        }
      }

      return '…';
    });

    this.shouldPersistStateChanges = false;
    this.publishPersistState = debounce(() => {
      amplify.publish(WebAppEvents.CONVERSATION.PERSIST_STATE, this);
    }, userSearchDebounceInMilliseconds);

    this._initSubscriptions();
  }

  get qualifiedId(): QualifiedId {
    return {domain: this.domain, id: this.id};
  }

  private hasInitializedUsers(): boolean {
    const hasMappedUsers =
      isNonEmptyArray(this.participating_user_ets()) || isEmptyArray(this.participating_user_ids());
    return !isUndefined(this.selfUser()) && hasMappedUsers;
  }

  private _initSubscriptions(): void {
    [
      this.archivedState,
      this.readOnlyState,
      this.archivedTimestamp,
      this.cleared_timestamp,
      this.messageTimer,
      this.isGuest,
      this.isGhostGroup,
      this.last_event_timestamp,
      this.last_read_timestamp,
      this.manualUnreadTimestamp,
      this.last_server_timestamp,
      this.mutedState,
      this.mutedTimestamp,
      this.name,
      this.participating_user_ids,
      this.receiptMode,
      this.status,
      this.type,
      this.verification_state,
      this.mlsVerificationState,
    ].forEach(property => {
      (property as ko.Observable).subscribe(this.persistState);
    });
  }

  readonly persistState = (): void => {
    if (this.shouldPersistStateChanges) {
      this.publishPersistState();
    }
  };

  setStateChangePersistence(persistChanges: boolean): void {
    this.shouldPersistStateChanges = persistChanges;
  }

  /**
   * Remove all the messages from conversation.
   * If there are any incoming messages, they will be moved to the regular messages.
   */
  release(): void {
    // Leaving the conversation resumes auto-read, a manual unread marker stays until the user reads again
    this.isAutoReadSuppressed(false);

    // If there are no unread messages, we can remove all messages from memory (we will keep the unread messages)
    if (isEmptyArray(this.unreadState().allEvents)) {
      this.removeMessages();
      this.hasAdditionalMessages(true);
    }

    if (isNonEmptyArray(this.incomingMessages())) {
      this.messages_unordered.push(...this.incomingMessages());
      this.incomingMessages.removeAll();
    }
  }

  public isAdmin(userId: QualifiedId): boolean {
    return this.roles()[userId.id] === DefaultConversationRoleName.WIRE_ADMIN;
  }

  /**
   * Set the timestamp of a given type.
   * @note This will only increment timestamps
   * @param timestamp Timestamp to be set
   * @param type Type of timestamp to be updated
   * @param forceUpdate set the timestamp regardless of previous timestamp value (no checks)
   * @returns Timestamp value which can be `false` (boolean) if there is no timestamp
   */
  setTimestamp(timestamp: string | number, type: TIMESTAMP_TYPE, forceUpdate: boolean = false): number | false {
    if (typeof timestamp === 'string') {
      timestamp = window.parseInt(timestamp, decimalRadix);
    }

    let entityTimestamp: ko.Observable<number>;

    switch (type) {
      case TIMESTAMP_TYPE.ARCHIVED:
        entityTimestamp = this.archivedTimestamp;
        break;
      case TIMESTAMP_TYPE.CLEARED:
        entityTimestamp = this.cleared_timestamp;
        break;
      case TIMESTAMP_TYPE.LAST_EVENT:
        entityTimestamp = this.last_event_timestamp;
        break;
      case TIMESTAMP_TYPE.LAST_READ:
        entityTimestamp = this.last_read_timestamp;
        break;
      case TIMESTAMP_TYPE.LAST_SERVER:
        entityTimestamp = this.last_server_timestamp;
        break;
      case TIMESTAMP_TYPE.MUTED:
        entityTimestamp = this.mutedTimestamp;
        break;
    }

    if (!isFunction(entityTimestamp)) {
      throw new ConversationError(
        ConversationError.TYPE.INVALID_PARAMETER,
        ConversationError.MESSAGE.INVALID_PARAMETER,
      );
    }

    const currentTimestamp = entityTimestamp();
    const updatedTimestamp = forceUpdate ? timestamp : this._incrementTimeOnly(currentTimestamp, timestamp);

    if (type === TIMESTAMP_TYPE.LAST_READ && timestamp > currentTimestamp) {
      this.clearManualUnreadMarkerIfReadThrough(timestamp);
    }

    if (updatedTimestamp !== false) {
      entityTimestamp(updatedTimestamp);
    }

    return updatedTimestamp;
  }

  /**
   * Mark the conversation as unread starting at (and including) the given message.
   * The state is local to this device and does not change the synchronized read timestamp.
   */
  markUnreadFrom(message: Message): void {
    this.manualUnreadTimestamp(message.timestamp());
    this.isAutoReadSuppressed(true);
  }

  clearManualUnreadMarker(): void {
    this.manualUnreadTimestamp(undefined);
    this.isAutoReadSuppressed(false);
  }

  clearManualUnreadMarkerIfReadThrough(timestamp: number): void {
    const manualUnreadTimestamp = this.manualUnreadTimestamp();
    if (isNumber(manualUnreadTimestamp) && timestamp >= manualUnreadTimestamp) {
      this.clearManualUnreadMarker();
    }
  }

  /**
   * Increment only on timestamp update
   * @param currentTimestamp Current timestamp
   * @param updatedTimestamp Timestamp from update
   * @returns Updated timestamp or `false` if not increased
   */
  private _incrementTimeOnly(currentTimestamp: number, updatedTimestamp: number): number | false {
    const timestampIncreased = updatedTimestamp > currentTimestamp;
    return timestampIncreased ? updatedTimestamp : false;
  }

  /** Pending and failed messages carry a local timestamp, so they say nothing about how much of the history is loaded */
  private getNewestSentMessage(): Message | undefined {
    return this.messages().findLast(message => {
      return !isUnsent(message);
    });
  }

  /**
   * With no message in memory, any message counts as the newest one. A message older than the conversation's last event
   * (e.g. a late creation event, after messages were sent while the conversation was released) must not become the
   * only loaded message: loading would then continue from it and skip everything newer.
   * A message with timestamp 0 (the creation of a 1:1 conversation) isn't dated, so it leaves no gap.
   */
  private wouldLeaveGapAfterNewestMessage(messageEntity: Message): boolean {
    const timestamp = messageEntity.timestamp();
    return isUndefined(this.getNewestSentMessage()) && timestamp !== 0 && timestamp < this.last_event_timestamp();
  }

  /**
   * Adds a single message to the conversation.
   * @param messageEntity Message entity to be added to the conversation.
   * @returns If a message was replaced in the conversation
   */
  addMessage(messageEntity: Message): boolean | void {
    if (messageEntity === undefined) {
      return;
    }

    const messageWithLinkPreview = (): Message => {
      return this._findDuplicate(messageEntity.id, messageEntity.from);
    };
    const editedMessage = (): Message | undefined => {
      const replacingMessageId = (messageEntity as ContentMessage).replacing_message_id;
      return replacingMessageId !== undefined ? this._findDuplicate(replacingMessageId, messageEntity.from) : undefined;
    };
    const alreadyAdded = messageWithLinkPreview() ?? editedMessage();

    if (messageEntity.isContent()) {
      this.hasContentMessages(true);
    }
    if (!isNullOrUndefined(alreadyAdded)) {
      return false;
    }

    const {contentState} = useAppState.getState();

    // When the search tab is active, push message to incomming message and update the timestamps
    if (contentState === ContentState.COLLECTION) {
      this.incomingMessages.push(messageEntity);
      this.updateTimestamps(messageEntity);
    } else if (this.hasLastReceivedMessageLoaded() && !this.wouldLeaveGapAfterNewestMessage(messageEntity)) {
      this.updateTimestamps(messageEntity);
      this.incomingMessages.remove(({id}) => {
        return messageEntity.id === id;
      });
      // If the last received message is currently in memory, we can add this message to the displayed messages
      this.messages_unordered.push(messageEntity);
    } else {
      // If the conversation is not loaded, we will add this message to the incoming messages (but not to the messages displayed)
      this.incomingMessages.push(messageEntity);
    }
    amplify.publish(WebAppEvents.CONVERSATION.MESSAGE.ADDED, messageEntity);
    return true;
  }

  /**
   * Adds multiple messages to the conversation.
   * @param message_ets Array of message entities to be added to the conversation
   */
  addMessages(message_ets: ContentMessage[]): void {
    message_ets = message_ets
      .map(message_et => {
        return this._checkForDuplicate(message_et);
      })
      .filter(message_et => {
        return !isUndefined(message_et);
      }) as ContentMessage[];

    // in order to avoid multiple db writes check the messages from the end and stop once
    // we found a message from self user
    for (let counter = message_ets.length - 1; counter >= 0; counter--) {
      const message_et = message_ets[counter];
      if (message_et?.user()?.isMe) {
        // Loading history must not clear a manual "unread" marker by moving the read timestamp forward
        if (isUndefined(this.manualUnreadTimestamp())) {
          this.updateTimestamps(message_et);
        }
        break;
      }
    }
    const messageIds = message_ets.map(({id}) => {
      return id;
    });
    this.incomingMessages.remove(({id}) => {
      return messageIds.includes(id);
    });
    this.messages_unordered.push(...message_ets);
  }

  getFirstUnreadSelfMention(): ContentMessage | undefined {
    return this.unreadState().selfMentions.slice().pop();
  }

  getLastKnownTimestamp(currentTimestamp: number = 0): number {
    const last_known_timestamp = Math.max(this.last_server_timestamp(), this.last_event_timestamp());
    return last_known_timestamp ?? currentTimestamp;
  }

  /**
   * Return the next timestamp that can be used to inject a message right after the last message that is not a message currently being sent
   */
  getNextTimestamp(): number {
    const sentMessages = this.messages().filter(message => {
      return message?.status() !== StatusType.SENDING;
    });
    if (sentMessages.length === 0) {
      return this.getLastKnownTimestamp() + 1;
    }
    const lastMessageTimestamp = sentMessages[sentMessages.length - 1].timestamp();
    // The next timestamp can never be before the last known timestamp, so we need to take the max between the last message and the last known server timestamp
    return Math.max(lastMessageTimestamp, this.getLastKnownTimestamp()) + 1;
  }

  getLatestTimestamp(currentTimestamp: number): number {
    return Math.max(this.last_server_timestamp(), this.last_event_timestamp(), currentTimestamp);
  }

  getNextIsoDate(currentTimestamp?: number): string {
    if (typeof currentTimestamp !== 'number') {
      currentTimestamp = Date.now();
    }
    const timestamp = Math.max(this.last_server_timestamp() + 1, currentTimestamp);
    return new Date(timestamp).toISOString();
  }

  getNumberOfServices(): number {
    return this.participating_user_ets().filter(userEntity => {
      return userEntity.isService;
    }).length;
  }

  getNumberOfParticipants(countSelf: boolean = true, countServices: boolean = true): number {
    const adjustCountForSelf = countSelf && !this.isSelfUserRemoved() ? 1 : 0;
    const adjustCountForServices = countServices ? 0 : this.getNumberOfServices();

    return this.participating_user_ids().length + adjustCountForSelf - adjustCountForServices;
  }

  getNumberOfClients(): number {
    const participantsMapped = this.participating_user_ids().length === this.participating_user_ets().length;
    if (participantsMapped) {
      return this.participating_user_ets().reduce((accumulator, userEntity) => {
        return userEntity.devices().length > 0
          ? accumulator + userEntity.devices().length
          : accumulator + ClientRepository.CONFIG.AVERAGE_NUMBER_OF_CLIENTS;
      }, this.selfUser()?.devices().length ?? 0);
    }

    return this.getNumberOfParticipants() * ClientRepository.CONFIG.AVERAGE_NUMBER_OF_CLIENTS;
  }

  /**
   * Prepends messages with new batch of messages.
   * @param message_ets Array of messages to be added to conversation
   */
  prependMessages(message_ets: ContentMessage[]): void {
    message_ets = message_ets
      .map(message_et => {
        return this._checkForDuplicate(message_et);
      })
      .filter(isDefined);

    this.messages_unordered.unshift(...message_ets);
  }

  /**
   * Removes message from the conversation by message id.
   * @param message_id ID of the message entity to be removed from the conversation
   */
  removeMessageById(message_id: string): void {
    this.messages_unordered.remove(messageEntity => {
      return message_id !== '' && message_id === messageEntity.id;
    });
  }

  /**
   * Removes messages from the conversation.
   * @param timestamp Optional timestamp which messages should be removed
   */
  removeMessages(timestamp?: number): void {
    if (isNumber(timestamp) && timestamp !== 0) {
      this.messages_unordered.remove(message_et => {
        return timestamp >= message_et.timestamp();
      });
      return;
    }
    this.messages_unordered.removeAll();
  }

  /**
   * Checks for message duplicates.
   *
   * @param messageEntity Message entity to be added to the conversation
   * @returns Message if it is not a duplicate
   */
  private _checkForDuplicate(messageEntity: ContentMessage): ContentMessage | undefined {
    if (!isNullOrUndefined(messageEntity)) {
      const existingMessageEntity = this._findDuplicate(messageEntity.id, messageEntity.from);
      if (!isNullOrUndefined(existingMessageEntity)) {
        this.logger.warn(`Filtered message '${messageEntity.id}' as duplicate in view`, {
          conversationId: this.id,
          messageId: messageEntity.id,
        });
        return undefined;
      }
      return messageEntity;
    }
    return undefined;
  }

  private _findDuplicate(): undefined;
  private _findDuplicate(messageId: string, from: string): Message;
  private _findDuplicate(messageId?: string, from?: string): Message | undefined {
    if (isNonEmptyString(messageId)) {
      return this.messages_unordered().find(messageEntity => {
        const sameId = messageEntity.id === messageId;
        const sameSender = messageEntity.from === from;
        return sameId && sameSender;
      });
    }
    return undefined;
  }

  updateTimestampServer(time: number | string, is_backend_timestamp: boolean = false): void {
    if (is_backend_timestamp) {
      const timestamp = new Date(time).getTime();

      if (!isNaN(timestamp)) {
        this.setTimestamp(timestamp, TIMESTAMP_TYPE.LAST_SERVER);
      }
    }
  }

  /**
   * Update information about conversation activity from single message.
   *
   * @param message_et Message to be added to conversation
   * @param forceUpdate set the timestamp regardless of previous timestamp value (no checks)
   */
  updateTimestamps(message_et?: Message, forceUpdate: boolean = false): void {
    if (!isUndefined(message_et)) {
      const timestamp = message_et.timestamp();
      if (timestamp <= this.last_server_timestamp()) {
        // Some message do not bubble the conversation up in the conversation list (call messages for example or some system messages).
        // Those should not update the conversation timestamp.
        // This is ignored if the `forceUpdate` flag is set.
        if (message_et.timestamp_affects_order() || forceUpdate) {
          this.setTimestamp(timestamp, TIMESTAMP_TYPE.LAST_EVENT, forceUpdate);

          const from_self = message_et.user()?.isMe && !message_et.isSystem();
          if (from_self) {
            this.setTimestamp(timestamp, TIMESTAMP_TYPE.LAST_READ);
          }
        }
      }
    }
  }

  /**
   * Get the oldest loaded message of the conversation.
   */
  getOldestMessage(): Message | undefined {
    return this.messages().find(message =>
      // Deleted message should be ignored since they might have a timestamp in the past (the timestamp of a delete message is the timestamp of the message that was deleted)
      {
        return !isDeleteMessage(message);
      },
    );
  }

  /**
   * Get the oldest loaded message of the conversation with timestamp.
   * Variant for getOldestMessage() which checks timestamp too.
   */
  getOldestMessageWithTimestamp(): Message | undefined {
    return this.messages().find(message => {
      if (isDeleteMessage(message)) {
        return false;
      }
      const messageTimestampMilliseconds = message.timestamp();

      return isNumber(messageTimestampMilliseconds) && messageTimestampMilliseconds !== 0;
    });
  }

  /**
   * Get the last message of the conversation.
   */
  getNewestMessage(): Message | undefined {
    return this.messages()[this.messages().length - 1];
  }

  /**
   * Get the last text message that was added by self user.
   */
  getLastEditableMessage(): ContentMessage | undefined {
    const messages = this.messages();
    for (let index = messages.length - 1; index >= 0; index--) {
      const message_et = messages[index];
      if (message_et.isEditable()) {
        return message_et;
      }
    }
    return undefined;
  }

  /**
   * Get the last delivered message.
   */
  private getLastDeliveredMessage(): Message | undefined {
    return this.messages()
      .toReversed()
      .find(messageEntity => {
        const isDelivered = [StatusType.DELIVERED, StatusType.SEEN].includes(messageEntity.status());
        return isDelivered && messageEntity.user().isMe;
      });
  }

  /**
   * Get a message by its unique ID.
   * Only lookup in the loaded message list which is a limited view of all the messages in DB.
   *
   * @param messageId ID of message to be retrieved
   */
  getMessage(messageId: string): Message | undefined {
    return this.messages().find(messageEntity => {
      return messageEntity.id === messageId;
    });
  }
  /**
   * Get a message by its replacing message id. Useful if the message in question is an edit and has replaced the original message.
   * Only lookup in the loaded message list which is a limited view of all the messages in DB.
   *
   * @param messageId ID of message to be retrieved
   */
  getMessageByReplacementId(messageId: string): Message | undefined {
    return this.messages().find(messageEntity => {
      return isContentMessage(messageEntity) && messageEntity.replacing_message_id === messageId;
    });
  }

  updateGuests(): void {
    this.getTemporaryGuests().forEach(userEntity => {
      userEntity.checkGuestExpiration();
    });
  }

  getTemporaryGuests(): User[] {
    const selfUser = this.selfUser();
    const userEntities =
      selfUser !== undefined ? this.participating_user_ets().concat(selfUser) : this.participating_user_ets();
    return userEntities.filter(userEntity => {
      return userEntity.isTemporaryGuest();
    });
  }

  getUsersWithUnverifiedClients(): User[] {
    const selfUser = this.selfUser();
    const userEntities =
      selfUser !== undefined ? this.participating_user_ets().concat(selfUser) : this.participating_user_ets();
    return userEntities.filter(userEntity => {
      return !userEntity.is_verified();
    });
  }

  supportsVideoCall(sftEnabled: boolean): boolean {
    if (sftEnabled) {
      return true;
    }
    const participantCount = this.getNumberOfParticipants(true, false);
    const config = Config.getConfig();
    return participantCount <= config.MAX_VIDEO_PARTICIPANTS;
  }

  readonly hasLastReceivedMessageLoaded = (): boolean => {
    const newestMessage = this.getNewestSentMessage();
    const newestMessageTimestampMilliseconds = newestMessage?.timestamp();

    return !isUndefined(newestMessage) &&
      isNumber(newestMessageTimestampMilliseconds) &&
      newestMessageTimestampMilliseconds !== 0
      ? newestMessage.timestamp() >= this.last_event_timestamp()
      : true;
  };

  serialize(): ConversationRecord {
    const manualUnreadTimestamp = this.manualUnreadTimestamp();

    return {
      access: this.accessModes ?? [],
      access_role: this.accessRole ?? [],
      archived_state: this.archivedState(),
      readonly_state: this.readOnlyState(),
      archived_timestamp: this.archivedTimestamp(),
      cipher_suite: this.cipherSuite,
      cleared_timestamp: this.cleared_timestamp(),
      creator: this.creator,
      domain: this.domain,
      ephemeral_timer: this.localMessageTimer(),
      epoch: this.epoch,
      global_message_timer: this.globalMessageTimer() ?? 0,
      group_id: this.groupId ?? '',
      initial_protocol: this.initialProtocol,
      id: this.id,
      is_guest: this.isGuest(),
      is_ghost_group: this.isGhostGroup(),
      ...(isNumber(manualUnreadTimestamp) ? {manual_unread_timestamp: manualUnreadTimestamp} : {}),
      last_event_timestamp: this.last_event_timestamp(),
      last_read_timestamp: this.last_read_timestamp(),
      last_server_timestamp: this.last_server_timestamp(),
      legal_hold_status: this.legalHoldStatus(),
      muted_state: this.mutedState(),
      muted_timestamp: this.mutedTimestamp(),
      name: this.name(),
      others: this.participating_user_ids().map(user => {
        return user.id;
      }),
      protocol: this.protocol,
      qualified_others: this.participating_user_ids(),
      receipt_mode: this.receiptMode(),
      roles: this.roles(),
      status: this.status(),
      team_id: this.teamId,
      type: this.type(),
      verification_state: this.verification_state(),
      mlsVerificationState: this.mlsVerificationState(),
      group_conv_type: this.groupConversationType(),
    };
  }
}

export function isConversationEntity(conversationCandidate: unknown): conversationCandidate is Conversation {
  return conversationCandidate instanceof Conversation;
}
