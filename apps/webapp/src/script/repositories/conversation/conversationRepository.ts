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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {
  isEmptyArray,
  isEmptyString,
  isNonEmptyArray,
  isNonEmptyString,
  isNull,
  isNullOrUndefined,
  isNumber,
  isObject,
  isTruthy,
  isUndefined,
} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {asyncNoop, noop} from 'noop-esm';
import {Task, task} from 'true-myth';
import {isDefined, objectHasOwn} from 'ts-extras';
import {container} from 'tsyringe';
import {flatten, isError} from 'underscore';

import {Asset as ProtobufAsset, Confirmation, LegalHoldStatus} from '@wireapp/protocol-messaging';
import {replaceBrowserLocation} from '../../navigation/browserLocation';
import {meetingJoinPath} from '../../navigation/meetingJoin';

import {ACCESS_STATE} from './accessState';
import {extractClientDiff} from './clientMismatchUtil';
import {updateAccessRights} from './conversationAccessPermission';
import {ConversationEphemeralHandler} from './conversationEphemeralHandler';
import {ConversationFilter} from './conversationFilter';
import {ConversationLabelRepository} from './conversationLabelRepository';
import {ConversationDatabaseData, ConversationMapper, SelfStatusUpdateDatabaseData} from './conversationMapper';
import {ConversationRoleRepository} from './conversationRoleRepository';
import {
  isBackendProteus1to1Conversation,
  isConnectionRequestConversation,
  isMixedConversation,
  isMLSCapableConversation,
  isMLSConversation,
  isProteus1to1ConversationWithUser,
  isProteusConversation,
  MLSCapableConversation,
  MLSConversation,
  ProteusConversation,
  supportsReadReceipts,
} from './conversationSelectors';
import {ConversationService} from './conversationService';
import {ConversationState} from './conversationState';
import {ConversationStateHandler} from './conversationStateHandler';
import {ConversationStatus} from './conversationStatus';
import {ConversationVerificationState} from './conversationVerificationState';
import {MLSConversationVerificationStateHandler} from './conversationVerificationStateHandler/mls/mlsStateHandler';
import {ProteusConversationVerificationStateHandler} from './conversationVerificationStateHandler/proteus/proteusStateHandler';
import type {
  OnConversationE2EIVerificationStateChange,
  OnConversationVerificationStateChange,
} from './conversationVerificationStateHandler/shared/changeHandler';
import {
  type AssetAddEvent,
  type ButtonActionConfirmationEvent,
  type ButtonActionEvent,
  type ClientConversationEvent,
  type DeleteEvent,
  EventBuilder,
  type GroupCreationEvent,
  type MemberLeaveEvent,
  type MessageHiddenEvent,
  type OneToOneCreationEvent,
  type TeamMemberLeaveEvent,
} from './eventBuilder/eventBuilder';
import {EventMapper} from './eventMapper';
import {isSelfInitiatedConversationLeave} from './isSelfInitiatedConversationLeave';
import {MessageRepository} from './messageRepository';
import {NOTIFICATION_STATE} from './notificationSetting';

import {
  ADD_PERMISSION,
  Conversation as BackendConversation,
  CONVERSATION_CELLS_STATE,
  CONVERSATION_TYPE,
} from '../../apiClient/conversation/conversation';
import {DefaultConversationRoleName as DefaultRole} from '../../apiClient/conversation/conversationRole';
import type {ValidatedMeetingConversation} from '../../apiClient/conversation/conversationSchema';
import {MemberLeaveReason} from '../../apiClient/conversation/data/conversationMemberLeaveData';
import {
  ConversationReceiptModeUpdateData,
  RECEIPT_MODE,
} from '../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import {CONVERSATION_TYPING} from '../../apiClient/conversation/data/conversationTypingData';
import {MessageSendingStatus} from '../../apiClient/conversation/messageSendingStatus';
import {NewConversation} from '../../apiClient/conversation/newConversation';
import {RemoteConversations} from '../../apiClient/conversation/remoteConversations';
import {
  CONVERSATION_EVENT,
  ConversationAddPermissionUpdateEvent,
  ConversationCreateEvent,
  ConversationCreateMeetingEvent,
  ConversationEvent,
  ConversationMemberJoinEvent,
  ConversationMemberLeaveEvent,
  ConversationMemberUpdateEvent,
  ConversationMessageTimerUpdateEvent,
  ConversationMLSResetEvent,
  ConversationProtocolUpdateEvent,
  ConversationReceiptModeUpdateEvent,
  ConversationRenameEvent,
  ConversationTypingEvent,
} from '../../apiClient/event/conversationEvent';
import type {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {TYPING_TIMEOUT} from '../../components/inputBar/typingIndicator';
import {useTypingIndicatorState} from '../../components/inputBar/typingIndicator/useTypingIndicatorState/useTypingIndicatorState';
import {PrimaryModal} from '../../components/modals/primaryModal';
import {Config} from '../../config';
import {Account} from '../../core/account';
import type {
  AddUsersFailure,
  BaseCreateConversationResponse,
} from '../../core/conversation/conversationService/conversationService.types';
import {ClientMLSError, ClientMLSErrorLabel} from '../../core/messagingProtocols/mls/mlsService/clientMlsError';
import {BASE_ERROR_TYPE, BaseError} from '../../error/baseError';
import {ConversationError} from '../../error/conversationError';
import {isMemberMessage} from '../../guards/message';
import * as LegalHoldEvaluator from '../../legalHold/legalHoldEvaluator';
import type {MappedEvent} from '../../legalHold/legalHoldEvaluator';
import type {Logger} from '../../logger/logger';
import {MessageCategory} from '../../message/messageCategory';
import {SystemMessageType} from '../../message/systemMessageType';
import {ensureMLSGroupIsEstablished} from '../../mls/mlsConversations';
import {Core} from '../../service/coreSingleton';
import {ServerTimeHandler} from '../../time/serverTimeHandler';
import {getNextItem} from '../../util/arrayUtil';
import {allowsAllFiles, getFileExtensionOrName, isAllowedFile} from '../../util/fileTypeUtil';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {getLogger} from '../../util/logger';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {removeClientFromUserClientMap} from '../../util/removeClientFromUserClientMap';
import {compareTransliteration, sortByPriority, sortUsersByPriority, startsWith} from '../../util/stringUtil';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {toError} from '../../util/toError';
import {isBackendError, isErrorWithType} from '../../util/typePredicateUtil';
import {createUuid} from '../../util/uuid';
import {WebAppEvents} from '../../webAppEvents';
import {AssetTransferState} from '../assets/assetTransferState';
import {CallingRepository} from '../calling/callingRepository';
import {LEAVE_CALL_REASON} from '../calling/enum/leaveCallReason';
import {ConnectionEntity} from '../connection/connectionEntity';
import {ConnectionRepository} from '../connection/connectionRepository';
import {ConnectionState} from '../connection/connectionState';
import {Conversation} from '../entity/conversation';
import {ContentMessage} from '../entity/message/contentMessage';
import {DeleteConversationMessage} from '../entity/message/deleteConversationMessage';
import {FileAsset} from '../entity/message/fileAsset';
import {MemberMessage} from '../entity/message/memberMessage';
import {Message} from '../entity/message/message';
import {User} from '../entity/user/user';
import {ClientEvent, CONVERSATION as CLIENT_CONVERSATION_EVENT} from '../event/client';
import {EventRepository} from '../event/eventRepository';
import {EventService} from '../event/eventService';
import {EventSource} from '../event/eventSource';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {PropertiesRepository} from '../properties/propertiesRepository';
import {SelfRepository} from '../self/selfRepository';
import type {ConversationRecord} from '../storage/record/conversationRecord';
import type {EventRecord, WithSender} from '../storage/record/eventRecord';
import {TeamRepository} from '../team/teamRepository';
import {TeamState} from '../team/teamState';
import {UserFilter} from '../user/userFilter';
import {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';

export type ConversationRepositoryOptions = {
  readonly isMarkAsUnreadFeatureEnabled: boolean;
};

function withoutManualUnreadTimestamp<ConversationData extends ConversationRecord>(
  conversationData: ConversationData,
): ConversationData {
  const conversationWithoutManualUnreadTimestamp = {...conversationData};
  delete conversationWithoutManualUnreadTimestamp.manual_unread_timestamp;

  return conversationWithoutManualUnreadTimestamp;
}

const bytesPerKibibyte = 1024;
const externalMessageThresholdInKibibytes = 200;
const minimumLegacyAccessRoleBackendVersion = 3;
const conversationRetentionCheckIntervalInHours = 3;
const paddingSideCount = 2;
const decimalRadix = 10;
const typingTimeoutMultiplier = 6;

type ConversationDBChange = {obj: EventRecord; oldObj: EventRecord};
type FetchPromise = {rejectFn: (error: ConversationError) => void; resolveFn: (conversation: Conversation) => void};
type EntityObject = {conversationEntity: Conversation; messageEntity: Message};
type ConversationOnlyResult = Pick<EntityObject, 'conversationEntity'>;
type ConversationAndRemoteConversations = {
  localConversations: ConversationDatabaseData[];
  remoteConversations: RemoteConversations;
};
type ConversationSearchResult = {messageEntities: Message[]; query: string};
type OneToOneProtocolSupport = {
  protocol: CONVERSATION_PROTOCOL.PROTEUS | CONVERSATION_PROTOCOL.MLS;
  isMLSSupportedByTheOtherUser: boolean;
  isProteusSupportedByTheOtherUser: boolean;
};
type OneToOneMigrationResult = {shouldOpenMLS1to1Conversation: boolean; shouldInjectMigrationMessage: boolean};
type ConversationMuteStateData = {otr_muted_ref: string; otr_muted_status: number};
type ConversationMuteStateEvent = {data: ConversationMuteStateData; from: string};
type IncomingEvent = ConversationEvent | ClientConversationEvent;
type MlsEventDistributedListenerArguments = Parameters<
  Parameters<ConversationService['addMLSEventDistributedListener']>[0]
>;
type InitializedCoreServices = NonNullable<Core['service']>;
type ConversationRepositoryConfig = {
  CONFIRMATION_THRESHOLD: TIME_IN_MILLIS;
  EXTERNAL_MESSAGE_THRESHOLD: number;
  ESTABLISH_MLS_GROUP_AFTER_CONNECTION_IS_ACCEPTED_DELAY: number;
  GROUP: {MAX_NAME_LENGTH: number; MAX_SIZE: number};
  CHANNEL: {MAX_SIZE: number};
};
type DeleteBotsResponse = {event?: MemberLeaveEvent};

export enum CONVERSATION_READONLY_STATE {
  READONLY_ONE_TO_ONE_SELF_UNSUPPORTED_MLS = 'READONLY_ONE_TO_ONE_SELF_UNSUPPORTED_MLS',
  READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS = 'READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS',
  READONLY_ONE_TO_ONE_NO_KEY_PACKAGES = 'READONLY_ONE_TO_ONE_NO_KEY_PACKAGES',
}

interface Resolve1To1ConversationOptions {
  isLiveUpdate?: boolean;
  shouldRefreshUser?: boolean;
  mls?: {allowUnestablished?: boolean};
}

type ConversaitonWithServiceParams = {
  serviceId: string;
  providerId: string;
};

export class ConversationRepository {
  private isBlockingNotificationHandling: boolean;
  private readonly ephemeralHandler: ConversationEphemeralHandler;
  public readonly conversationLabelRepository: ConversationLabelRepository;
  public readonly conversationRoleRepository: ConversationRoleRepository;
  private readonly event_mapper: EventMapper;
  private readonly eventService: EventService;
  private readonly logger: Logger;
  public readonly stateHandler: ConversationStateHandler;
  public readonly proteusVerificationStateHandler: ProteusConversationVerificationStateHandler;
  private mlsConversationVerificationStateHandler?: MLSConversationVerificationStateHandler;
  private initiatingMlsConversationQualifiedIds: QualifiedId[] = [];

  private readonly onConversationDeleteRequested = (conversationId: QualifiedId, skipNotification?: boolean): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.deleteConversationLocally(conversationId, isUndefined(skipNotification) ? false : skipNotification);
    });
  };

  private readonly onBackendConversationEvent = (
    ...eventArguments: Parameters<ConversationRepository['onConversationEvent']>
  ): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.onConversationEvent(...eventArguments);
    });
  };

  private readonly onConnectionMapped = (
    ...eventArguments: Parameters<ConversationRepository['mapConnection']>
  ): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.mapConnection(...eventArguments);
    });
  };

  private readonly onConversationStatePersistRequested = (conversation: Conversation): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.saveConversationStateInDb(conversation);
    });
  };

  private readonly onTeamMemberLeave = (
    ...eventArguments: Parameters<ConversationRepository['teamMemberLeave']>
  ): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.teamMemberLeave(...eventArguments);
    });
  };

  private readonly onUserUnblocked = (...eventArguments: Parameters<ConversationRepository['onUnblockUser']>): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.onUnblockUser(...eventArguments);
    });
  };

  private readonly onLegalHoldMessageInjectionRequested = (
    ...eventArguments: Parameters<ConversationRepository['injectLegalHoldMessage']>
  ): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.injectLegalHoldMessage(...eventArguments);
    });
  };

  private readonly onLocalMessageUpdated = (
    ...eventArguments: Parameters<ConversationRepository['updateLocalMessageEntity']>
  ): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.updateLocalMessageEntity(...eventArguments);
    });
  };

  private readonly onJoinLinkRequested = (...eventArguments: Parameters<ConversationRepository['onJoinLink']>): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.onJoinLink(...eventArguments);
    });
  };

  private readonly onSelfSupportedProtocolsUpdated = (): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.initAllLocal1To1Conversations();
    });
  };

  private readonly onUserSupportedProtocolsRefreshRequested = (
    ...eventArguments: Parameters<ConversationRepository['onUserSupportedProtocolsUpdated']>
  ): void => {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.onUserSupportedProtocolsUpdated(...eventArguments);
    });
  };

  private readonly onDistributedMlsEvents = (...eventArguments: MlsEventDistributedListenerArguments): void => {
    const [events] = eventArguments;

    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.onMLSEventDistributed(events);
    });
  };

  private get coreServices(): InitializedCoreServices {
    const coreServices = this.core.service;
    if (isUndefined(coreServices)) {
      throw new Error('Core services are not initialized');
    }

    return coreServices;
  }

  static get CONFIG(): ConversationRepositoryConfig {
    return {
      CONFIRMATION_THRESHOLD: TIME_IN_MILLIS.WEEK,
      EXTERNAL_MESSAGE_THRESHOLD: externalMessageThresholdInKibibytes * bytesPerKibibyte,
      ESTABLISH_MLS_GROUP_AFTER_CONNECTION_IS_ACCEPTED_DELAY: 3000,
      GROUP: {
        MAX_NAME_LENGTH: 64,
        MAX_SIZE: Config.getConfig().MAX_GROUP_PARTICIPANTS,
      },
      CHANNEL: {
        MAX_SIZE: Config.getConfig().MAX_CHANNEL_PARTICIPANTS,
      },
    };
  }

  constructor(
    private readonly conversationService: ConversationService,
    private readonly messageRepository: MessageRepository,
    private readonly connectionRepository: ConnectionRepository,
    private readonly eventRepository: EventRepository,
    private readonly teamRepository: TeamRepository,
    private readonly userRepository: UserRepository,
    private readonly selfRepository: SelfRepository,
    private readonly propertyRepository: PropertiesRepository,
    private readonly callingRepository: CallingRepository,
    private readonly serverTimeHandler: ServerTimeHandler,
    private readonly translate: Translate,
    private readonly options: ConversationRepositoryOptions,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly userState = container.resolve(UserState),
    private readonly teamState = container.resolve(TeamState),
    private readonly conversationState = container.resolve(ConversationState),
    private readonly connectionState = container.resolve(ConnectionState),
    private readonly core = container.resolve(Core),
    private readonly navigateToMeetingJoin = replaceBrowserLocation,
  ) {
    this.eventService = eventRepository.eventService;
    // we register a client mismatch handler agains the message repository so that we can react to missing members
    // FIXME this should be temporary. In the near future we want the core to handle clients/mismatch/verification. So the webapp won't need this logic at all
    this.messageRepository.setClientMismatchHandler(async (mismatch, conversation, silent, consentType) => {
      //we filter out self client id to omit it in mismatch check
      const {userId, clientId} = this.core;
      const domain = userState.self()?.domain;

      const selfClient = {domain, userId, clientId};
      const filteredMissing = isUndefined(mismatch.missing)
        ? undefined
        : removeClientFromUserClientMap(mismatch.missing, selfClient);
      const filteredMismatch = {...mismatch, missing: filteredMissing} as MessageSendingStatus;

      const {missingClients, deletedClients, emptyUsers, missingUserIds} = extractClientDiff(
        filteredMismatch,
        conversation?.allUserEntities() ?? [],
      );
      const mismatchTimestamp = mismatch.time !== undefined ? new Date(mismatch.time).getTime() : Date.now();

      if (!isUndefined(conversation) && isNonEmptyArray(missingUserIds)) {
        // add/remove users from the conversation (if any)
        await this.addMissingMember(conversation, missingUserIds, mismatchTimestamp - 1);
      }

      // Remove clients that are not needed anymore
      await Promise.all(
        deletedClients.map(({userId, clients}) => {
          return Promise.all(
            clients.map(client => {
              return this.userRepository.removeClientFromUser(userId, client);
            }),
          );
        }),
      );
      const removedTeamUserIds = emptyUsers
        .filter(user => {
          return teamState.isInTeam(user);
        })
        .map(user => {
          return user.qualifiedId;
        });

      if (isNonEmptyArray(removedTeamUserIds)) {
        // If we have found some users that were removed from the conversation, we need to check if those users were also completely removed from the team
        const {found: usersWithoutClients} = await this.userRepository.getUserListFromBackend(removedTeamUserIds);
        await Promise.all(
          usersWithoutClients
            .filter(user => {
              return user.deleted === true;
            })
            .map(user => {
              const teamId = this.teamState.team().id;
              if (teamId === undefined) {
                throw new Error('Cannot remove team member without a team ID');
              }
              return this.teamMemberLeave(
                teamId,
                {
                  domain: this.teamState.teamDomain(),
                  id: user.id,
                },
                mismatchTimestamp - 1,
              );
            }),
        );
      }

      let shouldWarnLegalHold = false;
      if (isNonEmptyArray(missingClients)) {
        const wasVerified = conversation?.is_verified();
        const legalHoldStatus = conversation?.legalHoldStatus();
        const newDevices = await this.userRepository.updateMissingUsersClients(
          missingClients.map(({userId}) => {
            return userId;
          }),
        );
        if (wasVerified === true && isNonEmptyArray(newDevices)) {
          // if the conversation is verified but some clients were missing, it means the conversation will degrade.
          // We need to warn the user of the degradation and ask his permission to actually send the message
          conversation?.verification_state(ConversationVerificationState.DEGRADED);
        }
        if (!isUndefined(conversation)) {
          const hasChangedLegalHoldStatus = conversation.legalHoldStatus() !== legalHoldStatus;
          shouldWarnLegalHold =
            hasChangedLegalHoldStatus &&
            newDevices.some(device => {
              return device.isLegalHold();
            });
        }
      }
      if (isUndefined(conversation)) {
        // in case of a broadcast message, we want to keep sending the message even if there are some conversation degradation
        return true;
      }
      return silent === true
        ? false
        : this.messageRepository.requestUserSendingPermission(conversation, shouldWarnLegalHold, consentType);
    });

    this.connectionRepository.setDeleteConnectionRequestConversationHandler(this.deleteConnectionRequestConversation);

    this.logger = getLogger('ConversationRepository');

    this.event_mapper = new EventMapper(undefined, this.translate);

    // we register and store a handler, that we can manually trigger for incoming events from proteus and mixed conversations
    this.proteusVerificationStateHandler = new ProteusConversationVerificationStateHandler(
      this.onConversationVerificationStateChange,
      this.userState,
      this.conversationState,
    );

    this.isBlockingNotificationHandling = true;

    this.teamState.isTeam.subscribe(() => {
      return this.mapGuestStatusSelf();
    });

    this.initSubscriptions();

    this.stateHandler = new ConversationStateHandler(this.conversationService, this.translate);
    this.ephemeralHandler = new ConversationEphemeralHandler(
      this.eventService,
      {onMessageTimeout: this.handleMessageExpiration},
      this.fireAndForgetInvoker,
    );

    this.conversationLabelRepository = new ConversationLabelRepository(
      this.conversationState.conversations,
      this.conversationState.visibleConversations,
      propertyRepository.propertiesService,
      this.translate,
      this.fireAndForgetInvoker,
    );

    this.conversationRoleRepository = new ConversationRoleRepository(this.teamRepository, this.conversationService);

    if (this.core.backendFeatures.isFederated) {
      this.scheduleMissingUsersAndConversationsMetadataRefresh();
    }
  }

  public getActiveConversation(): Conversation | undefined {
    return this.conversationState.activeConversation();
  }

  public registerMLSConversationVerificationStateHandler = (
    onConversationVerificationStateChange: OnConversationE2EIVerificationStateChange = noop,
    onSelfClientCertificateRevoked: () => Promise<void> = asyncNoop,
  ): void => {
    this.mlsConversationVerificationStateHandler = new MLSConversationVerificationStateHandler(
      onConversationVerificationStateChange,
      onSelfClientCertificateRevoked,
      this.conversationState,
      this.core,
    );
  };

  public refreshMLSConversationVerificationState = async (conversation: Conversation): Promise<void> => {
    if (!isUndefined(this.mlsConversationVerificationStateHandler)) {
      await this.mlsConversationVerificationStateHandler.checkConversationVerificationState(conversation);
    }
  };

  checkMessageTimer(messageEntity: ContentMessage): void {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.ephemeralHandler.checkMessageTimer(messageEntity, this.serverTimeHandler.getTimeOffset());
    });
  }

  private initSubscriptions(): void {
    amplify.subscribe(WebAppEvents.CONVERSATION.DELETE, this.onConversationDeleteRequested);
    amplify.subscribe(WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND, this.onBackendConversationEvent);
    amplify.subscribe(WebAppEvents.CONVERSATION.MAP_CONNECTION, this.onConnectionMapped);
    amplify.subscribe(WebAppEvents.CONVERSATION.MISSED_EVENTS, this.onMissedEvents);
    amplify.subscribe(WebAppEvents.CONVERSATION.PERSIST_STATE, this.onConversationStatePersistRequested);
    amplify.subscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, this.setNotificationHandlingState);
    amplify.subscribe(WebAppEvents.TEAM.MEMBER_LEAVE, this.onTeamMemberLeave);
    amplify.subscribe(WebAppEvents.USER.UNBLOCKED, this.onUserUnblocked);
    amplify.subscribe(WebAppEvents.CONVERSATION.INJECT_LEGAL_HOLD_MESSAGE, this.onLegalHoldMessageInjectionRequested);

    this.eventService.addEventUpdatedListener(this.onLocalMessageUpdated);
    this.eventService.addEventDeletedListener(this.deleteLocalMessageEntity);

    window.addEventListener<any>(WebAppEvents.CONVERSATION.JOIN, this.onJoinLinkRequested);

    this.selfRepository.on('selfSupportedProtocolsUpdated', this.onSelfSupportedProtocolsUpdated);
    this.userRepository.on('supportedProtocolsUpdated', this.onUserSupportedProtocolsRefreshRequested);
  }

  public initMLSConversationRecoveredListener(): void {
    return this.conversationService.addMLSConversationRecoveredListener(this.onMLSConversationRecovered);
  }

  public initMLSEventDistributedListener(): void {
    return this.conversationService.addMLSEventDistributedListener(this.onDistributedMlsEvents);
  }

  private readonly updateLocalMessageEntity = async ({
    obj: updatedEvent,
    oldObj: oldEvent,
  }: ConversationDBChange): Promise<void> => {
    const qualifiedId = updatedEvent.qualified_conversation ?? {domain: '', id: updatedEvent.conversation};
    const conversationEntity = this.conversationState.findConversation(qualifiedId);
    if (conversationEntity === undefined) {
      return;
    }
    if (oldEvent.id === undefined) {
      return;
    }
    const replacedMessageEntity = await this.replaceMessageInConversation(
      conversationEntity,
      oldEvent.id,
      updatedEvent,
    );
    if (!isUndefined(replacedMessageEntity)) {
      const messageEntity = await this.updateMessageUserEntities(replacedMessageEntity);
      amplify.publish(WebAppEvents.CONVERSATION.MESSAGE.UPDATED, oldEvent.id, messageEntity);
    }
  };

  private readonly deleteLocalMessageEntity = ({oldObj: deletedEvent}: ConversationDBChange): void => {
    const qualifiedId = deletedEvent.qualified_conversation ?? {domain: '', id: deletedEvent.conversation};
    const conversationEntity = this.conversationState.findConversation(qualifiedId);
    if (!isUndefined(conversationEntity) && deletedEvent.id !== undefined) {
      conversationEntity.removeMessageById(deletedEvent.id);
    }
  };

  //##############################################################################
  // Conversation service interactions
  //##############################################################################

  /**
   * Create a group conversation.
   * @note Do not include the requester among the users
   *
   * @param userEntities Users (excluding the creator) to be part of the conversation
   * @param groupName Name for the conversation
   * @param accessState State for conversation access
   * @param options Additional conversation creation options (like "receipt_mode")
   * @returns Resolves when the conversation was created
   */
  public async createGroupConversation(
    userEntities: User[],
    groupName?: string,
    accessState?: ACCESS_STATE,
    options: Partial<NewConversation> = {},
  ): Promise<Conversation> {
    const userIds = userEntities.map(user => {
      return user.qualifiedId;
    });
    const usersPayload = {
      qualified_users: userIds,
      users: [] as string[],
    };

    let payload: NewConversation & {conversation_role: string} = {
      conversation_role: DefaultRole.WIRE_MEMBER,
      name: groupName,
      receipt_mode: null,
      ...usersPayload,
      ...options,
    };

    if (isNonEmptyString(this.teamState.team().id)) {
      const teamId = this.teamState.team().id;
      if (isUndefined(teamId)) {
        throw new Error('Cannot create a team conversation without a team id');
      }
      payload.team = {
        managed: false,
        teamid: teamId,
      };

      if (isNonEmptyString(accessState)) {
        const {accessModes: access, accessRole} = updateAccessRights(accessState);

        const accessRoleField =
          this.core.backendFeatures.version >= minimumLegacyAccessRoleBackendVersion ? 'access_role' : 'access_role_v2';

        payload = {
          ...payload,
          access,
          [accessRoleField]: accessRole,
        };
      }
    }

    try {
      /**
       * ToDo: Fetch all MLS Events from backend before doing anything else
       * Needs to be done to receive the latest epoch and avoid epoch mismatch errors
       */
      let response: BaseCreateConversationResponse;
      const isMLSConversation = payload.protocol === CONVERSATION_PROTOCOL.MLS;
      const selfUser = this.userState.self();
      if (selfUser === undefined) {
        throw new Error('Cannot create conversation before self user is available');
      }
      if (isMLSConversation) {
        response = await this.coreServices.conversation.createMLSConversation(
          payload,
          selfUser.qualifiedId,
          this.core.clientId,
        );
      } else {
        const {conversation, failedToAdd} = await this.coreServices.conversation.createProteusConversation(payload);
        response = {conversation, failedToAdd};
      }

      const conversationEntity = await this.onCreate({
        conversation: response.conversation.qualified_id.id,
        data: {
          last_event: '0.0',
          last_event_time: '1970-01-01T00:00:00.000Z',
          receipt_mode: undefined,
          ...response.conversation,
        },
        from: selfUser.id,
        qualified_conversation: response.conversation.qualified_id,
        time: new Date().toISOString(),
        type: CONVERSATION_EVENT.CREATE,
      });

      // ConversationEntity could be undefined if the conversation was not created
      if (isUndefined(conversationEntity)) {
        throw new ConversationError(ConversationError.TYPE.NOT_CREATED, ConversationError.MESSAGE.NOT_CREATED);
      }

      const {failedToAdd} = response;

      if (isNonEmptyArray(failedToAdd)) {
        const failedToAddUsersEvent = EventBuilder.buildFailedToAddUsersEvent(
          failedToAdd,
          conversationEntity,
          selfUser.id,
        );
        await this.eventRepository.injectEvent(failedToAddUsersEvent);
      }

      return conversationEntity;
    } catch (error: unknown) {
      if (isBackendError(error)) {
        switch (error.label) {
          case BackendErrorLabel.CLIENT_ERROR:
            this.handleTooManyMembersError();
            break;
          case BackendErrorLabel.NOT_CONNECTED:
            await this.handleUsersNotConnected(
              userEntities.map(user => {
                return user.qualifiedId;
              }),
            );
            break;
          case BackendErrorLabel.LEGAL_HOLD_MISSING_CONSENT:
            this.showLegalHoldConsentError();
            break;
          default:
            this.logger.error('Failed to create conversation', {error});
        }
      }
      throw error;
    }
  }

  public async refreshUnavailableParticipants(conversation: Conversation): Promise<void> {
    const unavailableUsers = conversation.allUserEntities().filter(user => {
      return !user.isAvailable();
    });
    if (isEmptyArray(unavailableUsers)) {
      return;
    }
    const userUpdates = await this.userRepository.refreshUsers(
      unavailableUsers.map(user => {
        return user.qualifiedId;
      }),
    );
    this.observeUserUpdates(userUpdates);
  }

  private async refreshAllConversationsUnavailableParticipants(): Promise<void> {
    const allUnavailableUsers = this.conversationState.conversations().flatMap(conversation => {
      return conversation.allUserEntities().filter(user => {
        return !user.isAvailable();
      });
    });

    if (isEmptyArray(allUnavailableUsers)) {
      return;
    }
    const userUpdates = await this.userRepository.refreshUsers(
      allUnavailableUsers.map(user => {
        return user.qualifiedId;
      }),
    );
    this.observeUserUpdates(userUpdates);
  }

  private observeUserUpdates(userUpdates: readonly Promise<User>[]): void {
    for (const userUpdate of userUpdates) {
      this.fireAndForgetInvoker.fireAndForget(() => {
        return userUpdate;
      });
    }
  }

  /**
   * Refresh missing conversations and unavailable users metadata every 3 hours
   * @Note Federation only
   */
  private readonly scheduleMissingUsersAndConversationsMetadataRefresh = (): void => {
    window.setInterval(async () => {
      try {
        await this.loadMissingConversations();
        await this.refreshAllConversationsUnavailableParticipants();
      } catch (error: unknown) {
        this.logger.warn(`failed to refresh missing users & conversations metat data`, {error});
      }
    }, TIME_IN_MILLIS.HOUR * conversationRetentionCheckIntervalInHours);
  };

  /**
   * Create a guest room.
   */
  public createGuestRoom(): Promise<Conversation | undefined> {
    const groupName = this.translate('guestRoomConversationName');
    return this.createGroupConversation([], groupName, ACCESS_STATE.TEAM.GUESTS_SERVICES);
  }

  /**
   * Get a conversation from the backend.
   */
  private async fetchConversationById({id: conversationId, domain}: QualifiedId): Promise<Conversation> {
    const qualifiedId = {domain, id: conversationId};
    const fetching_conversations: Record<string, FetchPromise[]> = {};
    if (objectHasOwn(fetching_conversations, conversationId)) {
      return new Promise((resolve, reject) => {
        fetching_conversations[conversationId].push({rejectFn: reject, resolveFn: resolve});
      });
    }

    fetching_conversations[conversationId] = [];
    try {
      const response = await this.conversationService.getConversationById(qualifiedId);
      const [conversationEntity] = this.mapConversations([response]);
      await this.updateParticipatingUserEntities(conversationEntity);
      await this.saveConversation(conversationEntity);

      for (const {resolveFn} of fetching_conversations[conversationId]) {
        resolveFn(conversationEntity);
      }
      delete fetching_conversations[conversationId];

      return conversationEntity;
    } catch (originalError: unknown) {
      if (isError(originalError)) {
        this.logger.error(originalError.message);
        if (
          isBackendError(originalError) &&
          originalError.code === HTTP_STATUS.NOT_FOUND &&
          originalError.label === BackendErrorLabel.NO_CONVERSATION
        ) {
          await this.deleteConversationLocally(qualifiedId, false);
        }
        const error = new ConversationError(
          ConversationError.TYPE.CONVERSATION_NOT_FOUND,
          ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
          originalError,
        );

        for (const {rejectFn} of fetching_conversations[conversationId]) {
          rejectFn(error);
        }

        delete fetching_conversations[conversationId];
        throw error;
      }
      throw new Error('unkown error encountered', {cause: originalError});
    }
  }

  /**
   * Get a conversation from the backend without updating local storage
   * @param qualifiedId qualified id of the conversation to fetch
   * @returns the fetched backend conversation entity
   */
  public fetchBackendConversationEntityById = async (qualifiedId: QualifiedId): Promise<BackendConversation> => {
    const backendConversationEntity = await this.conversationService
      .getConversationById(qualifiedId)
      .catch((error: unknown) => {
        this.logger.error(`Failed to get conversation from backend: ${toError(error).message}`);
        throw error;
      });
    return backendConversationEntity;
  };

  /**
   * Will load all the conversations in memory
   * @returns all the conversations from backend merged with the locally stored conversations and loaded into memory
   */
  public async loadConversations(
    connections: ConnectionEntity[],
    deadConnections: ConnectionEntity[],
  ): Promise<Conversation[]> {
    const remoteConversations = await this.conversationService.getAllConversations().catch((error: unknown) => {
      this.logger.error(`Failed to get all conversations from backend: ${toError(error).message}`);
      return {found: []} as RemoteConversations;
    });
    return this.loadRemoteConversations(remoteConversations, connections, deadConnections);
  }

  /**
   * Refreshes the complete conversation list before auditing MLS membership.
   * This discovers conversations created while this client had no key packages
   * and therefore could not receive their Welcome messages.
   */
  public async refreshConversationsForMLSRecovery(): Promise<Conversation[]> {
    return this.loadConversations(this.connectionState.connections(), this.connectionState.deadConnections());
  }

  /**
   * Will try to fetch and load all the missing conversations in memory
   * @returns all the missing conversations freshly fetched from backend appended to the locally stored conversations
   */
  public async loadMissingConversations(): Promise<Conversation[]> {
    const missingConversations = this.conversationState.missingConversations;
    if (isEmptyArray(missingConversations)) {
      return this.conversationState.conversations();
    }
    const remoteConversations = await this.conversationService
      .getConversationByIds(missingConversations)
      .catch((error: unknown) => {
        this.logger.error(`Failed to get all conversations from backend: ${toError(error).message}`);
        return {found: [], failed: missingConversations} as RemoteConversations;
      });

    const connections = this.connectionState.connections();
    const deadConnections = this.connectionState.deadConnections();
    return this.loadRemoteConversations(remoteConversations, connections, deadConnections);
  }

  /**
   * Will filter out abandoned proteus 1:1 conversations (old proteus 1:1 conversations that should be replaced by mls 1:1 conversations)
   * @param remoteConversations new conversations fetched from backend
   * @returns filtered remote conversations
   */
  private async filterAbandonedProteus1to1Conversations(
    remoteConversations: RemoteConversations,
    localConverstions: ConversationDatabaseData[],
  ): Promise<RemoteConversations> {
    if (!isNonEmptyArray(remoteConversations.found)) {
      return remoteConversations;
    }
    // We loop through all the remote conversations
    // and find all proteus 1:1 conversations (also team-owned 1:1 conversations).
    // If we can find a mls 1:1 conversation with the same user (it means mls 1:1 conversation was established),
    // we will blacklist proteus 1:1 (so it's never refetched) conversation and remove it from the list of remote conversations

    const mls1to1Conversations = remoteConversations.found.filter(({protocol, type}) => {
      return protocol === CONVERSATION_PROTOCOL.MLS && type === CONVERSATION_TYPE.ONE_TO_ONE;
    });

    const {abandonedProteus1to1Conversations, allConversations} = remoteConversations.found.reduce(
      (acc, conversation) => {
        const {abandonedProteus1to1Conversations, allConversations} = acc;

        // We don't want to filter out non proteus 1:1 conversations
        if (!isBackendProteus1to1Conversation(conversation)) {
          allConversations.push(conversation);
          return acc;
        }

        // We want to filter out proteus 1:1 conversations that are already in the local storage
        // Their content will be migrated to mls 1:1 conversations at a later stage

        const isKnownLocalConversation = localConverstions.find(({qualified_id}) => {
          return !isUndefined(qualified_id) && matchQualifiedIds(qualified_id, conversation.qualified_id);
        });
        if (!isUndefined(isKnownLocalConversation)) {
          allConversations.push(conversation);
          return acc;
        }

        const userQualifiedId = conversation.members.others?.[0]?.qualified_id;
        if (isUndefined(userQualifiedId)) {
          allConversations.push(conversation);
          return acc;
        }

        const mls1to1Conversation = mls1to1Conversations.find(mlsConversation => {
          return !isUndefined(
            mlsConversation.members.others.find(({qualified_id}) => {
              return !isUndefined(qualified_id) && matchQualifiedIds(qualified_id, userQualifiedId);
            }),
          );
        });

        if (!isUndefined(mls1to1Conversation)) {
          abandonedProteus1to1Conversations.push(conversation);
          return acc;
        }

        allConversations.push(conversation);
        return acc;
      },
      {abandonedProteus1to1Conversations: [] as BackendConversation[], allConversations: [] as BackendConversation[]},
    );

    // We blacklist all the abandoned proteus 1:1 conversations so they are never refetched from the backend
    await Promise.all(
      abandonedProteus1to1Conversations.map(({qualified_id}) => {
        if (isNullOrUndefined(qualified_id)) {
          return qualified_id;
        }

        return this.blacklistConversation(qualified_id);
      }),
    );

    return {...remoteConversations, found: allConversations};
  }

  private async filterDeletedConnectionRequests(
    localConversations: ConversationDatabaseData[],
    remoteConversations: RemoteConversations,
    connections: ConnectionEntity[],
    deadConnections: ConnectionEntity[] = [],
  ): Promise<ConversationAndRemoteConversations> {
    //If there's any local conversation of type 3 (CONNECT), but the connection doesn't exist anymore (user was deleted),
    // we delete the conversation and blacklist it so it's never refetched from the backend

    const deletedConnectionRequests = [] as ConversationDatabaseData[];
    const filteredLocalConversations = [] as ConversationDatabaseData[];

    for (const conversation of localConversations) {
      const {type, qualified_id, id, domain} = conversation;

      const isDeletedConnectionRequest =
        type === CONVERSATION_TYPE.CONNECT &&
        isUndefined(
          connections.find(connection => {
            return matchQualifiedIds(connection.conversationId, qualified_id ?? {id, domain});
          }),
        );

      if (isDeletedConnectionRequest) {
        deletedConnectionRequests.push(conversation);
      } else {
        filteredLocalConversations.push(conversation);
      }
    }

    const filteredRemoteConversations = remoteConversations.found?.filter(remoteConversation => {
      const isNotDeletedConnection = isUndefined(
        deletedConnectionRequests.find(({qualified_id, id, domain}) => {
          return matchQualifiedIds(qualified_id ?? {id, domain}, remoteConversation.qualified_id);
        }),
      );

      const isNotDeadConnection = !deadConnections.some(deadConnection => {
        return matchQualifiedIds(remoteConversation.qualified_id, deadConnection.conversationId);
      });

      return isNotDeletedConnection && isNotDeadConnection;
    });

    const deletedConnectionIds = deletedConnectionRequests.map(deletedConnection => {
      return deletedConnection.qualified_id ?? {id: deletedConnection.id, domain: deletedConnection.domain ?? ''};
    });

    const deadConnectionIds = deadConnections.map(deadConnection => {
      return deadConnection.conversationId;
    });

    await this.deleteAndBlockConversations(deletedConnectionIds);
    await this.deleteAndBlockConversations(deadConnectionIds);

    return {
      localConversations: filteredLocalConversations,
      remoteConversations: {...remoteConversations, found: filteredRemoteConversations},
    };
  }

  private async deleteAndBlockConversations(conversationIds: QualifiedId[]): Promise<void> {
    await Promise.all(
      conversationIds.map(async conversationId => {
        await this.conversationService.deleteConversationFromDb(conversationId.id);
        await this.blacklistConversation(conversationId);
      }),
    );
  }

  private async filterLoadedConversations(
    localConversations: ConversationDatabaseData[],
    remoteConversations: RemoteConversations,
    connections: ConnectionEntity[],
    deadConnections: ConnectionEntity[],
  ): Promise<ConversationAndRemoteConversations> {
    const filteredAbandonedRemoteConversations = await this.filterAbandonedProteus1to1Conversations(
      remoteConversations,
      localConversations,
    );

    return this.filterDeletedConnectionRequests(
      localConversations,
      filteredAbandonedRemoteConversations,
      connections,
      deadConnections,
    );
  }

  /**
   * Will append the new conversations from backend to the locally stored conversations in memory
   * @param remoteConversations new conversations fetched from backend
   * @returns the new conversations from backend merged with the locally stored conversations
   */
  private async loadRemoteConversations(
    remoteConversations: RemoteConversations,
    connections: ConnectionEntity[],
    deadConnections: ConnectionEntity[] = [],
  ): Promise<Conversation[]> {
    let localConversations = await this.conversationService.loadConversationStatesFromDb<ConversationDatabaseData>();

    if (!this.options.isMarkAsUnreadFeatureEnabled) {
      const hasManualUnreadMarkers = localConversations.some(conversationData => {
        return !isUndefined(conversationData.manual_unread_timestamp);
      });

      if (hasManualUnreadMarkers) {
        localConversations = localConversations.map(withoutManualUnreadTimestamp);
        await this.conversationService.saveConversationsInDb(localConversations);
      }
    }

    let conversationsData: any[];

    const {localConversations: filteredLocalConversations, remoteConversations: filteredRemoteConversations} =
      await this.filterLoadedConversations(localConversations, remoteConversations, connections, deadConnections);

    if (!isNonEmptyArray(remoteConversations.found)) {
      conversationsData = filteredLocalConversations;
    } else {
      const data = ConversationMapper.mergeConversations(filteredLocalConversations, filteredRemoteConversations);
      conversationsData = (await this.conversationService.saveConversationsInDb(data)) as any[];
    }

    const allConversationEntities = isNonEmptyArray(conversationsData) ? this.mapConversations(conversationsData) : [];
    const newConversationEntities = allConversationEntities.filter(allConversations => {
      return !this.conversationState.conversations().some(storedConversations => {
        return storedConversations.id === allConversations.id;
      });
    });
    if (isNonEmptyArray(newConversationEntities)) {
      this.saveConversations(newConversationEntities);
    }

    this.conversationState.missingConversations = [...new Set(remoteConversations.failed)];

    return this.conversationState.conversations();
  }

  public async updateConversationStates(conversationsDataArray: ConversationRecord[]): Promise<Conversation[]> {
    const handledConversationEntities: Conversation[] = [];
    const unknownConversations: ConversationRecord[] = [];

    conversationsDataArray.forEach(conversationData => {
      const localEntity = this.conversationState.conversations().find(conversation => {
        return matchQualifiedIds(conversation, conversationData);
      });

      if (!isUndefined(localEntity)) {
        const entity = ConversationMapper.updateSelfStatus(localEntity, conversationData as any, true);
        handledConversationEntities.push(entity);
        return;
      }

      unknownConversations.push(withoutManualUnreadTimestamp(conversationData));
    });

    let conversationEntities: Conversation[] = [];

    if (isNonEmptyArray(unknownConversations)) {
      conversationEntities = conversationEntities.concat(this.mapConversations(unknownConversations as any[]));
      this.saveConversations(conversationEntities);
    }

    conversationEntities = conversationEntities.concat(handledConversationEntities);
    const handledConversationData = conversationEntities.map(conversationEntity => {
      return conversationEntity.serialize();
    });
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.conversationService.saveConversationsInDb(handledConversationData);
    });
    return conversationEntities;
  }

  /**
   * Get preceding messages starting with the given message.
   * @param conversationEntity Respective conversation
   * @returns Resolves with the messages
   */
  public async getPrecedingMessages(conversationEntity: Conversation): Promise<ContentMessage[]> {
    conversationEntity.isLoadingMessages(true);

    const firstMessageEntity = conversationEntity.getOldestMessageWithTimestamp();
    const firstMessageTimestampMilliseconds = firstMessageEntity?.timestamp();
    const upperBound =
      !isUndefined(firstMessageEntity) &&
      isNumber(firstMessageTimestampMilliseconds) &&
      firstMessageTimestampMilliseconds !== 0
        ? new Date(firstMessageEntity.timestamp())
        : new Date(conversationEntity.getLatestTimestamp(this.serverTimeHandler.toServerTimestamp()) + 1);

    const events = (await this.eventService.loadPrecedingEvents(
      conversationEntity.id,
      new Date(0),
      upperBound,
      Config.getConfig().MESSAGES_FETCH_LIMIT,
    )) as EventRecord[];
    const mappedMessageEntities = await this.addPrecedingEventsToConversation(events, conversationEntity);
    conversationEntity.isLoadingMessages(false);
    return mappedMessageEntities;
  }

  private async addPrecedingEventsToConversation(
    events: EventRecord[],
    conversationEntity: Conversation,
  ): Promise<ContentMessage[]> {
    const hasAdditionalMessages = events.length === Config.getConfig().MESSAGES_FETCH_LIMIT;

    const mappedMessageEntities = await this.addEventsToConversation(events, conversationEntity);
    conversationEntity.hasAdditionalMessages(hasAdditionalMessages);

    if (!hasAdditionalMessages) {
      const firstMessage = conversationEntity.getOldestMessage();
      const checkCreationMessage = isMemberMessage(firstMessage) && firstMessage?.isCreation();
      if (checkCreationMessage) {
        const groupCreationMessageIn1to1 = conversationEntity.is1to1() && firstMessage?.isGroupCreation();
        const one2oneConnectionMessageInGroupLike =
          (conversationEntity.isGroupOrChannel() || conversationEntity.isMeeting()) && firstMessage?.isConnection();
        const wrongMessageTypeForConversation = groupCreationMessageIn1to1 || one2oneConnectionMessageInGroupLike;

        if (wrongMessageTypeForConversation) {
          this.fireAndForgetInvoker.fireAndForget(async () => {
            await this.messageRepository.deleteMessage(conversationEntity, firstMessage);
          });
          conversationEntity.hasCreationMessage = false;
        } else {
          conversationEntity.hasCreationMessage = true;
        }
      }
      const addCreationMessage = !conversationEntity.hasCreationMessage;
      if (addCreationMessage) {
        const selfUser = this.userState.self();
        await this.addCreationMessage(conversationEntity, selfUser?.isTemporaryGuest() ?? false);
      }
    }

    return mappedMessageEntities;
  }

  private async addCreationMessage(
    conversationEntity: Conversation,
    isTemporaryGuest: boolean,
    timestamp?: number,
    eventSource?: EventSource,
  ): Promise<void> {
    conversationEntity.hasCreationMessage = true;

    if (conversationEntity.inTeam()) {
      const allTeamMembersParticipate = isNonEmptyArray(this.teamState.teamMembers())
        ? this.teamState.teamMembers().every(teamMember => {
            return !isUndefined(
              conversationEntity.participating_user_ids().find(user => {
                return matchQualifiedIds(user, teamMember);
              }),
            );
          })
        : false;

      conversationEntity.withAllTeamMembers(allTeamMembersParticipate);
    }

    const creationEvent =
      conversationEntity.isGroupOrChannel() || conversationEntity.isMeeting()
        ? EventBuilder.buildGroupCreation(conversationEntity, isTemporaryGuest, timestamp)
        : EventBuilder.build1to1Creation(conversationEntity);

    await this.eventRepository.injectEvent(creationEvent, eventSource);
  }

  /**
   * Get specified message and load number preceding and subsequent messages defined by padding.
   *
   * @param conversationEntity Conversation entity
   * @param messageEntity Message entity
   * @param padding Number of messages to load around the targeted message
   * @returns Resolves with the messages
   */
  public async getMessagesWithOffset(
    conversationEntity: Conversation,
    messageEntity: Message,
    padding = 30,
  ): Promise<ContentMessage[]> {
    const messageDate = new Date(messageEntity.timestamp());
    const conversationId = conversationEntity.id;

    conversationEntity.isLoadingMessages(true);

    const precedingMessages = (await this.eventService.loadPrecedingEvents(
      conversationId,
      new Date(0),
      messageDate,
      Math.floor(padding / paddingSideCount),
    )) as EventRecord[];
    const followingMessages = (await this.eventService.loadFollowingEvents(
      conversationEntity.id,
      messageDate,
      padding - precedingMessages.length,
    )) as EventRecord[];
    const messages = precedingMessages.concat(followingMessages);
    const mappedMessageEntities = await this.addEventsToConversation(messages, conversationEntity);
    conversationEntity.isLoadingMessages(false);
    return mappedMessageEntities;
  }

  /**
   * Get subsequent messages starting with the given message.
   * @returns Resolves with the messages
   */
  async getSubsequentMessages(conversationEntity: Conversation, messageEntity: Message): Promise<ContentMessage[]> {
    const messageDate = new Date(messageEntity.timestamp());
    conversationEntity.isLoadingMessages(true);

    const events = (await this.eventService.loadFollowingEvents(
      conversationEntity.id,
      messageDate,
      Config.getConfig().MESSAGES_FETCH_LIMIT,
    )) as EventRecord[];
    const mappedMessageEntities = await this.addEventsToConversation(events, conversationEntity, {prepend: false});
    conversationEntity.isLoadingMessages(false);
    return mappedMessageEntities;
  }

  /**
   * Get messages for given category. Category param acts as lower bound.
   */
  async getEventsForCategory(conversationEntity: Conversation, category = MessageCategory.NONE): Promise<Message[]> {
    const events = (await this.eventService.loadEventsWithCategory(conversationEntity.id, category)) as EventRecord[];
    const messageEntities = this.event_mapper.mapJsonEvents(events, conversationEntity) as Message[];
    return this.updateMessagesUserEntities(messageEntities);
  }

  /**
   * Search for given text in conversation.
   */
  public async searchInConversation(
    conversationEntity: Conversation,
    query: string,
    abortSignal?: AbortSignal,
  ): Promise<ConversationSearchResult> {
    if (isNullOrUndefined(conversationEntity) || isEmptyString(query)) {
      return {messageEntities: [], query};
    }

    const events = await this.conversationService.searchInConversation(conversationEntity.id, query, abortSignal);
    const mappedMessages = this.event_mapper.mapJsonEvents(events, conversationEntity);
    const messageEntities = await this.updateMessagesUserEntities(mappedMessages);
    return {messageEntities, query};
  }

  /**
   * Get conversation unread events.
   *
   * @param conversationEntity Conversation to start from
   */
  private async getUnreadEvents(conversationEntity: Conversation): Promise<void> {
    const first_message = conversationEntity.getOldestMessage();
    // The lower bound should be right after the last read timestamp in order not to load the last read message again (thus the +1)
    const lower_bound = new Date(conversationEntity.effectiveReadTimestamp() + 1);
    const upper_bound = !isUndefined(first_message)
      ? new Date(first_message.timestamp())
      : new Date(conversationEntity.getLatestTimestamp(this.serverTimeHandler.toServerTimestamp()) + 1);

    if (lower_bound < upper_bound) {
      conversationEntity.isLoadingMessages(true);

      try {
        const events = (await this.eventService.loadPrecedingEvents(
          conversationEntity.id,
          lower_bound,
          upper_bound,
        )) as EventRecord[];
        if (isNonEmptyArray(events)) {
          // To prevent firing a ton of potential backend calls for missing users, we use an optimistic approach and do an offline update of those events
          // In case a user is missing in the local state, then they will be considered an `unavailable` user
          await this.addEventsToConversation(events, conversationEntity, {offline: true});
        }
      } catch (error: unknown) {
        this.logger.warn(`Could not load unread events for conversation: ${conversationEntity.id}`, {error});
      }
      conversationEntity.isLoadingMessages(false);
    }
  }

  /**
   * Update conversation with a user you just unblocked
   */
  private readonly onUnblockUser = async (user_et: User): Promise<void> => {
    const conversationEntity = await this.resolve1To1Conversation(user_et.qualifiedId);
    if (!isNull(conversationEntity)) {
      conversationEntity.status(ConversationStatus.CURRENT_MEMBER);
    }
  };

  /**
   * Update all conversations on app init.
   */
  public async updateConversationsOnAppInit(): Promise<void> {
    await this.updateConversations(this.conversationState.filteredConversations());
  }

  /**
   * Update users and events for archived conversations currently visible.
   */
  public updateArchivedConversations(): Promise<void> {
    return this.updateConversations(this.conversationState.archivedConversations());
  }

  private async updateConversationFromBackend(conversationEntity: Conversation): Promise<void> {
    const conversationData = await this.conversationService.getConversationById(conversationEntity);
    const {name, message_timer, type, group_id: groupId, epoch} = conversationData;

    if (isNonEmptyString(groupId) && typeof epoch === 'number') {
      ConversationMapper.updateProperties(conversationEntity, {groupId, epoch});
    }

    ConversationMapper.updateProperties(conversationEntity, {name, type});
    ConversationMapper.updateProperties(conversationEntity, {name, type});
    ConversationMapper.updateSelfStatus(conversationEntity, {message_timer});
  }

  /**
   * Get users and events for conversations.
   *
   * @note To reduce the number of backend calls we merge the user IDs of all conversations first.
   * @param conversationEntities Array of conversation entities to be updated
   */
  public async updateConversations(conversationEntities: Conversation[]): Promise<void> {
    const mapOfUserIds = conversationEntities.map(conversationEntity => {
      return conversationEntity.participating_user_ids();
    });
    const userIds = flatten(mapOfUserIds);
    await this.userRepository.getUsersById(userIds);
    await Promise.all(
      conversationEntities.map(conversationEntity => {
        return this.fetchUsersAndEvents(conversationEntity);
      }),
    );
  }

  //##############################################################################
  // Repository interactions
  //##############################################################################

  /**
   * Deletes a conversation from the repository.
   */
  private deleteConversationFromRepository(conversationId: QualifiedId): void {
    this.conversationState.conversations.remove(conversation => {
      return matchQualifiedIds(conversation, conversationId);
    });
  }

  public async deleteConversation(conversationEntity: Conversation): Promise<void> {
    const teamId = this.teamState.team().id;
    if (!isNonEmptyString(teamId)) {
      throw new Error('Team ID is missing');
    }

    try {
      await this.conversationService.deleteConversation(teamId, conversationEntity.id);
      return this.deleteConversationLocally(conversationEntity, true);
    } catch (error: unknown) {
      const isAlreadyDeletedOnBackend = isBackendError(error) && error.label === BackendErrorLabel.NO_CONVERSATION;
      if (isAlreadyDeletedOnBackend) {
        return this.deleteConversationLocally(conversationEntity, true);
      }

      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          text: {
            message: this.translate('modalConversationDeleteErrorMessage', {name: conversationEntity.name()}),
            title: this.translate('modalConversationDeleteErrorHeadline'),
          },
        },
        undefined,
        this.translate,
      );
    }
  }

  public readonly deleteConversationLocally = async (
    conversationId: QualifiedId,
    skipNotification: boolean,
  ): Promise<void> => {
    const conversationEntity = this.conversationState.findConversation(conversationId);
    if (isUndefined(conversationEntity)) {
      return;
    }

    this.callingRepository.leaveCall(
      conversationEntity.qualifiedId,
      conversationEntity.isMeeting()
        ? LEAVE_CALL_REASON.USER_IS_REMOVED_FROM_CONVERSATION
        : LEAVE_CALL_REASON.USER_MANUALY_LEFT_CONVERSATION,
    );

    if (this.conversationState.isActiveConversation(conversationEntity)) {
      const nextConversation = this.getNextConversation(conversationEntity);
      amplify.publish(WebAppEvents.CONVERSATION.SHOW, nextConversation, {});
    }
    if (!skipNotification) {
      const deletionMessage = new DeleteConversationMessage(conversationEntity, this.translate);
      amplify.publish(WebAppEvents.NOTIFICATION.NOTIFY, deletionMessage);
    }
    if (!isUndefined(this.conversationLabelRepository.getConversationCustomLabel(conversationEntity, true))) {
      this.conversationLabelRepository.removeConversationFromAllLabels(conversationEntity, true);
      this.conversationLabelRepository.saveLabels();
    }
    this.deleteConversationFromRepository(conversationId);
    await this.conversationService.deleteConversationFromDb(conversationId.id);
    if (isMLSCapableConversation(conversationEntity)) {
      await this.wipeMLSCapableConversation(conversationEntity);
    }
  };

  public async getAllUsersInConversation(conversationId: QualifiedId): Promise<User[]> {
    const conversationEntity = await this.getConversationById(conversationId);
    const selfUser = this.userState.self();
    const users =
      selfUser !== undefined
        ? [selfUser].concat(conversationEntity.participating_user_ets())
        : conversationEntity.participating_user_ets();
    return users;
  }

  /**
   * Check for conversation locally and fetch it from the server otherwise.
   * TODO(Federation): Remove "optional" from "domain"
   *
   * @deprecated Use {@link safeGetConversationById} instead. This method throws on any
   * lookup failure, leaking errors out of the caller's data model. Prefer the `Task`-returning
   * variant so failures become a first-class case.
   */
  async getConversationById(conversation_id: QualifiedId, searchInLocalDB = false): Promise<Conversation> {
    if (typeof conversation_id.id !== 'string') {
      throw new ConversationError(
        ConversationError.TYPE.NO_CONVERSATION_ID,
        ConversationError.MESSAGE.NO_CONVERSATION_ID,
      );
    }
    const localStateConversation = this.conversationState.findConversation(conversation_id);
    if (!isUndefined(localStateConversation)) {
      return localStateConversation;
    }

    if (searchInLocalDB) {
      const localDBConversation = await this.conversationService.loadConversation<BackendConversation>(
        conversation_id.id,
      );
      if (!isUndefined(localDBConversation)) {
        return this.mapConversations([localDBConversation])[0];
      }
    }

    try {
      return await this.fetchConversationById(conversation_id);
    } catch (error: unknown) {
      const isConversationNotFound =
        isErrorWithType(error) && error.type === ConversationError.TYPE.CONVERSATION_NOT_FOUND;
      if (isConversationNotFound) {
        this.logger.warn(`Failed to get conversation '${conversation_id.id}': ${toError(error).message}`, {error});
      }

      throw error;
    }
  }

  /**
   * Look up a conversation with explicit error handling.
   *
   * Returns a `Task` so failures (missing ID, not found, network errors) are modeled in the
   * type instead of surfacing as an uncaught exception. Prefer to compose async work
   * with `Task`/`Result` and use this method to handle errors explicitly.
   */
  safeGetConversationById(conversationId: QualifiedId, searchInLocalDB = false): Task<Conversation, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return this.getConversationById(conversationId, searchInLocalDB);
      },
    );
  }

  /**
   * Persists a meeting conversation returned by the meetings API or websocket.
   */
  saveMeetingConversationFromBackend(conversationData: ValidatedMeetingConversation): Task<void, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      async () => {
        const [conversationEntity] = this.mapConversations([conversationData]);
        await this.updateParticipatingUserEntities(conversationEntity);
        await this.saveConversation(
          conversationEntity,
          ConversationMapper.getUpdatablePropertiesFromBackend(conversationData),
        );
      },
    );
  }

  /**
   * Get all group conversations from the self user's team in the local state.
   * Conversations are excluded when the self user has no non-empty team ID.
   */
  public readonly getAllTeamGroupConversations = (): Conversation[] => {
    const selfUser = this.userState.self();
    if (isNullOrUndefined(selfUser)) {
      this.logger.error('Failed to get self user');
      return [];
    }
    const {teamId: selfUserTeamId} = selfUser;
    return this.conversationState.conversations().filter(conversation => {
      return (
        conversation.isGroupOrChannel() && isNonEmptyString(selfUserTeamId) && conversation.teamId === selfUserTeamId
      );
    });
  };

  /**
   * Get all group conversations from the local state, regardless of team ownership.
   */
  public readonly getAllGroupConversations = (): Conversation[] => {
    return this.conversationState.conversations().filter(conversation => {
      return conversation.isGroupOrChannel();
    });
  };

  /**
   * Get all the group conversations with Cells enabled.
   */
  public readonly getAllCellEnabledGroupConversations = (): Conversation[] => {
    return this.conversationState.conversations().filter(conversation => {
      return (
        conversation.cellsState() === CONVERSATION_CELLS_STATE.READY ||
        conversation.cellsState() === CONVERSATION_CELLS_STATE.PENDING
      );
    });
  };

  /**
   * Get group conversations by name.
   *
   * @param query Query to be searched in group conversation names
   * @param isHandle Query string is handle
   * @returns Matching group conversations
   */
  getGroupsByName(query: string, isHandle: boolean): Conversation[] {
    return this.conversationState
      .filteredConversations()
      .filter(conversationEntity => {
        if (!conversationEntity.isGroupOrChannel()) {
          return false;
        }

        const queryString = isHandle ? `@${query}` : query;
        if (compareTransliteration(conversationEntity.display_name(), queryString)) {
          return true;
        }

        for (const userEntity of conversationEntity.participating_user_ets()) {
          const nameString = isHandle ? userEntity.username() : userEntity.name();
          if (startsWith(nameString, query)) {
            return true;
          }
        }

        return false;
      })
      .toSorted((conversationA, conversationB) => {
        return sortByPriority(conversationA.display_name(), conversationB.display_name(), query);
      })
      .map(conversationEntity => {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.updateParticipatingUserEntities(conversationEntity);
        });
        return conversationEntity;
      });
  }

  /**
   * Get the most recent event timestamp from any conversation.
   * @param increment Increment by one for unique timestamp
   * @returns Timestamp value
   */
  private getLatestEventTimestamp(increment = false): number {
    const mostRecentConversation = this.conversationState.getMostRecentConversation(true);
    if (!isUndefined(mostRecentConversation)) {
      const lastEventTimestamp = mostRecentConversation.last_event_timestamp();
      return lastEventTimestamp + (increment ? 1 : 0);
    }

    return 1;
  }

  /**
   * Get the next unarchived conversation.
   *
   * @param conversationEntity Conversation to start from
   * @returns Next conversation
   */
  getNextConversation(conversationEntity: Conversation): Conversation | undefined {
    return getNextItem(this.conversationState.visibleConversations(), conversationEntity);
  }

  /**
   * Returns a list of sorted conversation ids based on the number of messages in the last 30 days.
   * @returns Resolve with the most active conversations
   */
  getMostActiveConversations(): Promise<Conversation[]> {
    return this.conversationService.getActiveConversationsFromDb().then(conversation_ids => {
      return conversation_ids
        .map(conversation_id => {
          return this.conversationState.findConversation(conversation_id);
        })
        .filter(isDefined);
    });
  }

  /**
   * Get an initialised 1:1 conversation with a user.
   * If conversation does not exist, it will be created (assuming the user is in the current team or there's a connection with this user).
   * It will compare the lists of supported protocols of the current user and the requested user and choose the common protocol for the conversation.
   * If the common protocol is MLS, it will try to initialise the conversation with MLS and establish it.
   * If the common protocol is Proteus, it will try to initialise the conversation with Proteus.
   * If there's no common protocol, it will pick the protocol that is supported by the current user and mark conversation as read-only.
   * @param userEntity User entity for whom to get the conversation
   * @param isLiveUpdate Whether the conversation is being initialised because of a live update (e.g. some websocket event)
   * @param shouldRefreshUser Whether the user should be refetched from backend before getting the conversation
   * @param knownConversationId Known conversation ID - if provided, we will try to find the conversation with this exact ID (needed for proteus 1:1 conversation with a team member)
   * @returns Resolves with the initialised 1:1 conversation with requested user
   */
  public async resolve1To1Conversation(
    userId: QualifiedId,
    options: Resolve1To1ConversationOptions = {
      isLiveUpdate: false,
      shouldRefreshUser: false,
    },
    knownConversationId?: QualifiedId,
  ): Promise<Conversation | null> {
    const user = await this.userRepository.getUserById(userId);

    const connection = user.connection();
    if (!isNull(connection)) {
      this.logger.debug(`There's a connection with user ${userId.id}, getting a 1:1 conversation for the connection`);
      const conversation = await this.get1to1ConversationForConnection(connection, options);
      // In case we got a conversation back, we make sure the participating user entities are up to date
      return !isNull(conversation) ? this.updateParticipatingUserEntities(conversation) : null;
    }

    const {protocol, isMLSSupportedByTheOtherUser, isProteusSupportedByTheOtherUser} =
      await this.getProtocolFor1to1Conversation(userId, options.shouldRefreshUser);
    this.logger.debug(
      `Protocol for 1:1 conversation with user ${userId.id} is ${protocol}, isMLSSupportedByTheOtherUser: ${isMLSSupportedByTheOtherUser}, isProteusSupportedByTheOtherUser: ${isProteusSupportedByTheOtherUser}`,
    );

    const localMLSConversation = this.conversationState.findMLS1to1Conversation(userId);

    if (protocol === CONVERSATION_PROTOCOL.MLS || !isNull(localMLSConversation)) {
      /**
       * When mls 1:1 conversation initialisation is triggered by some live update (e.g other user updates their supported protocols), it's very likely that we will also receive a welcome message shortly.
       * We have to add a delay to make sure the welcome message is not wasted, in case the self client would establish mls group themselves before receiving the welcome.
       */
      const shouldDelayMLSGroupEstablishment = isUndefined(options.isLiveUpdate)
        ? undefined
        : options.isLiveUpdate && isMLSSupportedByTheOtherUser;
      return this.initMLS1to1Conversation(userId, {
        isMLSSupportedByTheOtherUser,
        shouldDelayGroupEstablishment: shouldDelayMLSGroupEstablishment,
        allowUnestablished: options.mls?.allowUnestablished,
      });
    }

    // There's no connection so it's a proteus conversation with a team member
    const selfUser = this.userState.self();
    const inCurrentTeam =
      !isNullOrUndefined(selfUser) && isNonEmptyString(selfUser.teamId) && user.teamId === selfUser.teamId;

    if (!inCurrentTeam) {
      // It's not possible to create a 1:1 conversation with a user from another team without a connection
      return null;
    }

    const proteusConversation = await this.getOrCreateProteusTeam1to1Conversation(user, knownConversationId);

    return this.initProteus1to1Conversation(proteusConversation.qualifiedId, isProteusSupportedByTheOtherUser);
  }

  /**
   * Get or create a proteus 1:1 conversation with a team member. If a conversation does not exist, it will be created.
   * This is a legacy type of 1:1 conversation, which really is a group conversation with only two members.
   * Due to some bug in the past, it's possible that there are multiple proteus 1:1 conversations with the same user,
   * so we have to make sure we get the right one (with the knownConversationId parameter)
   * @param userEntity User entity for whom to get the conversation
   * @param knownConversationId Known conversation ID - if provided, we will try to find the conversation with this exact ID
   * @returns Resolves with the conversation with requested user
   */
  private async getOrCreateProteusTeam1to1Conversation(
    userEntity: User,
    knownConversationId?: QualifiedId,
  ): Promise<Conversation> {
    const exactConversation = isUndefined(knownConversationId)
      ? undefined
      : this.conversationState.findConversation(knownConversationId);

    if (!isUndefined(exactConversation)) {
      return exactConversation;
    }

    const matchingConversationEntity = this.conversationState.conversations().find(conversationEntity => {
      if (!conversationEntity.is1to1()) {
        // Disregard conversations that are not 1:1
        return false;
      }

      const inTeam = ConversationFilter.isInTeam(conversationEntity, userEntity);
      if (!inTeam) {
        // Disregard conversations that are not in the team
        return false;
      }

      const isActiveConversation = !conversationEntity.isSelfUserRemoved();
      if (!isActiveConversation) {
        // Disregard conversations that self is no longer part of
        return false;
      }

      return isProteus1to1ConversationWithUser(userEntity.qualifiedId)(conversationEntity);
    });

    if (!isUndefined(matchingConversationEntity)) {
      return matchingConversationEntity;
    }
    return this.createGroupConversation([userEntity]);
  }

  /**
   * Check whether message has been read.
   *
   * @param conversation_id Conversation ID
   * @param message_id Message ID
   * @returns Resolves with `true` if message is marked as read
   */
  async isMessageRead(conversation_id: QualifiedId, message_id: string): Promise<boolean> {
    if (isNullOrUndefined(conversation_id) || !isNonEmptyString(message_id)) {
      return false;
    }

    try {
      const conversationEntity = await this.getConversationById(conversation_id);
      const messageEntity = await this.messageRepository.getMessageInConversationById(conversationEntity, message_id);
      return conversationEntity.last_read_timestamp() >= messageEntity.timestamp();
    } catch (error: unknown) {
      const messageNotFound = isErrorWithType(error) && error.type === ConversationError.TYPE.MESSAGE_NOT_FOUND;
      if (messageNotFound) {
        return true;
      }

      throw error;
    }
  }

  private readonly onJoinLink = async (event: {
    detail: {code: string; key: string; domain?: string | null; kind?: 'conversation' | 'meeting'; password?: string};
  }): Promise<void> => {
    if (event.detail.kind === 'meeting') {
      const path = meetingJoinPath({...event.detail, domain: event.detail.domain ?? ''});
      if (path.isNothing) {
        this.showModal(this.translate('meetingJoin.invalidDescription'), this.translate('meetingJoin.invalidHeadline'));
        return;
      }
      this.navigateToMeetingJoin(path.value);
      return;
    }
    return this.onConversationJoin(event);
  };

  /**
   * Starts the join public conversation flow.
   * Opens conversation directly when it is already known.
   *
   * @param event Custom event containing join key/code
   */
  private readonly onConversationJoin = async (event: {
    detail: {code: string; key: string; domain?: string | null};
  }): Promise<void> => {
    const {key, code, domain} = event.detail;

    const resolvedDomain = domain ?? this.userState.self()?.domain ?? 'wire.com';

    const showNoConversationModal = (): void => {
      const titleText = this.translate('modalConversationJoinNotFoundHeadline');
      const messageText = this.translate('modalConversationJoinNotFoundMessage');
      this.showModal(messageText, titleText);
    };
    const showTooManyMembersModal = (): void => {
      const titleText = this.translate('modalConversationJoinFullHeadline');
      const messageText = this.translate('modalConversationJoinFullMessage');
      this.showModal(messageText, titleText);
    };

    try {
      const {
        id: conversationId,
        name: conversationName,
        has_password: hasPassword,
      } = await this.conversationService.getConversationJoin(key, code);
      const knownConversation = this.conversationState.findConversation({
        domain: resolvedDomain,
        id: conversationId,
      });
      if (knownConversation?.status() === ConversationStatus.CURRENT_MEMBER) {
        amplify.publish(WebAppEvents.CONVERSATION.SHOW, knownConversation, {});
        return;
      }
      PrimaryModal.show(
        hasPassword ? PrimaryModal.type.JOIN_GUEST_LINK_PASSWORD : PrimaryModal.type.CONFIRM,
        {
          preventClose: false,
          primaryAction: {
            action: async (password?: string) => {
              try {
                const response = await this.conversationService.postConversationJoin(key, code, password);
                const conversationEntity = await this.getConversationById({
                  domain: resolvedDomain,
                  id: conversationId,
                });
                if (!isNullOrUndefined(response)) {
                  await this.onMemberJoin(conversationEntity, response);
                  await this.addOtherSelfUserClientsToMLSConversation(conversationEntity);
                  amplify.publish(WebAppEvents.CONVERSATION.SHOW, conversationEntity, {});
                }
              } catch (error: unknown) {
                if (!isBackendError(error)) {
                  throw error;
                }

                switch (error.label) {
                  case BackendErrorLabel.ACCESS_DENIED:
                  case BackendErrorLabel.NO_CONVERSATION:
                  case BackendErrorLabel.NO_CONVERSATION_CODE: {
                    showNoConversationModal();
                    break;
                  }
                  case BackendErrorLabel.TOO_MANY_MEMBERS: {
                    showTooManyMembersModal();
                    break;
                  }

                  default: {
                    throw error;
                  }
                }
              }
            },
            text: this.translate('guestLinkPasswordModal.joinConversation'),
          },
          text: {
            message: hasPassword
              ? this.translate('guestLinkPasswordModal.conversationPasswordProtected')
              : this.translate('modalConversationJoinMessage', {conversationName}),
            title: hasPassword
              ? this.translate('guestLinkPasswordModal.headline', {conversationName})
              : this.translate('modalConversationJoinHeadline'),
          },
        },
        undefined,
        this.translate,
      );
    } catch (error: unknown) {
      if (!isBackendError(error)) {
        throw error;
      }

      switch (error.label) {
        case BackendErrorLabel.NO_CONVERSATION:
        case BackendErrorLabel.NO_CONVERSATION_CODE: {
          showNoConversationModal();
          break;
        }
        default: {
          throw error;
        }
      }
    }
  };

  private readonly addOtherSelfUserClientsToMLSConversation = async (
    conversationEntity: Conversation,
  ): Promise<void> => {
    if (!isMLSConversation(conversationEntity)) {
      this.logger.warn('Can not add other self user clients to non-MLS conversation', {
        conversationId: conversationEntity.qualifiedId,
      });
      return;
    }

    const selfUserQualifiedId = this.userState.self()?.qualifiedId;

    if (isNullOrUndefined(selfUserQualifiedId)) {
      this.logger.error('Self user qualified ID is not available for MLS invite-link join');
      throw new Error('Self user qualified ID is not available for MLS invite-link join');
    }

    this.logger.info('Adding other self user clients to MLS conversation', {
      conversationId: conversationEntity.qualifiedId,
      groupId: conversationEntity.groupId,
      qualifiedUsers: [selfUserQualifiedId],
    });

    await this.ensureConversationExists({
      conversationId: conversationEntity.qualifiedId,
      groupId: conversationEntity.groupId,
    });

    await this.core.service?.conversation?.addUsersToMLSConversation({
      conversationId: conversationEntity.qualifiedId,
      groupId: conversationEntity.groupId,
      qualifiedUsers: [selfUserQualifiedId],
      commitPendingFirst: true,
      updateKeyingMaterialIfEmpty: true,
    });
  };

  private readonly getProtocolFor1to1Conversation = async (
    otherUserId: QualifiedId,
    shouldRefreshUser = false,
  ): Promise<OneToOneProtocolSupport> => {
    const otherUserSupportedProtocols = await this.userRepository.getUserSupportedProtocols(
      otherUserId,
      shouldRefreshUser,
    );
    const selfUserSupportedProtocols = await this.selfRepository.getSelfSupportedProtocols();

    const isMLSSupportedByTheOtherUser = otherUserSupportedProtocols.includes(CONVERSATION_PROTOCOL.MLS);
    const isProteusSupportedByTheOtherUser = otherUserSupportedProtocols.includes(CONVERSATION_PROTOCOL.PROTEUS);

    const commonProtocols = otherUserSupportedProtocols.filter(protocol => {
      return selfUserSupportedProtocols.includes(protocol);
    });

    if (commonProtocols.includes(CONVERSATION_PROTOCOL.MLS)) {
      return {protocol: CONVERSATION_PROTOCOL.MLS, isMLSSupportedByTheOtherUser, isProteusSupportedByTheOtherUser};
    }

    if (commonProtocols.includes(CONVERSATION_PROTOCOL.PROTEUS)) {
      return {protocol: CONVERSATION_PROTOCOL.PROTEUS, isMLSSupportedByTheOtherUser, isProteusSupportedByTheOtherUser};
    }

    //if common protocol can't be found, we use preferred protocol of the self user
    const preferredProtocol = selfUserSupportedProtocols.includes(CONVERSATION_PROTOCOL.MLS)
      ? CONVERSATION_PROTOCOL.MLS
      : CONVERSATION_PROTOCOL.PROTEUS;

    return {protocol: preferredProtocol, isMLSSupportedByTheOtherUser, isProteusSupportedByTheOtherUser};
  };

  /**
   * Tries to find a MLS 1:1 conversation between self user and given userId in the local state,
   * otherwise it will try to fetch it from the backend.
   *
   * @param otherUserId - id of the other user
   * @returns MLS conversation entity
   */
  private readonly getMLS1to1Conversation = async (otherUserId: QualifiedId): Promise<MLSConversation> => {
    const localMLSConversation = this.conversationState.findMLS1to1Conversation(otherUserId);

    if (!isNull(localMLSConversation)) {
      return localMLSConversation;
    }

    return this.fetchMLS1to1Conversation(otherUserId);
  };

  /**
   * Fetches a MLS 1:1 conversation between self user and given userId from backend and creates a conversation entity.
   *
   * @param otherUserId - id of the other user
   * @returns MLS conversation entity
   */
  private readonly fetchMLS1to1Conversation = async (otherUserId: QualifiedId): Promise<MLSConversation> => {
    const {conversation: remoteConversation} = await this.conversationService.getMLS1to1Conversation(otherUserId);
    const [conversation] = this.mapConversations([remoteConversation]);

    if (!isMLSConversation(conversation)) {
      throw new Error('Conversation is not MLS');
    }

    return conversation;
  };

  /**
   * Will migrate proteus 1:1 conversation to mls 1:1 conversation.
   * All the events will be moved to the new conversation and proteus conversation will be deleted locally.
   * Proteus 1:1 conversation will be hidden in the UI and replaced with mls 1:1 conversation.
   *
   * @param otherUserId - id of the other user in the conversation which will be migrated
   * @param mlsConversation - mls 1:1 conversation
   * @returns {shouldOpenMLS1to1Conversation} - whether it was an active conversation and mls 1:1 conversation should be opened in the UI
   */
  private readonly migrateProteus1to1MLS = async (
    otherUserId: QualifiedId,
    mlsConversation: MLSConversation,
  ): Promise<OneToOneMigrationResult> => {
    const proteusConversations = this.conversationState.findProteus1to1Conversations(otherUserId);

    if (isNull(proteusConversations) || proteusConversations.length < 1) {
      // Even if we don't have proteus 1:1 conversation, we still want to blacklist the proteus 1:1 conversation
      // which is by default assigned to connection entity by backend (so it's not being fetched anymore).
      const otherUser = this.userRepository.findUserById(otherUserId);
      const conversationId = otherUser?.connection()?.conversationId;

      if (!isUndefined(conversationId)) {
        await this.blacklistConversation(conversationId);
      }

      return {shouldOpenMLS1to1Conversation: false, shouldInjectMigrationMessage: false};
    }

    this.logger.info(`Replacing proteus 1:1 conversation(s) with mls 1:1 conversation ${mlsConversation.id}`);

    const movedEvents = (
      await Promise.all(
        proteusConversations.map(proteusConversation => {
          return this.eventService.moveEventsToConversation(
            proteusConversation.qualifiedId,
            mlsConversation.qualifiedId,
          );
        }),
      )
    ).flat();

    // In the event that multiple 1:1 Proteus conversations exist, we migrate the one with the lowest id
    // See https://wearezeta.atlassian.net/wiki/spaces/ENGINEERIN/pages/1344602120/Use+case+multiple+1+1+conversation+in+teams+Proteus
    const proteusConversationToBeKept = proteusConversations.toSorted((firstConversation, secondConversation) => {
      return firstConversation.qualifiedId.id.localeCompare(secondConversation.qualifiedId.id);
    })[0];

    // Before we delete the proteus 1:1 conversation, we need to make sure all the local properties are also migrated
    try {
      mlsConversation.last_event_timestamp(proteusConversationToBeKept.last_event_timestamp());
      mlsConversation.last_read_timestamp(proteusConversationToBeKept.last_read_timestamp());
      mlsConversation.manualUnreadTimestamp(proteusConversationToBeKept.manualUnreadTimestamp());
      mlsConversation.isAutoReadSuppressed(proteusConversationToBeKept.isAutoReadSuppressed());
      mlsConversation.last_server_timestamp(proteusConversationToBeKept.last_server_timestamp());
      mlsConversation.archivedState(proteusConversationToBeKept.archivedState());
      mlsConversation.archivedTimestamp(proteusConversationToBeKept.archivedTimestamp());
      mlsConversation.cleared_timestamp(proteusConversationToBeKept.cleared_timestamp());
      mlsConversation.localMessageTimer(proteusConversationToBeKept.localMessageTimer());
      mlsConversation.legalHoldStatus(proteusConversationToBeKept.legalHoldStatus());
      mlsConversation.mutedState(proteusConversationToBeKept.mutedState());
      mlsConversation.mutedTimestamp(proteusConversationToBeKept.mutedTimestamp());
      mlsConversation.status(proteusConversationToBeKept.status());
      mlsConversation.verification_state(proteusConversationToBeKept.verification_state());
    } catch (error: unknown) {
      this.logger.warn('Failed to migrate conversation properties', {
        error,
        proteusConversationToBeKept: JSON.stringify(proteusConversationToBeKept),
        mlsConversation: JSON.stringify(mlsConversation),
      });
    }

    // Migration can happen after startup has loaded unread events. Populate the new entity as well,
    // since unread counts are derived from messages in memory, not just the persisted read timestamp.
    const readTimestamp = mlsConversation.last_read_timestamp();
    const unreadEvents = movedEvents.filter(event => {
      return new Date(event.time).getTime() > readTimestamp;
    });
    if (isNonEmptyArray(unreadEvents)) {
      await this.addEventsToConversation(unreadEvents, mlsConversation, {offline: true});
    }

    const wasProteus1to1ActiveConversation = proteusConversations.some(conversation => {
      return this.conversationState.isActiveConversation(conversation);
    });

    const wasProteusConnectionIncomingRequest = proteusConversations.some(isConnectionRequestConversation);

    await Promise.allSettled(
      proteusConversations.map(async proteusConversation => {
        this.logger.debug(`Deleting proteus 1:1 conversation ${proteusConversation.id}`);
        await this.deleteConversationLocally(proteusConversation.qualifiedId, true);
        return this.blacklistConversation(proteusConversation.qualifiedId);
      }),
    );

    const isMLS1to1ActiveConversation = this.conversationState.isActiveConversation(mlsConversation);
    const shouldOpenMLS1to1Conversation = wasProteus1to1ActiveConversation && !isMLS1to1ActiveConversation;

    return {
      shouldOpenMLS1to1Conversation,
      // Because of the current architecture and the fact that we present a connection request as a conversation of connect type,
      // we don't want to inject conversation migrated event if the only proteus 1:1 conversation we had was a connection request.
      shouldInjectMigrationMessage: !wasProteusConnectionIncomingRequest,
    };
  };

  private async blacklistConversation(conversationId: QualifiedId): Promise<void> {
    return this.conversationService.blacklistConversation(conversationId);
  }

  private async removeConversationFromBlacklist(conversationId: QualifiedId): Promise<void> {
    return this.conversationService.removeConversationFromBlacklist(conversationId);
  }

  /**
   * Will establish mls 1:1 conversation.
   * If proteus conversation is provided, it will be replaced with mls 1:1 conversation.
   *
   * @param mlsConversation - mls 1:1 conversation
   * @param otherUserId - id of the other user
   */
  private readonly establishMLS1to1Conversation = async (
    mlsConversation: MLSConversation,
    otherUserId: QualifiedId,
  ): Promise<MLSConversation> => {
    const selfUser = this.userState.self();

    if (isNullOrUndefined(selfUser)) {
      throw new Error('Self user is not available!');
    }

    const conversationService = this.core.service?.conversation;

    if (isUndefined(conversationService)) {
      throw new Error('Conversation service is not available!');
    }

    const isAlreadyEstablished = await this.conversationService.isMLSGroupEstablishedLocally(mlsConversation.groupId);

    if (isAlreadyEstablished) {
      this.logger.debug(`MLS 1:1 conversation with user ${otherUserId.id} is already established.`);
      return mlsConversation;
    }

    const {members, epoch} = await conversationService.establishMLS1to1Conversation(
      mlsConversation.groupId,
      {client: this.core.clientId, user: selfUser.qualifiedId},
      otherUserId,
    );

    this.logger.debug(`MLS 1:1 conversation with user ${otherUserId.id} was established.`);

    const otherMembers = members.others.map(other => {
      return {domain: other.qualified_id?.domain ?? '', id: other.id};
    });

    ConversationMapper.updateProperties(mlsConversation, {participating_user_ids: otherMembers, epoch});
    await this.updateParticipatingUserEntities(mlsConversation);

    return mlsConversation;
  };

  /**
   * Will initialise mls 1:1 conversation.
   * If both users support MLS protocol, mls 1:1 conversation will be established (otherwise it will be marked as readonly).
   * If proteus conversation between the two users exists, it will be replaced with mls 1:1 conversation.
   *
   * @param otherUserId - id of the other user
   * @param isMLSSupportedByTheOtherUser - whether mls is supported by the other user
   * @param shouldDelayGroupEstablishment - whether mls group establishment should be delayed
   */
  private readonly initMLS1to1Conversation = async (
    otherUserId: QualifiedId,
    {
      isMLSSupportedByTheOtherUser,
      shouldDelayGroupEstablishment = false,
      allowUnestablished = true,
    }: {isMLSSupportedByTheOtherUser: boolean; shouldDelayGroupEstablishment?: boolean; allowUnestablished?: boolean},
  ): Promise<MLSConversation> => {
    // When receiving some live updates via websocket, e.g. after connection request is accepted, both sides (users) of connection will react to conversation status update event.
    // We want to reduce the possibility of two users trying to establish an MLS group at the same time.
    // A user that has previously sent a connection request will wait for a short period of time before establishing an MLS group.
    // It's very likely that this user will receive a welcome message after the user that has accepted a connection request, establishes an MLS group without any delay.
    if (shouldDelayGroupEstablishment) {
      this.logger.debug(`Delaying MLS 1:1 conversation with user ${otherUserId.id}...`);
      await new Promise(resolve => {
        return setTimeout(
          resolve,
          ConversationRepository.CONFIG.ESTABLISH_MLS_GROUP_AFTER_CONNECTION_IS_ACCEPTED_DELAY,
        );
      });
    }

    const mlsConversation = await this.getMLS1to1Conversation(otherUserId);

    this.logger.debug(
      `Initialising MLS 1:1 conversation with user ${otherUserId.id} for mls conversation ${mlsConversation.id}`,
    );

    if (
      this.initiatingMlsConversationQualifiedIds.some(qualifiedId => {
        return matchQualifiedIds(qualifiedId, mlsConversation.qualifiedId);
      })
    ) {
      this.logger.debug(
        `Skipped initialising MLS 1:1 conversation with user ${otherUserId.id} for mls conversation ${mlsConversation.id}`,
      );
      return mlsConversation;
    }

    this.initiatingMlsConversationQualifiedIds.push(mlsConversation.qualifiedId);

    const otherUser = await this.userRepository.getUserById(otherUserId);

    const userConnection = otherUser.connection();

    if (!isNull(userConnection)) {
      mlsConversation.connection(userConnection);
    }

    // If proteus 1:1 conversation with the same user is known, we have to make sure it is replaced with mls 1:1 conversation.
    const {shouldOpenMLS1to1Conversation, shouldInjectMigrationMessage} = await this.migrateProteus1to1MLS(
      otherUserId,
      mlsConversation,
    );

    // If mls is not supported by the other user we do not establish the group yet.
    if (!isMLSSupportedByTheOtherUser) {
      const isMLSGroupEstablishedLocally = await this.conversationService.isMLSGroupEstablishedLocally(
        mlsConversation.groupId,
      );

      // If group was not yet established, we mark the mls conversation as readonly
      if (!isMLSGroupEstablishedLocally) {
        mlsConversation.readOnlyState(CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS);
        this.logger.warn(
          `MLS 1:1 conversation with user ${otherUserId.id} is not supported by the other user, conversation will become readonly`,
        );
      } else {
        mlsConversation.readOnlyState(null);
      }

      await this.update1To1ConversationParticipants(mlsConversation, otherUserId);
      await this.saveConversation(mlsConversation);

      if (shouldOpenMLS1to1Conversation) {
        // If proteus conversation was previously active conversaiton, we want to make mls 1:1 conversation active.
        amplify.publish(WebAppEvents.CONVERSATION.SHOW, mlsConversation, {});
      }

      this.initiatingMlsConversationQualifiedIds = this.initiatingMlsConversationQualifiedIds.filter(qualifiedId => {
        return matchQualifiedIds(qualifiedId, mlsConversation.qualifiedId);
      });
      return mlsConversation;
    }

    const selfUser = this.userState.self();
    if (isNullOrUndefined(selfUser)) {
      throw new Error('Self user is not available!');
    }

    let initialisedMLSConversation: MLSConversation = mlsConversation;

    try {
      initialisedMLSConversation = await this.establishMLS1to1Conversation(mlsConversation, otherUserId);
      initialisedMLSConversation.readOnlyState(null);
    } catch (error: unknown) {
      this.logger.warn(`Failed to establish MLS 1:1 conversation with user ${otherUserId.id}`, {error});
      if (!allowUnestablished) {
        throw error;
      }

      if (error instanceof ClientMLSError && error.label === ClientMLSErrorLabel.NO_KEY_PACKAGES_AVAILABLE) {
        initialisedMLSConversation.readOnlyState(CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_NO_KEY_PACKAGES);
      }
    }

    // If mls is supported by the other user, we can establish the group and remove readonly state from the conversation.
    await this.update1To1ConversationParticipants(initialisedMLSConversation, otherUserId);
    await this.saveConversation(initialisedMLSConversation);

    if (shouldOpenMLS1to1Conversation) {
      // If proteus conversation was previously active conversaiton, we want to make mls 1:1 conversation active.
      amplify.publish(WebAppEvents.CONVERSATION.SHOW, initialisedMLSConversation, {});
    }

    this.initiatingMlsConversationQualifiedIds = this.initiatingMlsConversationQualifiedIds.filter(qualifiedId => {
      return matchQualifiedIds(qualifiedId, mlsConversation.qualifiedId);
    });

    if (shouldInjectMigrationMessage) {
      await this.inject1to1MigratedToMLS(initialisedMLSConversation);
    }

    return initialisedMLSConversation;
  };

  private update1To1ConversationParticipants = async (
    conversation: Conversation,
    otherUserId: QualifiedId,
  ): Promise<void> => {
    if (conversation.participating_user_ids.length === 0) {
      ConversationMapper.updateProperties(conversation, {participating_user_ids: [otherUserId]});
      await this.updateParticipatingUserEntities(conversation);
    }
  };

  /**
   * Will initialise proteus 1:1 conversation.
   * If both users support Proteus protocol, it will simply return the proteus conversation.
   * If proteus is not supported by the other user, proteus conversation will be marked as readonly.
   *
   * @param proteusConversationId - id of the proteus conversation
   * @param doesOtherUserSupportProteus - whether proteus is supported by the other user
   */
  private readonly initProteus1to1Conversation = async (
    proteusConversationId: QualifiedId,
    doesOtherUserSupportProteus: boolean,
  ): Promise<ProteusConversation> => {
    const localProteusConversation = this.conversationState.findConversation(proteusConversationId);
    const proteusConversation = localProteusConversation ?? (await this.fetchConversationById(proteusConversationId));

    if (!isProteusConversation(proteusConversation)) {
      throw new Error('initProteus1to1Conversation provided with conversation id of conversation that is not proteus');
    }

    const connection = proteusConversation.connection();

    if (!isNull(connection) && connection.isConnected()) {
      proteusConversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
    }

    // If proteus is not supported by the other user we have to mark conversation as readonly
    if (!doesOtherUserSupportProteus) {
      await this.blacklistConversation(proteusConversationId);
      proteusConversation.readOnlyState(CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_SELF_UNSUPPORTED_MLS);
      return proteusConversation;
    }

    // If proteus is supported by the other user, we just return a proteus conversation and remove readonly state from it.
    await this.removeConversationFromBlacklist(proteusConversationId);
    await proteusConversation.readOnlyState(null);
    return proteusConversation;
  };

  private readonly getUserIdOf1to1Conversation = (conversation: Conversation): QualifiedId | null => {
    const is1to1Conversation = conversation.is1to1();

    if (!is1to1Conversation) {
      throw new Error(`Conversation ${conversation.id} is not of type 1:1`);
    }

    const connection = conversation.connection();
    const connectionUserId = isNull(connection) ? null : connection.userId;
    if (!isNull(connectionUserId)) {
      return connectionUserId;
    }

    const conversationMembersIds = conversation.participating_user_ids();
    const otherUserId = conversationMembersIds.length === 1 && conversationMembersIds[0];

    if (isObject(otherUserId)) {
      return otherUserId;
    }

    return null;
  };

  /**
   * Will initialise 1:1 conversation (either team-owned or regular 1:1)
   * Will choose the protocol for 1:1 conversation based on the supported protocols of self and the other user.
   * When both users support mls, mls conversation will be established, content will be moved to mls and proteus conversation will be deleted locally.
   *
   * @param conversation - 1:1 conversation to be initialised
   * @param shouldRefreshUser - if true, user will be refreshed from backend before initialising the conversation
   */
  public readonly init1to1Conversation = async (
    conversation: Conversation,
    shouldRefreshUser = false,
  ): Promise<Conversation | null> => {
    if (!conversation.is1to1()) {
      throw new Error('Conversation is not 1:1');
    }

    const otherUserId = this.getUserIdOf1to1Conversation(conversation);

    if (isNull(otherUserId)) {
      this.logger.warn(`Could not find other user id in 1:1 conversation ${conversation.id}`);
      return conversation;
    }

    const otherUser = await this.userRepository.getUserById(otherUserId);
    // If the other user is deleted on backend, just open a conversation and do not try to migrate it to mls.
    if (otherUser.isDeleted) {
      this.logger.warn(`User ${otherUserId.id} is deleted, opening proteus conversation`);
      return conversation;
    }

    // If it is a 1:1 conversaiton with a bot/service, just open a conversation.
    if (otherUser.isService) {
      this.logger.warn(`User ${otherUserId.id} is a service, opening proteus conversation`);
      return conversation;
    }

    this.logger.debug(
      `Initialising 1:1 conversation ${conversation.id} of type ${conversation.type()} with user ${otherUserId.id}`,
    );

    try {
      return await this.resolve1To1Conversation(otherUserId, {shouldRefreshUser}, conversation.qualifiedId);
    } catch {
      // ignore errors
    }

    return conversation;
  };

  private readonly get1to1ConversationForConnection = async (
    connection: ConnectionEntity,
    options: Resolve1To1ConversationOptions = {
      isLiveUpdate: false,
      shouldRefreshUser: false,
    },
  ): Promise<Conversation | null> => {
    // As of how backed works now (August 2023), proteus 1:1 conversations will always be created, even if both users support MLS conversation.
    // Proteus 1:1 conversation is created right after a connection request is sent.
    // Therefore, conversationId filed on connectionEntity will always indicate proteus 1:1 conversation.
    // We need to manually check if mls 1:1 conversation can be used instead.
    // If mls 1:1 conversation is used, proteus 1:1 conversation will be deleted locally.

    const {conversationId: proteusConversationId, userId: otherUserId} = connection;
    const localProteusConversation = this.conversationState.findConversation(proteusConversationId) ?? null;

    // For connection request, we simply display proteus conversation of type 3 (connect) it will be displayed as a connection request
    if (connection.isOutgoingRequest()) {
      this.logger.debug(
        `Connection request with user ${otherUserId.id}, using proteus conversation ${proteusConversationId.id}`,
      );
      const proteusConversation = localProteusConversation ?? (await this.fetchConversationById(proteusConversationId));
      proteusConversation.type(CONVERSATION_TYPE.CONNECT);
      return proteusConversation;
    }

    // Check what protocol should be used for 1:1 conversation
    const {protocol, isMLSSupportedByTheOtherUser, isProteusSupportedByTheOtherUser} =
      await this.getProtocolFor1to1Conversation(otherUserId, options.shouldRefreshUser);

    const shouldDelayMLSGroupEstablishment = isUndefined(options.isLiveUpdate)
      ? undefined
      : options.isLiveUpdate && isMLSSupportedByTheOtherUser;

    const localMLSConversation = this.conversationState.findMLS1to1Conversation(otherUserId);

    const isConnectionAccepted = connection.isConnected();
    // If it's accepted, initialise conversation so it's ready to be used
    if (isConnectionAccepted) {
      this.logger.debug(
        `Connection with user ${otherUserId.id} is accepted, using protocol ${protocol} for 1:1 conversation`,
      );
      if (protocol === CONVERSATION_PROTOCOL.MLS || !isNull(localMLSConversation)) {
        return this.initMLS1to1Conversation(otherUserId, {
          isMLSSupportedByTheOtherUser,
          shouldDelayGroupEstablishment: shouldDelayMLSGroupEstablishment,
        });
      }

      if (protocol === CONVERSATION_PROTOCOL.PROTEUS) {
        return this.initProteus1to1Conversation(proteusConversationId, isProteusSupportedByTheOtherUser);
      }
    }

    // It's not connection request and conversation is not accepted, we never fetch the conversation from backend
    // If we already know mls 1:1 conversation, we use it, even if proteus protocol was now choosen as common,
    // we do not support switching back to proteus after mls conversation was established,
    // only proteus -> mls migration is supported, never the other way around.

    if (!isNull(localMLSConversation)) {
      this.logger.debug(
        `Connection with user ${otherUserId.id} is not accepted, using already known MLS 1:1 conversation ${localMLSConversation.id}`,
      );
      return this.initMLS1to1Conversation(otherUserId, {
        isMLSSupportedByTheOtherUser,
        shouldDelayGroupEstablishment: shouldDelayMLSGroupEstablishment,
      });
    }

    this.logger.debug(
      `Connection with user ${otherUserId.id} is not accepted, defaulting to local proteus 1:1 conversation ${proteusConversationId.id}`,
    );

    return protocol === CONVERSATION_PROTOCOL.PROTEUS ? localProteusConversation : null;
  };

  /**
   * Maps user connection to the corresponding conversation.
   *
   * @note If there is no conversation it will request it from the backend
   *
   * @param connectionEntity Connection entity
   * @param source Event source that has triggered the mapping
   * @returns Resolves when connection was mapped return value
   */
  private readonly mapConnection = async (
    connectionEntity: ConnectionEntity,
    source?: EventSource,
  ): Promise<Conversation | undefined> => {
    try {
      const userId = connectionEntity.userId;
      const conversation = await this.resolve1To1Conversation(userId, {
        isLiveUpdate: source === EventSource.WEBSOCKET,
      });

      if (isNull(conversation)) {
        return undefined;
      }

      conversation.connection(connectionEntity);

      const updatedConversation = await this.updateParticipatingUserEntities(conversation);

      this.conversationState.conversations.notifySubscribers();

      return updatedConversation;
    } catch (error: unknown) {
      const isConversationNotFound =
        error instanceof ConversationError && error.type === ConversationError.TYPE.CONVERSATION_NOT_FOUND;
      if (!isConversationNotFound) {
        throw error;
      }

      return undefined;
    }
  };

  /**
   * Ensures that a conversation exists by checking its group ID and conversation ID.
   * If the conversation does not exist, it will try to establish it or join it by external commit.
   *
   * @param param0 conversationId and groupId
   * @returns void
   *
   * @deprecated Use {@link safeEnsureConversationExists} instead. This method throws on failure.
   * Prefer the `Task`-returning variant.
   */
  public ensureConversationExists = async ({
    conversationId,
    groupId,
    core = this.core,
  }: {
    conversationId: QualifiedId;
    groupId: string;
    core?: Account;
  }): Promise<void> => {
    return ensureMLSGroupIsEstablished(groupId, conversationId, {
      core,
      conversationService: this.conversationService,
      userState: this.userState,
      conversationState: this.conversationState,
    });
  };

  /**
   * Ensure an MLS group conversation exists with explicit error handling.
   * Reconciles local MLS state with the backend MLS shell.
   *
   * Returns a `Task` so establishment/join failures are captured in the error channel
   * instead of surfacing as an uncaught exception. Prefer to compose async work
   * with `Task`/`Result` and use this method to handle errors explicitly.
   */
  safeEnsureConversationExists({
    conversationId,
    groupId,
    core = this.core,
  }: {
    conversationId: QualifiedId;
    groupId: string;
    core?: Account;
  }): Task<void, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return this.ensureConversationExists({conversationId, groupId, core});
      },
    );
  }

  /**
   * Establish a meeting MLS group with explicit error handling.
   *
   * Returns a `Task` resolving to `{failedToAdd}` on success (partial add failures are
   * included in the value, not the error channel). Hard failures (network, MLS commit,
   * missing self user) are captured in the Task error channel. Use after `POST /meetings`
   * when the backend conversation shell is at epoch 0.
   *
   * Does not inject conversation events — meeting conversations are hidden from the main
   * conversation list; partial add failures are surfaced via meetings UI (e.g. modal).
   */
  establishMeetingConversation({
    groupId,
    userIdsToAdd,
    conversationQualifiedId,
  }: {
    groupId: string;
    userIdsToAdd: QualifiedId[];
    conversationQualifiedId: QualifiedId;
  }): Task<{failedToAdd: AddUsersFailure[]}, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      async () => {
        const selfUser = this.userState.self();
        if (selfUser === undefined) {
          throw new Error('Cannot establish meeting conversation before self user is available');
        }

        const {failedToAdd = []} = await this.coreServices.conversation.establishMLSGroupConversation(
          groupId,
          userIdsToAdd,
          selfUser.qualifiedId,
          this.core.clientId,
          conversationQualifiedId,
        );

        return {failedToAdd};
      },
    );
  }

  /**
   * will locally delete conversations that no longer exist on backend side
   */
  async syncDeletedConversations(): Promise<void> {
    const conversationIds = this.conversationState.conversations().map(conversation => {
      return conversation.qualifiedId;
    });
    const {not_found = []} = await this.conversationService.getConversationByIds(conversationIds);
    for (const inccessibleConversation of not_found) {
      // a conversation marked `not_found` could be either non existing on backend or it could mean the self user is not part of it
      const conversationEntity = this.conversationState.findConversation(inccessibleConversation);
      if (!isNullOrUndefined(conversationEntity)) {
        conversationEntity.status(ConversationStatus.PAST_MEMBER);
      }
    }
  }

  private readonly onUserSupportedProtocolsUpdated = async ({user}: {user: User}): Promise<void> => {
    // After user's supported protocols are updated, we want to make sure that 1:1 conversation is initialised.
    const localMLSConversation = this.conversationState.findMLS1to1Conversation(user.qualifiedId);
    const localProteusConversation = this.conversationState.findProteus1to1Conversations(user.qualifiedId);

    const does1to1ConversationExist = localMLSConversation ?? localProteusConversation;

    // If conversation does not exist, we don't want to create it.
    if (isNull(does1to1ConversationExist)) {
      return;
    }

    await this.resolve1To1Conversation(user.qualifiedId, {isLiveUpdate: true});
  };

  /**
   * Maps user connections to the corresponding conversations.
   * @param connections Connections entities
   */
  private async mapConnections(connections: ConnectionEntity[]): Promise<void> {
    this.logger.debug(`Mapping '${connections.length}' user connection(s) to conversations`);
    for (const connection of connections) {
      try {
        await this.mapConnection(connection);
      } catch (error: unknown) {
        this.logger.error(
          `Failed when mapping a connection with user ${connection.userId} to a conversation, error: `,
          {error},
        );
      }
    }
  }

  public readonly init1To1Conversations = async (
    connections: ConnectionEntity[],
    conversations: Conversation[],
  ): Promise<void> => {
    // It's important to map connections first, so connection entities get attached to the conversation entities.
    if (isNonEmptyArray(connections)) {
      await this.mapConnections(connections);
    }
    await this.initTeam1To1Conversations(conversations);
  };

  public readonly initAllLocal1To1Conversations = async (): Promise<void> => {
    return this.init1To1Conversations(this.connectionState.connections(), this.getAllLocalConversations());
  };

  private readonly initTeam1To1Conversations = async (conversations: Conversation[]): Promise<void> => {
    // Team owned 1:1 conversations are: legacy group conversations with only 1 other user and mls 1:1 conversations between two users without connection.
    const team1To1Conversations = conversations.filter(conversation => {
      return conversation.is1to1() && isNull(conversation.connection());
    });

    // Sort conversations so mls 1:1 conversations are initialised first
    const sortedConverstions = team1To1Conversations.toSorted((firstConversation, secondConversation) => {
      const firstIsMLSConversation = isMLSConversation(firstConversation);
      const secondIsMLSConversation = isMLSConversation(secondConversation);

      if (firstIsMLSConversation && !secondIsMLSConversation) {
        return -1;
      }

      if (!firstIsMLSConversation && secondIsMLSConversation) {
        return 1;
      }

      return 0;
    });

    for (const conversation of sortedConverstions) {
      try {
        await this.init1to1Conversation(conversation);
      } catch (error: unknown) {
        this.logger.error(`Failed when initialising 1:1 conversation with id ${conversation.id}, error: `, {error});
      }
    }
  };

  /**
   * Map conversation payload.
   *
   * @param payload Payload to map
   * @param initialTimestamp Initial server and event timestamp
   * @returns Mapped conversation/s
   */
  mapConversations(
    payload: (BackendConversation | ValidatedMeetingConversation | ConversationDatabaseData)[],
    initialTimestamp = this.getLatestEventTimestamp(true),
  ): Conversation[] {
    const conversationData = payload as ConversationDatabaseData[];
    const conversationsForMapping = this.options.isMarkAsUnreadFeatureEnabled
      ? conversationData
      : conversationData.map(withoutManualUnreadTimestamp);
    const entities = ConversationMapper.mapConversations(conversationsForMapping, initialTimestamp, this.translate);
    entities.forEach(conversationEntity => {
      this._mapGuestStatusSelf(conversationEntity);
      conversationEntity.selfUser(this.userState.self());
      conversationEntity.setStateChangePersistence(true);
    });

    return entities;
  }

  private mapGuestStatusSelf(): void {
    this.conversationState.filteredConversations().forEach(conversationEntity => {
      this._mapGuestStatusSelf(conversationEntity);
    });

    if (this.teamState.isTeam()) {
      this.userState.self()?.isTeamMember(true);
    }
  }

  private _mapGuestStatusSelf(conversationEntity: Conversation): void {
    const conversationTeamId = conversationEntity.teamId;
    const selfTeamId = this.teamState.team()?.id;
    const isConversationGuest =
      isNonEmptyString(conversationTeamId) && (!isNonEmptyString(selfTeamId) || selfTeamId !== conversationTeamId);
    conversationEntity.isGuest(isConversationGuest);
  }

  /**
   * Save a conversation in the repository and in the database.
   * Will resolve with local conversation entity and do nothing if conversation already exists in state
   *
   * @param conversationEntity Conversation to be saved in the repository
   * @returns Resolves when conversation was saved
   */
  saveConversation(
    conversationEntity: Conversation,
    conversationData: Partial<Record<keyof Conversation, unknown>> = ConversationMapper.getUpdatableProperties(
      conversationEntity,
    ),
  ): Promise<Conversation> {
    // Look up an existing conversation with the same ID so we can merge if necessary
    const existingConversation = this.conversationState.findConversation(conversationEntity.qualifiedId);

    // Merge path: update the existing conversation with new fields
    if (!isUndefined(existingConversation)) {
      // Capture next and previous participant IDs
      const nextParticipantIds = conversationEntity.participating_user_ids?.() ?? [];
      const prevParticipantIds = existingConversation.participating_user_ids?.() ?? [];

      // If the old conversation had participants and the new one doesn’t, drop the field
      if (prevParticipantIds.length > 0 && nextParticipantIds.length === 0) {
        delete conversationData.participating_user_ids;
        delete conversationData.participating_user_ets;
        delete conversationData.connection;
      }

      // Preserve team ownership when the incoming payload has no team context.
      if (!isTruthy(conversationData.teamId) && isNonEmptyString(existingConversation.teamId)) {
        delete conversationData.teamId;
      }

      // Apply merged data and persist the updated conversation
      ConversationMapper.updateProperties(existingConversation, conversationData);
      this.conversationState.upsertConversation(existingConversation);

      // Save to storage
      return this.saveConversationStateInDb(existingConversation);
    }

    // New conversation path: drop an empty participant list if present
    if (conversationEntity.participating_user_ids().length === 0) {
      delete conversationData.participating_user_ids;
    }

    this.conversationState.upsertConversation(conversationEntity);
    return this.saveConversationStateInDb(conversationEntity);
  }

  /**
   * Persists a conversation state in the database.
   * @param conversationEntity Conversation of which the state should be persisted
   * @returns Resolves when conversation was saved
   */
  private readonly saveConversationStateInDb = (conversationEntity: Conversation): Promise<Conversation> => {
    return this.conversationService.saveConversationStateInDb(conversationEntity);
  };

  /**
   * Save conversations in the repository.
   * @param conversationEntities Conversations to be saved in the repository
   */
  private saveConversations(conversationEntities: Conversation[]): void {
    this.conversationState.conversations.push(...conversationEntities);
  }

  /**
   * Get all conversations from the local state.
   * @returns All conversations from the local state
   */
  public getAllLocalConversations(): Conversation[] {
    return this.conversationState.conversations();
  }

  /**
   * Set the notification handling state.
   *
   * @note Temporarily do not unarchive conversations when handling the notification stream
   * @param handlingState State of the notifications stream handling
   */
  private readonly setNotificationHandlingState = (handlingState: NOTIFICATION_HANDLING_STATE): void => {
    const isFetchingFromStream = handlingState !== NOTIFICATION_HANDLING_STATE.WEB_SOCKET;

    if (this.isBlockingNotificationHandling !== isFetchingFromStream) {
      this.isBlockingNotificationHandling = isFetchingFromStream;
      this.logger.debug(`Block handling of conversation events: ${this.isBlockingNotificationHandling}`);
    }
  };

  /**
   * Update participating users in a conversation.
   *
   * @param conversationEntity Conversation to be updated
   * @param offline Should we only look for cached contacts
   * @param updateGuests Update conversation guests
   * @returns Resolves when users have been updated
   */
  async updateParticipatingUserEntities(
    conversationEntity: Conversation,
    offline = false,
    updateGuests = false,
  ): Promise<Conversation> {
    const userEntities = await this.userRepository.getUsersById(conversationEntity.participating_user_ids(), {
      localOnly: offline,
    });
    conversationEntity.participating_user_ets(userEntities.toSorted(sortUsersByPriority));

    if (updateGuests) {
      conversationEntity.updateGuests();
    }

    return conversationEntity;
  }

  //##############################################################################
  // Send events
  //##############################################################################

  private onConversationVerificationStateChange: OnConversationVerificationStateChange = async ({
    conversationEntity,
    conversationVerificationState,
    VerificationMessageType,
    userIds = [],
  }) => {
    switch (conversationVerificationState) {
      case ConversationVerificationState.VERIFIED:
        const allVerifiedEvent = EventBuilder.buildAllVerified(conversationEntity);
        await this.eventRepository.injectEvent(allVerifiedEvent);
        break;
      case ConversationVerificationState.DEGRADED:
        if (isNonEmptyString(VerificationMessageType)) {
          const event = EventBuilder.buildDegraded(conversationEntity, userIds, VerificationMessageType);
          await this.eventRepository.injectEvent(event);
        } else {
          this.logger.error('onConversationVerificationStateChange: Missing VerificationMessageType while degrading');
        }
        break;
      default:
        break;
    }
  };

  /**
   * Add users to an existing conversation.
   *
   * @param conversationEntity Conversation to add users to
   * @param userEntities Users to be added to the conversation
   * @returns Resolves when members were added
   *
   */
  async addUsers(conversation: Conversation, userEntities: Pick<User, 'qualifiedId'>[]): Promise<void> {
    /**
     * ToDo: Fetch all MLS Events from backend before doing anything else
     * Needs to be done to receive the latest epoch and avoid epoch mismatch errors
     */

    const qualifiedUsers = userEntities.map(userEntity => {
      return userEntity.qualifiedId;
    });

    const {qualifiedId: conversationId} = conversation;

    try {
      if (isProteusConversation(conversation) || isMixedConversation(conversation)) {
        const {failedToAdd, event: memberJoinEvent} =
          await this.coreServices.conversation.addUsersToProteusConversation({
            conversationId,
            qualifiedUsers,
          });
        if (!isUndefined(memberJoinEvent)) {
          await this.eventRepository.injectEvent(memberJoinEvent, EventRepository.SOURCE.BACKEND_RESPONSE);
        }
        if (isNonEmptyArray(failedToAdd)) {
          const selfUser = this.userState.self();
          if (selfUser === undefined) {
            throw new Error('Cannot build failed-to-add-users event before self user is available');
          }
          await this.eventRepository.injectEvent(
            EventBuilder.buildFailedToAddUsersEvent(failedToAdd, conversation, selfUser.id),
            EventRepository.SOURCE.INJECTED,
          );
        }
      }

      if (isMLSCapableConversation(conversation)) {
        const {failedToAdd} = await this.coreServices.conversation.addUsersToMLSConversation({
          conversationId: conversation.qualifiedId,
          groupId: conversation.groupId,
          qualifiedUsers,
        });

        if (isMLSConversation(conversation)) {
          if (isNonEmptyArray(failedToAdd)) {
            const selfUser = this.userState.self();
            if (selfUser === undefined) {
              throw new Error('Cannot build failed-to-add-users event before self user is available');
            }
            await this.eventRepository.injectEvent(
              EventBuilder.buildFailedToAddUsersEvent(failedToAdd, conversation, selfUser.id),
              EventRepository.SOURCE.INJECTED,
            );
          }
        }
      }
    } catch (error: unknown) {
      if (isBackendError(error)) {
        this.handleAddToConversationError(error, conversation, qualifiedUsers);
      }
    }
  }

  /**
   * Add users to an established MLS conversation with explicit error handling.
   *
   * Returns a `Task` resolving to `{failedToAdd}` on success (partial add failures are
   * included in the value, not the error channel). Hard failures (network, MLS commit,
   * missing group id) are captured in the Task error channel.
   *
   * Does not inject conversation events — meeting conversations are hidden from the main
   * conversation list; partial add failures are surfaced via meetings UI (e.g. modal).
   */
  safeAddUsers(
    conversation: Conversation,
    userEntities: Pick<User, 'qualifiedId'>[],
  ): Task<{failedToAdd: AddUsersFailure[]}, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      async () => {
        const qualifiedUsers = userEntities.map(userEntity => {
          return userEntity.qualifiedId;
        });

        if (qualifiedUsers.length === 0) {
          return {failedToAdd: []};
        }

        const {groupId} = conversation;

        if (!isNonEmptyString(groupId)) {
          throw new Error('Cannot add users to MLS conversation without group id');
        }

        if (isUndefined(this.core.service)) {
          throw new Error('Cannot add users to MLS conversation without core service');
        }

        const {failedToAdd = []} = await this.core.service.conversation.addUsersToMLSConversation({
          conversationId: conversation.qualifiedId,
          groupId,
          qualifiedUsers,
        });

        return {failedToAdd};
      },
    );
  }

  addMissingMember(conversationEntity: Conversation, users: QualifiedId[], timestamp: number): Promise<void> {
    const [sender] = users;
    const event = EventBuilder.buildMemberJoin(conversationEntity, sender, users, timestamp);
    return this.eventRepository.injectEvent(event, EventRepository.SOURCE.INJECTED);
  }

  /**
   * Add service to conversation.
   *
   * @param serviceId serviceId ID of the service
   * @param providerId providerId ID of the provider
   * @returns Resolves when conversation with the integration was created
   */
  async create1to1ConversationWithService({
    providerId,
    serviceId,
  }: ConversaitonWithServiceParams): Promise<Conversation> {
    try {
      const conversationEntity = await this.createGroupConversation([], undefined, ACCESS_STATE.TEAM.GUESTS_SERVICES);

      if (isNullOrUndefined(conversationEntity)) {
        throw new ConversationError(
          ConversationError.TYPE.CONVERSATION_NOT_FOUND,
          ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
        );
      }

      try {
        await this.addService(conversationEntity, {providerId, serviceId});
        return conversationEntity;
      } catch (error: unknown) {
        // If we fail to add the service to the newly created conversation, we should delete the conversation
        await this.deleteConversation(conversationEntity);
        throw error;
      }
    } catch (error: unknown) {
      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          text: {
            message: this.translate('modalIntegrationUnavailableMessage'),
            title: this.translate('modalIntegrationUnavailableHeadline'),
          },
        },
        undefined,
        this.translate,
      );
      throw error;
    }
  }

  /**
   * Add a service to an existing conversation.
   *
   * @param conversationEntity Conversation to add service to
   * @param providerId ID of service provider
   * @param serviceId ID of service
   * @returns Resolves when service was added
   */
  private async addService(
    conversationEntity: Conversation,
    {providerId, serviceId}: ConversaitonWithServiceParams,
  ): Promise<void> {
    return this.conversationService.postBots(conversationEntity.id, providerId, serviceId).then((response: any) => {
      const event = response?.event;
      if (isTruthy(event)) {
        const logMessage = `Successfully added service to conversation '${conversationEntity.display_name()}'`;
        this.logger.debug(logMessage, {response});
        return this.eventRepository.injectEvent(response.event, EventRepository.SOURCE.BACKEND_RESPONSE);
      }

      return event;
    });
  }

  /**
   * Add a service to an existing conversation.
   *
   * @param conversationEntity Conversation to add service to
   * @param providerId ID of service provider
   * @param serviceId ID of service
   * @returns Resolves when service was added
   */
  public async addServiceToExistingConversation(
    conversationEntity: Conversation,
    {providerId, serviceId}: ConversaitonWithServiceParams,
  ): Promise<void> {
    try {
      await this.addService(conversationEntity, {providerId, serviceId});
    } catch (error: unknown) {
      if (isBackendError(error)) {
        return this.handleAddToConversationError(error, conversationEntity, [{domain: '', id: serviceId}]);
      }
      throw error;
    }
  }

  private deleteConnectionRequestConversation = async (userId: QualifiedId): Promise<void> => {
    const connection = this.connectionState.connections().find(connection => {
      return matchQualifiedIds(connection.userId, userId);
    });

    if (isUndefined(connection)) {
      return;
    }

    return this.deleteConversationLocally(connection.conversationId, true);
  };

  private handleAddToConversationError(
    error: BackendError,
    conversationEntity: Conversation,
    userIds: QualifiedId[],
  ): void {
    switch (error.label) {
      case BackendErrorLabel.NOT_CONNECTED: {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.handleUsersNotConnected(userIds);
        });
        break;
      }

      case BackendErrorLabel.BAD_GATEWAY:
      case BackendErrorLabel.SERVER_ERROR:
      case BackendErrorLabel.SERVICE_DISABLED:
      case BackendErrorLabel.TOO_MANY_SERVICES: {
        const messageText = this.translate('modalAppUnavailableMessage');
        const titleText = this.translate('modalAppUnavailableHeadline');

        this.showModal(messageText, titleText);
        break;
      }

      case BackendErrorLabel.TOO_MANY_MEMBERS: {
        this.handleTooManyMembersError(conversationEntity.getNumberOfParticipants());
        break;
      }
      case BackendErrorLabel.LEGAL_HOLD_MISSING_CONSENT: {
        this.showLegalHoldConsentError();
        break;
      }

      default: {
        throw error;
      }
    }
  }

  /**
   * Clear conversation.
   * It will update conversation's cleared timestamp on BE and clear all conversation content.
   *
   * @param conversation Conversation to clear content from
   * @param timestamp Timestamp of the event
   */
  public async clearConversation(conversation: Conversation): Promise<void> {
    await this.messageRepository.updateClearedTimestamp(conversation);
    return this.clearConversationContent(conversation, new Date().getTime());
  }

  /**
   * Clears conversation content.
   * It will clear all messages and events from the conversation and re-apply the conversation creation event.
   *
   * @param conversation Conversation to clear content from
   * @param timestamp Timestamp of the event
   */
  private async clearConversationContent(conversation: Conversation, timestamp: number): Promise<void> {
    await this.deleteMessages(conversation, timestamp);
    await this.addCreationMessage(conversation, !!this.userState.self()?.isTemporaryGuest());
    conversation.setTimestamp(timestamp, Conversation.TIMESTAMP_TYPE.CLEARED);
  }

  /**
   * Wipes MLS conversation in corecrypto and deletes the conversation state.
   * @param mlsConversation mls conversation
   */
  async wipeMLSCapableConversation(conversation: MLSCapableConversation): Promise<void> {
    await this.conversationService.wipeMLSCapableConversation(conversation);
    conversation.mlsVerificationState(ConversationVerificationState.UNVERIFIED);
  }

  async leaveGuestRoom(): Promise<void> {
    const selfUser = this.userState.self();
    if (selfUser !== undefined && selfUser.isTemporaryGuest()) {
      const conversation = this.conversationState.getMostRecentConversation(true);
      if (!isUndefined(conversation)) {
        await this.conversationService.deleteMembers(conversation.qualifiedId, selfUser.qualifiedId);
      }
    }
  }

  /**
   * Remove a member from a MLS conversation
   *
   * @param conversationEntity Conversation to remove member from
   * @param userId ID of member to be removed from the conversation
   * @returns Resolves when member was removed from the conversation
   */
  private async removeMembersFromMLSConversation(
    conversationEntity: MLSConversation,
    userIds: QualifiedId[],
  ): Promise<void> {
    const {groupId, qualifiedId} = conversationEntity;
    await this.coreServices.conversation.removeUsersFromMLSConversation({
      conversationId: qualifiedId,
      groupId,
      qualifiedUserIds: userIds,
    });
  }

  /**
   * Remove a member from a Proteus conversation
   *
   * @param conversation Conversation to remove member from
   * @param userId ID of member to be removed from the conversation
   * @returns Resolves when member was removed from the conversation
   */
  private async removeMembersFromConversation(
    conversation: Conversation,
    userIds: QualifiedId[],
  ): Promise<ConversationMemberLeaveEvent[]> {
    return await Promise.all(
      userIds.map(async userId => {
        const event = await this.coreServices.conversation.removeUserFromConversation(conversation.qualifiedId, userId);
        const roles = conversation.roles();
        delete roles[userId.id];
        conversation.roles(roles);
        return event;
      }),
    );
  }

  /**
   * Remove the current user from a conversation.
   *
   * @param conversation Conversation to remove the self user from
   * @returns Resolves when the self user was removed from the conversation
   */
  public async leaveConversation(conversation: Conversation): Promise<void> {
    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Cannot leave conversation before self user is available');
    }
    const userQualifiedId = selfUser.qualifiedId;

    const events = await this.removeMembersFromConversation(conversation, [userQualifiedId]);
    await this.eventRepository.injectEvents(events, EventRepository.SOURCE.BACKEND_RESPONSE);
  }

  /**
   * Umbrella function to remove a member from a conversation (from backend and locally), no matter the protocol or type.
   *
   * @param conversationEntity Conversation to remove member from
   * @param userId ID of member to be removed from the conversation
   * @param clearContent Should we clear the conversation content from the database?
   * @returns Resolves when member was removed from the conversation
   *
   * @deprecated Use {@link safeRemoveMembers} instead. This method throws on failure.
   * Prefer the `Task`-returning variant.
   */
  public async removeMembers(conversationEntity: Conversation, userIds: QualifiedId[]): Promise<void> {
    if (isMLSConversation(conversationEntity)) {
      await this.removeMembersFromMLSConversation(conversationEntity, userIds);
    } else {
      const events = await this.removeMembersFromConversation(conversationEntity, userIds);
      await this.eventRepository.injectEvents(events, EventRepository.SOURCE.BACKEND_RESPONSE);
    }
  }

  /**
   * Remove members from a conversation with explicit error handling.
   *
   * Returns a `Task` so failures are captured in the error channel instead of surfacing
   * as an uncaught exception. Prefer to compose async work with `Task`/`Result` and use this
   * method to handle errors explicitly.
   */
  safeRemoveMembers(conversationEntity: Conversation, userIds: QualifiedId[]): Task<void, unknown> {
    return task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return this.removeMembers(conversationEntity, userIds);
      },
    );
  }

  /**
   * Remove service from conversation.
   *
   * @param conversationEntity Conversation to remove service from
   * @param user ID of service user to be removed from the conversation
   * @returns Resolves when service was removed from the conversation
   */
  public removeService(conversationEntity: Conversation, user: QualifiedId): Promise<MemberLeaveEvent> {
    return this.conversationService.deleteBots(conversationEntity.id, user.id).then((response: unknown) => {
      // TODO: Can this even have a response? in the API Client it look like it always returns `void`
      const hasResponse = (response as DeleteBotsResponse | undefined)?.event;
      const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
      const selfUser = this.userState.self();
      if (selfUser === undefined) {
        throw new Error('Cannot build member-leave event before self user is available');
      }
      const event = isTruthy(hasResponse)
        ? hasResponse
        : EventBuilder.buildMemberLeave(conversationEntity, [user], selfUser.id, currentTimestamp);

      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.eventRepository.injectEvent(event, EventRepository.SOURCE.BACKEND_RESPONSE);
      });
      return event;
    });
  }

  /**
   * Rename conversation.
   *
   * @param conversationEntity Conversation to rename
   * @param name New conversation name
   * @returns Resolves when conversation was renamed
   */
  public async renameConversation(
    conversationEntity: Conversation,
    name: string,
  ): Promise<ConversationRenameEvent | undefined> {
    const response = await this.conversationService.updateConversationName(conversationEntity.qualifiedId, name);
    if (!isNullOrUndefined(response)) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.eventRepository.injectEvent(response, EventRepository.SOURCE.BACKEND_RESPONSE);
      });
      return response;
    }
    return undefined;
  }

  private readonly inject1to1MigratedToMLS = async (conversation: Conversation): Promise<void> => {
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const protocolUpdateEvent = EventBuilder.build1to1MigratedToMLS(conversation, currentTimestamp);
    await this.eventRepository.injectEvent(protocolUpdateEvent);
  };

  /**
   * Update conversation protocol
   * This will update the protocol of the conversation and refetch the conversation to get all new fields (groupId, ciphersuite, epoch and new protocol)
   * If protocol was updated successfully, conversation protocol update system message will be injected
   *
   * @param conversationId id of the conversation
   * @param protocol new conversation protocol
   * @returns Resolves with updated conversation entity
   */
  public readonly updateConversationProtocol = async (
    conversation: Conversation,
    protocol: CONVERSATION_PROTOCOL.MIXED | CONVERSATION_PROTOCOL.MLS,
  ): Promise<Conversation> => {
    const protocolUpdateEventResponse = await this.conversationService.updateConversationProtocol(
      conversation.qualifiedId,
      protocol,
    );

    if (!isNull(protocolUpdateEventResponse)) {
      await this.eventRepository.injectEvent(protocolUpdateEventResponse, EventRepository.SOURCE.BACKEND_RESPONSE);

      if (protocolUpdateEventResponse.data.protocol === CONVERSATION_PROTOCOL.MLS) {
        await this.handleConversationProtocolUpdatedToMLS(conversation);
      }
    }

    //even if protocol was already updated (no response), we need to refetch the conversation
    return this.refreshConversationProtocolProperties(conversation);
  };

  /**
   * Will try to register mls group by sending an empty commit to establish it.
   * After group was successfully established, it will try to add other users to the group.
   *
   * @param groupId - id of the MLS group
   * @param conversationId - id of the conversation
   * @param selfUserId - id of the self user
   * @param qualifiedUsers - list of qualified users to add to the group (should not include the self user)
   */
  public readonly tryEstablishingMLSGroup = (params: {
    groupId: string;
    conversationId: QualifiedId;
    selfUserId: QualifiedId;
    qualifiedUsers: QualifiedId[];
  }): Promise<void> => {
    return this.conversationService.tryEstablishingMLSGroup(params);
  };

  /**
   * Refresh conversation protocol properties
   * Will refetch the conversation to get all new protocol-related fields (groupId, ciphersuite, epoch and new protocol)
   * Will update the conversation entity in memory and in the local database
   *
   * @param conversationId id of the conversation
   * @returns Resolves with updated conversation entity
   */
  private async refreshConversationProtocolProperties(conversation: Conversation): Promise<Conversation> {
    // refetch the conversation to get all new fields (groupId, ciphersuite, epoch and new protocol)
    const remoteConversationData = await this.conversationService.getConversationById(conversation.qualifiedId);
    // update fields that came after protocol update
    const {cipher_suite: cipherSuite, epoch, group_id: newGroupId, protocol: newProtocol} = remoteConversationData;
    const updatedConversation = ConversationMapper.updateProperties(conversation, {
      cipherSuite,
      epoch,
      groupId: newGroupId,
      protocol: newProtocol,
    });

    if (!supportsReadReceipts(updatedConversation)) {
      updatedConversation.receiptMode(RECEIPT_MODE.OFF);
    }

    await this.saveConversationStateInDb(updatedConversation);
    return updatedConversation;
  }

  /**
   * Set the global message timer
   */
  async updateConversationMessageTimer(
    conversationEntity: Conversation,
    messageTimer: number | null,
  ): Promise<ConversationMessageTimerUpdateEvent> {
    messageTimer = ConversationEphemeralHandler.validateTimer(messageTimer);

    const response = await this.conversationService.updateConversationMessageTimer(
      conversationEntity.qualifiedId,
      messageTimer,
    );
    if (!isNullOrUndefined(response)) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.eventRepository.injectEvent(response, EventRepository.SOURCE.BACKEND_RESPONSE);
      });
    }
    return response;
  }

  public async updateConversationReceiptMode(
    conversationEntity: Conversation,
    receiptMode: ConversationReceiptModeUpdateData,
  ): Promise<ConversationReceiptModeUpdateEvent> {
    const response = await this.conversationService.updateConversationReceiptMode(
      conversationEntity.qualifiedId,
      receiptMode,
    );
    if (!isNullOrUndefined(response)) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.eventRepository.injectEvent(response, EventRepository.SOURCE.BACKEND_RESPONSE);
      });
    }
    return response;
  }

  public async updateAddPermission(
    conversationId: QualifiedId,
    addPermission: ADD_PERMISSION,
  ): Promise<ConversationAddPermissionUpdateEvent> {
    const response = await this.conversationService.putAddPermission(conversationId, addPermission);
    if (!isNullOrUndefined(response)) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.eventRepository.injectEvent(response, EventRepository.SOURCE.BACKEND_RESPONSE);
      });
    }
    return response;
  }

  /**
   * Team member was removed.
   * @param teamId ID of team that member was removed from
   * @param userId ID of leaving user
   * @param isoDate Date of member removal
   */
  readonly teamMemberLeave = async (
    teamId: string,
    userId: QualifiedId,
    isoDate = this.serverTimeHandler.toServerTimestamp(),
  ): Promise<void> => {
    const userEntity = await this.userRepository.getUserById(userId);
    // Keep the deleted participant in direct conversations so their history remains accessible and read-only.
    const allConversations = this.conversationState.conversations().filter(conversation => {
      return !conversation.is1to1() && !conversation.isRequest();
    });
    const eventInjections = allConversations
      .filter(conversation => {
        const conversationInTeam = conversation.teamId === teamId;
        const userIsParticipant = UserFilter.isParticipant(conversation, userId);
        return conversationInTeam && userIsParticipant && !conversation.isSelfUserRemoved();
      })
      .map(async conversation => {
        const leaveEvent = EventBuilder.buildTeamMemberLeave(conversation, userEntity, isoDate);
        await this.eventRepository.injectEvent(leaveEvent);
      });

    // Clear the user from the remaining conversations, including groups in other teams.
    const userCleanup = allConversations
      .filter(conversation => {
        return UserFilter.isParticipant(conversation, userId);
      })
      .map(conversation => {
        return this.clearUsersFromConversation(conversation, [userEntity]);
      });

    await Promise.all([...eventInjections, ...userCleanup]);
  };

  /**
   * Will remove users from the conversation and update its participants list accordingly.
   *
   * @param conversation - conversation to remove users from
   * @param users - users to remove from the conversation
   */
  private async clearUsersFromConversation(conversation: Conversation, users: User[]): Promise<void> {
    users.forEach(user => {
      conversation.participating_user_ids.remove(userId => {
        return matchQualifiedIds(userId, user);
      });
      if (user.isTemporaryGuest()) {
        user.clearExpirationTimeout();
      }
    });
    await this.updateParticipatingUserEntities(conversation);
  }

  /**
   * Set the notification state of a conversation.
   *
   * @param conversationEntity Conversation to change notification state off
   * @param notificationState New notification state
   * @returns Resolves when the notification stated was change
   */
  public async setNotificationState(
    conversationEntity: Conversation,
    notificationState: number,
  ): Promise<ConversationMuteStateEvent> {
    if (isNullOrUndefined(conversationEntity) || notificationState === undefined) {
      return Promise.reject(
        new ConversationError(BaseError.TYPE.MISSING_PARAMETER as BASE_ERROR_TYPE, BaseError.MESSAGE.MISSING_PARAMETER),
      );
    }

    const validNotificationStates = Object.values(NOTIFICATION_STATE);
    if (!validNotificationStates.includes(notificationState)) {
      return Promise.reject(
        new ConversationError(BaseError.TYPE.INVALID_PARAMETER as BASE_ERROR_TYPE, BaseError.MESSAGE.INVALID_PARAMETER),
      );
    }

    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const payload = {
      otr_muted_ref: new Date(conversationEntity.getLastKnownTimestamp(currentTimestamp)).toISOString(),
      otr_muted_status: notificationState,
    };

    try {
      await this.conversationService.updateMemberProperties(conversationEntity.qualifiedId, payload);
      const selfUser = this.userState.self();
      if (selfUser === undefined) {
        throw new Error('Self user is not available');
      }

      const response = {data: payload, from: selfUser.id};
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.onMemberUpdate(conversationEntity, response);
      });

      const {otr_muted_ref: mutedRef, otr_muted_status: mutedStatus} = payload;
      const logMessage = `Changed notification state of conversation to '${mutedStatus}' on '${mutedRef}'`;
      this.logger.debug(logMessage);
      return response;
    } catch (error: unknown) {
      const log = `Failed to change notification state of conversation '${conversationEntity.id}': ${toError(error).message}`;
      const rejectError = new Error(log);
      this.logger.warn(rejectError.message, {error});
      throw rejectError;
    }
  }

  /**
   * Archive a conversation.
   *
   * @param conversationEntity Conversation to rename
   * @returns Resolves when the conversation was archived
   */
  public async archiveConversation(conversationEntity: Conversation): Promise<void> {
    await this.toggleArchiveConversation(conversationEntity, true);
  }

  /**
   * Un-archive a conversation.
   *
   * @param conversationEntity Conversation to unarchive
   * @param forceChange Force state change without new message
   * @param trigger Trigger for unarchive
   * @returns Resolves when the conversation was unarchived
   */
  public async unarchiveConversation(
    conversationEntity: Conversation,
    forceChange = false,
    trigger = 'unknown',
  ): Promise<void> {
    await this.toggleArchiveConversation(conversationEntity, false, forceChange);
    this.logger.debug(`Conversation '${conversationEntity.id}' unarchived by trigger '${trigger}'`);
  }

  public async sendTypingStart(conversationEntity: Conversation): Promise<void> {
    const coreService = this.core.service;
    if (coreService === undefined) {
      throw new ConversationError(
        BaseError.TYPE.MISSING_PARAMETER as BASE_ERROR_TYPE,
        BaseError.MESSAGE.MISSING_PARAMETER,
      );
    }
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await coreService.conversation.sendTypingStart(conversationEntity.qualifiedId);
    });
  }

  public async sendTypingStop(conversationEntity: Conversation): Promise<void> {
    const coreService = this.core.service;
    if (coreService === undefined) {
      throw new ConversationError(
        BaseError.TYPE.MISSING_PARAMETER as BASE_ERROR_TYPE,
        BaseError.MESSAGE.MISSING_PARAMETER,
      );
    }
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await coreService.conversation.sendTypingStop(conversationEntity.qualifiedId);
    });
  }

  private async toggleArchiveConversation(
    conversationEntity: Conversation,
    newState: boolean,
    forceChange: boolean = false,
  ): Promise<void> {
    if (isNullOrUndefined(conversationEntity)) {
      const error = new ConversationError(
        ConversationError.TYPE.CONVERSATION_NOT_FOUND,
        ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
      );
      throw error;
    }

    const stateChange = conversationEntity.is_archived() !== newState;

    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const archiveTimestamp = conversationEntity.getLastKnownTimestamp(currentTimestamp);
    const sameTimestamp = conversationEntity.archivedTimestamp() === archiveTimestamp;
    const skipChange = sameTimestamp && !forceChange;

    if (!stateChange && skipChange) {
      throw new ConversationError(ConversationError.TYPE.NO_CHANGES, ConversationError.MESSAGE.NO_CHANGES);
    }

    const payload = {
      otr_archived: newState,
      otr_archived_ref: new Date(archiveTimestamp).toISOString(),
    };

    const conversationId = conversationEntity.qualifiedId;

    const updatePromise = conversationEntity.isSelfUserRemoved()
      ? Promise.resolve()
      : this.conversationService.updateMemberProperties(conversationId, payload).catch((error: unknown) => {
          const errorCode = isBackendError(error) ? error.code : 'unknown';
          const logMessage = `Failed to change archived state of '${conversationId}' to '${newState}': ${errorCode}`;
          this.logger.error(logMessage);

          const isNotFound = isBackendError(error) && error.code === HTTP_STATUS.NOT_FOUND;
          if (!isNotFound) {
            throw error;
          }
        });

    await updatePromise;
    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Self user is not available');
    }

    const response = {
      data: payload,
      from: selfUser.id,
    };
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.onMemberUpdate(conversationEntity, response);
    });
  }

  private handleTooManyMembersError(participants = ConversationRepository.CONFIG.GROUP.MAX_SIZE): void {
    const openSpots = ConversationRepository.CONFIG.GROUP.MAX_SIZE - participants;
    const substitutions = {
      number1: ConversationRepository.CONFIG.GROUP.MAX_SIZE.toString(decimalRadix),
      number2: Math.max(0, openSpots).toString(decimalRadix),
    };

    const messageText = this.translate('modalConversationTooManyMembersMessage', substitutions);
    const titleText = this.translate('modalConversationTooManyMembersHeadline');
    this.showModal(messageText, titleText);
  }

  private async handleUsersNotConnected(userIds: QualifiedId[] = []): Promise<void> {
    const titleText = this.translate('modalConversationNotConnectedHeadline');

    if (userIds.length > 1) {
      this.showModal(this.translate('modalConversationNotConnectedMessageMany'), titleText);
    } else {
      // TODO(Federation): Update code once connections are implemented on the backend
      const userEntity = await this.userRepository.getUserById(userIds[0]);
      this.showModal(this.translate('modalConversationNotConnectedMessageOne', {name: userEntity.name()}), titleText);
    }
  }

  private showModal(messageText: string, titleText: string): void {
    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        text: {
          message: messageText,
          title: titleText,
        },
      },
      undefined,
      this.translate,
    );
  }

  private showLegalHoldConsentError(): void {
    const titleText = this.translate('modalUserCannotBeAddedHeadline');

    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        text: {
          translatedMessage: {
            compatibilityReplacements: [],
            components: [
              {
                className: '',
                dataUieName: 'read-more-legal-hold',
                href: Config.getConfig().URL.SUPPORT.LEGAL_HOLD_BLOCK,
                kind: 'link',
                legacyClosingTokens: [],
                legacyOpeningTokens: [],
                markerName: 'link',
                rel: 'nofollow noopener noreferrer',
                target: '_blank',
              },
            ],
            kind: 'translation',
            layout: 'default',
            translationKey: 'modalLegalHoldConversationMissingConsentMessage',
            values: [],
          },
          title: titleText,
        },
      },
      undefined,
      this.translate,
    );
  }

  //##############################################################################
  // Send Generic Messages
  //##############################################################################

  readonly injectLegalHoldMessage = async ({
    conversationEntity,
    conversationId,
    userId,
    timestamp,
    legalHoldStatus,
    beforeTimestamp = false,
  }: {
    beforeTimestamp?: boolean;
    conversationEntity?: Conversation;
    conversationId: QualifiedId;
    legalHoldStatus: LegalHoldStatus;
    timestamp?: number;
    userId: QualifiedId;
  }): Promise<void> => {
    if (typeof legalHoldStatus === 'undefined') {
      return;
    }
    if (timestamp === undefined) {
      const conversation = conversationEntity ?? this.conversationState.findConversation(conversationId);
      if (conversation === undefined) {
        throw new ConversationError(
          ConversationError.TYPE.CONVERSATION_NOT_FOUND,
          ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
        );
      }
      timestamp = conversation.getNextTimestamp();
    }
    const legalHoldUpdateMessage = EventBuilder.buildLegalHoldMessage(
      conversationId,
      userId,
      timestamp,
      legalHoldStatus,
      beforeTimestamp,
    );
    await this.eventRepository.injectEvent(legalHoldUpdateMessage);
  };

  async injectFileTypeRestrictedMessage(
    conversation: Conversation,
    user: User,
    isIncoming: boolean,
    fileExt: string,
    id = createUuid(),
  ): Promise<void> {
    const fileRestrictionMessage = EventBuilder.buildFileTypeRestricted(conversation, user, isIncoming, fileExt, id);
    await this.eventRepository.injectEvent(fileRestrictionMessage);
  }

  //##############################################################################
  // Event callbacks
  //##############################################################################

  private logConversationEvent(event: IncomingEvent, source: EventSource, duration: number): void {
    if (event.type === CONVERSATION_EVENT.TYPING) {
      // Prevent logging typing events
      return;
    }

    const {time, from, qualified_conversation, type} = event;
    const extra: Record<string, unknown> = {};
    extra.messageId = 'id' in event && event.id;
    const logMessage = `Conversation Event: '${type}' (Source: ${source})`;
    switch (event.type) {
      case ClientEvent.CONVERSATION.ASSET_ADD:
        extra.contentType = event.data.content_type;
        extra.size = event.data.content_length;
        extra.status = event.data.status;

      case ClientEvent.CONVERSATION.MESSAGE_ADD:
        extra.sender = event.from_client_id;
        break;

      case ClientEvent.CONVERSATION.MESSAGE_DELETE:
        extra.deletedMessage = event.data.message_id;
    }

    this.logger.info(logMessage, {
      time,
      from,
      type,
      qualified_conversation,
      duration,
      ...extra,
    });
  }

  /**
   * Listener for incoming events.
   *
   * @param event JSON data for event
   * @param source Source of event
   * @returns Resolves when event was handled
   */
  private readonly onConversationEvent = async (
    event: IncomingEvent,
    source = EventRepository.SOURCE.STREAM,
  ): Promise<void> => {
    const start = performance.now();
    const handledConversations = await this.handleConversationEvent(event, source);
    const duration = performance.now() - start;

    this.logConversationEvent(event, source, duration);

    return handledConversations;
  };

  private handleConversationEvent(
    eventJson: IncomingEvent,
    eventSource: EventSource = EventSource.NOTIFICATION_STREAM,
  ): Promise<void> {
    if (!isTruthy(eventJson)) {
      return Promise.reject(new Error('Conversation Repository Event Handling: Event missing'));
    }

    const ignoredEvents: (CONVERSATION_EVENT | CLIENT_CONVERSATION_EVENT)[] = [CONVERSATION_EVENT.MLS_MESSAGE_ADD];
    if (ignoredEvents.includes(eventJson?.type)) {
      return Promise.resolve();
    }

    const {conversation, qualified_conversation, data: eventData, type} = eventJson;
    // Read/clear sync messages target a different conversation than their self-conversation envelope.
    const syncConversationId =
      type === CONVERSATION_EVENT.MEMBER_UPDATE
        ? (eventData as {qualifiedConversationId?: QualifiedId}).qualifiedConversationId
        : undefined;
    const conversationId: QualifiedId = syncConversationId ?? qualified_conversation ?? {domain: '', id: conversation};

    const inSelfConversation = this.conversationState.isSelfConversation(conversationId);
    if (inSelfConversation) {
      const typesInSelfConversation = [
        CONVERSATION_EVENT.MEMBER_UPDATE,
        CONVERSATION_EVENT.MLS_RESET,
        ClientEvent.CONVERSATION.MESSAGE_HIDDEN,
      ];

      const isExpectedType = typesInSelfConversation.includes(type);
      if (!isExpectedType) {
        throw new ConversationError(
          ConversationError.TYPE.WRONG_CONVERSATION,
          ConversationError.MESSAGE.WRONG_CONVERSATION,
        );
      }
    }

    const isConversationCreate = type === CONVERSATION_EVENT.CREATE || type === CONVERSATION_EVENT.CREATE_MEETING;
    const onEventPromise = isConversationCreate
      ? Promise.resolve(null)
      : this.getConversationById(conversationId, true);

    return onEventPromise
      .then((conversationEntity: Conversation | null) => {
        if (conversationEntity !== null) {
          const isBackendTimestamp = eventSource !== EventSource.INJECTED;

          const eventsToSkip: (CLIENT_CONVERSATION_EVENT | CONVERSATION_EVENT)[] = [
            CONVERSATION_EVENT.MEMBER_LEAVE,
            CONVERSATION_EVENT.MEMBER_JOIN,
            CONVERSATION_EVENT.DELETE,
            CONVERSATION_EVENT.DELETE_MEETING,
            CONVERSATION_EVENT.SYSTEM_DELETE,
            CONVERSATION_EVENT.ADMINLESS_DELETE_REMINDER,
            CONVERSATION_EVENT.SYSTEM_ADMINLESS_DELETE_REMINDER,
          ];

          const shouldUpdateTimestampServer = !eventsToSkip.includes(type);

          if (shouldUpdateTimestampServer) {
            conversationEntity.updateTimestampServer(eventJson.server_time ?? eventJson.time, isBackendTimestamp);
          }
        }
        return conversationEntity;
      })
      .then(conversationEntity => {
        return this.checkLegalHoldStatus(conversationEntity, eventJson);
      })
      .then(conversationEntity => {
        return this.checkConversationParticipants(conversationEntity, eventJson, eventSource);
      })
      .then(conversationEntity => {
        return this.triggerFeatureEventHandlers(conversationEntity, eventJson);
      })
      .then(conversationEntity => {
        return this.reactToConversationEvent(conversationEntity, eventJson, eventSource) as Promise<EntityObject>;
      })
      .then((entityObject = {} as EntityObject) => {
        return this.handleConversationNotification(entityObject as EntityObject, eventSource, type);
      })
      .catch((error: unknown) => {
        const ignoredErrorTypes: string[] = [
          ConversationError.TYPE.MESSAGE_NOT_FOUND,
          ConversationError.TYPE.CONVERSATION_NOT_FOUND,
        ];

        if (!isErrorWithType(error) || !ignoredErrorTypes.includes(error.type)) {
          throw error;
        }
      });
  }

  /**
   * Check that sender of received event is a known conversation participant.
   *
   * @param conversationEntity Conversation targeted by the event
   * @param eventJson JSON data of the event
   * @param eventSource Source of event
   * @returns Resolves when the participant list has been checked
   */
  private checkConversationParticipants(
    conversationEntity: Conversation | null,
    eventJson: IncomingEvent,
    eventSource: EventSource,
  ): Conversation | Promise<Conversation> | null {
    // We ignore injected events
    const isInjectedEvent = eventSource === EventRepository.SOURCE.INJECTED;
    if (isInjectedEvent || conversationEntity === null) {
      return conversationEntity;
    }

    const {from: senderId, type, time} = eventJson;

    if (senderId !== undefined) {
      const selfUser = this.userState.self();
      if (selfUser === undefined) {
        throw new Error('Self user is not available');
      }

      const allParticipants = conversationEntity.participating_user_ids().concat(selfUser.qualifiedId);
      const isFromUnknownUser = allParticipants.every(participant => {
        return participant.id !== senderId;
      });

      if (isFromUnknownUser) {
        switch (eventJson.type) {
          case CONVERSATION_EVENT.MEMBER_LEAVE:
          case CONVERSATION_EVENT.MEMBER_JOIN:
          case ClientEvent.CONVERSATION.TEAM_MEMBER_LEAVE:
            const isFromUpdatedMember = eventJson.data.user_ids?.includes(senderId);
            if (isFromUpdatedMember) {
              // we ignore leave/join events that are sent by the user actually leaving or joining
              return conversationEntity;
            }
            break;

          // member-update events can be sent by the team owner or system
          // without being part of the conversation. This happens e.g. for the
          // "adminless group prevention" feature when a user gets
          // auto-promoted to group admin.
          case CONVERSATION_EVENT.MEMBER_UPDATE:
          case CONVERSATION_EVENT.SYSTEM_MEMBER_UPDATE:
            this.logger.info(
              `Skipping auto-join for unknown sender '${senderId}' of '${eventJson.type}' event in '${conversationEntity.id}'`,
            );
            return conversationEntity;
        }

        const message = `Received '${type}' event from user '${senderId}' unknown in '${conversationEntity.id}'`;
        this.logger.warn(message);

        const qualifiedSender: QualifiedId = {domain: '', id: senderId};

        const timestamp = new Date(time).getTime() - 1;
        return this.addMissingMember(conversationEntity, [qualifiedSender], timestamp).then(() => {
          return conversationEntity;
        });
      }
    }

    return conversationEntity;
  }

  private async checkLegalHoldStatus(
    conversationEntity: Conversation | null,
    eventJson: IncomingEvent,
  ): Promise<Conversation | null> {
    const mappedEvent = eventJson as MappedEvent;
    if (!LegalHoldEvaluator.hasMessageLegalHoldFlag(mappedEvent)) {
      return conversationEntity;
    }

    if (conversationEntity === null) {
      throw new ConversationError(
        ConversationError.TYPE.CONVERSATION_NOT_FOUND,
        ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
      );
    }

    const renderLegalHoldMessage = LegalHoldEvaluator.renderLegalHoldMessage(
      mappedEvent,
      conversationEntity.legalHoldStatus(),
    );

    if (!renderLegalHoldMessage) {
      return conversationEntity;
    }

    const {
      conversation: conversationId,
      qualified_conversation,
      qualified_from,
      data: {legal_hold_status: messageLegalHoldStatus},
      from: userId,
      time: isoTimestamp,
    } = eventJson as any;
    const timestamp = new Date(isoTimestamp).getTime();
    const qualifiedConversation = qualified_conversation ?? {domain: '', id: conversationId};
    const qualifiedUser = qualified_from ?? {domain: '', id: userId};

    await this.injectLegalHoldMessage({
      beforeTimestamp: true,
      conversationId: qualifiedConversation,
      legalHoldStatus: messageLegalHoldStatus,
      timestamp,
      userId: qualifiedUser,
    });

    await this.messageRepository.updateAllClients(conversationEntity, true);

    if (messageLegalHoldStatus === conversationEntity.legalHoldStatus()) {
      return conversationEntity;
    }

    await this.injectLegalHoldMessage({
      conversationId: qualifiedConversation,
      legalHoldStatus: conversationEntity.legalHoldStatus(),
      timestamp,
      userId: qualifiedUser,
    });

    return conversationEntity;
  }

  /**
   * Triggers the methods associated with a specific event.
   *
   * @param conversationEntity Conversation targeted by the event
   * @param eventJson JSON data of the event
   * @param eventSource Source of event
   * @returns Resolves when the event has been treated
   */
  private async reactToConversationEvent(
    conversationEntity: Conversation | null,
    eventJson: IncomingEvent,
    eventSource: EventSource,
  ): Promise<
    | number
    | void
    | Conversation
    | (void | {conversationEntity: Conversation; messageEntity: Message})[]
    | {conversationEntity: Conversation}
  > {
    switch (eventJson.type) {
      case CONVERSATION_EVENT.CREATE:
      case CONVERSATION_EVENT.CREATE_MEETING:
        return this.onCreate(eventJson, eventSource);
    }

    if (conversationEntity === null) {
      throw new ConversationError(
        ConversationError.TYPE.CONVERSATION_NOT_FOUND,
        ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
      );
    }

    switch (eventJson.type) {
      case CONVERSATION_EVENT.DELETE:
      case CONVERSATION_EVENT.SYSTEM_DELETE:
        return this.deleteConversationLocally({domain: conversationEntity.domain, id: eventJson.conversation}, false);

      case CONVERSATION_EVENT.DELETE_MEETING:
        if (!conversationEntity.isMeeting()) {
          return;
        }
        return this.deleteConversationLocally({domain: conversationEntity.domain, id: eventJson.conversation}, true);

      case CONVERSATION_EVENT.MEMBER_JOIN:
        return this.onMemberJoin(conversationEntity, eventJson);

      case CONVERSATION_EVENT.MEMBER_LEAVE:
        if (eventJson.data.reason === MemberLeaveReason.USER_DELETED) {
          const deletedUsers = eventJson.data.qualified_user_ids ?? [];
          return Promise.all(
            deletedUsers.map(async qualifiedUserId => {
              const user = this.userState.users().find(user => {
                return matchQualifiedIds(user.qualifiedId, qualifiedUserId);
              });
              if (user === undefined) {
                return this.onMemberLeave(conversationEntity, eventJson);
              }

              const userTeamId = user.teamId;
              const userHasNoTeamId = userTeamId === undefined || userTeamId === '';
              if (userHasNoTeamId) {
                return this.onMemberLeave(conversationEntity, eventJson);
              }
              return this.teamMemberLeave(userTeamId, user.qualifiedId, new Date(eventJson.time).getTime());
            }),
          );
        }
        return this.onMemberLeave(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.TEAM_MEMBER_LEAVE:
        return this.onMemberLeave(conversationEntity, eventJson);

      case CONVERSATION_EVENT.MEMBER_UPDATE:
      case CONVERSATION_EVENT.SYSTEM_MEMBER_UPDATE:
        return this.onMemberUpdate(conversationEntity, eventJson);

      case CONVERSATION_EVENT.TYPING:
        return this.onTyping(conversationEntity, eventJson);

      case CONVERSATION_EVENT.PROTOCOL_UPDATE:
        return this.onProtocolUpdate(conversationEntity, eventJson);

      case CONVERSATION_EVENT.RENAME:
        return this.onRename(conversationEntity, eventJson);

      case CONVERSATION_EVENT.MLS_WELCOME_MESSAGE:
        return this.onMLSWelcomeMessage(conversationEntity);

      case CONVERSATION_EVENT.MLS_RESET:
        return this.onMLSResetMessage(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.ASSET_ADD:
        return this.onAssetAdd(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.GROUP_CREATION:
        return this.onGroupCreation(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.MESSAGE_DELETE:
        return this.onMessageDeleted(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.MESSAGE_HIDDEN:
        return this.onMessageHidden(eventJson);

      case ClientEvent.CONVERSATION.ONE2ONE_CREATION:
        return this.on1to1Creation(conversationEntity, eventJson);

      case CONVERSATION_EVENT.RECEIPT_MODE_UPDATE:
        return this.onReceiptModeChanged(conversationEntity, eventJson);

      case CONVERSATION_EVENT.ADD_PERMISSION_UPDATE:
        return this.onAddPermissionChanged(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.BUTTON_ACTION:
        return this.onButtonAction(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.BUTTON_ACTION_CONFIRMATION:
        return this.onButtonActionConfirmation(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.MESSAGE_ADD:
        const isMessageEdit = isNonEmptyString(eventJson.edited_time);
        if (isMessageEdit) {
          // in case of an edition, the DB listener will take care of updating the local entity
          return {conversationEntity};
        }
        return this.addEventToConversation(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.MULTIPART_MESSAGE_ADD:
        return this.addEventToConversation(conversationEntity, eventJson);

      case ClientEvent.CONVERSATION.COMPOSITE_MESSAGE_ADD:
        if (isNonEmptyString(eventJson.edited_time)) {
          return {conversationEntity};
        }
        return this.addEventToConversation(conversationEntity, eventJson);

      case CONVERSATION_EVENT.ADMINLESS_DELETE_REMINDER:
      case CONVERSATION_EVENT.SYSTEM_ADMINLESS_DELETE_REMINDER:
        return this.onAdminlessDeleteReminder(conversationEntity, eventJson);

      case CONVERSATION_EVENT.MESSAGE_TIMER_UPDATE:
      case ClientEvent.CONVERSATION.DELETE_EVERYWHERE:
      case ClientEvent.CONVERSATION.MEMBER_ROLE_UPDATE:
      case ClientEvent.CONVERSATION.FILE_TYPE_RESTRICTED:
      case ClientEvent.CONVERSATION.INCOMING_MESSAGE_TOO_BIG:
      case ClientEvent.CONVERSATION.KNOCK:
      case ClientEvent.CONVERSATION.CALL_TIME_OUT:
      case ClientEvent.CONVERSATION.FAILED_TO_ADD_USERS:
      case ClientEvent.CONVERSATION.FEDERATION_STOP:
      case ClientEvent.CONVERSATION.LEGAL_HOLD_UPDATE:
      case ClientEvent.CONVERSATION.LOCATION:
      case ClientEvent.CONVERSATION.SESSION_RESET:
      case ClientEvent.CONVERSATION.MISSED_MESSAGES:
      case ClientEvent.CONVERSATION.JOINED_AFTER_MLS_MIGRATION:
      case ClientEvent.CONVERSATION.MLS_MIGRATION_ONGOING_CALL:
      case ClientEvent.CONVERSATION.MLS_CONVERSATION_RECOVERED:
      case ClientEvent.CONVERSATION.UNABLE_TO_DECRYPT:
      case ClientEvent.CONVERSATION.VERIFICATION:
      case ClientEvent.CONVERSATION.E2EI_VERIFICATION:
      case ClientEvent.CONVERSATION.VOICE_CHANNEL_ACTIVATE:
      case ClientEvent.CONVERSATION.VOICE_CHANNEL_DEACTIVATE:
      case ClientEvent.CONVERSATION.ONE2ONE_MIGRATED_TO_MLS:
        return this.addEventToConversation(conversationEntity, eventJson);
    }
  }

  /**
   * Calls the feature specific event handler on the current event being handled.
   *
   * @param conversationEntity Conversation targeted by the event
   * @param eventJson JSON data of the event
   * @param eventSource Source of event
   * @returns Resolves when all the handlers have done their job
   */
  private async triggerFeatureEventHandlers(
    conversationEntity: Conversation | null,
    eventJson: IncomingEvent,
  ): Promise<Conversation | null> {
    if (conversationEntity === null) {
      return conversationEntity;
    }

    const conversationEventHandlers = [this.ephemeralHandler, this.stateHandler];
    const handlePromises = conversationEventHandlers.map(handler => {
      return handler.handleConversationEvent(conversationEntity, eventJson);
    });
    await Promise.all(handlePromises);
    return conversationEntity;
  }

  /**
   * Handles conversation update and notification message.
   *
   * @param entityObject Object containing the conversation and the message that are targeted by the event
   * @param eventSource Source of event
   * @returns Resolves when the conversation was updated
   */
  private async handleConversationNotification(
    entityObject: EntityObject,
    eventSource: EventSource,
    eventType: CLIENT_CONVERSATION_EVENT | CONVERSATION_EVENT,
  ): Promise<void> {
    const {conversationEntity, messageEntity} = entityObject;

    if (isNullOrUndefined(conversationEntity)) {
      return;
    }

    const eventsToSkip: (CLIENT_CONVERSATION_EVENT | CONVERSATION_EVENT)[] = [
      CONVERSATION_EVENT.MEMBER_JOIN,
      CONVERSATION_EVENT.MEMBER_LEAVE,
    ];

    if (!eventsToSkip.includes(eventType)) {
      const eventFromWebSocket = eventSource === EventRepository.SOURCE.WEB_SOCKET;
      const eventFromStream = eventSource === EventRepository.SOURCE.STREAM;

      if (!isNullOrUndefined(messageEntity)) {
        const isRemoteEvent = eventFromStream || eventFromWebSocket;

        if (isRemoteEvent) {
          this.fireAndForgetInvoker.fireAndForget(async () => {
            await this.messageRepository.sendConfirmationStatus(
              conversationEntity,
              messageEntity,
              Confirmation.Type.DELIVERED,
            );
          });
        }

        if (!eventFromStream) {
          amplify.publish(WebAppEvents.NOTIFICATION.NOTIFY, messageEntity, undefined, conversationEntity);
        }
      }
    }

    if (conversationEntity.is_cleared()) {
      conversationEntity.cleared_timestamp(0);
    }
  }

  /**
   * Add "missed events" system message to conversation.
   */
  private readonly onMissedEvents = (): void => {
    this.conversationState
      .filteredConversations()
      .filter(conversationEntity => {
        return !conversationEntity.isSelfUserRemoved() && !conversationEntity.isRequest();
      })
      .forEach(conversationEntity => {
        const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
        const missedEvent = EventBuilder.buildMissed(conversationEntity, currentTimestamp);
        const injectedEvent = this.eventRepository.injectEvent(missedEvent);
        this.fireAndForgetInvoker.fireAndForget(() => {
          return injectedEvent;
        });
      });
  };

  public readonly injectJoinedAfterMigrationFinalisationMessage = (conversation: Conversation): void => {
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const joinedAfterMLSMigrationFinalisationEvent = EventBuilder.buildJoinedAfterMLSMigrationFinalisation(
      conversation,
      currentTimestamp,
    );
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.eventRepository.injectEvent(joinedAfterMLSMigrationFinalisationEvent);
    });
  };

  private readonly injectMLSMigrationFinalisationOngoingCallMessage = (conversation: Conversation): void => {
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const mlsMigrationFinalisationOngoingCallEvent = EventBuilder.buildMLSMigrationFinalisationOngoingCall(
      conversation,
      currentTimestamp,
    );

    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.eventRepository.injectEvent(mlsMigrationFinalisationOngoingCallEvent);
    });
  };

  /**
   * Add "mls conversation recovered" system message to conversation.
   */
  private readonly onMLSConversationRecovered = (conversationId: QualifiedId): void => {
    const conversation = this.conversationState.findConversation(conversationId);

    if (isUndefined(conversation)) {
      this.logger.warn('MLS conversation recovered but conversation entity not found; skipping system message', {
        conversationId,
      });
      return;
    }
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();

    const event = EventBuilder.buildMLSConversationRecovered(conversation, currentTimestamp);

    this.logger.info('Injecting MLS conversation recovered system message', {conversationId});
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.eventRepository.injectEvent(event);
    });
  };

  /**
   * Add "mls" system message to conversation.
   */
  private readonly onMLSEventDistributed = async (events: any): Promise<void> => {
    await this.eventRepository.injectEvents(events, EventRepository.SOURCE.BACKEND_RESPONSE);
  };

  private async on1to1Creation(
    conversationEntity: Conversation,
    eventJson: OneToOneCreationEvent,
  ): Promise<ConversationOnlyResult> {
    const message = this.event_mapper.mapJsonEvent(eventJson, conversationEntity);
    if (message === undefined) {
      throw new ConversationError(
        ConversationError.TYPE.MESSAGE_NOT_FOUND,
        ConversationError.MESSAGE.MESSAGE_NOT_FOUND,
      );
    }

    const messageEntity = (await this.updateMessageUserEntities(message)) as MemberMessage;
    const userEntity = messageEntity.otherUser();
    const isOutgoingRequest = userEntity?.isOutgoingRequest();
    if (isOutgoingRequest) {
      messageEntity.memberMessageType = SystemMessageType.CONNECTION_REQUEST;
    }

    conversationEntity.addMessage(messageEntity);
    return {conversationEntity};
  }

  /**
   * A conversation was created.
   *
   * @param eventJson JSON data of 'conversation.create' event
   * @param eventSource Source of event
   * @returns Resolves when the event was handled
   */
  private async onCreate(
    eventJson: ConversationCreateEvent | ConversationCreateMeetingEvent,
    eventSource?: EventSource,
  ): Promise<Conversation | undefined> {
    const {conversation, data: eventData, qualified_conversation, time} = eventJson;
    const eventTimestamp = new Date(time).getTime();
    const initialTimestamp = isNaN(eventTimestamp) ? this.getLatestEventTimestamp(true) : eventTimestamp;
    const conversationId = qualified_conversation ?? {
      domain: eventJson.qualified_conversation?.domain ?? '',
      id: conversation,
    };

    try {
      const conversationData = !isNonEmptyString(eventSource)
        ? // If there is no source, it means its a conversation created locally, no need to fetch it again
          eventData
        : await this.conversationService.getConversationById(conversationId);

      const [conversationEntity] = this.mapConversations([conversationData], initialTimestamp);
      if (!isNullOrUndefined(conversationEntity)) {
        if (isNonEmptyArray(conversationEntity.participating_user_ids())) {
          await this.addCreationMessage(conversationEntity, false, initialTimestamp, eventSource);
        }
        await this.updateParticipatingUserEntities(conversationEntity);
        this.proteusVerificationStateHandler.onConversationCreate(conversationEntity);
        await this.saveConversation(conversationEntity);
      }
      return conversationEntity;
    } catch (error: unknown) {
      const isNoChanges = isErrorWithType(error) && error.type === ConversationError.TYPE.NO_CHANGES;
      if (!isNoChanges) {
        throw error;
      }
    }
    return undefined;
  }

  private async onGroupCreation(
    conversationEntity: Conversation,
    eventJson: GroupCreationEvent,
  ): Promise<EntityObject> {
    const messageEntity = this.event_mapper.mapJsonEvent(eventJson, conversationEntity);
    if (messageEntity === undefined) {
      throw new ConversationError(
        ConversationError.TYPE.MESSAGE_NOT_FOUND,
        ConversationError.MESSAGE.MESSAGE_NOT_FOUND,
      );
    }
    const creatorId = conversationEntity.creator;
    const creatorDomain = conversationEntity.domain;
    const createdByParticipant = !isUndefined(
      conversationEntity.participating_user_ids().find(userId => {
        return matchQualifiedIds(userId, {domain: creatorDomain, id: creatorId});
      }),
    );
    const createdBySelfUser = conversationEntity.isCreatedBySelf();

    const creatorIsParticipant = createdByParticipant || createdBySelfUser;

    if (!creatorIsParticipant) {
      (messageEntity as MemberMessage).memberMessageType = SystemMessageType.CONVERSATION_RESUME;
    }

    const updatedMessageEntity = await this.updateMessageUserEntities(messageEntity);
    if (!isNullOrUndefined(conversationEntity) && !isNullOrUndefined(updatedMessageEntity)) {
      conversationEntity.addMessage(updatedMessageEntity);
    }

    return {conversationEntity, messageEntity: updatedMessageEntity};
  }

  /**
   * Users were added to a group conversation.
   *
   * @param conversationEntity Conversation to add users to
   * @param eventJson JSON data of 'conversation.member-join' event
   * @returns Resolves when the event was handled
   */
  private async onMemberJoin(
    conversationEntity: Conversation,
    eventJson: ConversationMemberJoinEvent,
  ): Promise<void | EntityObject> {
    // Ignore if we join a 1to1 conversation (accept a connection request)
    const connectionEntity = this.connectionRepository.getConnectionByConversationId(conversationEntity.qualifiedId);
    const isPendingConnection = connectionEntity?.isIncomingRequest();
    if (isPendingConnection === true) {
      return Promise.resolve();
    }

    const eventData = eventJson.data;
    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Self user is not available');
    }

    if (eventData.users !== undefined) {
      eventData.users.forEach(otherMember => {
        const otherId = otherMember.qualified_id ?? {domain: '', id: otherMember.id};
        const isSelfUser = matchQualifiedIds(otherId, selfUser);
        const isParticipatingUser = conversationEntity.participating_user_ids().some(participatingUser => {
          return matchQualifiedIds(participatingUser, otherMember.qualified_id ?? {domain: '', id: otherMember.id});
        });
        if (!isSelfUser && !isParticipatingUser) {
          conversationEntity.participating_user_ids.push({
            domain: otherMember.qualified_id?.domain ?? '',
            id: otherMember.id,
          });
        }
      });
    } else {
      const eventUserIds = eventData.user_ids ?? [];
      eventUserIds.forEach(userId => {
        const isSelfUser = userId === selfUser.id;
        const isParticipatingUser = conversationEntity.participating_user_ids().some(user => {
          return user.id === userId;
        });
        if (!isSelfUser && !isParticipatingUser) {
          conversationEntity.participating_user_ids.push({domain: '', id: userId});
        }
      });
    }

    const is1to1Conversation = conversationEntity.is1to1() || conversationEntity.isRequest();

    if (is1to1Conversation) {
      const otherUserId = conversationEntity.participating_user_ids()[0];
      if (!isNullOrUndefined(otherUserId)) {
        await this.resolve1To1Conversation(otherUserId, {isLiveUpdate: true});
      }
    }

    const containsSelfId = (eventData.user_ids ?? []).includes(selfUser.id);
    const containsSelfQualifiedId =
      eventData.users?.some(({qualified_id: qualifiedId}) => {
        return qualifiedId !== undefined && matchQualifiedIds(qualifiedId, selfUser.qualifiedId);
      }) ?? false;

    const selfUserJoins = containsSelfId || containsSelfQualifiedId;

    if (selfUserJoins) {
      conversationEntity.status(ConversationStatus.CURRENT_MEMBER);
      await this.conversationRoleRepository.updateConversationRoles(conversationEntity);
    }

    const updateSequence =
      selfUserJoins || connectionEntity?.isConnected() === true
        ? this.updateConversationFromBackend(conversationEntity)
        : Promise.resolve();

    const qualifiedUserIds =
      eventData.users !== undefined
        ? eventData.users
            .map(user => {
              return user.qualified_id;
            })
            .filter(isDefined)
        : (eventData.user_ids ?? []).map(userId => {
            return {domain: '', id: userId};
          });

    return updateSequence
      .then(() => {
        return this.updateParticipatingUserEntities(conversationEntity, false, true);
      })
      .then(() => {
        return this.addEventToConversation(conversationEntity, eventJson);
      })
      .then(({messageEntity}) => {
        this.proteusVerificationStateHandler.onMemberJoined(conversationEntity, qualifiedUserIds);
        return {conversationEntity, messageEntity};
      });
  }

  /**
   * Members of a group conversation were removed or left.
   *
   * @param conversationEntity Conversation to remove users from
   * @param eventJson JSON data of 'conversation.member-leave' event
   * @returns Resolves when the event was handled
   */
  private async onMemberLeave(
    conversationEntity: Conversation,
    eventJson: ConversationMemberLeaveEvent | TeamMemberLeaveEvent | MemberLeaveEvent,
  ): Promise<EntityObject | undefined> {
    const {data: eventData} = eventJson;
    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Self user is not available');
    }

    const removesSelfUser = eventData.user_ids.includes(selfUser.id);
    const initiatedBySelf = removesSelfUser && isSelfInitiatedConversationLeave(eventJson.from, selfUser.id);

    if (removesSelfUser) {
      conversationEntity.status(ConversationStatus.PAST_MEMBER);
      this.callingRepository.leaveCall(
        conversationEntity.qualifiedId,
        LEAVE_CALL_REASON.USER_IS_REMOVED_FROM_CONVERSATION,
      );

      if (selfUser.isTemporaryGuest()) {
        eventJson.from = selfUser.id;
      }

      if (isMLSCapableConversation(conversationEntity)) {
        await this.wipeMLSCapableConversation(conversationEntity);
      }
    } else {
      /**
       * @note We have to call pushClients -> setClientsForConv avs api whenever
       * someone is removed from the conversation in order to make conference calling
       * encryption keys rotate on involuntary participant leave.
       */
      await this.callingRepository.pushClients();
      // Update conversation roles (in case the removed user had some special role and it's not the self user)
      await this.conversationRoleRepository.updateConversationRoles(conversationEntity);
    }

    const {messageEntity} = await this.addEventToConversation(conversationEntity, eventJson);

    const usersToRemove = (messageEntity as MemberMessage).userEntities().filter(userEntity => {
      return !userEntity.isMe;
    });

    await this.clearUsersFromConversation(conversationEntity, usersToRemove);

    this.proteusVerificationStateHandler.onMemberLeft(conversationEntity);

    if (removesSelfUser) {
      amplify.publish(WebAppEvents.CONVERSATION.SELF_REMOVED, {
        qualifiedConversationId: conversationEntity.qualifiedId,
        initiatedBySelf,
      });
    }

    return {conversationEntity, messageEntity};
  }

  /**
   * Membership properties for a conversation were updated.
   *
   * @param conversationEntity Conversation entity that will be updated
   * @param eventJson JSON data of 'conversation.member-update' event
   * @returns Resolves when the event was handled
   */
  private async onMemberUpdate(
    conversationEntity: Conversation,
    eventJson: Pick<ConversationMemberUpdateEvent, 'data' | 'from'> & {conversation?: string},
  ): Promise<void> {
    const {conversation, data: eventData, from} = eventJson;
    const conversationId = {domain: '', id: conversation ?? '' /* TODO(federation) add domain on the sender side */};

    if (isNonEmptyString(eventData.conversation_role)) {
      // `from` is absent for backend/system-initiated role changes (e.g. `conversation.system.member-update`).
      await this.onConversationMemberRoleUpdated(conversationId, eventData, from ?? '');
      return;
    }

    const isBackendEvent = eventData.otr_archived_ref !== undefined || eventData.otr_muted_ref !== undefined;
    const inSelfConversation = this.conversationState.isSelfConversation(conversationId);
    if (!inSelfConversation && conversation !== undefined && !isBackendEvent) {
      this.logger.warn(
        `A conversation update message was not sent in the selfConversation. Skipping conversation update`,
      );
      return;
    }

    const selfUser = this.userState.self();
    const isFromSelf = selfUser === undefined || from === selfUser.id;
    if (!isFromSelf) {
      this.logger.warn(`A conversation update message was not sent by the self user. Skipping conversation update`);
      return;
    }

    const isActiveConversation = this.conversationState.isActiveConversation(conversationEntity);
    const nextConversationEntity = isActiveConversation ? this.getNextConversation(conversationEntity) : undefined;
    const previouslyArchived = conversationEntity.is_archived();

    ConversationMapper.updateSelfStatus(conversationEntity, eventData as Partial<SelfStatusUpdateDatabaseData>);

    const wasUnarchived = previouslyArchived && !conversationEntity.is_archived();
    if (wasUnarchived) {
      return this.fetchUsersAndEvents(conversationEntity);
    }

    if (conversationEntity.is_cleared()) {
      await this.clearConversationContent(conversationEntity, conversationEntity.cleared_timestamp());
    }

    if (isActiveConversation && conversationEntity.is_archived() && !isUndefined(nextConversationEntity)) {
      amplify.publish(WebAppEvents.CONVERSATION.SHOW, nextConversationEntity, {});
    }
  }

  /**
   * A member's conversation role was updated.
   *
   * @param conversationId Qualified id of the conversation the role update happened in
   * @param eventData Data of the 'conversation.member-update' event
   * @param from Id of the user who triggered the role update
   */
  private async onConversationMemberRoleUpdated(
    conversationId: QualifiedId,
    eventData: ConversationMemberUpdateEvent['data'],
    from: string,
  ): Promise<void> {
    const {target, qualified_target, conversation_role} = eventData;
    const userId = qualified_target ?? (isNonEmptyString(target) ? {domain: '', id: target} : undefined);
    const conversation = this.conversationState.conversations().find(conversation => {
      return matchQualifiedIds(conversation, conversationId);
    });

    if (isNullOrUndefined(conversation) || isNullOrUndefined(userId) || isNullOrUndefined(conversation_role)) {
      return;
    }

    let roles = conversation.roles();
    const previousRole = roles[userId.id];
    roles = {...roles, [userId.id]: conversation_role};
    conversation.roles(roles);

    // Show a system message to the user who just got promoted to group admin.
    // Only the promoted user receives this message (by design).
    const selfUser = this.userState.self();
    const isSelfTarget = !isNullOrUndefined(selfUser) && matchQualifiedIds(userId, selfUser.qualifiedId);
    const isPromotedToAdmin = conversation_role === DefaultRole.WIRE_ADMIN && previousRole !== DefaultRole.WIRE_ADMIN;
    if (isSelfTarget && isPromotedToAdmin) {
      const roleUpdateEvent = EventBuilder.buildMemberRoleUpdate(conversation, conversation_role, userId, from);
      await this.eventRepository.injectEvent(roleUpdateEvent, EventRepository.SOURCE.INJECTED);
    }
  }

  /**
   * An asset received in a conversation.
   *
   * @param conversationEntity Conversation to add the event to
   * @param event JSON data of 'conversation.asset-add'
   * @returns Resolves when the event was handled
   */
  private async onAssetAdd(
    conversationEntity: Conversation,
    event: AssetAddEvent,
  ): Promise<void | {conversationEntity: Conversation; messageEntity: Message}> {
    const selfUser = this.userState.self();
    if (selfUser === undefined) {
      throw new Error('Self user is not available');
    }

    const fromSelf = event.from === selfUser.id;

    const isRemoteFailure = !fromSelf && event.data.status === AssetTransferState.UPLOAD_FAILED;
    const isLocalCancel = fromSelf && event.data.reason === ProtobufAsset.NotUploaded.CANCELLED;

    if (isRemoteFailure || isLocalCancel) {
      /**
       * WEBAPP-6916: An unsuccessful asset upload triggers a removal of the original asset message in the `EventRepository`.
       * Thus the event timestamps need to get updated, so that the latest event timestamp is from the message which was send before the original message.
       *
       * Info: Since the `EventRepository` does not have a reference to the `ConversationRepository` we do that event update at this location.
       * A more fitting place would be the `AssetTransferState.UPLOAD_FAILED` case in `EventRepository._handleAssetUpdate`.
       *
       * Our assumption is that the `_handleAssetUpdate` function (invoked by `notificationsQueue.subscribe`) is executed before this function.
       */
      return conversationEntity.updateTimestamps(conversationEntity.getNewestMessage(), true);
    }

    if (!allowsAllFiles()) {
      const fileName = event.data.info?.name ?? '';
      const contentType = event.data.content_type;
      if (!isAllowedFile(fileName, contentType)) {
        // TODO(Federation): Update code once sending assets is implemented on the backend
        const user = await this.userRepository.getUserById({domain: '', id: event.from ?? ''});
        return this.injectFileTypeRestrictedMessage(
          conversationEntity,
          user,
          true,
          getFileExtensionOrName(fileName),
          event.id,
        );
      }
    }
    const {messageEntity} = await this.addEventToConversation(conversationEntity, event);
    const firstAsset = (messageEntity as ContentMessage).getFirstAsset();
    if (firstAsset === undefined) {
      return undefined;
    }
    if (firstAsset.isImage() || (firstAsset as FileAsset).status() === AssetTransferState.UPLOADED) {
      return {conversationEntity, messageEntity};
    }
  }

  /**
   * A hide message received in a conversation.
   *
   * @param conversationEntity Conversation to add the event to
   * @param eventJson JSON data of 'conversation.message-delete'
   * @returns Resolves when the event was handled
   */
  private onMessageDeleted(conversationEntity: Conversation, eventJson: DeleteEvent): Promise<number | void> {
    const {data: eventData, from, id: eventId, time} = eventJson;

    return this.messageRepository
      .getMessageInConversationById(conversationEntity, eventData.message_id)
      .then(deletedMessageEntity => {
        if (isTruthy(deletedMessageEntity.ephemeral_expires())) {
          return;
        }

        const isSameSender = from === deletedMessageEntity.from;
        if (!isSameSender) {
          throw new ConversationError(ConversationError.TYPE.WRONG_USER, ConversationError.MESSAGE.WRONG_USER);
        }

        const selfUser = this.userState.self();
        if (selfUser === undefined) {
          throw new Error('Self user is not available');
        }

        const isFromSelf = from === selfUser.id;
        if (!isFromSelf) {
          return this.addDeleteMessage(conversationEntity, eventId, time, deletedMessageEntity);
        }
      })
      .then(() => {
        return this.messageRepository.deleteMessageById(conversationEntity, eventData.message_id);
      })
      .catch((error: unknown) => {
        const isNotFound = isErrorWithType(error) && error.type === ConversationError.TYPE.MESSAGE_NOT_FOUND;
        if (!isNotFound) {
          this.logger.warn(`Failed to delete message for conversation '${conversationEntity.id}'`, {error});
          throw error;
        }
      });
  }

  /**
   * A hide message received in a conversation.
   *
   * @param eventJson JSON data of 'conversation.message-hidden'
   * @returns Resolves when the event was handled
   */
  private async onMessageHidden(eventJson: MessageHiddenEvent): Promise<number> {
    const {conversation, qualified_conversation, data: eventData, from} = eventJson;

    const conversationId = qualified_conversation ?? {id: conversation, domain: ''};
    try {
      const inSelfConversation = this.conversationState.isSelfConversation(conversationId);
      if (!inSelfConversation) {
        throw new ConversationError(
          ConversationError.TYPE.WRONG_CONVERSATION,
          ConversationError.MESSAGE.WRONG_CONVERSATION,
        );
      }

      const selfUser = this.userState.self();
      const isFromSelf = selfUser === undefined || from === selfUser.id;
      if (!isFromSelf) {
        throw new ConversationError(ConversationError.TYPE.WRONG_USER, ConversationError.MESSAGE.WRONG_USER);
      }
      const conversationEntity = await this.getConversationById(eventData.qualifiedConversationId);
      return await this.messageRepository.deleteMessageById(conversationEntity, eventData.message_id);
    } catch (error: unknown) {
      this.logger.warn(
        `Failed to delete message '${eventData.message_id}' for conversation '${eventData.qualifiedConversationId.id}'`,
        {error},
      );
      throw error;
    }
  }

  /**
   * Common logic for handling button selections (both actions and confirmations)
   *
   * @param conversationEntity Conversation containing the message
   * @param messageId ID of the message with the button
   * @param buttonId ID of the button that was selected
   * @returns Promise that resolves when the button selection has been processed
   */
  private async handleButtonSelection(
    conversationEntity: Conversation,
    messageId: string,
    buttonId: string,
  ): Promise<void> {
    try {
      const messageEntity = await this.messageRepository.getMessageInConversationById(conversationEntity, messageId);
      if (isNullOrUndefined(messageEntity) || !messageEntity.isComposite()) {
        const type = !isNullOrUndefined(messageEntity) ? messageEntity.type : 'unknown';

        this.logger.error(
          `Cannot react to '${type}' message '${messageId}' in conversation '${conversationEntity.id}'`,
        );
        throw new ConversationError(ConversationError.TYPE.WRONG_TYPE, ConversationError.MESSAGE.WRONG_TYPE);
      }
      const changes = messageEntity.getSelectionChange(buttonId);
      if (isObject(changes)) {
        await this.eventService.updateEventSequentially({primary_key: messageEntity.primary_key, ...changes});
      }
    } catch (error: unknown) {
      const isNotFound = isErrorWithType(error) && error.type === ConversationError.TYPE.MESSAGE_NOT_FOUND;
      if (!isNotFound) {
        const log = `Failed to handle reaction to message '${messageId}' in conversation '${conversationEntity.id}'`;
        this.logger.error(log, {error});
        throw error;
      }
    }
  }

  private async onButtonAction(conversationEntity: Conversation, eventJson: ButtonActionEvent): Promise<void> {
    const {messageId, buttonId} = eventJson.data;

    const shouldSkipSelectionFromOtherUser = conversationEntity.selfUser()?.id !== eventJson.from;
    if (shouldSkipSelectionFromOtherUser) {
      this.logger.warn(`Skipping button action from other user in conversation '${conversationEntity.id}'`);
      return;
    }

    await this.handleButtonSelection(conversationEntity, messageId, buttonId);
  }

  private async onButtonActionConfirmation(
    conversationEntity: Conversation,
    eventJson: ButtonActionConfirmationEvent,
  ): Promise<void> {
    const {messageId, buttonId} = eventJson.data;
    await this.handleButtonSelection(conversationEntity, messageId, buttonId);
  }

  /**
   * A conversation was renamed.
   *
   * @param conversationEntity Conversation entity that will be renamed
   * @param eventJson JSON data of 'conversation.rename' event
   * @returns Resolves when the event was handled
   */
  private async onRename(conversationEntity: Conversation, eventJson: ConversationRenameEvent): Promise<EntityObject> {
    const {messageEntity} = await this.addEventToConversation(conversationEntity, eventJson);
    ConversationMapper.updateProperties(conversationEntity, eventJson.data);
    return {conversationEntity, messageEntity};
  }

  /**
   * Conversation protocol was updated.
   *
   * @param conversation Conversation that has updated protocol
   * @param eventJson JSON data of 'conversation.protocol-update' event
   * @returns Resolves when the event was handled
   */
  private async onProtocolUpdate(
    conversation: Conversation,
    eventJson: ConversationProtocolUpdateEvent,
  ): Promise<void> {
    const updatedConversation = await this.refreshConversationProtocolProperties(conversation);
    await this.addEventToConversation(updatedConversation, eventJson);

    if (eventJson.data.protocol === CONVERSATION_PROTOCOL.MLS) {
      await this.handleConversationProtocolUpdatedToMLS(updatedConversation);
    }
  }

  private async handleConversationProtocolUpdatedToMLS(conversation: Conversation): Promise<void> {
    // If protocol was changed to mls and there was an ongoing call we need to inform a user about it.
    const ongoingCall = this.callingRepository.findCall(conversation.qualifiedId);
    if (isUndefined(ongoingCall) || !ongoingCall.isActive()) {
      return;
    }

    return this.injectMLSMigrationFinalisationOngoingCallMessage(conversation);
  }

  /**
   * User has received a welcome message in a conversation.
   *
   * @param conversationEntity Conversation entity user has received a welcome message in
   * @returns Resolves when the event was handled
   */
  private async onMLSWelcomeMessage(conversationEntity: Conversation): Promise<void> {
    // If we receive a welcome message in mls 1:1 conversation, we need to make sure proteus 1:1 is hidden (if it exists)

    if (conversationEntity.type() !== CONVERSATION_TYPE.ONE_TO_ONE || !isMLSConversation(conversationEntity)) {
      return;
    }

    const [otherUserId] = conversationEntity.participating_user_ids();

    if (isNullOrUndefined(otherUserId)) {
      return;
    }

    await this.resolve1To1Conversation(otherUserId);
  }

  /**
   * A user has reset an MLS Conversation.
   * This means group id and epoch have changed, so we need to
   * update the conversation to the latest group id and epoch.
   *
   * @param conversationEntity Conversation entity user has received a welcome message in
   * @returns Resolves when the event was handled
   */
  private async onMLSResetMessage(
    conversationEntity: Conversation,
    eventJson: ConversationMLSResetEvent,
  ): Promise<void> {
    try {
      this.logger.info(`Handling MLS reset event for conversation ${conversationEntity.id}`, {eventJson});
      if (!isMLSConversation(conversationEntity)) {
        this.logger.warn(
          `Received MLS reset event for a conversation that is not MLS capable: ${conversationEntity.id}`,
        );
        return;
      }

      const {new_group_id: newGroupId, group_id: oldGroupId} = eventJson.data;

      const conversationService = this.core.service?.conversation;
      const mlsService = this.core.service?.mls;

      if (isUndefined(conversationService) || isUndefined(mlsService)) {
        throw new Error('Conversation or Mls service is not available!');
      }

      await conversationService.wipeMLSConversation(oldGroupId);
      const existingConversation = await conversationService.mlsGroupExistsLocally(newGroupId);

      let epoch = 0;
      if (existingConversation) {
        const newEpoch: bigint = await mlsService.getEpoch(newGroupId);
        this.logger.info('An MLS conversation with the new group ID already exists fetched epoch from core crypto', {
          newEpoch,
        });
        epoch = Number(newEpoch);
      }

      const updatedConversation = ConversationMapper.updateProperties(conversationEntity, {
        epoch,
        groupId: newGroupId,
      });

      await this.saveConversationStateInDb(updatedConversation);

      this.logger.info(
        `Updated conversation group ID from ${oldGroupId} to ${newGroupId} for conversation ${conversationEntity.id} and set epoch to 0`,
      );
    } catch (error: unknown) {
      this.logger.error(`Failed to reset MLS conversation ${conversationEntity.id}`, {error});
    }
  }

  /**
   * A user started or stopped typing in a conversation.
   *
   * @param conversationEntity Conversation entity that will the user will be added to its active typing users
   * @param eventJson JSON data of 'conversation.typing' event
   * @returns Resolves when the event was handled
   */
  private async onTyping(
    conversationEntity: Conversation,
    eventJson: ConversationTypingEvent,
  ): Promise<ConversationOnlyResult> {
    const qualifiedUserId = eventJson.qualified_from ?? {domain: '', id: eventJson.from};
    const qualifiedUser = conversationEntity.participating_user_ets().find(user => {
      return matchQualifiedIds(user, qualifiedUserId);
    });

    if (isUndefined(qualifiedUser)) {
      this.logger.warn(`No sender user found for event of type ${eventJson.type}`);
      return {conversationEntity};
    }

    const conversationId = conversationEntity.id;
    const {addTypingUser, getTypingUser, removeTypingUser} = useTypingIndicatorState.getState();

    const oldUser = getTypingUser(qualifiedUser, conversationId);
    if (!isUndefined(oldUser)) {
      window.clearTimeout(oldUser.timerId);
    }

    if (eventJson.data.status === CONVERSATION_TYPING.STARTED) {
      const timerId = window.setTimeout(() => {
        removeTypingUser(qualifiedUser, conversationId);
      }, TYPING_TIMEOUT * typingTimeoutMultiplier); // 10000 * 6 => 1 minute

      const typingUser = {conversationId, user: qualifiedUser, timerId};

      addTypingUser(typingUser);
    }

    if (eventJson.data.status === CONVERSATION_TYPING.STOPPED) {
      removeTypingUser(qualifiedUser, conversationId);
    }

    return {conversationEntity};
  }

  /**
   * A conversation receipt mode was changed
   *
   * @param conversationEntity Conversation entity that will be renamed
   * @param eventJson JSON data of 'conversation.receipt-mode-update' event
   * @returns Resolves when the event was handled
   */
  private async onReceiptModeChanged(
    conversationEntity: Conversation,
    eventJson: ConversationReceiptModeUpdateEvent,
  ): Promise<EntityObject> {
    const {messageEntity} = await this.addEventToConversation(conversationEntity, eventJson);
    ConversationMapper.updateSelfStatus(conversationEntity, {receipt_mode: eventJson.data.receipt_mode});
    return {conversationEntity, messageEntity};
  }

  private async onAddPermissionChanged(
    conversationEntity: Conversation,
    eventJson: ConversationAddPermissionUpdateEvent,
  ): Promise<Conversation> {
    return ConversationMapper.updateProperties(conversationEntity, {
      conversationModerator: eventJson.data.add_permission,
    });
  }

  private readonly handleMessageExpiration = (messageEntity: ContentMessage): void => {
    amplify.publish(WebAppEvents.CONVERSATION.EPHEMERAL_MESSAGE_TIMEOUT, messageEntity);
    const shouldDeleteMessage = !messageEntity.user().isMe || messageEntity.isPing();
    if (shouldDeleteMessage) {
      // TODO(federation) map domain
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.getConversationById({domain: '', id: messageEntity.conversation_id}).then(conversationEntity => {
          const isPingFromSelf = messageEntity.user().isMe && messageEntity.isPing();
          const deleteForSelf = isPingFromSelf || conversationEntity.isSelfUserRemoved();
          if (deleteForSelf) {
            return this.messageRepository.deleteMessage(conversationEntity, messageEntity);
          }

          const selfUser = this.userState.self();
          if (selfUser === undefined) {
            throw new Error('Self user is not available');
          }

          const userIds = conversationEntity.isGroupOrChannel()
            ? [selfUser.qualifiedId, {domain: messageEntity.fromDomain ?? '', id: messageEntity.from}]
            : undefined;
          return this.messageRepository.deleteMessageForEveryone(conversationEntity, messageEntity, {
            optimisticRemoval: true,
            targetedUsers: userIds,
          });
        });
      });
    }
  };

  private async initMessageEntity(conversationEntity: Conversation, eventJson: IncomingEvent): Promise<Message> {
    const messageEntity = this.event_mapper.mapJsonEvent(eventJson, conversationEntity);
    if (messageEntity === undefined) {
      throw new ConversationError(
        ConversationError.TYPE.MESSAGE_NOT_FOUND,
        ConversationError.MESSAGE.MESSAGE_NOT_FOUND,
      );
    }
    return this.updateMessageUserEntities(messageEntity);
  }

  private async replaceMessageInConversation(
    conversationEntity: Conversation,
    eventId: string,
    newData: EventRecord,
  ): Promise<ContentMessage | undefined> {
    const originalMessage = conversationEntity?.getMessage(eventId);
    if (isUndefined(originalMessage)) {
      return undefined;
    }
    const replacedMessageEntity = await this.event_mapper.updateMessageEvent(
      originalMessage as ContentMessage,
      newData as WithSender<EventRecord>,
    );
    await this.ephemeralHandler.validateMessage(replacedMessageEntity);
    return replacedMessageEntity;
  }

  /**
   * A group has no eligible admins and will be automatically deleted by the backend.
   * Marks the conversation as a "ghost group" so the conversation list can warn about the upcoming deletion.
   */
  private async onAdminlessDeleteReminder(
    conversationEntity: Conversation,
    eventJson: IncomingEvent,
  ): Promise<EntityObject> {
    conversationEntity.isGhostGroup(true);
    return this.addEventToConversation(conversationEntity, eventJson);
  }

  /**
   * Convert a JSON event into an entity and add it to a given conversation.
   *
   * @param conversationEntity Conversation entity the event will be added to
   * @param eventJson Event data
   * @returns Promise that resolves with the message entity for the event
   */
  private async addEventToConversation(
    conversationEntity: Conversation,
    eventJson: IncomingEvent,
  ): Promise<EntityObject> {
    const messageEntity = await this.initMessageEntity(conversationEntity, eventJson);
    const wasAdded = conversationEntity.addMessage(messageEntity);
    if (wasAdded === true) {
      await this.ephemeralHandler.validateMessage(messageEntity as ContentMessage);
    }
    return {conversationEntity, messageEntity};
  }

  /**
   * Convert multiple JSON events into entities and validate them
   *
   * @param events Event data
   * @param conversationEntity Conversation entity the events will be added to
   * @returns Resolves with an array of mapped messages
   */
  private async validateMessages(
    events: EventRecord[],
    conversationEntity: Conversation,
    {offline}: {offline?: boolean} = {},
  ): Promise<ContentMessage[]> {
    const mappedEvents = await this.event_mapper.mapJsonEvents(events, conversationEntity);
    const updatedEvents = (await this.updateMessagesUserEntities(mappedEvents, {
      localOnly: offline,
    })) as ContentMessage[];
    const validatedMessages = (await this.ephemeralHandler.validateMessages(updatedEvents)) as ContentMessage[];
    return validatedMessages;
  }

  /**
   * Convert multiple JSON events into entities, validate and add them to a given conversation.
   *
   * @param events Event data
   * @param conversationEntity Conversation entity the events will be added to
   * @param prepend Should existing messages be prepended
   * @returns Resolves with an array of mapped messages
   */
  private async addEventsToConversation(
    events: EventRecord[],
    conversationEntity: Conversation,
    {prepend = true, offline}: {prepend?: boolean; offline?: boolean} = {},
  ): Promise<ContentMessage[]> {
    const validatedMessages = await this.validateMessages(events, conversationEntity, {offline});
    if (prepend && isNonEmptyArray(conversationEntity.messages())) {
      conversationEntity.prependMessages(validatedMessages);
    } else {
      conversationEntity.addMessages(validatedMessages);
    }
    return validatedMessages;
  }

  /**
   * Fetch all unread events and users of a conversation.
   *
   * @param conversationEntity Conversation fetch events and users for
   */
  private async fetchUsersAndEvents(conversationEntity: Conversation): Promise<void> {
    if (!conversationEntity.isLoadingMessages()) {
      await this.updateParticipatingUserEntities(conversationEntity);
      await this.getUnreadEvents(conversationEntity);
    }
  }

  private updateMessagesUserEntities(
    messageEntities: Message[],
    options: {localOnly?: boolean} = {},
  ): Promise<Message[]> {
    return Promise.all(
      messageEntities.map(messageEntity => {
        return this.updateMessageUserEntities(messageEntity, options);
      }),
    );
  }

  /**
   * Updates the user entities that are part of a message.
   *
   * @param messageEntity Message to be updated
   * @returns Resolves when users have been update
   */
  private async updateMessageUserEntities(
    messageEntity: Message,
    options: {localOnly?: boolean} = {},
  ): Promise<Message> {
    const userEntity = await this.userRepository.getUserById(
      {
        domain: messageEntity.fromDomain ?? '',
        id: messageEntity.from,
      },
      options,
    );
    messageEntity.user(userEntity);
    if (isMemberMessage(messageEntity) || objectHasOwn(messageEntity, 'userEntities')) {
      return this.userRepository
        .getUsersById((messageEntity as MemberMessage).userIds(), options)
        .then(userEntities => {
          (messageEntity as MemberMessage).userEntities(userEntities.toSorted(sortUsersByPriority));
          return messageEntity;
        });
    }
    return messageEntity;
  }

  /**
   * Delete messages from UI and database.
   *
   * @param conversationEntity Conversation that contains the message
   * @param timestamp Timestamp as upper bound which messages to remove
   */
  private deleteMessages(conversationEntity: Conversation, timestamp?: number): Promise<number> {
    conversationEntity.hasCreationMessage = false;

    const iso_date = isNumber(timestamp) && timestamp !== 0 ? new Date(timestamp).toISOString() : undefined;
    conversationEntity.removeMessages();
    return this.eventService.deleteEvents(conversationEntity.id, iso_date);
  }

  /**
   * Add delete message to conversation.
   *
   * @param conversationId ID of conversation
   * @param messageId ID of message
   * @param time ISO 8601 formatted time string
   * @param messageEntity Message to delete
   */
  public addDeleteMessage(conversation: Conversation, messageId: string, time: string, messageEntity: Message): void {
    const deleteEvent = EventBuilder.buildDelete(conversation, messageId, time, messageEntity);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.eventRepository.injectEvent(deleteEvent);
    });
  }

  //##############################################################################
  // Message updates
  //##############################################################################

  expectReadReceipt(conversationEntity: Conversation): boolean {
    if (!supportsReadReceipts(conversationEntity)) {
      return false;
    }

    if (conversationEntity.is1to1()) {
      return this.propertyRepository.receiptMode() === RECEIPT_MODE.ON;
    }

    if (isNonEmptyString(conversationEntity.teamId) && conversationEntity.isGroupOrChannel()) {
      return conversationEntity.receiptMode() === RECEIPT_MODE.ON;
    }

    return false;
  }

  public async cleanupEphemeralMessages(): Promise<void> {
    this.conversationState.conversations().forEach(conversationEntity => {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        const messages = (await this.eventService.loadEphemeralEvents(conversationEntity.id)) as EventRecord[];
        await this.validateMessages(messages, conversationEntity);
      });
    });
  }
}
