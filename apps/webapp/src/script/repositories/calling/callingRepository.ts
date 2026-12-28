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

import {createClock, type Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isFunction, isNan, isNonEmptyString, isNullOrUndefined, isTruthy, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import axios from 'axios';
import ko from 'knockout';
import {noop} from 'noop-esm';
import {Maybe} from 'true-myth';
import {objectEntries, objectFromEntries} from 'ts-extras';
import {container} from 'tsyringe';
import 'webrtc-adapter';
import {z} from 'zod';

import {
  AUDIO_STATE,
  CALL_TYPE,
  CONV_TYPE,
  ENV as AVS_ENV,
  ERROR,
  getAvsInstance,
  LOG_LEVEL,
  QUALITY,
  REASON,
  RESOLUTION,
  STATE as CALL_STATE,
  VIDEO_STATE,
  VSTREAMS,
  Wcall,
  WcallClient,
  WcallMember,
} from '@wireapp/avs';
import {AvsDebugger} from '@wireapp/avs-debugger';
import type {GenericMessage} from '@wireapp/protocol-messaging';

import {Call, SerializedConversationId} from './call';
import {
  getCallingMessageType,
  isCallGuestForwarder,
  isCallGuestsApiSupported,
  isConferenceSetupMessageType,
  isInvitationOfCall,
  isMessageTypeAcceptedFromCallGuest,
  isMessageTypeForCallGuests,
} from './callGuestRules';
import {appCallGuestState, type CallGuestState} from './callGuestState';
import {NetworkQualityInfo, NetworkQualityInfoSchema, UNKNOWN_NETWORK_QUALITY} from './calling.schema';
import {CallingEpochData} from './callingEpochCache';
import {callingSubscriptions} from './callingSubscriptionsHandler';
import type {CallMediaChoice} from './callMediaChoice';
import {CallingViewMode, CallState, MuteState} from './callState';
import {CALL_MESSAGE_TYPE} from './enum/callMessageType';
import {LEAVE_CALL_REASON} from './enum/leaveCallReason';
import {sanitizeInCallEmojis} from './inCallEmojis';
import {isIncomingSetupOffer, shouldRejectStaleIncomingRing} from './incomingCallInvite';
import {
  readStoredNetworkQualityInterval,
  saveNetworkQualityInterval,
  isNetworkQualityInterval,
  type NetworkQualityInterval,
} from './networkQualityInterval';
import {ClientId, Participant, UserId} from './participant';
import {updateParticipantNetworkStats} from './participantNetworkStats';
import {getAllowedSftOrigins, isAllowedSftUrl} from './sftUrl';

import type {CallConfigData} from '../../apiClient/account/callConfigData';
import {
  type CallGuest,
  conversationCallGuestAddDataSchema,
  conversationCallGuestRemoveDataSchema,
} from '../../apiClient/conversation/callGuest';
import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {QualifiedUserClients} from '../../apiClient/conversation/qualifiedUserClients';
import {SUBCONVERSATION_ID} from '../../apiClient/conversation/subconversation';
import {
  CONVERSATION_EVENT,
  type ConversationCallGuestAddEvent,
  type ConversationCallGuestRemoveEvent,
} from '../../apiClient/event/conversationEvent';
import {CONVERSATION_PROTOCOL, FEATURE_KEY} from '../../apiClient/team/feature/featureList.types';
import type {WebappProperties} from '../../apiClient/user/data/userPropertiesSetData';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {Runtime} from '../../commons/util/runtime';
import {showNoAudioInputModal, showNoCameraModal} from '../../components/calling/devicePermissionModals';
import {useCallAlertState} from '../../components/calling/useCallAlertState';
import {PrimaryModal} from '../../components/modals/primaryModal';
import {CALL_QUALITY_FEEDBACK_KEY} from '../../components/modals/qualityFeedbackModal/constants';
import {RatingListLabel} from '../../components/modals/qualityFeedbackModal/typings';
import {Config} from '../../config';
import {MessageSendingState} from '../../core/conversation/message/message.types';
import * as MessageBuilder from '../../core/conversation/message/messageBuilder';
import {flattenUserMap} from '../../core/conversation/message/userClientsUtil';
import {
  SubconversationEpochInfoMember,
  SubconversationService,
} from '../../core/conversation/subconversationService/subconversationService';
import {constructFullyQualifiedClientId} from '../../core/util/fullyQualifiedClientIdUtils';
import {TaskScheduler} from '../../core/util/taskScheduler/taskScheduler';
import {NoAudioInputError} from '../../error/noAudioInputError';
import {useActiveWindowState} from '../../hooks/useActiveWindow';
import type {Logger} from '../../logger/logger';
import {APIClient} from '../../service/apiClientSingleton';
import {Core} from '../../service/coreSingleton';
import type {ServerTimeHandler} from '../../time/serverTimeHandler';
import {flatten} from '../../util/arrayUtil';
import {calculateChildWindowPosition} from '../../util/dom/caculateChildWindowPosition';
import {isDetachedCallingFeatureEnabled} from '../../util/isDetachedCallingFeatureEnabled';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {getLogger} from '../../util/logger';
import {captureModalFocusContext} from '../../util/modalFocusUtil';
import {roundLogarithmic} from '../../util/numberUtil';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {copyStyles} from '../../util/renderElement';
import {TIME_IN_MILLIS} from '../../util/timeUtil';
import {toError} from '../../util/toError';
import {createUuid} from '../../util/uuid';
import {Warnings} from '../../viewModel/warningsContainer';
import {WebAppEvents} from '../../webAppEvents';
import {isMLSConversation, MLSConversation} from '../conversation/conversationSelectors';
import {ConversationState} from '../conversation/conversationState';
import {ConversationVerificationState} from '../conversation/conversationVerificationState';
import {EventBuilder} from '../conversation/eventBuilder/eventBuilder';
import {CONSENT_TYPE, MessageRepository, MessageSendingOptions} from '../conversation/messageRepository';
import {Conversation} from '../entity/conversation';
import type {User} from '../entity/user/user';
import {CallingEvent} from '../event/callingEvent';
import {EventRepository} from '../event/eventRepository';
import {EventSource} from '../event/eventSource';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {BackgroundEffectsHandler} from '../media/backgroundEffectsHandler';
import type {MediaDevicesHandler} from '../media/mediaDevicesHandler';
import type {MediaStreamHandler} from '../media/mediaStreamHandler';
import {MediaType} from '../media/mediaType';
import {backgroundEffectsStore, BackgroundEffectsQuality} from '../media/useBackgroundEffectsStore';
import type {BackgroundEffectSelection, BackgroundSource} from '../media/videoBackgroundEffects';
import {TeamState} from '../team/teamState';
import {EventName} from '../tracking/eventName';
import * as trackingHelpers from '../tracking/helpers';
import {Segmentation} from '../tracking/segmentation';
import {isTelemetryEnabledAtCurrentEnvironment} from '../tracking/telemetry.helpers';
import type {UserRepository} from '../user/userRepository';

type DetachedExternalLinksCleanup = () => void;
type CallingRepositoryConfig = {
  DEFAULT_CONFIG_TTL: number;
  MAX_FIREFOX_TURN_COUNT: number;
};
type CallingStats = {
  stats: RTCStatsReport;
  userid: string;
};
type AvsInstances = {wCall: Wcall; wUser: number};
type ModalFocusCallback = () => void;
type ModalFocusRestoration = (additionalCallback?: ModalFocusCallback) => ModalFocusCallback;
type ModalContainerAndRestoreFocus = {
  container: HTMLElement | undefined;
  restoreFocusCallback: ModalFocusRestoration;
};

const emojiTimeoutInSeconds = 4;
const secondsPerMinute = 60;
const minutesPerHour = 60;
const callConfigurationPollingIntervalInMinutes = 15;
const maximumHighResolutionParticipants = 2;
const callStateUpdateDelayInMilliseconds = 500;
const millisecondsPerSecond = 1000;
const emojiHorizontalRangeInPixels = 500;
const callParticipantTimeoutInMinutes = 3;
const screenShareDurationBucketInSeconds = 5;
const screenShareDurationBucketInMilliseconds = TIME_IN_MILLIS.SECOND * screenShareDurationBucketInSeconds;
const conversationStatisticsRoundingFactor = 6;
/** How long an invitation into a call (as call guest) rings before it is dropped */
const callGuestRingTimeoutInSeconds = 45;
/** How long a call guest waits for the call to be announced in the subconversation after joining it */
const callGuestJoinTimeoutInSeconds = 30;
/** Longest delay a browser timer supports */
const maxTimerDelayInMilliseconds = 2_147_483_647;
/** Margin after the expiry of an invitation before the guests are synced again */
const callGuestExpiryMarginInMilliseconds = TIME_IN_MILLIS.SECOND;

const avsLogger = getLogger('avs');
const AVS_BROWSER_SLEEP_MODE_DETECTION_TIME = 3000;

export interface MediaStreamQuery {
  audio?: boolean;
  camera?: boolean;
  screen?: boolean;
}

export type QualifiedWcallMember = Omit<WcallMember, 'userid'> & {
  userId: QualifiedId;
};

interface SendMessageTarget {
  clients: WcallClient[];
}

interface ActiveSpeaker {
  audio_level: number;
  audio_level_now: number;
  clientid: string;
  userid: string;
}

interface ActiveSpeakers {
  audio_levels: ActiveSpeaker[];
}

type Clients = {clientid: string; userid: string}[];

enum CALL_DIRECTION {
  INCOMING = 'incoming',
  OUTGOING = 'outgoing',
}

type SubconversationData = {
  epoch: number;
  secretKey: string;
  members: SubconversationEpochInfoMember[];
};

/**
 * A call the self user was invited into as call guest.
 * - ringing: the invitation rings, nothing was joined yet
 * - joining: accepted, the conference subconversation is being joined
 * - awaitingCall: joined, waiting for a member to announce the call in the subconversation
 * - joined: the call is known by AVS and was answered
 */
type CallGuestSession = {
  readonly call: Call;
  phase: 'ringing' | 'joining' | 'awaitingCall' | 'joined';
  callType: CALL_TYPE;
  /** AVS reported the call while the subconversation was still being joined */
  hasIncomingCall: boolean;
  /** Whether the backend should be told that the self user is no longer a guest when the call ends */
  shouldLeaveGuestList: boolean;
  timeout?: number;
};

export const setupDetachedWindowExternalLinksClick = (
  detachedWindow: Window,
  openerWindow: Window,
): DetachedExternalLinksCleanup => {
  if (!Runtime.isDesktopApp()) {
    return noop;
  }

  const handleClick = (event: MouseEvent): void => {
    const anchor = (event.target as HTMLElement).closest('a');
    if (anchor?.target === '_blank' && isNonEmptyString(anchor.href)) {
      event.preventDefault();
      openerWindow.open(anchor.href);
    }
  };

  detachedWindow.document.addEventListener('click', handleClick, true);
  return () => {
    return detachedWindow.document.removeEventListener('click', handleClick, true);
  };
};

function getEffectiveCallingConfig(callingConfig: CallConfigData, useStagingSft: boolean): CallConfigData {
  if (!useStagingSft) {
    return callingConfig;
  }

  return {
    ...callingConfig,
    sft_servers: [{urls: ['https://sft.calling-staging-v01.zinfra.io']}],
    sft_servers_all: [
      {
        urls: ['https://sft.calling-staging-v01.zinfra.io/sfts/sftd-0'],
      },
      {
        urls: ['https://sft.calling-staging-v01.zinfra.io/sfts/sftd-1'],
      },
    ],
  };
}

type SFTRequestCallback = (
  requestContext: number,
  requestUrl: string,
  requestBody: string,
  requestBodyLength: number,
  sftRequestMetadata: number,
) => number;

export class CallingRepository {
  public readonly networkQualityIntervalSeconds = ko.observable<NetworkQualityInterval>(
    readStoredNetworkQualityInterval(),
  );
  private readonly networkQualityHandler: Parameters<Wcall['setNetworkQualityHandler']>[1] = (
    conversationId,
    userId,
    clientId,
    quality,
  ) => {
    if (this.networkQualityIntervalSeconds() !== 0) {
      this.updateCallQuality(conversationId, userId, clientId, quality);
    }
  };

  public setNetworkQualityIntervalSeconds(interval: NetworkQualityInterval): void {
    if (!isNetworkQualityInterval(interval)) {
      throw new Error('Unsupported network quality interval');
    }
    if (interval === this.networkQualityIntervalSeconds()) {
      return;
    }
    if (!isUndefined(this.wCall) && this.wUser !== 0) {
      const result = this.wCall.setNetworkQualityHandler(this.wUser, this.networkQualityHandler, interval, 0);
      if (result !== 0) {
        this.logger.warn('Cannot update AVS network quality interval', {result});
        throw new Error('Could not change the statistics interval. Please try again.');
      }
    }
    this.networkQualityIntervalSeconds(interval);
    saveNetworkQualityInterval(interval);
    if (interval === 0) {
      this.callState.calls().forEach(call => {
        call.participants().forEach(participant => {
          participant.pauseNetworkStats();
        });
      });
    }
  }
  private readonly pendingCallSetups = new WeakSet<Call>();
  private readonly acceptVersionWarning: (conversationId: QualifiedId) => void;
  private readonly callLog: string[];
  private readonly logger: Logger;
  private readonly avsLogger = avsLogger;
  private avsVersion: number = 0;
  private incomingCallCallback: (call: Call) => void;
  private isReady: boolean = false;
  /** will cache the query to media stream (in order to avoid asking the system for streams multiple times when we have multiple peers) */
  private mediaStreamQuery?: Promise<MediaStream>;
  private selfClientId: ClientId | null = null;
  private selfUser: User | null = null;
  private wCall?: Wcall;
  private wUser: number = 0;
  private connectionTest?: {id: string; closed?: boolean; stream?: MediaStream};

  readonly startConnectionTest = async (
    onProgress?: Parameters<Wcall['runConnectionTest']>[1],
  ): ReturnType<Wcall['runConnectionTest']> => {
    const avs = this.wCall;
    if (
      isUndefined(avs) ||
      !isFunction(avs.runConnectionTest) ||
      this.wUser === 0 ||
      isNullOrUndefined(this.selfUser) ||
      !isNonEmptyString(this.selfClientId)
    ) {
      throw new Error('AVS connection testing is unavailable');
    }
    if (!isUndefined(this.connectionTest)) {
      throw new Error('An AVS connection test is already running');
    }

    const id = `avs-connection-test:${this.serializeQualifiedId(this.selfUser.qualifiedId)}:${this.selfClientId}`;
    const connectionTest = {id};
    this.connectionTest = connectionTest;
    try {
      return await avs.runConnectionTest(this.wUser, onProgress);
    } finally {
      if (this.connectionTest === connectionTest) {
        this.stopConnectionTestMedia(this.connectionTest);
        this.connectionTest = undefined;
      }
    }
  };

  private stopConnectionTestMedia(connectionTest: NonNullable<CallingRepository['connectionTest']>): void {
    connectionTest.closed = true;
    connectionTest.stream?.getTracks().forEach(track => {
      track.stop();
    });
    connectionTest.stream = undefined;
  }

  readonly startScanTest = async (): ReturnType<Wcall['scanTest']> => {
    const avs = this.wCall;
    if (isUndefined(avs) || !isFunction(avs.scanTest) || this.wUser === 0) {
      throw new Error('AVS scan testing is unavailable');
    }
    return avs.scanTest(this.wUser);
  };
  private nextMuteState: MuteState = MuteState.SELF_MUTED;
  private isConferenceCallingSupported = false;
  private isOnAvsStagingSft = false;
  private allowedSftOrigins: ReadonlySet<string> = new Set();
  private readonly incomingSetupReceivedAtByConversation = new Map<SerializedConversationId, number>();
  /** Calls the self user was invited into as call guest, by serialized conversation id */
  private readonly callGuestSessions = new Map<string, CallGuestSession>();
  /** Latest CONFSTART/CONFCHECK seen in a 1:1 conference the self user takes part in, relayed to new call guests */
  private readonly lastConferenceSetupPayloads = new Map<string, string>();
  /** Clients of call guests that are in the conference subconversation of a 1:1 call */
  private readonly callGuestClientsInSubconversation = new Map<string, ReadonlySet<string>>();
  /** Among the clients of call guests in the subconversation, those the conference announcement was relayed to */
  private readonly callGuestClientsWithConferenceSetup = new Map<string, ReadonlySet<string>>();
  /** Server time at which the current 1:1 call started, when this client knows it (it started the call) */
  private readonly callStartTimes = new Map<string, number>();
  /** Timers syncing the call guests again once the next invitation expires */
  private readonly callGuestExpiryTimers = new Map<string, number>();

  static EMOJI_TIME_OUT_DURATION = TIME_IN_MILLIS.SECOND * emojiTimeoutInSeconds;

  /**
   * Keeps track of the size of the avs log once the webapp is initiated. This allows detecting meaningless avs logs (logs that have a length equal to the length when the webapp was initiated)
   */
  private avsInitLogLength: number = 0;
  private isSoftLock = false;

  onChooseScreen: (deviceId: string) => void;

  static get CONFIG(): CallingRepositoryConfig {
    return {
      DEFAULT_CONFIG_TTL: secondsPerMinute * minutesPerHour, // 60 minutes in seconds
      MAX_FIREFOX_TURN_COUNT: 3,
    };
  }

  constructor(
    private readonly messageRepository: MessageRepository,
    private readonly eventRepository: EventRepository,
    private readonly userRepository: UserRepository,
    private readonly mediaStreamHandler: MediaStreamHandler,
    private readonly mediaDevicesHandler: MediaDevicesHandler,
    private readonly serverTimeHandler: ServerTimeHandler,
    private readonly backgroundEffectsHandler: BackgroundEffectsHandler,
    private readonly translate: Translate,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
    private readonly apiClient = container.resolve(APIClient),
    private readonly conversationState = container.resolve(ConversationState),
    private readonly callState = container.resolve(CallState),
    private readonly teamState = container.resolve(TeamState),
    private readonly core = container.resolve(Core),
    private readonly sftHttpClient: Pick<typeof axios, 'post'> = axios,
    private readonly clock: Clock = apiClient.clock ?? createClock(),
    private readonly callGuestState: CallGuestState = appCallGuestState,
  ) {
    this.logger = getLogger('CallingRepository');
    this.incomingCallCallback = noop;
    this.callLog = [];

    /** {<userId>: <isVerified>} */
    let callParticipants: Record<string, boolean> = {};
    ko.computed(() => {
      const activeCall = this.callState.joinedCall();
      if (isUndefined(activeCall)) {
        callParticipants = {};
        return;
      }

      for (const participant of activeCall.participants()) {
        const wasVerified = callParticipants[participant.user.id];
        const isVerified = participant.user.is_verified();

        callParticipants[participant.user.id] = isVerified;

        if (wasVerified && !isVerified) {
          this.leaveCallOnUnverified(participant.user.qualifiedId);
          return;
        }
      }
    });

    // abort call while conversation is degraded
    ko.computed(() => {
      const call = this.callState.joinedCall();

      if (isUndefined(call)) {
        return;
      }

      const activeConversation = call.conversation;

      const isDegraded = activeConversation.mlsVerificationState() === ConversationVerificationState.DEGRADED;

      if (isDegraded) {
        this.abortCall(activeConversation.qualifiedId, LEAVE_CALL_REASON.CONVERSATION_DEGRADED);

        const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();

        const modalOptions = {
          primaryAction: {
            text: this.translate('conversation.E2EIOk'),
          },
          text: {
            message: this.translate('conversation.E2EIGroupCallDisconnected'),
            title: this.translate('conversation.E2EIConversationNoLongerVerified'),
          },
          close: restoreFocusCallback(),
          container,
        };

        PrimaryModal.show(
          PrimaryModal.type.ACKNOWLEDGE,
          modalOptions,
          `degraded-${activeConversation.id}`,
          this.translate,
        );
      }
    });

    this.acceptVersionWarning = (conversationId: QualifiedId) => {
      this.callState.acceptedVersionWarnings.push(conversationId);
      window.setTimeout(() => {
        return this.callState.acceptedVersionWarnings.remove(conversationId);
      }, TIME_IN_MILLIS.MINUTE * callConfigurationPollingIntervalInMinutes);
    };

    this.subscribeToEvents();

    this.onChooseScreen = noop;

    // Request the video streams whenever the mode changes to active speaker
    ko.computed(() => {
      const call = this.callState.joinedCall();
      if (isUndefined(call)) {
        return;
      }
      const isSpeakersViewActive = this.callState.isSpeakersViewActive();
      if (isSpeakersViewActive) {
        const videoQuality =
          call.activeSpeakers().length > maximumHighResolutionParticipants ? RESOLUTION.LOW : RESOLUTION.HIGH;

        const speakers = call.activeSpeakers();
        speakers.forEach(speaker => {
          speaker.setTemporarilyVideoScreenOff();
        });

        this.requestVideoStreams(call.conversation.qualifiedId, speakers, videoQuality);
      }
    });

    // Request the video streams whenever toggle display maximised Participant.
    ko.computed(() => {
      const call = this.callState.joinedCall();
      if (isUndefined(call)) {
        return;
      }
      const maximizedParticipant = call.maximizedParticipant();
      if (maximizedParticipant !== null) {
        maximizedParticipant.setTemporarilyVideoScreenOff();
        this.requestVideoStreams(call.conversation.qualifiedId, [maximizedParticipant], RESOLUTION.HIGH);
      } else {
        this.requestCurrentPageVideoStreams(call);
      }
    });
  }

  get subconversationService(): SubconversationService {
    const subconversationService = this.core.service?.subconversation;
    if (isUndefined(subconversationService)) {
      throw new Error('SubconversationService was not initialised');
    }

    return subconversationService;
  }

  readonly toggleCbrEncoding = (vbrEnabled: boolean): void => {
    if (!Config.getConfig().FEATURE.ENFORCE_CONSTANT_BITRATE) {
      this.callState.cbrEncoding(vbrEnabled ? 0 : 1);
    }
  };

  /**
   * Switches the video background effect for the self participant in the active call.
   *
   * This method:
   * 1. Stores the effect as the preferred background effect
   * 2. Applies the effect to the participant's video stream
   * 3. Replaces the media source with the processed stream if successfully applied
   *
   * If no active call exists or no video feed is available, only updates the
   * participant's effect observable without applying processing. For 'none' effect,
   * switches back to the original video feed.
   *
   * @param effect - Background effect to apply ('none', 'blur', 'virtual', or 'custom').
   * @param customBackground - Optional custom background source for 'custom' effect type.
   * @returns Promise that resolves when the effect switch is complete.
   */
  public async switchVideoBackgroundEffect(
    effect: BackgroundEffectSelection,
    customBackground?: BackgroundSource,
  ): Promise<void> {
    this.backgroundEffectsHandler.setPreferredBackgroundEffect(effect, customBackground);

    const activeCall = this.callState.joinedCall();
    if (isUndefined(activeCall)) {
      return;
    }

    const selfParticipant = activeCall.getSelfParticipant();
    const originalVideoStream = selfParticipant.videoStream();

    if (isUndefined(originalVideoStream) || selfParticipant.sharesScreen()) {
      return;
    }

    await this.applyCurrentBackgroundEffectOnSelfParticipant(originalVideoStream, true);
  }

  public setBackgroundEffectsQualityTier(quality: BackgroundEffectsQuality): void {
    this.backgroundEffectsHandler.setQualityTier(quality);
  }

  public getBackgroundEffectsHandler(): BackgroundEffectsHandler {
    return this.backgroundEffectsHandler;
  }

  private async applyCurrentBackgroundEffectOnSelfParticipant(
    stream: MediaStream,
    changeAvsSendingMediaSource = false,
    call?: Call,
  ): Promise<MediaStream | void> {
    // joinedCall() only exists once media is established. Join can request the camera earlier.
    const activeCall = call ?? this.callState.joinedCall();

    if (isUndefined(activeCall)) {
      this.logger.warn('No active call exists to apply background effects');
      return;
    }

    const selfParticipant = activeCall.getSelfParticipant();

    if (selfParticipant.sharesScreen()) {
      this.logger.warn('Background effects are not applied while screen sharing');
      return;
    }

    const hasVideo = stream.getVideoTracks().some(track => {
      return track.readyState === 'live';
    });

    if (!hasVideo) {
      selfParticipant.updateMediaStream(stream, true);
      return stream;
    }

    /*
     * switchVideoBackgroundEffect passes the already assigned original stream.
     * In that case we must not assign it again because updateMediaStream(..., true)
     * could stop or release the same stream.
     */
    const originalStreamChanged = selfParticipant.videoStream() !== stream;

    const previousProcessedStream = selfParticipant.processedVideoStream();

    if (!this.backgroundEffectsHandler.isBackgroundEffectEnabled()) {
      if (originalStreamChanged) {
        selfParticipant.updateMediaStream(stream, true);
      }

      selfParticipant.processedVideoStream(undefined);

      if (changeAvsSendingMediaSource) {
        this.changeMediaSource(stream, MediaType.VIDEO, false, activeCall);
      }

      previousProcessedStream?.release();

      this.logger.info('Background effect disabled. Using original video stream.');

      return stream;
    }

    /*
     * Prepare the processed stream before exposing the new original stream
     * to the participant.
     */
    const {applied, media} = await this.backgroundEffectsHandler.applyBackgroundEffect(stream);

    if (!applied) {
      if (originalStreamChanged) {
        selfParticipant.updateMediaStream(stream, true);
      }

      selfParticipant.processedVideoStream(undefined);

      if (changeAvsSendingMediaSource) {
        this.changeMediaSource(stream, MediaType.VIDEO, false, activeCall);
      }

      previousProcessedStream?.release();

      this.logger.warn('Background effect could not be applied. Using original video stream.');

      return stream;
    }

    /*
     * Important:
     * updateMediaStream must happen before processedVideoStream(media).
     *
     * updateMediaStream may clear or release the participant's processed stream.
     */
    if (originalStreamChanged) {
      selfParticipant.updateMediaStream(stream, true);
    }

    selfParticipant.processedVideoStream(media);

    if (changeAvsSendingMediaSource) {
      this.changeMediaSource(media.stream, MediaType.VIDEO, false, activeCall);
    }

    if (previousProcessedStream !== media) {
      previousProcessedStream?.release();
    }

    this.logger.info('Background effect applied to self participant.');

    return media.stream;
  }

  getStats(conversationId: QualifiedId): Promise<CallingStats[]> | undefined {
    return this.wCall?.getStats(this.serializeQualifiedId(conversationId));
  }

  setSoftLock(value: boolean): void {
    this.isSoftLock = value;
  }

  async initAvs(selfUser: User, clientId: ClientId): Promise<AvsInstances> {
    this.selfUser = selfUser;
    this.selfClientId = clientId;
    this.callGuestState.isSupportedByBackend(isCallGuestsApiSupported(this.core.backendFeatures.version));
    const callingInstance = await getAvsInstance();
    this.logger.info('AVS loaded', {version: Config.getConfig().AVS_VERSION});

    this.wCall = this.configureCallingApi(callingInstance);
    this.wUser = this.createWUser(this.wCall, this.serializeQualifiedId(this.selfUser.qualifiedId), clientId);

    this.mediaDevicesHandler.setOnMediaDevicesRefreshHandler(this.onMediaDevicesRefresh);

    return {wCall: this.wCall, wUser: this.wUser};
  }

  private onMediaDevicesRefresh = (): void => {
    const activeCall = this.callState.joinedCall();

    if (isUndefined(activeCall)) {
      return;
    }

    const selfParticipant = activeCall.getSelfParticipant();

    if (!selfParticipant.isMuted()) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.refreshAudioInput();
      });
    }

    if (selfParticipant.isSendingVideo()) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.refreshVideoInput();
      });
    }
  };

  setReady(): void {
    this.isReady = true;
    this.avsInitLogLength = this.callLog.length;
  }

  private configureCallingApi(wCall: Wcall): Wcall {
    wCall.setLogHandler(this.avsLogHandler);

    const avsEnv = Runtime.isFirefox() || Runtime.isSafari() ? AVS_ENV.FIREFOX : AVS_ENV.DEFAULT;
    wCall.init(avsEnv);
    wCall.setUserMediaHandler(this.getCallMediaStream);
    wCall.setAudioStreamHandler(this.updateCallAudioStreams);
    wCall.setVideoStreamHandler(this.updateParticipantVideoStream);
    this.isConferenceCallingSupported = wCall.isConferenceCallingSupported();
    let last = Date.now();
    setInterval(() => {
      // When the app enters sleep mode, no JavaScript is executed and the timer stops. We then determine this by
      // calculating the time difference.
      const now = Date.now();
      const diff = now - last;

      // Inform AVS that the app was in sleep mode. This recalibrates the timers within AVS
      if (diff > AVS_BROWSER_SLEEP_MODE_DETECTION_TIME) {
        // Only notify AVS once a valid user identifier has been assigned.
        const userId = this.wUser;
        if (userId !== 0 && !isNan(userId)) {
          try {
            wCall.setBackground(this.wUser, 0);
          } catch (error: unknown) {
            this.logger.warn('Informed AVS about background mode failed.', {error});
          }
        } else {
          this.logger.warn('Skipping AVS background notification because AVS user ID is not initialized.');
        }
      }

      wCall.poll();
      last = now;
    }, callStateUpdateDelayInMilliseconds);

    return wCall;
  }

  private readonly avsLogHandler = (level: LOG_LEVEL, message: string, error: Error | unknown): void => {
    const logLevels: Record<LOG_LEVEL, string> = {
      [LOG_LEVEL.DEBUG]: 'DEBUG',
      [LOG_LEVEL.INFO]: 'INFO ',
      [LOG_LEVEL.WARN]: 'WARN ',
      [LOG_LEVEL.ERROR]: 'ERROR',
    };
    const logFunctions: Readonly<Record<LOG_LEVEL, Logger['info']>> = {
      [LOG_LEVEL.DEBUG]: this.avsLogger.debug,
      [LOG_LEVEL.INFO]: this.avsLogger.info,
      [LOG_LEVEL.WARN]: this.avsLogger.warn,
      [LOG_LEVEL.ERROR]: this.avsLogger.error,
    };
    const trimmedMessage = message.trim();
    if (isUndefined(error)) {
      logFunctions[level](trimmedMessage);
    } else {
      logFunctions[level](trimmedMessage, {error});
    }
    this.callLog.push(`${new Date().toISOString()} [${logLevels[level]}] ${trimmedMessage}`);
  };

  private createWUser(wCall: Wcall, selfUserId: string, selfClientId: string): number {
    const wUser = wCall.create(
      selfUserId,
      selfClientId,
      this.setAvsVersion, // `readyh`,
      this.sendMessage, // `sendh`,
      this.sendSFTRequest, // `sfth`
      this.incomingCall, // `incomingh`,
      this.handleMissedCall, // `missedh`,
      noop, // `answer
      noop, // `estabh`,
      this.callClosed, // `closeh`,
      this.metricsReceived, // `metricsh`,
      this.requestConfig, // `cfg_reqh`,
      this.audioCbrChanged, // `acbrh`,
      this.videoStateChanged, // `vstateh`,
    );
    const networkQualityResult = wCall.setNetworkQualityHandler(
      wUser,
      this.networkQualityHandler,
      this.networkQualityIntervalSeconds(),
      0,
    );
    if (networkQualityResult !== 0) {
      this.logger.warn('Cannot register AVS network quality handler', {result: networkQualityResult});
    }
    wCall.setMuteHandler(wUser, this.updateMuteState);
    wCall.setStateHandler(wUser, this.updateCallState);
    wCall.setParticipantChangedHandler(wUser, this.handleCallParticipantChanges);
    wCall.setReqClientsHandler(wUser, this.requestClients);
    wCall.setReqNewEpochHandler(wUser, this.requestNewEpoch);
    wCall.setActiveSpeakerHandler(wUser, this.updateActiveSpeakers);

    // Set AVS to notification processing "blocking" mode on startup so that old calls will be ignored.
    // Passing 1 enables this notification blocking mode (0 would disable it). This mode is terminated
    // by the web app via the corresponding NOTIFICATION_HANDLING_STATE event.
    wCall.processNotifications(wUser, 1);

    return wUser;
  }

  private readonly handleMissedCall = (conversationId: string, timestamp: number, userId: string): void => {
    const callDuration = 0;
    const parsedConversationId = this.parseQualifiedId(conversationId);
    // Prefer the original caller captured when the call started ringing
    // (call.initiator = AVS SETUP sender) over the `missedh` userId, which
    // is the sender of the missed-trigger message and usually not the
    // caller. Falls back when no Call exists locally (e.g. the app
    // cold-launched straight into a missed call).
    const callerId = this.findCall(parsedConversationId)?.initiator ?? this.parseQualifiedId(userId);
    this.injectDeactivateEvent(
      parsedConversationId,
      callerId,
      callDuration,
      REASON.CANCELED,
      new Date(timestamp * millisecondsPerSecond).toISOString(),
      EventSource.INJECTED,
    );
  };

  private readonly updateMuteState = (isMuted: number): void => {
    const activeStates = [CALL_STATE.MEDIA_ESTAB, CALL_STATE.ANSWERED, CALL_STATE.OUTGOING];
    const activeCall = this.callState.calls().find(call => {
      return activeStates.includes(call.state());
    });
    activeCall?.muteState(isMuted !== 0 && !isNan(isMuted) ? this.nextMuteState : MuteState.NOT_MUTED);
  };

  private readonly isMLSConference = (conversation: Conversation): conversation is MLSConversation => {
    const call = this.findCall(conversation.qualifiedId);
    // A 1:1 call may be direct or a conference whatever the own settings are, the call knows which one it is
    if (conversation.is1to1() && !isUndefined(call)) {
      return isMLSConversation(conversation) && call.conversationType === CONV_TYPE.CONFERENCE_MLS;
    }
    return (
      isMLSConversation(conversation) &&
      (this.getConversationType(conversation) === CONV_TYPE.CONFERENCE_MLS ||
        call?.conversationType === CONV_TYPE.CONFERENCE_MLS)
    );
  };

  public async pushClients(
    call: Call | undefined = this.callState.joinedCall(),
    checkMismatch?: boolean,
  ): Promise<boolean | undefined> {
    if (isUndefined(call)) {
      return false;
    }
    const {conversation} = call;

    const coreServices = this.core.service;
    if (isUndefined(coreServices)) {
      throw new Error('Core services are not initialized');
    }
    const allClients = await coreServices.conversation.fetchAllParticipantsClients(conversation.qualifiedId);

    if (!this.isMLSConference(conversation)) {
      const qualifiedClients = flattenUserMap(allClients);

      const clients: Clients = flatten(
        qualifiedClients.map(({data, userId}) => {
          return data.map(clientid => {
            return {
              clientid,
              userid: this.serializeQualifiedId(userId),
            };
          });
        }),
      );

      this.wCall?.setClientsForConv(
        this.wUser,
        this.serializeQualifiedId(conversation.qualifiedId),
        JSON.stringify({clients}),
      );
    }

    // We warn the message repository that a mismatch has happened outside of its lifecycle (eventually triggering a conversation degradation)
    const consentType =
      this.getCallDirection(call) === CALL_DIRECTION.INCOMING ? CONSENT_TYPE.INCOMING_CALL : CONSENT_TYPE.OUTGOING_CALL;
    return checkMismatch === true
      ? this.messageRepository.updateMissingClients(conversation, allClients, consentType)
      : true;
  }

  private readonly updateCallQuality = (
    conversationId: SerializedConversationId,
    userId: string,
    clientId: string,
    qualityInfoJson: string,
  ): void => {
    let qualityInfo: NetworkQualityInfo;

    try {
      const parsedQualityInfo = JSON.parse(qualityInfoJson);
      qualityInfo = NetworkQualityInfoSchema.parse(parsedQualityInfo);
    } catch (error) {
      if (error instanceof z.ZodError) {
        this.logger.warn('Invalid network quality info schema', {error});
      } else {
        this.logger.warn('Invalid network quality info JSON', {error});
      }

      return;
    }

    const {quality} = qualityInfo;
    if (quality === UNKNOWN_NETWORK_QUALITY && isUndefined(qualityInfo.tx)) {
      return;
    }

    const call = this.findCall(this.parseQualifiedId(conversationId));
    if (isUndefined(call)) {
      return;
    }

    updateParticipantNetworkStats(
      call,
      qualityInfo,
      userId,
      clientId,
      this.clock.currentUnixEpochMilliseconds,
      this.networkQualityIntervalSeconds(),
      call.muteState() !== MuteState.NOT_MUTED,
    );
    if (quality === UNKNOWN_NETWORK_QUALITY) {
      return;
    }

    if (quality !== QUALITY.NORMAL) {
      // @note: This should be reverted back once avs is sending correct quality metrics
      // Warnings.showWarning(Warnings.TYPE.CALL_QUALITY_POOR);
    } else {
      Warnings.hideWarning(Warnings.TYPE.CALL_QUALITY_POOR);
    }

    switch (quality) {
      case QUALITY.NORMAL: {
        this.logger.info(
          `Normal call quality with user "${userId}" and client "${clientId}" in conversation "${conversationId}".`,
        );
        break;
      }
      case QUALITY.MEDIUM: {
        this.logger.warn(
          `Medium call quality with user "${userId}" and client "${clientId}" in conversation "${conversationId}".`,
        );
        break;
      }
      case QUALITY.POOR: {
        this.logger.warn(
          `Poor call quality with user "${userId}" and client "${clientId}" in conversation "${conversationId}".`,
        );
        break;
      }
      case QUALITY.NETWORK_PROBLEM: {
        this.logger.warn(
          `Network problem during call with user "${userId}" and client "${clientId}" in conversation "${conversationId}".`,
        );
        break;
      }
      case QUALITY.RECONNECTING: {
        this.logger.warn(
          `Reconnecting call with user "${userId}" and client "${clientId}" in conversation "${conversationId}".`,
        );
        break;
      }
    }
  };

  onIncomingCall(callback: (call: Call) => void): void {
    this.incomingCallCallback = callback;
  }

  findCall(conversationId: QualifiedId): Call | undefined {
    return this.callState.calls().find((callInstance: Call) => {
      return matchQualifiedIds(callInstance.conversation.qualifiedId, conversationId);
    });
  }

  private isCallAttemptActive(call: Call): boolean {
    return this.findCall(call.conversation.qualifiedId) === call && call.endedAt() === 0;
  }

  private async cleanupPendingCall(call: Call): Promise<void> {
    this.pendingCallSetups.delete(call);
    const joinedMls = call.conversationType === CONV_TYPE.CONFERENCE_MLS && call.epochCache.isEnabled();
    call.epochCache.clean();
    call.epochCache.disable();
    this.removeCall(call);
    if (joinedMls) {
      callingSubscriptions.removeCall(call.conversation.qualifiedId);
      await this.subconversationService.leaveConferenceSubconversation(call.conversation.qualifiedId);
    }
  }

  private findParticipant(
    conversationId: QualifiedId,
    userId: QualifiedId,
    clientId: ClientId,
  ): Participant | undefined {
    const call = this.findCall(conversationId);
    return call?.getParticipant(userId, clientId);
  }

  private storeCall(call: Call): void {
    // @TODO check why this is needed, backgound effect should be global
    // call.getSelfParticipant().backgroundEffect(this.preferredBackgroundEffect);
    this.callState.calls.push(call);
  }

  private removeCall(call: Call): void {
    const index = this.callState.calls().indexOf(call);
    call.participants().forEach(participant => {
      participant.clearNetworkStats();
    });
    call.getSelfParticipant().releaseMediaStream(true);
    call.participants.removeAll();
    call.removeAllAudio();
    if (index !== -1) {
      this.callState.calls(this.callState.calls().toSpliced(index, 1));
    }
  }

  // Zentral methode to query, caching and setup medias
  private async acquireCallMedia(call: Call, query: MediaStreamQuery): Promise<MediaStream> {
    const selfParticipant = call.getSelfParticipant();

    if (!isUndefined(this.mediaStreamQuery)) {
      await this.mediaStreamQuery;
    }

    const currentStreams = {
      audio: selfParticipant.audioStream(),
      camera: selfParticipant.videoStream(),
      screen: selfParticipant.videoStream(),
    };

    const missingStreams = objectFromEntries(
      objectEntries(query).filter((streamRequest: readonly [keyof MediaStreamQuery, boolean | undefined]) => {
        const [type, requested] = streamRequest;

        return requested === true && isUndefined(currentStreams[type]);
      }),
    );

    if (Object.keys(missingStreams).length === 0) {
      return selfParticipant.getMediaStream();
    }

    const mediaStreamQuery = (async () => {
      this.logger.info('Acquiring missing call media', {
        query,
        missingStreams,
        hasAudio: !isUndefined(selfParticipant.audioStream()),
        hasCamera: !isUndefined(selfParticipant.videoStream()),
      });
      if (missingStreams.audio === true && missingStreams.camera === true) {
        // Acquire audio first because microphone access is required for calls.
        const audioStream = await this.getMediaStream({audio: true}, call.isGroupOrConference);

        if (call.state() === CALL_STATE.NONE) {
          audioStream.getTracks().forEach(track => {
            track.stop();
          });
          return audioStream;
        }

        selfParticipant.updateMediaStream(audioStream, true);

        // Acquire the camera separately so that audio and camera errors
        // can be distinguished reliably.
        const cameraStream = await this.getMediaStream({camera: true}, call.isGroupOrConference);

        if (call.state() === CALL_STATE.NONE) {
          cameraStream.getTracks().forEach(track => {
            track.stop();
          });
          return selfParticipant.getMediaStream();
        }

        if (cameraStream.getVideoTracks().length > 0) {
          await this.applyCurrentBackgroundEffectOnSelfParticipant(cameraStream, false, call);
        }

        return selfParticipant.getMediaStream();
      }

      const mediaStream = await this.getMediaStream(missingStreams, call.isGroupOrConference);

      if (call.state() === CALL_STATE.NONE) {
        mediaStream.getTracks().forEach(track => {
          track.stop();
        });
        return mediaStream;
      }

      if (missingStreams.camera === true && mediaStream.getVideoTracks().length > 0) {
        await this.applyCurrentBackgroundEffectOnSelfParticipant(mediaStream, false, call);
      } else {
        selfParticipant.updateMediaStream(mediaStream, true);
      }

      return selfParticipant.getMediaStream();
    })();

    this.mediaStreamQuery = mediaStreamQuery;

    try {
      return await mediaStreamQuery;
    } finally {
      if (this.mediaStreamQuery === mediaStreamQuery) {
        this.mediaStreamQuery = undefined;
      }
    }
  }

  private async warmupMediaStreams(call: Call, audio: boolean, camera: boolean): Promise<boolean> {
    try {
      camera = this.teamState.isVideoCallingEnabled() ? camera : false;

      backgroundEffectsStore.getState().setIsInitializing(true);

      await this.acquireCallMedia(call, {audio, camera});

      if (camera && call.state() !== CALL_STATE.NONE) {
        call.getSelfParticipant().videoState(VIDEO_STATE.STARTED);
      }

      return true;
    } catch (error: unknown) {
      if (error instanceof NoAudioInputError) {
        throw error;
      }

      this.logger.warn('Failed to warm up media streams', {error});
      return false;
    } finally {
      backgroundEffectsStore.getState().setIsInitializing(false);
    }
  }

  /**
   * Checks if browser supports all WebRTC APIs which are required for conference calling. Users with Chrome 83 need to enable "Experimental Web Platform features" (--enable-experimental-web-platform-features) to use all required APIs.
   *
   * @returns `true` if browser supports WebRTC Insertable Streams
   * @see https://www.chromestatus.com/feature/6321945865879552
   */
  get supportsConferenceCalling(): boolean {
    return this.isConferenceCallingSupported;
  }

  /**
   * Extended check for calling support of browser.
   * @returns `true` if calling is supported
   */
  get supportsCalling(): boolean {
    return Runtime.isSupportingLegacyCalling();
  }

  /**
   * Extended check for screen sharing support of browser.
   * @returns `true` if screen sharing is supported
   */
  get supportsScreenSharing(): boolean {
    return Runtime.isSupportingScreensharing();
  }

  /**
   * Subscribe to amplify topics.
   */
  subscribeToEvents(): void {
    amplify.subscribe(WebAppEvents.CALL.EVENT_FROM_BACKEND, (event: CallingEvent, source: string) => {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.onCallEvent(event, source);
      });
    });
    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATE.CALL.ENABLE_VBR_ENCODING, this.toggleCbrEncoding);
    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATED, ({settings}: WebappProperties) => {
      this.toggleCbrEncoding(settings.call.enable_vbr_encoding);
    });
    amplify.subscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, this.setNotificationHandlingState);
    amplify.subscribe(
      WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND,
      (event: {type: string}, source: EventSource | undefined) => {
        if (event.type !== CONVERSATION_EVENT.CALL_GUEST_ADD && event.type !== CONVERSATION_EVENT.CALL_GUEST_REMOVE) {
          return;
        }
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.handleCallGuestEvent(
            event as ConversationCallGuestAddEvent | ConversationCallGuestRemoveEvent,
            source,
          );
        });
      },
    );
  }

  /**
   * Leave call when a participant is not verified anymore
   */
  private readonly leaveCallOnUnverified = (unverifiedUserId: QualifiedId): void => {
    const activeCall = this.callState.joinedCall();

    if (isUndefined(activeCall)) {
      return;
    }

    const {conversation} = activeCall;

    const clients = this.userRepository?.findUserById(unverifiedUserId)?.devices() ?? [];

    for (const {id: clientId} of clients) {
      const participant = activeCall.getParticipant(unverifiedUserId, clientId);

      if (!isUndefined(participant)) {
        this.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.USER_TURNED_UNVERIFIED);

        const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();

        PrimaryModal.show(
          PrimaryModal.type.ACKNOWLEDGE,
          {
            primaryAction: {
              text: this.translate('callDegradationAction'),
            },
            text: {
              message: this.translate('callDegradationDescription', {username: participant.user.name()}),
              title: this.translate('callDegradationTitle'),
            },
            close: restoreFocusCallback(),
            container,
          },
          `degraded-${conversation.qualifiedId}`,
          this.translate,
        );
      }
    }
  };

  //##############################################################################
  // Inbound call events
  //##############################################################################

  private abortCall(conversationId: QualifiedId, reason: LEAVE_CALL_REASON): void {
    const call = this.findCall(conversationId);
    if (!isUndefined(call)) {
      // we flag the call in order to prevent sending further messages
      call.blockMessages = true;
    }
    this.leaveCall(conversationId, reason);
  }

  private warnOutdatedClient(conversationId: QualifiedId): void {
    const brandName = Config.getConfig().BRAND_NAME;
    const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();

    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        close: restoreFocusCallback(() => {
          return this.acceptVersionWarning(conversationId);
        }),
        text: {
          message: this.translate('modalCallUpdateClientMessage', {brandName}),
          title: this.translate('modalCallUpdateClientHeadline', {brandName}),
        },
        container,
      },
      'update-client-warning',
      this.translate,
    );
  }

  private getDeliveringConversationId({qualified_conversation, conversation}: CallingEvent): QualifiedId {
    return qualified_conversation ?? {domain: '', id: conversation};
  }

  /**
   * Whether the self user sent the message to its own other clients, through its self conversation.
   * Only such a message may concern another conversation than the one it was delivered in.
   */
  private isFromOwnSelfConversation(event: CallingEvent, senderId: QualifiedId): boolean {
    return (
      isUndefined(event.subconv) &&
      this.isSelf(senderId) &&
      this.conversationState.isSelfConversation(this.getDeliveringConversationId(event))
    );
  }

  /**
   * Will extract the conversation that is referred to by the calling event.
   * The self user tells its own other clients about a call through its self conversation (e.g. the call was answered
   * or rejected on another device): only then the message names the conversation of the call itself. Any other
   * message concerns the conversation it was delivered in, whatever conversation it names: a user could otherwise act
   * on the calls of conversations it is not a member of.
   */
  private extractTargetedConversationId(event: CallingEvent, senderId: QualifiedId): QualifiedId {
    const {targetConversation} = event;
    return !isUndefined(targetConversation) && this.isFromOwnSelfConversation(event, senderId)
      ? targetConversation
      : this.getDeliveringConversationId(event);
  }

  /**
   * Handle incoming calling events from backend.
   */
  onCallEvent = async (event: CallingEvent, source: string): Promise<void> => {
    if (this.isSoftLock) {
      return;
    }

    const {content, qualified_conversation, from, qualified_from, time} = event;
    const isFederated =
      this.core.backendFeatures.isFederated &&
      !isNullOrUndefined(qualified_conversation) &&
      !isNullOrUndefined(qualified_from);
    const userId = isFederated ? qualified_from : {domain: '', id: from};
    const callGuestsConversation = this.getCallGuestsConversationOfSubconversationMessage(event);
    const conversationId = callGuestsConversation?.qualifiedId ?? this.extractTargetedConversationId(event, userId);
    const conversation = callGuestsConversation ?? this.getConversationById(conversationId);

    if (isUndefined(conversation)) {
      this.logger.warn(`Unable to find a conversation with id of ${conversationId.id}@${conversationId.domain}`);
      return;
    }

    const callGuestSession = this.getCallGuestSession(conversation.qualifiedId);
    if (!isUndefined(callGuestSession) && isUndefined(callGuestsConversation)) {
      // A call guest only hears about its call through the conference subconversation,
      // or from its own other clients telling that one of them joined it
      if (this.isFromOwnSelfConversation(event, userId)) {
        this.onCallGuestJoinedOnOtherClient(callGuestSession, conversationId);
      } else {
        this.logger.warn('Ignoring a calling message for a call guest that was not sent in the call');
      }
      return;
    }

    if (
      !isUndefined(callGuestsConversation) &&
      !this.isAcceptedCallGuestsMessage(callGuestsConversation, userId, content.type)
    ) {
      return;
    }

    switch (content.type) {
      case CALL_MESSAGE_TYPE.CONFKEY: {
        if (source !== EventRepository.SOURCE.STREAM) {
          const coreServices = this.core.service;
          if (isUndefined(coreServices)) {
            throw new Error('Core services are not initialized');
          }
          const allClients = await coreServices.conversation.fetchAllParticipantsClients(conversationId);

          // We warn the message repository that a mismatch has happened outside of its lifecycle (eventually triggering a conversation degradation)
          const shouldContinue = await this.messageRepository.updateMissingClients(
            conversation,
            allClients,
            CONSENT_TYPE.INCOMING_CALL,
          );

          if (shouldContinue !== true) {
            this.abortCall(conversationId, LEAVE_CALL_REASON.ABORTED_BECAUSE_FAILED_TO_UPDATE_MISSING_CLIENTS);
          }
        }
        return this.processCallingMessage(conversation, event);
      }

      case CALL_MESSAGE_TYPE.REMOTE_MUTE: {
        const currentCall = this.callState.joinedCall();
        if (
          isUndefined(currentCall) ||
          !matchQualifiedIds(currentCall.conversation.qualifiedId, conversationId) ||
          isNullOrUndefined(this.selfUser)
        ) {
          return;
        }

        const isSenderAdmin = conversation.isAdmin(userId);
        if (!isSenderAdmin) {
          return;
        }

        const selfUserId = this.selfUser?.qualifiedId;
        const selfClientId = this.selfClientId;

        if (isUndefined(selfUserId) || !isNonEmptyString(selfClientId)) {
          return;
        }

        const isSelfClientTargetted =
          !!content.data.targets[selfUserId.domain]?.[selfUserId.id]?.includes(selfClientId);

        if (!isSelfClientTargetted) {
          return;
        }

        this.muteCall(currentCall, true, MuteState.REMOTE_MUTED);

        window.dispatchEvent(
          new CustomEvent(WebAppEvents.CALL.REMOTE_MUTED, {
            detail: {
              notificationMessage: this.translate('muteStateRemoteMute'),
            },
          }),
        );

        return this.processCallingMessage(conversation, event);
      }

      case CALL_MESSAGE_TYPE.EMOJIS: {
        this.showInCallEmojis(conversationId, userId, content.emojis);
        break;
      }

      case CALL_MESSAGE_TYPE.HAND_RAISED: {
        this.updateRaisedHand(conversationId, userId, content.isHandUp, time);
        break;
      }

      case CALL_MESSAGE_TYPE.REMOTE_KICK: {
        this.leaveCall(conversationId, LEAVE_CALL_REASON.REMOTE_KICK);
        return this.processCallingMessage(conversation, event);
      }

      default: {
        return this.processCallingMessage(conversation, event);
      }
    }
  };

  private readonly processCallingMessage = (conversation: Conversation, event: CallingEvent): void => {
    const {
      content,
      time = new Date().toISOString(),
      qualified_conversation,
      from,
      qualified_from,
      sender: clientId,
      senderClientId: senderFullyQualifiedClientId = '',
    } = event;
    const contentStr = JSON.stringify(content);
    const currentTimestamp = this.serverTimeHandler.toServerTimestamp();
    const toSecond = (timestamp: number): number => {
      return Math.floor(timestamp / millisecondsPerSecond);
    };

    const isFederated =
      this.core.backendFeatures.isFederated &&
      !isNullOrUndefined(qualified_conversation) &&
      !isNullOrUndefined(qualified_from);
    const userId = isFederated ? qualified_from : {domain: '', id: from};
    const isFromSelf = this.isSelf(userId);
    const incomingSetupReceivedAtMs = new Date(time).getTime();

    if (isIncomingSetupOffer(content) && !isFromSelf && Number.isFinite(incomingSetupReceivedAtMs)) {
      this.incomingSetupReceivedAtByConversation.set(
        this.serializeQualifiedId(conversation.qualifiedId),
        incomingSetupReceivedAtMs,
      );
    }

    let senderClientId = '';
    if (isNonEmptyString(senderFullyQualifiedClientId)) {
      senderClientId = this.parseQualifiedId(senderFullyQualifiedClientId).id.split(':')[1];
    }

    const conversationType = this.getConversationTypeForIncomingMessage(conversation, content.type);
    // Only the announcements the members of the conversation sent in the conversation itself are relayed to guests
    const isConferenceAnnouncementOfMember =
      conversationType === CONV_TYPE.CONFERENCE_MLS &&
      isConferenceSetupMessageType(content.type) &&
      isUndefined(event.subconv) &&
      matchQualifiedIds(this.getDeliveringConversationId(event), conversation.qualifiedId) &&
      (isFromSelf || this.isConversationMember(conversation, userId));
    if (isConferenceAnnouncementOfMember) {
      this.rememberConferenceSetupPayload(conversation, contentStr);
      this.forwardMemberConferenceSetupToCallGuests(conversation, userId, contentStr, content.type);
    }

    const res = this.wCall?.recvMsg(
      this.wUser,
      contentStr,
      contentStr.length,
      toSecond(currentTimestamp),
      toSecond(new Date(time).getTime()),
      this.serializeQualifiedId(conversation.qualifiedId),
      this.serializeQualifiedId(userId),
      isMLSConversation(conversation) || this.isCallGuestConversation(conversation) ? senderClientId : clientId,
      conversationType,
      this.getMeetingCallFlag(conversation),
    );

    if (res !== 0) {
      this.logger.warn(`recv_msg failed with code: ${res}`);
      if (
        this.callState.acceptedVersionWarnings().every(acceptedId => {
          return !matchQualifiedIds(acceptedId, conversation.qualifiedId);
        }) &&
        res === ERROR.UNKNOWN_PROTOCOL &&
        event.content.type === 'CONFSTART'
      ) {
        this.warnOutdatedClient(conversation.qualifiedId);
      }
    }
  };

  //##############################################################################
  // Call actions
  //##############################################################################

  private getMeetingCallFlag(conversation: Conversation): 0 | 1 {
    return conversation.isMeeting() ? 1 : 0;
  }

  /**
   * @param useConferenceForCallGuests whether 1:1 MLS calls go through the SFT so that guests can be invited.
   * It only applies to the calls the self user places: an incoming call has the type its caller chose.
   */
  private getConversationType(
    conversation: Conversation,
    useConferenceForCallGuests: boolean = this.canUseCallGuests(),
  ): CONV_TYPE {
    if (this.isCallGuestConversation(conversation)) {
      return CONV_TYPE.CONFERENCE_MLS;
    }

    const useSFTForOneToOneCalls =
      this.teamState.teamFeatures()?.[FEATURE_KEY.CONFERENCE_CALLING]?.config?.useSFTForOneToOneCalls;
    // Guests can only be invited into conferences, so 1:1 MLS calls go through the SFT when invitations are enabled
    const useConferenceForMLSOneToOneCalls = isMLSConversation(conversation) && useConferenceForCallGuests;

    if (
      conversation.isGroupOrChannel() ||
      conversation.isMeeting() ||
      useSFTForOneToOneCalls === true ||
      useConferenceForMLSOneToOneCalls
    ) {
      if (isMLSConversation(conversation)) {
        return CONV_TYPE.CONFERENCE_MLS;
      }

      return this.supportsConferenceCalling ? CONV_TYPE.CONFERENCE : CONV_TYPE.GROUP;
    }

    return CONV_TYPE.ONEONONE;
  }

  /**
   * The type of an incoming 1:1 MLS call is told by the message: a call announced as conference (or an ongoing
   * conference) is joined as such even when the own team settings would place a direct call, and a direct call
   * (e.g. placed by a client or a team without call invitations) rings as direct call even when the own team would
   * place conferences.
   */
  private getConversationTypeForIncomingMessage(conversation: Conversation, messageType: string): CONV_TYPE {
    if (isMLSConversation(conversation) && conversation.is1to1()) {
      const isConferenceAnnouncement = isConferenceSetupMessageType(messageType);
      const isOngoingConference =
        this.findCall(conversation.qualifiedId)?.conversationType === CONV_TYPE.CONFERENCE_MLS;
      if (isConferenceAnnouncement || isOngoingConference) {
        return CONV_TYPE.CONFERENCE_MLS;
      }
    }

    return this.getConversationType(conversation, false);
  }

  /** Whether guests can be invited into the 1:1 calls of the self user */
  private canUseCallGuests(): boolean {
    return this.teamState.isCallInvitationsEnabled() && this.callGuestState.isSupportedByBackend();
  }

  async startCall(conversation: Conversation, media?: CallMediaChoice): Promise<void | Call> {
    this.setViewModeMinimized();
    if (isNullOrUndefined(this.selfUser) || !isNonEmptyString(this.selfClientId)) {
      this.logger.warn(
        `Calling repository is not initialized correctly \n ${JSON.stringify({
          selfClientId: this.selfClientId,
          selfUser: this.selfUser,
          wUser: this.wUser,
        })}`,
      );
      return;
    }
    const conversationId = conversation.qualifiedId;
    const convId = this.serializeQualifiedId(conversationId);
    const cameraRequested = media?.cameraEnabled === true && this.teamState.isVideoCallingEnabled();
    const callType = cameraRequested ? CALL_TYPE.VIDEO : CALL_TYPE.NORMAL;
    this.logger.info(`Starting a call of type "${callType}" in conversation ID "${convId}"...`);
    let call: Call | undefined;
    let avsStarted = false;
    try {
      const rejectedCallInConversation = this.findCall(conversationId);
      if (!isUndefined(rejectedCallInConversation)) {
        // if there is a rejected call, we can remove it from the store
        rejectedCallInConversation.state(CALL_STATE.NONE);
        if (this.pendingCallSetups.has(rejectedCallInConversation)) {
          await this.cleanupPendingCall(rejectedCallInConversation);
        } else {
          this.removeCall(rejectedCallInConversation);
        }
      }
      const selfParticipant = new Participant(this.selfUser, this.selfClientId, this.clock);
      const conversationType = this.getConversationType(conversation);
      call = new Call(
        this.selfUser.qualifiedId,
        conversation,
        conversationType,
        selfParticipant,
        callType,
        this.mediaDevicesHandler,
      );
      this.callStartTimes.set(this.serializeQualifiedId(conversationId), this.serverTimeHandler.toServerTimestamp());
      this.storeCall(call);
      this.pendingCallSetups.add(call);

      // Temporary feature to toggle Staging SFT
      this.setSetupSftConfig(call);

      // Microphone access is required to start a call. Camera failures stay separate:
      // warmupMediaStreams reports them as `false` and still honors the video-calling flag.
      try {
        const mediaReady = await this.warmupMediaStreams(call, true, cameraRequested);
        if (!mediaReady) {
          throw new Error('Failed to acquire camera for call');
        }
      } catch (error: unknown) {
        if (error instanceof NoAudioInputError) {
          this.showNoAudioInputModal();

          call.state(CALL_STATE.NONE);
          await this.cleanupPendingCall(call);

          return;
        }

        throw error;
      }

      if (this.isMLSConference(conversation) && this.isCallAttemptActive(call)) {
        call.epochCache.enable();
        await this.joinMlsConferenceSubconversation(conversation, call);
      }
      if (!this.isCallAttemptActive(call)) {
        await this.cleanupPendingCall(call);
        return;
      }

      /**
       * Since we might have been on a conference call before, which was started as muted, then we've hung up and started an outgoing call,
       * we are stuck in muted state so we should call the AVS function setMute(this.wUser, 0) before initiating the call to fix this
       * Further info: https://wearezeta.atlassian.net/browse/SQCALL-551
       */
      if (!isUndefined(media)) {
        this.applyChosenMicrophone(call, media.microphoneEnabled);
      } else {
        this.wCall?.setMute(this.wUser, 0);
      }
      this.wCall?.start(
        this.wUser,
        convId,
        callType,
        conversationType,
        this.callState.cbrEncoding(),
        this.getMeetingCallFlag(conversation),
      );
      avsStarted = true;
      this.pendingCallSetups.delete(call);
      if (this.isMLSConference(conversation)) {
        this.setCachedEpochInfos(call);
      }
      this.sendCallingEvent(EventName.CALLING.INITIATED_CALL, call);
      this.sendCallingEvent(EventName.CONTRIBUTED, call, {
        [Segmentation.MESSAGE.ACTION]: 'audio_call',
      });

      return call;
    } catch (error: unknown) {
      const wasCancelled = !isUndefined(call) && !this.isCallAttemptActive(call);
      if (!wasCancelled && isTruthy(error)) {
        this.logger.error('Failed starting call', {error});
      }
      if (!isUndefined(call) && !avsStarted) {
        if (!wasCancelled) {
          call.state(CALL_STATE.NONE);
        }
        await this.cleanupPendingCall(call);
      }
      if (wasCancelled) {
        return;
      }
      throw error;
    }
  }

  /**
   * We're fetching Staging SFT config in case user wants to use them.
   * We also use a cache value to avoid unnecessarily fetching the config.
   */
  private setSetupSftConfig(call: Call): void {
    if (call.useAvsStagingSFT()) {
      if (!this.isOnAvsStagingSft) {
        this.isOnAvsStagingSft = true;
        this.requestConfig();
        this.logger.info('SetupSftConfig: Switch SFT setup use Staging SFT: false->true');
      }
    } else if (this.isOnAvsStagingSft) {
      this.isOnAvsStagingSft = false;
      this.requestConfig();
      this.logger.info('SetupSftConfig: Switch SFT setup use Staging SFT: true->false');
    }
    this.logger.info('SetupSftConfig: Use Staging SFT', {isOnAvsStagingSft: this.isOnAvsStagingSft});
  }

  private serializeQualifiedId(id: QualifiedId): string {
    if (isNonEmptyString(id.domain) && this.core.backendFeatures.isFederated) {
      return `${id.id}@${id.domain}`;
    }
    return id.id;
  }

  private parseQualifiedId(multiplexedId: string): QualifiedId {
    const [id, domain = ''] = multiplexedId.split('@');
    return {domain, id};
  }

  /**
   * Toggles the camera ON and OFF for the given call (does not switch between different cameras)
   */
  toggleCamera(call: Call): void {
    const selfParticipant = call.getSelfParticipant();
    const newState = selfParticipant.sharesCamera() ? VIDEO_STATE.STOPPED : VIDEO_STATE.STARTED;
    const callState = call.state();

    // If screen sharing is active, stop it first
    if (selfParticipant.sharesScreen()) {
      this.stopScreenShare(selfParticipant, call.conversation, call);
    }

    if (callState === CALL_STATE.INCOMING) {
      selfParticipant.videoState(newState);
      if (newState === VIDEO_STATE.STOPPED) {
        selfParticipant.releaseVideoStream(true);
      } else {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.warmupMediaStreams(call, false, true);
        });
      }
    }

    if (callState !== CALL_STATE.INCOMING && newState === VIDEO_STATE.STOPPED && !selfParticipant.sharesScreen()) {
      selfParticipant.releaseVideoStream(true);
    }

    // Let us test this one in staging before we go live with it!
    // if (callState !== CALL_STATE.MEDIA_ESTAB && callState !== CALL_STATE.INCOMING) {
    //   // Toggle Camera should not be available in any other call state for this reason we make an exception for the
    //   // case that someone wants to access the camera outside a call!
    //   throw new Error('invalid call state in `toggleCamera`');
    // }

    this.wCall?.setVideoSendState(this.wUser, this.serializeQualifiedId(call.conversation.qualifiedId), newState);
  }

  /**
   * Toggles screenshare ON and OFF for the given call (depending on the feature flag)
   */
  toggleScreenshare = async (call: Call): Promise<void> => {
    if (Config.getConfig().FEATURE.ENABLE_SCREEN_SHARE_WITH_VIDEO) {
      await this.toggleScreenShareWithVideo(call);
    } else {
      await this.toggleOnlyScreenshare(call);
    }
  };

  /**
   * Toggles screenshare ON and OFF for the given call (does not switch between different screens)
   */
  toggleOnlyScreenshare = async (call: Call): Promise<void> => {
    const {conversation} = call;

    // The screen share was stopped by the user through the application. We clean up the state and stop the screen share
    // video track. Note that stopping a track does not trigger an "ended" event.
    const selfParticipant = call.getSelfParticipant();
    if (selfParticipant.sharesScreen()) {
      this.stopScreenShare(selfParticipant, conversation, call);
      return;
    }

    try {
      const mediaStream = await this.getMediaStream({audio: true, screen: true}, call.isGroupOrConference);
      if ('contentHint' in mediaStream.getVideoTracks()[0]) {
        mediaStream.getVideoTracks()[0].contentHint = 'detail';
      }

      // If the screen share is stopped by the os system or the browser, an "ended" event is triggered. We listen for
      // this event to clean up the screen share state in this case.
      mediaStream.getVideoTracks()[0].onended = () => {
        this.stopScreenShare(selfParticipant, conversation, call);
      };

      selfParticipant.videoState(VIDEO_STATE.SCREENSHARE);
      selfParticipant.updateMediaStream(mediaStream, true);
      this.wCall?.setVideoSendState(
        this.wUser,
        this.serializeQualifiedId(conversation.qualifiedId),
        VIDEO_STATE.SCREENSHARE,
      );
      selfParticipant.startedScreenSharingAt(Date.now());
    } catch (error: unknown) {
      this.logger.info('Failed to get screen sharing stream', {error});
    }
  };

  /**
   * Toggles screenshare with video for the given call
   */
  toggleScreenShareWithVideo = async (call: Call): Promise<void> => {
    const selfParticipant = call.getSelfParticipant();

    if (selfParticipant.sharesScreen()) {
      this.stopScreenShare(selfParticipant, call.conversation, call);
      return;
    }

    let screenStream: MediaStream | null = null;
    let cameraStream: MediaStream | null = null;

    try {
      // If we're currently in a video call, release the camera resources first
      if (selfParticipant.sharesCamera()) {
        selfParticipant.releaseVideoStream(true);
      }

      screenStream = await this.getMediaStream({screen: true}, call.isGroupOrConference);
      if (isNullOrUndefined(screenStream)) {
        throw new Error('Failed to get screen share stream');
      }

      cameraStream = await this.getMediaStream({camera: true}, call.isGroupOrConference);
      if (isNullOrUndefined(cameraStream)) {
        throw new Error('Failed to get camera stream');
      }

      const videoTracks = cameraStream.getVideoTracks();
      if (videoTracks.length === 0 || videoTracks[0].readyState !== 'live') {
        throw new Error('Camera stream has no active video tracks');
      }

      this.logger.info('Camera track details:', {
        enabled: videoTracks[0].enabled,
        muted: videoTracks[0].muted,
        readyState: videoTracks[0].readyState,
        settings: videoTracks[0].getSettings(),
        constraints: videoTracks[0].getConstraints(),
        capabilities: videoTracks[0].getCapabilities(),
      });

      const mixedStream = await call.canvasMixer.startMixing(screenStream, cameraStream);
      if (isNullOrUndefined(mixedStream)) {
        throw new Error('Failed to create mixed stream');
      }

      selfParticipant.videoStream(mixedStream);
      selfParticipant.videoState(VIDEO_STATE.SCREENSHARE);
      selfParticipant.startedScreenSharingAt(Date.now());

      this.wCall?.setVideoSendState(
        this.wUser,
        this.serializeQualifiedId(call.conversation.qualifiedId),
        VIDEO_STATE.SCREENSHARE,
      );

      screenStream.getVideoTracks()[0].onended = () => {
        this.stopScreenShare(selfParticipant, call.conversation, call);
      };

      call.analyticsScreenSharing = true;
    } catch (error: unknown) {
      this.logger.error('Error in toggleScreenShareWithVideo:', {error});
      if (!isNullOrUndefined(screenStream)) {
        screenStream.getTracks().forEach(track => {
          track.stop();
        });
      }
      if (!isNullOrUndefined(cameraStream)) {
        cameraStream.getTracks().forEach(track => {
          track.stop();
        });
      }
    }
  };

  private stopScreenShare(selfParticipant: Participant, conversation: Conversation, call: Call): void {
    if (!selfParticipant.sharesScreen()) {
      return;
    }

    const mixedStream = selfParticipant.videoStream();
    if (!isUndefined(mixedStream)) {
      mixedStream.getTracks().forEach(track => {
        track.stop();
      });
    }

    selfParticipant.releaseVideoStream(true);
    call.canvasMixer.releaseStreams();
    selfParticipant.videoState(VIDEO_STATE.STOPPED);

    this.wCall?.setVideoSendState(this.wUser, this.serializeQualifiedId(conversation.qualifiedId), VIDEO_STATE.STOPPED);
  }

  onPageHide = (event: PageTransitionEvent): void => {
    if (event.persisted) {
      return;
    }

    this.callState.detachedWindow()?.close();
  };

  handleThemeUpdateEvent = (): void => {
    const detachedWindow = this.callState.detachedWindow();
    if (!isNullOrUndefined(detachedWindow)) {
      detachedWindow.document.body.className = window.document.body.className;
    }
  };

  closeDetachedWindow = (): void => {
    this.callState.detachedWindow(null);
    this.callState.detachedWindowCallQualifiedId(null);
    amplify.unsubscribe(WebAppEvents.PROPERTIES.UPDATE.INTERFACE.THEME, this.handleThemeUpdateEvent);
    this.callState.viewMode(CallingViewMode.MINIMIZED);

    const joinedCall = this.callState.joinedCall();
    const isSharingScreen = joinedCall?.getSelfParticipant().sharesScreen();
    const isScreenSharingSourceFromDetachedWindow = this.callState.isScreenSharingSourceFromDetachedWindow();

    if (!isUndefined(joinedCall) && isSharingScreen === true && isScreenSharingSourceFromDetachedWindow) {
      window.dispatchEvent(new CustomEvent(WebAppEvents.CALL.SCREEN_SHARING_ENDED));
      this.callState.isScreenSharingSourceFromDetachedWindow(false);
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.toggleOnlyScreenshare(joinedCall);
      });
    }
  };

  setViewModeMinimized = (): void => {
    const isDetachedWindowSupported = isDetachedCallingFeatureEnabled();

    if (!isDetachedWindowSupported) {
      this.callState.viewMode(CallingViewMode.MINIMIZED);
      return;
    }

    this.callState.detachedWindow()?.close();
    this.closeDetachedWindow();
  };

  setViewModeFullScreen = (): void => {
    this.callState.viewMode(CallingViewMode.FULL_SCREEN);
  };

  async setViewModeDetached(
    detachedViewModeOptions: {name: string; height: number; width: number} = {
      name: 'WIRE_PICTURE_IN_PICTURE_CALL',
      width: 1026,
      height: 829,
    },
  ): Promise<void> {
    if (!isDetachedCallingFeatureEnabled()) {
      this.setViewModeFullScreen();
      return;
    }

    const {name, width, height} = detachedViewModeOptions;
    const {top, left} = calculateChildWindowPosition(height, width);

    const detachedWindow = window.open(
      '',
      name,
      `
        width=${width}
        height=${height},
        top=${top},
        left=${left}
        location=no,
        menubar=no,
        resizable=yes,
        status=no,
        toolbar=no,
      `,
    );

    this.callState.detachedWindow(detachedWindow);

    this.callState.detachedWindowCallQualifiedId(this.callState.joinedCall()?.conversation.qualifiedId ?? null);

    if (isNullOrUndefined(detachedWindow)) {
      return;
    }

    // New window is not opened on the same domain (it's about:blank), so we cannot use any of the dom loaded events to copy the styles.
    setTimeout(() => {
      return copyStyles(window.document, detachedWindow.document);
    }, 0);

    detachedWindow.document.title = this.translate('callingPopOutWindowTitle', {
      brandName: Config.getConfig().BRAND_NAME,
    });

    detachedWindow.addEventListener('beforeunload', this.closeDetachedWindow);
    detachedWindow.addEventListener('pagehide', this.closeDetachedWindow);
    window.addEventListener('pagehide', this.onPageHide);

    setupDetachedWindowExternalLinksClick(detachedWindow, window);

    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATE.INTERFACE.THEME, this.handleThemeUpdateEvent);

    this.callState.viewMode(CallingViewMode.DETACHED_WINDOW);
  }

  async answerCall(call: Call, callType?: CALL_TYPE, media?: CallMediaChoice): Promise<void> {
    this.setViewModeMinimized();
    if (this.isCallGuestConversation(call.conversation)) {
      await this.answerCallAsGuest(call, callType, media);
      return;
    }
    if (
      this.findCall(call.conversation.qualifiedId) === call &&
      call.state() === CALL_STATE.INCOMING &&
      call.reason() === REASON.STILL_ONGOING &&
      !this.pendingCallSetups.has(call)
    ) {
      call.endedAt(0);
      call.startedAt(undefined);
    }
    this.pendingCallSetups.add(call);

    // Temporary feature to toggle Staging SFT
    this.setSetupSftConfig(call);

    const {conversation} = call;
    try {
      if (!this.isCallAttemptActive(call)) {
        await this.cleanupPendingCall(call);
        return;
      }
      callType = this.resolveAnswerCallType(call, callType, media);

      const isVideoCall = callType === CALL_TYPE.VIDEO;
      if (!isVideoCall) {
        call.getSelfParticipant().releaseVideoStream(true);
      }
      await this.warmupMediaStreams(call, true, isVideoCall);

      const isE2EIDegradedConversation = conversation.mlsVerificationState() === ConversationVerificationState.DEGRADED;
      let userConsentWithDegradation = true;
      if (isE2EIDegradedConversation) {
        const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();

        userConsentWithDegradation = await new Promise(resolve => {
          return PrimaryModal.show(
            PrimaryModal.type.CONFIRM,
            {
              primaryAction: {
                action: () => {
                  conversation.mlsVerificationState(ConversationVerificationState.UNVERIFIED);
                  resolve(true);
                },
                text: this.translate('conversation.E2EIJoinAnyway'),
              },
              secondaryAction: {
                action: () => {
                  return resolve(false);
                },
                text: this.translate('conversation.E2EICancel'),
              },
              text: {
                message: this.translate('conversation.E2EIDegradedJoinCall'),
                title: this.translate('conversation.E2EIConversationNoLongerVerified'),
              },
              close: restoreFocusCallback(),
              container,
            },
            undefined,
            this.translate,
          );
        });
      }
      const shouldContinueCall = userConsentWithDegradation && (await this.pushClients(call, true));
      if (shouldContinueCall !== true) {
        this.rejectCall(conversation.qualifiedId);
        await this.cleanupPendingCall(call);
        return;
      }
      if (!isUndefined(media)) {
        this.applyChosenMicrophone(call, media.microphoneEnabled);
      } else {
        this.setMute(call.muteState() !== MuteState.NOT_MUTED);
      }

      if (this.isMLSConference(conversation) && this.isCallAttemptActive(call)) {
        // Enable the epoch cache to save all epoch infos while init avs!
        call.epochCache.enable();
        await this.joinMlsConferenceSubconversation(conversation, call);
      }
      if (!this.isCallAttemptActive(call)) {
        await this.cleanupPendingCall(call);
        return;
      }

      this.wCall?.answer(
        this.wUser,
        this.serializeQualifiedId(conversation.qualifiedId),
        callType,
        this.callState.cbrEncoding(),
      );
      this.pendingCallSetups.delete(call);

      if (this.isMLSConference(conversation)) {
        this.setCachedEpochInfos(call);
      }

      this.sendCallingEvent(EventName.CALLING.JOINED_CALL, call, {
        [Segmentation.CALL.DIRECTION]: this.getCallDirection(call),
      });
    } catch (error: unknown) {
      if (!this.isCallAttemptActive(call)) {
        await this.cleanupPendingCall(call);
        return;
      }
      if (error instanceof NoAudioInputError) {
        this.logger.warn('Failed answering call because microphone is unavailable', {error});
        this.showNoAudioInputModal();
      } else if (isTruthy(error)) {
        this.logger.error('Failed answering call', {error});
      }

      this.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.CALL_SETUP_ERROR);
      call.reason(REASON.ERROR);
      await this.cleanupPendingCall(call);
    }
  }

  private resolveAnswerCallType(call: Call, callType?: CALL_TYPE, media?: CallMediaChoice): CALL_TYPE {
    if (!isUndefined(media)) {
      return media.cameraEnabled ? CALL_TYPE.VIDEO : CALL_TYPE.NORMAL;
    }
    return callType ?? (call.getSelfParticipant().sharesCamera() ? call.initialType : CALL_TYPE.NORMAL);
  }

  private getConversationById(conversationId: QualifiedId): Conversation | undefined {
    return (
      this.getCallGuestSession(conversationId)?.call.conversation ??
      this.conversationState.findConversation(conversationId)
    );
  }

  private readonly leave1on1MLSConference = async (conversationId: QualifiedId): Promise<void> => {
    const call = this.findCall(conversationId);
    call?.endedAt(Date.now());
    if (isTelemetryEnabledAtCurrentEnvironment()) {
      this.showCallQualityFeedbackModal(conversationId);
    }
    const serializeSelfUser = isNullOrUndefined(this.selfUser) ? 'unknown' : this.serializeQualifiedId(this.selfUser);
    const serializeConversationId = this.serializeQualifiedId(conversationId);
    this.logger.info(`Call Epoch Info: _leave, user: ${serializeSelfUser}, conversation: ${serializeConversationId}`);
    await this.subconversationService.leaveConferenceSubconversation(conversationId);

    const conversationIdStr = this.serializeQualifiedId(conversationId);
    this.wCall?.end(this.wUser, conversationIdStr);
    callingSubscriptions.removeCall(conversationId);
    AvsDebugger.reset();
  };

  private readonly leaveMLSConference = async (conversationId: QualifiedId): Promise<void> => {
    const serializeSelfUser = isNullOrUndefined(this.selfUser) ? 'unknown' : this.serializeQualifiedId(this.selfUser);
    const serializeConversationId = this.serializeQualifiedId(conversationId);

    this.logger.info(`Call Epoch Info: _leave, user: ${serializeSelfUser}, conversation: ${serializeConversationId}`);
    await this.subconversationService.leaveConferenceSubconversation(conversationId);
  };

  private readonly joinMlsConferenceSubconversation = async (
    {qualifiedId, groupId}: MLSConversation,
    call: Call,
  ): Promise<void> => {
    const serializeSelfUser = isNullOrUndefined(this.selfUser) ? 'unknown' : this.serializeQualifiedId(this.selfUser);
    const serializeConversationId = this.serializeQualifiedId(qualifiedId);

    const unsubscribe = await this.subconversationService.subscribeToEpochUpdates(
      qualifiedId,
      groupId,
      (groupId: string) => {
        return this.conversationState.findConversationByGroupId(groupId)?.qualifiedId;
      },
      data => {
        this.logger.info(
          `Call Epoch Info: _update_subscription_trigger, user: ${serializeSelfUser}, conversation: ${serializeConversationId}`,
        );
        const result = this.setEpochInfo(qualifiedId, data);
        this.onConferenceMembersUpdated(qualifiedId, data.members);
        return result;
      },
    );

    if (!this.isCallAttemptActive(call)) {
      unsubscribe();
      return;
    }

    callingSubscriptions.addCall(qualifiedId, unsubscribe);
    // Guests can be invited by the other member even when the own team does not allow inviting
    if (
      call.conversation.is1to1() &&
      call.conversationType === CONV_TYPE.CONFERENCE_MLS &&
      this.callGuestState.isSupportedByBackend()
    ) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.refreshCallGuests(qualifiedId);
      });
    }
    this.logger.info(`Call Epoch Info: _join, user: ${serializeSelfUser}, conversation: ${serializeConversationId}`);
  };

  private readonly updateConferenceSubconversationEpoch = async (targetConversationId: QualifiedId): Promise<void> => {
    const conversation = this.getConversationById(targetConversationId);
    if (isUndefined(conversation)) {
      return;
    }
    // Without federation, AVS names the conversation without its domain
    const conversationId = conversation.qualifiedId;
    const epochSource = this.getConferenceEpochSource(conversation);
    if (isUndefined(epochSource)) {
      return;
    }

    const serializeSelfUser = isNullOrUndefined(this.selfUser) ? 'unknown' : this.serializeQualifiedId(this.selfUser);

    const subconversationEpochInfo = await this.subconversationService.getSubconversationEpochInfo(
      conversationId,
      epochSource.parentGroupId,
    );

    if (isNullOrUndefined(subconversationEpochInfo)) {
      return;
    }

    this.logger.info(
      `Call Epoch Info: _update, epoch: ${subconversationEpochInfo} user: ${serializeSelfUser}, conversation: ${conversationId}`,
    );
    this.setEpochInfo(conversationId, subconversationEpochInfo);
    this.onConferenceMembersUpdated(conversationId, subconversationEpochInfo.members);
  };

  private readonly handleCallParticipantChange = (
    conversationId: QualifiedId,
    members: QualifiedWcallMember[],
  ): void => {
    const conversation = this.getConversationById(conversationId);
    // Removing stale clients is up to the members: the backend refuses removals of other clients by call guests
    if (
      isUndefined(conversation) ||
      !this.isMLSConference(conversation) ||
      this.isCallGuestConversation(conversation)
    ) {
      return;
    }

    const serializeSelfUser = isNullOrUndefined(this.selfUser)
      ? 'unknown'
      : this.serializeQualifiedId(this.selfUser.qualifiedId);

    for (const member of members) {
      const isSelfClient = member.userId.id === this.core.userId && member.clientid === this.core.clientId;
      //no need to set a timer for selfClient (it will most likely leave or get dropped from the call before the timer could expire)
      if (isSelfClient) {
        continue;
      }

      const {id: userId, domain} = member.userId;
      const clientQualifiedId = constructFullyQualifiedClientId(userId, member.clientid, domain);

      const key = `mls-call-client-${conversation.id}-${clientQualifiedId}`;

      // audio state is established -> clear timer
      if (member.aestab === AUDIO_STATE.ESTABLISHED) {
        TaskScheduler.cancelTask(key);
        continue;
      }

      // If there is already a task for the client, don't overwrite it
      if (TaskScheduler.hasActiveTask(key)) {
        continue;
      }

      // otherwise, remove the client from subconversation if it won't establish their audio state in 3 mins timeout
      const firingDate = new Date().getTime() + TIME_IN_MILLIS.MINUTE * callParticipantTimeoutInMinutes;

      TaskScheduler.addTask({
        fireAndForgetInvoker: this.fireAndForgetInvoker,
        firingDate,
        key,
        // if timer expires = client is stale -> remove client from the subconversation
        task: () => {
          this.logger.info(
            `Call Epoch Info: on client left remove from subconversation, user: ${serializeSelfUser}, conversation: ${conversationId}`,
          );
          return this.subconversationService.removeClientFromConferenceSubconversation(conversationId, {
            user: {id: member.userId.id, domain: member.userId.domain},
            clientId: member.clientid,
          });
        },
      });
    }
  };

  private setCachedEpochInfos(call: Call): void {
    call.epochCache.disable();
    const userId = isNullOrUndefined(this.selfUser) ? 'unknown' : this.serializeQualifiedId(this.selfUser.qualifiedId);
    this.logger.info(
      `Call Epoch Info: _cache_disable, user: ${userId}, conversation: ${this.serializeQualifiedId(call.conversation.qualifiedId)}`,
    );
    call.epochCache.getEpochList().forEach((epochData: CallingEpochData) => {
      this.logger.info(
        `Call Epoch Info: _cache_avs_set, epoch: ${epochData.epoch}, user: ${userId}, conversation: ${epochData.serializedConversationId}`,
      );
      this.wCall?.setEpochInfo(
        this.wUser,
        epochData.serializedConversationId,
        epochData.epoch,
        JSON.stringify(epochData.clients),
        epochData.secretKey,
      );
    });
    call.epochCache.clean();
  }

  private readonly setEpochInfo = (
    conversationId: QualifiedId,
    subconversationData: SubconversationData,
  ): number | undefined => {
    const serializedConversationId = this.serializeQualifiedId(conversationId);
    const userId = isNullOrUndefined(this.selfUser) ? 'unknown' : this.serializeQualifiedId(this.selfUser.qualifiedId);
    const {epoch, secretKey, members} = subconversationData;
    const clients = {
      convid: serializedConversationId,
      clients: members,
    };
    const call = this.findCall(conversationId);
    if (isUndefined(call)) {
      return -1;
    }

    if (call.epochCache.isEnabled()) {
      this.logger.info(
        `Call Epoch Info: _cache_store, epoch: ${epoch}, user: ${userId}, conversation: ${serializedConversationId}`,
      );
      return call.epochCache.store({serializedConversationId, epoch, clients, secretKey});
    }

    this.logger.info(
      `Call Epoch Info: _avs_set, epoch: ${epoch}, user: ${userId}, conversation: ${serializedConversationId}`,
    );
    return this.wCall?.setEpochInfo(this.wUser, serializedConversationId, epoch, JSON.stringify(clients), secretKey);
  };

  rejectCall(conversationId: QualifiedId): void {
    if (this.endPendingCallGuestSession(conversationId)) {
      return;
    }
    // Nothing is relayed to the guests of a call the self user does not take part in
    this.forgetConferenceSetup(conversationId);
    this.wCall?.reject(this.wUser, this.serializeQualifiedId(conversationId));
  }

  /**
   * This method monitors every change in the call and is therefore the main method for handling video requests.
   * These changes include mute/unmute, screen sharing, or camera switching, joining or leaving of participants, or...
   * @param call
   * @param newPage
   */
  changeCallPage(call: Call, newPage: number): void {
    call.currentPage(newPage);
    if (!this.callState.isSpeakersViewActive() && !this.callState.isMaximisedViewActive()) {
      this.requestCurrentPageVideoStreams(call);
    }
  }

  /**
   * This method queries streams for the participants who are displayed on the active page! This can include up to nine
   * participants and is used when flipping pages or starting a call.
   * @param call
   */
  requestCurrentPageVideoStreams(call: Call): void {
    const currentPageParticipants = call.pages()[call.currentPage()] ?? [];
    const videoQuality: RESOLUTION =
      currentPageParticipants.length <= maximumHighResolutionParticipants ? RESOLUTION.HIGH : RESOLUTION.LOW;
    this.requestVideoStreams(call.conversation.qualifiedId, currentPageParticipants, videoQuality);
  }

  requestVideoStreams(conversationId: QualifiedId, participants: Participant[], videoQuality: RESOLUTION): void {
    if (participants.length === 0) {
      return;
    }
    // Filter myself out and do not request my own stream.
    const requestParticipants = participants.filter(participant => {
      return !this.isSelfUser(participant);
    });
    if (requestParticipants.length === 0) {
      return;
    }

    const convId = this.serializeQualifiedId(conversationId);

    const payload = {
      clients: requestParticipants.map(participant => {
        return {
          clientid: participant.clientId,
          userid: this.serializeQualifiedId(participant.user.qualifiedId),
          quality: videoQuality,
        };
      }),
      convid: convId,
    };
    this.wCall?.requestVideoStreams(this.wUser, convId, VSTREAMS.LIST, JSON.stringify(payload));
  }

  readonly showCallQualityFeedbackModal = (conversationId: QualifiedId): void => {
    if (isNullOrUndefined(this.selfUser) || !this.hasActiveCall()) {
      return;
    }

    const {setQualityFeedbackModalShown, setConversationId} = useCallAlertState.getState();

    try {
      const qualityFeedbackStorage = localStorage.getItem(CALL_QUALITY_FEEDBACK_KEY);
      const currentStorageData = isNonEmptyString(qualityFeedbackStorage) ? JSON.parse(qualityFeedbackStorage) : {};
      const currentUserDate = currentStorageData?.[this.selfUser.id];
      const currentDate = new Date().getTime();
      const call = this.findCall(conversationId);
      const endedAt = call?.endedAt();
      const startedAt = call?.startedAt();
      const endedAtOrZero = isNullOrUndefined(endedAt) || endedAt === 0 || isNan(endedAt) ? 0 : endedAt;
      const startedAtOrZero = isNullOrUndefined(startedAt) || startedAt === 0 || isNan(startedAt) ? 0 : startedAt;
      const isCallTooShort = endedAtOrZero - startedAtOrZero <= TIME_IN_MILLIS.MINUTE;
      const isFeedbackMuted =
        !isUndefined(currentUserDate) && (currentUserDate === null || currentDate < currentUserDate);

      if (isFeedbackMuted || isCallTooShort) {
        trackingHelpers.trackCallQualityFeedback({
          call,
          label: isFeedbackMuted ? RatingListLabel.MUTED : RatingListLabel.CALL_TOO_SHORT,
        });
      } else {
        setConversationId(conversationId);
        setQualityFeedbackModalShown(true);
      }
    } catch (error: unknown) {
      this.logger.warn("Storage data can't found", {error});
      setConversationId(conversationId);
      setQualityFeedbackModalShown(true);
    }
  };

  /**
   * Leaves the call in the given conversation and on the basis of the given reason,
   * Remove the call from the call state.
   * @param conversationId
   * @param reason
   */
  readonly leaveCall = (conversationId: QualifiedId, reason: LEAVE_CALL_REASON): void => {
    // AVS does not know the call of a call guest that did not join yet, there is nothing to end there
    if (this.endPendingCallGuestSession(conversationId)) {
      this.logger.info(`Left call as call guest with reason ${reason}`);
      return;
    }

    const call = this.findCall(conversationId);
    if (!isUndefined(call)) {
      call.endedAt(Date.now());
      // Stop screen sharing if active
      if (call.getSelfParticipant().sharesScreen()) {
        this.stopScreenShare(call.getSelfParticipant(), call.conversation, call);
      }

      // If the user is not part of the conversation, the call must be removed from the state
      if (reason === LEAVE_CALL_REASON.USER_IS_REMOVED_FROM_CONVERSATION) {
        this.removeCall(call);
      }
      if (this.pendingCallSetups.has(call)) {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.cleanupPendingCall(call).catch((error: unknown) => {
            this.logger.error('Failed to clean up pending call', {error});
          });
        });
      }
    }

    if (isTelemetryEnabledAtCurrentEnvironment()) {
      this.showCallQualityFeedbackModal(conversationId);
    }

    this.logger.info(`Ending call with reason ${reason} \n Stack trace: `, {stack: new Error().stack});
    const conversationIdStr = this.serializeQualifiedId(conversationId);
    this.wCall?.end(this.wUser, conversationIdStr);
    AvsDebugger.reset();
  };

  muteCall(call: Call, shouldMute: boolean, reason?: MuteState): void {
    if (call.state() === CALL_STATE.INCOMING) {
      call.muteState(shouldMute ? MuteState.SELF_MUTED : MuteState.NOT_MUTED);
      return;
    }
    if (!shouldMute && !call.hasWorkingAudioInput && call.muteState() !== MuteState.NOT_MUTED) {
      this.showNoAudioInputModal();
      return;
    }
    this.setMute(shouldMute, reason);
  }

  setMute(shouldMute: boolean, reason: MuteState = MuteState.SELF_MUTED): void {
    this.nextMuteState = reason;
    this.wCall?.setMute(this.wUser, shouldMute ? 1 : 0);
  }

  /** AVS reports mute only after the call is active, so the button state is stored here. */
  private applyChosenMicrophone(call: Call, microphoneEnabled: boolean): void {
    this.setMute(!microphoneEnabled);
    call.muteState(microphoneEnabled ? MuteState.NOT_MUTED : MuteState.SELF_MUTED);
  }

  private readonly setAvsVersion = (version: number): void => {
    this.avsVersion = version;
  };

  private async getMediaStream(
    {audio = false, camera = false, screen = false}: MediaStreamQuery,
    isGroup: boolean,
  ): Promise<MediaStream> {
    try {
      const stream = await this.mediaStreamHandler.requestMediaStream(audio, camera, screen, isGroup);
      if (isNullOrUndefined(stream)) {
        throw new Error('Failed to get media stream');
      }

      // For camera streams, verify we have video tracks
      if (camera) {
        const videoTracks = stream.getVideoTracks();
        if (videoTracks.length === 0) {
          throw new Error('No video tracks found in camera stream');
        }

        const videoTrack = videoTracks[0];
        if (isUndefined(videoTrack)) {
          throw new Error('No video tracks found in camera stream');
        }

        if (videoTrack.readyState !== 'live') {
          throw new Error(`Camera track not live. State: ${videoTrack.readyState}`);
        }

        // Log camera track details for debugging
        this.logger.info('Camera track details:', {
          enabled: videoTrack.enabled,
          muted: videoTrack.muted,
          readyState: videoTrack.readyState,
          settings: this.getMediaTrackSettings(videoTrack).unwrapOr(undefined),
          constraints: this.getMediaTrackConstraints(videoTrack).unwrapOr(undefined),
          capabilities: this.getMediaTrackCapabilities(videoTrack).unwrapOr(undefined),
        });
      }

      if (audio) {
        const audioTrack = stream.getAudioTracks()[0];

        if (!isUndefined(audioTrack)) {
          this.logger.info('Audio track details:', {
            enabled: audioTrack.enabled,
            muted: audioTrack.muted,
            readyState: audioTrack.readyState,
            settings: this.getMediaTrackSettings(audioTrack).unwrapOr(undefined),
            constraints: this.getMediaTrackConstraints(audioTrack).unwrapOr(undefined),
            capabilities: this.getMediaTrackCapabilities(audioTrack).unwrapOr(undefined),
          });
        }
      }

      try {
        await this.mediaDevicesHandler.initializeMediaDevices(camera, false);
      } catch (error: unknown) {
        this.logger.warn('Failed to initialize media devices:', {error});
      }

      return stream;
    } catch (error: unknown) {
      this.logger.error('Failed to get media stream:', {error});
      throw error;
    }
  }

  private getMediaTrackSettings(mediaTrack: MediaStreamTrack): Maybe<MediaTrackSettings> {
    if (!isFunction(mediaTrack.getSettings)) {
      return Maybe.nothing();
    }

    return Maybe.of(mediaTrack.getSettings());
  }

  private getMediaTrackConstraints(mediaTrack: MediaStreamTrack): Maybe<MediaTrackConstraints> {
    if (!isFunction(mediaTrack.getConstraints)) {
      return Maybe.nothing();
    }

    return Maybe.of(mediaTrack.getConstraints());
  }

  private getMediaTrackCapabilities(mediaTrack: MediaStreamTrack): Maybe<MediaTrackCapabilities> {
    if (!isFunction(mediaTrack.getCapabilities)) {
      return Maybe.nothing();
    }

    return Maybe.of(mediaTrack.getCapabilities());
  }

  private handleMediaStreamError(call: Call, requestedStreams: MediaStreamQuery, error: Error | unknown): void {
    if (error instanceof NoAudioInputError) {
      this.muteCall(call, true);
      this.showNoAudioInputModal();
      return;
    }

    const validStateWithoutCamera = [CALL_STATE.MEDIA_ESTAB, CALL_STATE.ANSWERED];
    const {conversation} = call;

    if (!validStateWithoutCamera.includes(call.state())) {
      this.showNoCameraModal();
      this.leaveCall(conversation.qualifiedId, LEAVE_CALL_REASON.MEDIA_STREAM_ERROR);
      return;
    }

    if (call.state() !== CALL_STATE.ANSWERED) {
      if (requestedStreams.camera === true) {
        this.showNoCameraModal();
      }
      this.wCall?.setVideoSendState(
        this.wUser,
        this.serializeQualifiedId(conversation.qualifiedId),
        VIDEO_STATE.STOPPED,
      );
    }
  }

  public async refreshVideoInput(): Promise<void | MediaStream> {
    const activeCallBeforeRefresh = this.callState.joinedCall();
    const isGroupOrConference = activeCallBeforeRefresh?.isGroupOrConference ?? false;
    const stream = await this.mediaStreamHandler.requestMediaStream(false, true, false, isGroupOrConference);
    this.stopMediaSource(MediaType.VIDEO);

    const activeCall = this.callState.joinedCall();

    if (!isUndefined(activeCall) && this.backgroundEffectsHandler.isBackgroundEffectEnabled()) {
      const processedStream = await this.applyCurrentBackgroundEffectOnSelfParticipant(stream, true);
      if (!isNullOrUndefined(processedStream)) {
        return processedStream;
      }
    }

    return this.changeMediaSource(stream, MediaType.VIDEO);
  }

  public async refreshAudioInput(): Promise<MediaStream> {
    const stream = await this.mediaStreamHandler.requestMediaStream(true, false, false, false);
    this.stopMediaSource(MediaType.AUDIO);
    this.changeMediaSource(stream, MediaType.AUDIO);
    return stream;
  }

  public refreshAudioOutput(): void {
    const activeCall = this.callState.joinedCall();
    if (isUndefined(activeCall)) {
      return;
    }
    activeCall.updateAudioStreamsSink();
  }

  /**
   * @returns `true` if a media stream has been stopped.
   */
  public stopMediaSource(mediaType: MediaType): boolean {
    const activeCall = this.callState.joinedCall();
    if (isUndefined(activeCall)) {
      return false;
    }
    const selfParticipant = activeCall.getSelfParticipant();
    switch (mediaType) {
      case MediaType.AUDIO:
        selfParticipant.releaseAudioStream();
        break;

      case MediaType.VIDEO: {
        // Don't stop video input (coming from A/V preferences) when screensharing is activated
        if (!selfParticipant.sharesScreen()) {
          selfParticipant.releaseVideoStream(true);
        }
        break;
      }
    }
    return true;
  }

  /**
   * Will change the input source of all the active calls for the given media type
   */
  public changeMediaSource(
    mediaStream: MediaStream,
    mediaType: MediaType,
    updateSelfParticipant: boolean = true,
    call = this.callState.joinedCall(),
  ): MediaStream | void {
    if (isUndefined(call)) {
      return;
    }
    const selfParticipant = call.getSelfParticipant();
    const {conversation} = call;

    if (mediaType === MediaType.AUDIO) {
      const audioTracks = mediaStream.getAudioTracks();
      if (audioTracks.length > 0) {
        selfParticipant.setAudioStream(new MediaStream(audioTracks), true);
        this.wCall?.replaceTrack(this.serializeQualifiedId(conversation.qualifiedId), audioTracks[0]);
      }
    }

    // Don't update video input (coming from A/V preferences) when screensharing is activated
    if (mediaType === MediaType.VIDEO && selfParticipant.sharesCamera() && !selfParticipant.sharesScreen()) {
      const videoTracks = mediaStream.getVideoTracks();
      if (videoTracks.length > 0) {
        this.wCall?.replaceTrack(this.serializeQualifiedId(conversation.qualifiedId), videoTracks[0]);
        // Remove the previous video stream
        if (updateSelfParticipant) {
          selfParticipant.setVideoStream(mediaStream, true);
        }
        return mediaStream;
      }
    }
  }

  hasActiveCameraStream(): boolean {
    const call = this.callState.joinedCall();
    if (isUndefined(call)) {
      return false;
    }
    const selfParticipant = call.getSelfParticipant();
    return selfParticipant.sharesCamera() && selfParticipant.hasActiveVideo();
  }

  private mapTargets(targets: SendMessageTarget): QualifiedUserClients {
    const recipients = targets.clients.reduce((acc, {userid, clientid}) => {
      const {domain: parsedDomain, id} = this.parseQualifiedId(userid);
      const selfUserDomain = this.selfUser?.domain;
      let domain = parsedDomain;
      if (!isNonEmptyString(domain)) {
        domain = isNonEmptyString(selfUserDomain) ? selfUserDomain : '';
      }
      const domainRecipients = (acc[domain] = acc[domain] ?? {});
      domainRecipients[id] = [...(domainRecipients[id] ?? []), clientid];
      return acc;
    }, {} as QualifiedUserClients);
    return recipients;
  }

  private injectActivateEvent(conversationId: QualifiedId, userId: QualifiedId, time: string): void {
    const event = EventBuilder.buildVoiceChannelActivate(conversationId, userId, time, this.avsVersion);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.eventRepository.injectEvent(event, EventSource.INJECTED);
    });
  }

  private injectDeactivateEvent(
    conversationId: QualifiedId,
    userId: QualifiedId,
    duration: number,
    reason: REASON,
    time: string,
    source: EventSource,
  ): void {
    const event = EventBuilder.buildVoiceChannelDeactivate(
      conversationId,
      userId,
      duration,
      reason,
      time,
      this.avsVersion,
    );
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.eventRepository.injectEvent(event, source);
    });
  }

  private readonly sendMessage = (
    _context: number,
    convId: string,
    _userid_self: string,
    _clientid_self: string,
    targets: string | null,
    _unused: string | null,
    payload: string,
    _len: number,
    _trans: number,
    myClientsOnly: number,
  ): number => {
    // Without federation, AVS names the conversation without its domain
    const call = this.findCall(this.parseQualifiedId(convId));
    const conversationId = call?.conversation.qualifiedId ?? this.parseQualifiedId(convId);
    if (call?.blockMessages === true) {
      return 0;
    }
    let options: MessageSendingOptions | undefined = undefined;

    if (typeof targets === 'string') {
      const parsedTargets: SendMessageTarget = JSON.parse(targets);
      const recipients = this.mapTargets(parsedTargets);
      options = {
        nativePush: true,
        recipients,
      };
    }

    this.sendCallingMessage(conversationId, payload, options, myClientsOnly === 1).catch((error: unknown) => {
      this.logger.warn('Failed to send calling message, aborting call', {error});
      this.abortCall(conversationId, LEAVE_CALL_REASON.ABORTED_BECAUSE_FAILED_TO_SEND_CALLING_MESSAGE);
    });
    // Messages for some clients only are not copied to the call guests, they are not meant for them
    if (myClientsOnly !== 1 && targets === null) {
      this.mirrorCallingMessageToCallGuests(conversationId, payload);
    }
    return 0;
  };

  private readonly sendCallingMessage = async (
    conversationId: QualifiedId,
    payload: string | Object,
    options?: MessageSendingOptions,
    myClientsOnly: boolean = false,
  ): Promise<void> => {
    const conversation = this.getConversationById(conversationId);
    if (isUndefined(conversation)) {
      this.logger.warn(`Unable to send calling message, no conversation found with id ${conversationId}`);
      return;
    }
    const content = typeof payload === 'string' ? payload : JSON.stringify(payload);

    if (this.isCallGuestConversation(conversation)) {
      // A call guest only is a member of the conference subconversation. Its other clients do not know the call,
      // so there is nothing to tell them.
      if (!myClientsOnly) {
        await this.sendCallingMessageToConferenceSubconversation(conversationId, content);
      }
      return;
    }

    /**
     * @note If myClientsOnly option is true, the message should be sent via the mls self-conversation.
     * This message is used to tell your other clients you have answered or
     * rejected a call and to stop ringing.
     */
    if (typeof payload === 'string' && isMLSConversation(conversation) && myClientsOnly) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.messageRepository.sendCallingMessageToSelfMLSConversation(payload, conversation.qualifiedId);
      });
      return;
    }

    const message = await this.messageRepository.sendCallingMessage(conversation, content, options);
    if (message.state === MessageSendingState.CANCELED) {
      // If the user has cancelled message sending because of a degradation warning, we abort the call
      this.abortCall(
        conversationId,
        LEAVE_CALL_REASON.ABORTED_BECAUSE_USER_CANCELLED_MESSAGE_SENDING_BECAUSE_OF_A_DEGRADATION_WARNING,
      );
    }
  };

  readonly convertParticipantsToCallingMessageRecepients = (participants: Participant[]): QualifiedUserClients => {
    return participants.reduce((participants, participant) => {
      participants[participant.user.domain] ||= {};
      participants[participant.user.domain][participant.user.id] = [participant.clientId];
      return participants;
    }, {} as QualifiedUserClients);
  };

  readonly sendInCallEmoji = async (emojis: string, call: Call): Promise<void> => {
    const reactions = {[emojis]: 1};
    const conversationId = call.conversation.qualifiedId;
    this.fireAndForgetInvoker.fireAndForget(async () => {
      const message = MessageBuilder.buildInCallEmojiMessage({emojis: reactions});
      if (this.isCallGuestConversation(call.conversation)) {
        // A call guest only writes in the conference subconversation, nothing injects its own reactions
        if (!isNullOrUndefined(this.selfUser)) {
          this.showInCallEmojis(conversationId, this.selfUser.qualifiedId, reactions);
        }
        await this.sendToConferenceSubconversation(conversationId, message);
        return;
      }
      await this.messageRepository.sendInCallEmoji(call.conversation, reactions);
      await this.copyToCallGuests(conversationId, message);
    });
  };

  readonly sendInCallHandRaised = async (isHandUp: boolean, call: Call): Promise<void> => {
    const conversationId = call.conversation.qualifiedId;
    this.fireAndForgetInvoker.fireAndForget(async () => {
      const message = MessageBuilder.buildInCallHandRaiseMessage({isHandUp});
      if (this.isCallGuestConversation(call.conversation)) {
        // A call guest only writes in the conference subconversation, nothing injects its own raised hand
        if (!isNullOrUndefined(this.selfUser)) {
          this.updateRaisedHand(conversationId, this.selfUser.qualifiedId, isHandUp, new Date().toISOString());
        }
        await this.sendToConferenceSubconversation(conversationId, message);
        return;
      }
      await this.messageRepository.sendInCallHandRaised(call.conversation, isHandUp);
      await this.copyToCallGuests(conversationId, message);
    });
  };

  readonly sendModeratorMute = (conversationId: QualifiedId, participants: Participant[]): void => {
    const recipients = this.convertParticipantsToCallingMessageRecepients(participants);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.sendCallingMessage(
        conversationId,
        {type: CALL_MESSAGE_TYPE.REMOTE_MUTE, data: {targets: recipients}},
        {nativePush: true, recipients},
      );
    });
  };

  readonly sendModeratorKick = (conversationId: QualifiedId, participants: Participant[]): void => {
    const recipients = this.convertParticipantsToCallingMessageRecepients(participants);
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.sendCallingMessage(
        conversationId,
        {type: CALL_MESSAGE_TYPE.REMOTE_KICK},
        {nativePush: true, recipients},
      );
    });
  };

  private readonly sendSFTRequest: SFTRequestCallback = (context, url, data) => {
    const _sendSFTRequest = async (): Promise<void> => {
      if (!isAllowedSftUrl(url, this.allowedSftOrigins)) {
        throw new Error('SFT request destination is not allowed');
      }

      const response = await this.sftHttpClient.post(url, data);
      const {status, data: axiosData} = response;
      const jsonData = JSON.stringify(axiosData);
      const user = this.wUser;
      if (isUndefined(user)) {
        return;
      }
      this.wCall?.sftResp(user, status, jsonData, jsonData.length, context);
    };
    const avsSftResponseFailedCode = 1000;
    _sendSFTRequest().catch((error: unknown) => {
      this.avsLogHandler(LOG_LEVEL.WARN, `Request to sft server failed with error: ${toError(error).message}`, error);
      avsLogger.warn(`Request to sft server failed with error`, {error});
      const user = this.wUser;
      if (isUndefined(user)) {
        return;
      }
      this.wCall?.sftResp(user, avsSftResponseFailedCode, '', 0, context);
    });

    return 0;
  };

  private readonly requestConfig = (): number => {
    const useStagingSft = this.isOnAvsStagingSft;
    const _requestConfig = async (): Promise<void> => {
      const limit = Runtime.isFirefox() ? CallingRepository.CONFIG.MAX_FIREFOX_TURN_COUNT : undefined;
      const config = await this.fetchConfig(limit);
      const effectiveConfig = getEffectiveCallingConfig(config, useStagingSft);

      const serializedConfig = JSON.stringify(effectiveConfig);
      this.allowedSftOrigins = getAllowedSftOrigins(effectiveConfig);
      this.wCall?.configUpdate(this.wUser, 0, serializedConfig);
    };
    _requestConfig().catch((error: unknown) => {
      this.logger.warn('Failed fetching calling config', {error});
      this.wCall?.configUpdate(this.wUser, 1, '');
    });

    return 0;
  };

  private readonly callClosed = async (reason: REASON, convId: SerializedConversationId): Promise<void> => {
    const connectionTest = this.connectionTest;
    if (connectionTest?.id === convId) {
      this.stopConnectionTestMedia(connectionTest);
      return;
    }
    Warnings.hideWarning(Warnings.TYPE.CALL_QUALITY_POOR);
    const conversationId = this.parseQualifiedId(convId);
    const call = this.findCall(conversationId);
    const conversation = this.getConversationById(conversationId);
    const callGuestSession = this.getCallGuestSession(conversationId);
    if (isUndefined(call)) {
      return;
    }
    this.forgetConferenceSetup(conversationId);
    this.callStartTimes.delete(this.serializeQualifiedId(conversationId));

    if (
      matchQualifiedIds(
        call.conversation.qualifiedId,
        this.callState.detachedWindowCallQualifiedId() ?? {
          id: '',
          domain: '',
        },
      )
    ) {
      this.setViewModeMinimized();
    }

    if (!isUndefined(callGuestSession)) {
      // A call guest only knows the call itself: none of the teardown of the members applies, nothing is kept
      callingSubscriptions.removeCall(conversationId);
      // AVS already closed the call
      await this.cleanupCallAsGuest(callGuestSession, callGuestSession.call.conversation.qualifiedId, false);
      return;
    }
    if (call.conversationType === CONV_TYPE.CONFERENCE_MLS && conversation?.is1to1() === true) {
      this.forgetCallGuests(call.conversation.qualifiedId);
    }

    // There's nothing we need to do for non-mls calls
    if (call.conversationType === CONV_TYPE.CONFERENCE_MLS) {
      call.epochCache.clean();
      call.epochCache.disable();
      if (conversation?.is1to1() !== true) {
        await this.leaveMLSConference(conversationId);
      } else {
        await this.leave1on1MLSConference(conversationId);
      }
    }

    // Remove all the tasks related to the call
    callingSubscriptions.removeCall(conversationId);

    if (reason === REASON.NORMAL) {
      this.callState.selectableScreens([]);
      this.callState.selectableWindows([]);
    }

    if (reason === REASON.NOONE_JOINED || reason === REASON.EVERYONE_LEFT) {
      const {conversation} = call;
      const callingEvent = EventBuilder.buildCallingTimeoutEvent(
        reason,
        conversation,
        call.getSelfParticipant().user.id,
      );
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.eventRepository.injectEvent(callingEvent);
      });
    }

    if (reason === REASON.OUTDATED_CLIENT) {
      this.warnOutdatedClient(conversationId);
    }

    if (reason === REASON.ANSWERED_ELSEWHERE) {
      call.wasAnsweredElsewhere = true;
    }

    const stillActiveState = [REASON.STILL_ONGOING, REASON.ANSWERED_ELSEWHERE, REASON.REJECTED];
    const startedAt = call.startedAt();
    const startedAtOrZero = isNullOrUndefined(startedAt) || startedAt === 0 || isNan(startedAt) ? 0 : startedAt;
    const endedAt = call.endedAt();
    const durationInSeconds =
      startedAtOrZero > 0 && Number.isFinite(startedAtOrZero) && Number.isFinite(endedAt) && endedAt >= startedAtOrZero
        ? Math.ceil((endedAt - startedAtOrZero) / TIME_IN_MILLIS.SECOND)
        : 0;

    this.sendCallingEvent(EventName.CALLING.ENDED_CALL, call, {
      [Segmentation.CALL.AV_SWITCH_TOGGLE]: call.analyticsAvSwitchToggle,
      [Segmentation.CALL.DIRECTION]: this.getCallDirection(call),
      [Segmentation.CALL.DURATION]: durationInSeconds,
      [Segmentation.CALL.END_REASON]: reason,
      [Segmentation.CALL.REASON]: this.getCallEndReasonText(reason),
      [Segmentation.CALL.PARTICIPANTS]: call.analyticsMaximumParticipants,
      [Segmentation.CALL.SCREEN_SHARE]: call.analyticsScreenSharing,
    });

    const selfParticipant = call.getSelfParticipant();
    /**
     * Handle case where user hangs up the call directly
     * and skips clicking on stop screen share
     */
    call.participants().forEach(participant => {
      if (participant.videoState() === VIDEO_STATE.SCREENSHARE && participant.startedScreenSharingAt() > 0) {
        const isSameUser = selfParticipant.doesMatchIds(participant.user.qualifiedId, participant.clientId);
        this.sendCallingEvent(EventName.CALLING.SCREEN_SHARE, call, {
          [Segmentation.SCREEN_SHARE.DIRECTION]: isSameUser ? CALL_DIRECTION.OUTGOING : CALL_DIRECTION.INCOMING,
          [Segmentation.SCREEN_SHARE.DURATION]:
            Math.ceil((Date.now() - participant.startedScreenSharingAt()) / screenShareDurationBucketInMilliseconds) *
            screenShareDurationBucketInSeconds,
        });
      }
    });

    if (!stillActiveState.includes(reason)) {
      if (!call.wasAnsweredElsewhere) {
        this.injectDeactivateEvent(
          call.conversation.qualifiedId,
          call.initiator,
          isNullOrUndefined(startedAt) || startedAt === 0 || isNan(startedAt) ? 0 : Date.now() - startedAt,
          reason,
          new Date().toISOString(),
          EventSource.WEBSOCKET,
        );
      }
      this.removeCall(call);
      return;
    }
    selfParticipant.releaseMediaStream(true);
    call.participants().forEach(participant => {
      participant.clearNetworkStats();
    });
    call.removeAllAudio();
    selfParticipant.videoState(VIDEO_STATE.STOPPED);
    const isGroupCall = call.conversation.isGroupOrChannel() || call.conversation.isMeeting();
    call.reason(reason === REASON.ANSWERED_ELSEWHERE && isGroupCall ? REASON.STILL_ONGOING : reason);
  };

  hasActiveCall = (): boolean => {
    return !isUndefined(this.callState.joinedCall());
  };

  /*
    Note: This is in sync with our ios code base
    https://github.com/wireapp/wire-ios/blob/cf91b35d6ccbee5f03592f5bb763534341630428/Wire-iOS/Sources/Analytics/AnalyticsCallingTracker.swift#L182-L212
  */
  getCallEndReasonText = (reason: REASON): string => {
    switch (reason) {
      case REASON.CANCELED:
        return 'canceled';
      case REASON.NORMAL:
      case REASON.STILL_ONGOING:
        return 'normal';
      case REASON.IO_ERROR:
        return 'io_error';
      case REASON.ERROR:
        return 'internal_error';
      case REASON.ANSWERED_ELSEWHERE:
        return 'answered_elsewhere';
      case REASON.TIMEOUT:
      case REASON.TIMEOUT_ECONN:
        return 'timeout';
      case REASON.LOST_MEDIA:
        return 'drop';
      case REASON.REJECTED:
        return 'rejected_elsewhere';
      case REASON.OUTDATED_CLIENT:
        return 'outdated_client';
      case REASON.DATACHANNEL:
        return 'datachannel';
      case REASON.NOONE_JOINED:
        return 'no_one_joined';
      case REASON.EVERYONE_LEFT:
        return 'everyone_left';
      default:
        return 'unknown';
    }
  };

  private readonly incomingCall = (
    convId: SerializedConversationId,
    timestamp: number,
    userId: UserId,
    clientId: string,
    hasVideo: number,
    shouldRing: number,
    conversationType: CONV_TYPE,
  ): void => {
    const qualifiedUserId = this.parseQualifiedId(userId);
    const conversationId = this.parseQualifiedId(convId);
    const callGuestSession = this.getCallGuestSession(conversationId);
    if (!isUndefined(callGuestSession)) {
      this.onCallAnnouncedToGuest(callGuestSession, callGuestSession.call.conversation.qualifiedId);
      return;
    }
    const conversation = this.getConversationById(conversationId);
    if (isUndefined(conversation) || isNullOrUndefined(this.selfUser) || !isNonEmptyString(this.selfClientId)) {
      this.logger.warn('Unable to process incoming call', {
        conversationId,
        selfClientId: this.selfClientId,
        selfUser: this.selfUser,
      });
      return;
    }

    const nowMs = this.serverTimeHandler.toServerTimestamp();
    if (
      shouldRejectStaleIncomingRing({
        shouldRing: shouldRing !== 0 && !isNan(shouldRing),
        incomingSetupReceivedAtMs: Maybe.of(
          this.incomingSetupReceivedAtByConversation.get(this.serializeQualifiedId(conversation.qualifiedId)),
        ),
        nowMs,
        lifetimeMs: EventRepository.CONFIG.E_CALL_EVENT_LIFETIME,
      })
    ) {
      this.logger.info(
        `Skipping incoming ring, last incoming SETUP is older than ${EventRepository.CONFIG.E_CALL_EVENT_LIFETIME}ms`,
        {conversationId},
      );
      this.rejectCall(conversationId);
      return;
    }

    const storedCall = this.findCall(conversationId);
    if (!isUndefined(storedCall)) {
      // A call that has been picked up by another device can still be in storage.
      // When a second call arrives in the same conversation, we need to clean that call first
      if (this.pendingCallSetups.has(storedCall)) {
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.cleanupPendingCall(storedCall).catch((error: unknown) => {
            this.logger.error('Failed to clean up replaced call', {error});
          });
        });
      } else {
        this.removeCall(storedCall);
      }
    }
    const canRing = !conversation.showNotificationsNothing() && shouldRing !== 0 && !isNan(shouldRing) && this.isReady;
    this.logger.info('Incoming call notification decision', {
      conversationId: conversation.qualifiedId,
      notificationState: conversation.notificationState(),
      notificationsDisabled: conversation.showNotificationsNothing(),
      shouldRing,
      isReady: this.isReady,
      canRing,
    });
    const selfParticipant = new Participant(this.selfUser, this.selfClientId, this.clock);
    const isVideoCall = hasVideo !== 0 && !isNan(hasVideo);
    const isMuted =
      Config.getConfig().FEATURE.CONFERENCE_AUTO_MUTE &&
      [CONV_TYPE.CONFERENCE, CONV_TYPE.CONFERENCE_MLS].includes(conversationType);
    const call = new Call(
      qualifiedUserId,
      conversation,
      conversationType,
      selfParticipant,
      hasVideo !== 0 && !isNan(hasVideo) ? CALL_TYPE.VIDEO : CALL_TYPE.NORMAL,
      this.mediaDevicesHandler,
      isMuted,
    );
    if (!canRing) {
      // an incoming call that should not ring is an ongoing group call
      call.reason(REASON.STILL_ONGOING);
    }
    // How long an incoming call was going on is not known for sure: no invitation is discarded for it
    this.callStartTimes.delete(this.serializeQualifiedId(conversationId));
    call.state(CALL_STATE.INCOMING);
    if (canRing && isVideoCall) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.warmupMediaStreams(call, true, true);
      });
    }
    this.injectActivateEvent(
      conversationId,
      qualifiedUserId,
      new Date(timestamp * millisecondsPerSecond).toISOString(),
    );

    this.storeCall(call);
    this.incomingCallCallback(call);
    this.sendCallingEvent(EventName.CALLING.RECEIVED_CALL, call);
  };

  private readonly updateCallState = (convId: SerializedConversationId, state: CALL_STATE): void => {
    const call = this.findCall(this.parseQualifiedId(convId));
    if (isUndefined(call)) {
      this.logger.warn(`received state for call in conversation '${convId}' but no stored call found`);
      return;
    }

    if (state === CALL_STATE.ANSWERED || state === CALL_STATE.MEDIA_ESTAB) {
      call.wasAnsweredElsewhere = false;
    }
    // If a call goes from a state to INCOMING, it means it's a group call that just ended
    call.reason(state === CALL_STATE.INCOMING ? REASON.STILL_ONGOING : undefined);
    call.state(state);

    switch (state) {
      case CALL_STATE.MEDIA_ESTAB:
        this.sendCallingEvent(EventName.CALLING.ESTABLISHED_CALL, call, {
          [Segmentation.CALL.DIRECTION]: this.getCallDirection(call),
        });
        call.startedAt(Date.now());
        break;
    }
  };

  private readonly getCallDirection = (call: Call): CALL_DIRECTION => {
    return matchQualifiedIds(call.initiator, call.getSelfParticipant().user.qualifiedId)
      ? CALL_DIRECTION.OUTGOING
      : CALL_DIRECTION.INCOMING;
  };

  private updateParticipantMutedState(call: Call, members: QualifiedWcallMember[]): void {
    members.forEach(member => {
      call.getParticipant(member.userId, member.clientid)?.isMuted(member.muted !== 0 && !isNan(member.muted));
    });
  }

  private updateParticipantVideoState(call: Call, members: QualifiedWcallMember[]): void {
    members.forEach(member => {
      call.getParticipant(member.userId, member.clientid)?.videoState(member.vrecv);
    });
  }

  private updateParticipantAudioState(call: Call, members: QualifiedWcallMember[]): void {
    members.forEach(member => {
      call
        .getParticipant(member.userId, member.clientid)
        ?.isAudioEstablished(member.aestab === AUDIO_STATE.ESTABLISHED);
    });
  }

  private updateParticipantList(call: Call, members: QualifiedWcallMember[]): void {
    const newMembers = members
      .filter(({userId, clientid}) => {
        return isUndefined(call.getParticipant(userId, clientid));
      })
      .map(({userId, clientid}) => {
        const user = this.userRepository.findUserById(userId);
        if (isUndefined(user)) {
          return null;
        }
        return new Participant(user, clientid, this.clock);
      })
      .filter((participant): participant is Participant => {
        return !isNullOrUndefined(participant);
      });

    const removedMembers = call.participants().filter(participant => {
      return isUndefined(
        members.find(({userId, clientid}) => {
          return participant.doesMatchIds(userId, clientid);
        }),
      );
    });

    newMembers.forEach(participant => {
      call.participants.unshift(participant);
    });
    removedMembers.forEach(participant => {
      participant.clearNetworkStats();
      call.participants.remove(participant);
    });

    if (call.participants().length > call.analyticsMaximumParticipants) {
      call.analyticsMaximumParticipants = call.participants().length;
    }

    call.updatePages();
    this.changeCallPage(call, call.currentPage());
  }

  private readonly handleCallParticipantChanges = (convId: SerializedConversationId, membersJson: string): void => {
    const conversationId = this.parseQualifiedId(convId);
    const call = this.findCall(conversationId);

    if (isUndefined(call)) {
      return;
    }

    const {members: serializedMembers}: {members: WcallMember[]} = JSON.parse(membersJson);
    const members: QualifiedWcallMember[] = serializedMembers.map(member => {
      return {
        ...member,
        userId: this.parseQualifiedId(member.userid),
      };
    });

    this.handleOneToOneMlsCallParticipantLeave(conversationId, members);
    this.updateParticipantList(call, members);
    this.updateParticipantMutedState(call, members);
    this.updateParticipantVideoState(call, members);
    this.updateParticipantAudioState(call, members);
    this.handleCallParticipantChange(conversationId, members);
  };

  private readonly handleOneToOneMlsCallParticipantLeave = (
    conversationId: QualifiedId,
    members: QualifiedWcallMember[],
  ): void => {
    const conversation = this.getConversationById(conversationId);
    const call = this.findCall(conversationId);

    if (
      isUndefined(conversation) ||
      !this.isMLSConference(conversation) ||
      !conversation.is1to1() ||
      isUndefined(call)
    ) {
      return;
    }

    const selfParticipant = call.getSelfParticipant();

    // Call guests come and go, only the other member of the conversation ends the call
    const nextOtherParticipant = members.find(participant => {
      return (
        !matchQualifiedIds(participant.userId, selfParticipant.user.qualifiedId) &&
        !this.callGuestState.isGuest(conversationId, participant.userId)
      );
    });

    if (isUndefined(nextOtherParticipant)) {
      return;
    }

    const currentOtherParticipant = call.participants().find(participant => {
      return matchQualifiedIds(nextOtherParticipant.userId, participant.user.qualifiedId);
    });

    if (isUndefined(currentOtherParticipant)) {
      return;
    }

    const isCurrentlyEstablished = currentOtherParticipant.isAudioEstablished();
    const {aestab: newEstablishedStatus} = nextOtherParticipant;

    if (isCurrentlyEstablished && newEstablishedStatus === AUDIO_STATE.CONNECTING) {
      call.epochCache.clean();
      call.epochCache.disable();
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.leave1on1MLSConference(conversationId);
      });
    }
  };

  private readonly requestClients = async (wUser: number, convId: SerializedConversationId): Promise<void> => {
    const call = this.findCall(this.parseQualifiedId(convId));
    if (isUndefined(call)) {
      this.logger.warn(`Unable to find a call for the conversation id of ${convId}`);
      return;
    }

    const {conversation} = call;
    const epochSource = this.getConferenceEpochSource(conversation);

    if (!isUndefined(epochSource)) {
      const subconversationEpochInfo = await this.subconversationService.getSubconversationEpochInfo(
        conversation.qualifiedId,
        epochSource.parentGroupId,
      );

      if (!isNullOrUndefined(subconversationEpochInfo)) {
        this.setEpochInfo(conversation.qualifiedId, subconversationEpochInfo);
        this.onConferenceMembersUpdated(conversation.qualifiedId, subconversationEpochInfo.members);
      }

      return;
    }

    await this.pushClients(call);
  };

  private readonly requestNewEpoch = async (_wUser: number, convId: SerializedConversationId): Promise<void> => {
    const qualifiedConversationId = this.parseQualifiedId(convId);
    return this.updateConferenceSubconversationEpoch(qualifiedConversationId);
  };

  private readonly getCallMediaStream = async (
    convId: SerializedConversationId,
    audio: boolean,
    camera: boolean,
    screen: boolean,
  ): Promise<MediaStream> => {
    const connectionTest = this.connectionTest;
    if (connectionTest?.id === convId) {
      const stream = await this.getMediaStream({audio, camera, screen}, true);
      if (this.connectionTest !== connectionTest || connectionTest.closed === true) {
        stream.getTracks().forEach(track => {
          track.stop();
        });
        throw new Error('AVS connection test already ended');
      }
      connectionTest.stream?.getTracks().forEach(track => {
        track.stop();
      });
      connectionTest.stream = stream;
      return stream;
    }
    const call = this.findCall(this.parseQualifiedId(convId));
    if (isUndefined(call)) {
      return Promise.reject();
    }

    const selfParticipant = call.getSelfParticipant();
    const query = {audio, camera, screen};

    try {
      if (screen && selfParticipant.sharesScreen()) {
        return selfParticipant.getMediaStream();
      }

      backgroundEffectsStore.getState().setIsInitializing(true);

      const mediaStream = await this.acquireCallMedia(call, query);

      if (selfParticipant.videoState() === VIDEO_STATE.STOPPED) {
        selfParticipant.releaseVideoStream(true);
      }

      return mediaStream;
    } catch (error: unknown) {
      this.logger.warn('Failed to get call media stream', {error});

      this.handleMediaStreamError(call, query, error);

      return selfParticipant.getMediaStream();
    } finally {
      backgroundEffectsStore.getState().setIsInitializing(false);
    }
  };

  private readonly updateActiveSpeakers = (wuser: number, convId: string, rawJson: string): void => {
    const call = this.findCall(this.parseQualifiedId(convId));
    const activeSpeakers: ActiveSpeakers = JSON.parse(rawJson);
    if (!isUndefined(call) && isTruthy(activeSpeakers)) {
      call.setActiveSpeakers(
        activeSpeakers.audio_levels.map(({userid, clientid, audio_level_now}) => {
          return {
            clientId: clientid,
            levelNow: audio_level_now,
            userId: this.parseQualifiedId(userid),
          };
        }),
      );
    }
  };

  private readonly updateCallAudioStreams = (
    convId: SerializedConversationId,
    streamId: string,
    streams: readonly MediaStream[] | null,
  ): void => {
    const call = this.findCall(this.parseQualifiedId(convId));
    if (isUndefined(call)) {
      return;
    }

    if (streams === null || streams.length === 0) {
      call.removeAudio(streamId);
      return;
    }

    const [stream] = streams;
    if (stream.getAudioTracks().length > 0) {
      call.addAudio(streamId, stream);
    }

    call.playAudioStreams();
  };

  private readonly updateParticipantVideoStream = (
    remoteConversationId: SerializedConversationId,
    remoteUserId: UserId,
    remoteClientId: ClientId,
    streams: readonly MediaStream[] | null,
  ): void => {
    const conversationId = this.parseQualifiedId(remoteConversationId);
    const userId = this.parseQualifiedId(remoteUserId);
    let participant = this.findParticipant(conversationId, userId, remoteClientId);
    if (isUndefined(participant)) {
      const call = this.findCall(conversationId);
      if (call?.conversationType !== CONV_TYPE.ONEONONE) {
        return;
      }
      const user = this.userRepository.findUserById(userId);
      if (!isUndefined(user)) {
        participant = new Participant(user, remoteClientId, this.clock);
        call?.addParticipant(participant);
      }
    }

    if (streams === null || streams.length === 0) {
      participant?.releaseVideoStream(false);
      return;
    }

    const [stream] = streams;
    if (stream.getVideoTracks().length > 0 && participant?.videoStream() !== stream) {
      const call = this.findCall(conversationId);
      if (call?.conversationType !== CONV_TYPE.ONEONONE) {
        stream?.getVideoTracks().forEach(track => {
          track.onended = () => {
            participant?.videoState(VIDEO_STATE.RECONNECTING);
            participant?.releaseVideoStream(true);
          };
        });
      }
      participant?.videoStream(stream);
    }
  };

  private readonly audioCbrChanged = (userid: UserId, clientid: ClientId, enabled: number): void => {
    const activeCall = this.callState.calls()[0];
    if (!isUndefined(activeCall) && !Config.getConfig().FEATURE.ENFORCE_CONSTANT_BITRATE) {
      activeCall.isCbrEnabled(enabled !== 0 && !isNan(enabled));
    }
  };

  private readonly videoStateChanged = (
    convId: SerializedConversationId,
    userid: UserId,
    clientId: ClientId,
    state: VIDEO_STATE,
  ): void => {
    const call = this.findCall(this.parseQualifiedId(convId));
    const userId = this.parseQualifiedId(userid);
    if (isUndefined(call)) {
      return;
    }

    const participant = call.getParticipant(userId, clientId);
    if (isUndefined(participant)) {
      return;
    }

    const selfParticipant = call.getSelfParticipant();
    const isSameUser = selfParticipant.doesMatchIds(userId, clientId);

    // user has just started to share their screen
    if (participant.videoState() !== VIDEO_STATE.SCREENSHARE && state === VIDEO_STATE.SCREENSHARE) {
      participant.startedScreenSharingAt(Date.now());
    }

    // user has stopped sharing their screen
    if (participant.videoState() === VIDEO_STATE.SCREENSHARE && state !== VIDEO_STATE.SCREENSHARE) {
      if (isSameUser) {
        selfParticipant.releaseVideoStream(true);
      }
      this.sendCallingEvent(EventName.CALLING.SCREEN_SHARE, call, {
        [Segmentation.SCREEN_SHARE.DIRECTION]: isSameUser ? CALL_DIRECTION.OUTGOING : CALL_DIRECTION.INCOMING,
        [Segmentation.SCREEN_SHARE.DURATION]:
          Math.ceil((Date.now() - participant.startedScreenSharingAt()) / screenShareDurationBucketInMilliseconds) *
          screenShareDurationBucketInSeconds,
      });
    }

    if (state === VIDEO_STATE.STARTED) {
      call.analyticsAvSwitchToggle = true;
    }

    if (state === VIDEO_STATE.SCREENSHARE) {
      call.analyticsScreenSharing = true;
    }

    call
      .participants()
      .filter(participant => {
        return participant.doesMatchIds(userId, clientId);
      })
      .forEach(participant => {
        participant.videoState(state);
      });
  };

  private readonly metricsReceived = (metricName: string, metrics: string): void => {
    this.logger.info('Calling metrics:', {metrics});
  };

  private readonly sendCallingEvent = (
    eventName: string,
    call: Call,
    customSegmentations: Record<string, any> = {},
  ): void => {
    const {conversation} = call;
    const participants = conversation.participating_user_ets();
    const selfUserTeamId = call.getSelfParticipant().user.id;
    const guests = participants.filter(user => {
      return user.isGuest();
    }).length;
    const guestsWireless = participants.filter(user => {
      return user.isTemporaryGuest();
    }).length;
    const guestsPro = participants.filter(user => {
      return isNonEmptyString(user.teamId) && user.teamId !== selfUserTeamId;
    }).length;
    const servicesCount = conversation.servicesCount();
    const servicesCountOrZero =
      isNullOrUndefined(servicesCount) || servicesCount === 0 || isNan(servicesCount) ? 0 : servicesCount;
    const segmentations = {
      [Segmentation.CONVERSATION.GUESTS]: roundLogarithmic(guests, conversationStatisticsRoundingFactor),
      [Segmentation.CONVERSATION.GUESTS_PRO]: roundLogarithmic(guestsPro, conversationStatisticsRoundingFactor),
      [Segmentation.CONVERSATION.GUESTS_WIRELESS]: roundLogarithmic(
        guestsWireless,
        conversationStatisticsRoundingFactor,
      ),
      [Segmentation.CONVERSATION.SERVICES]: roundLogarithmic(servicesCountOrZero, conversationStatisticsRoundingFactor),
      [Segmentation.CONVERSATION.SIZE]: roundLogarithmic(
        conversation.participating_user_ets().length,
        conversationStatisticsRoundingFactor,
      ),
      [Segmentation.CONVERSATION.TYPE]: trackingHelpers.getConversationType(conversation),
      [Segmentation.CALL.VIDEO]: call.getSelfParticipant().sharesCamera(),
      ...customSegmentations,
    };
    amplify.publish(WebAppEvents.ANALYTICS.EVENT, eventName, segmentations);
  };

  //##############################################################################
  // Call guests
  //##############################################################################

  private isSelf(userId: QualifiedId): boolean {
    return !isNullOrUndefined(this.selfUser) && matchQualifiedIds(this.selfUser.qualifiedId, userId);
  }

  /** Whether the user is a member of the conversation other than the self user */
  private isConversationMember(conversation: Conversation, userId: QualifiedId): boolean {
    return conversation.participating_user_ids().some(participantId => {
      return matchQualifiedIds(participantId, userId);
    });
  }

  private getCallGuestSession(conversationId: QualifiedId): CallGuestSession | undefined {
    return this.callGuestSessions.get(this.serializeQualifiedId(conversationId));
  }

  /** Whether the session was not ended (or replaced) while an asynchronous step was running */
  private isCurrentCallGuestSession(session: CallGuestSession): boolean {
    return this.getCallGuestSession(session.call.conversation.qualifiedId) === session;
  }

  private isCallGuestConversation(conversation: Conversation): boolean {
    return !isUndefined(this.getCallGuestSession(conversation.qualifiedId));
  }

  /**
   * Ends the call guest session of a call AVS does not know yet, returns whether there was one.
   * Declining a ringing invitation keeps it: the self user may be in the call on another device, and the members
   * would otherwise remove all its clients from the call. Hanging up a call this client joined leaves the guests.
   */
  private endPendingCallGuestSession(conversationId: QualifiedId): boolean {
    const session = this.getCallGuestSession(conversationId);
    if (isUndefined(session) || session.phase === 'joined') {
      return false;
    }
    const shouldLeaveGuestList = session.phase !== 'ringing';
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.endCallAsGuest(conversationId, shouldLeaveGuestList);
    });
    return true;
  }

  /**
   * Where the epoch info of a conference comes from: the conversation's own group for its members,
   * no parent group for a call guest (it only is a member of the subconversation).
   * `undefined` if the conversation does not host an MLS conference.
   */
  private getConferenceEpochSource(conversation: Conversation): {parentGroupId: string | undefined} | undefined {
    if (this.isCallGuestConversation(conversation)) {
      return {parentGroupId: undefined};
    }
    return this.isMLSConference(conversation) ? {parentGroupId: conversation.groupId} : undefined;
  }

  /**
   * Calling messages sent in the conference subconversation of a 1:1 conversation come from, or go to, call guests.
   * Call guests can only write there, so such a message always concerns the conversation of that subconversation:
   * the conversation it names itself is ignored, a guest could otherwise act on any other call.
   * Returns `undefined` for messages that are not sent in the subconversation of a 1:1 conversation.
   */
  private getCallGuestsConversationOfSubconversationMessage(event: CallingEvent): Conversation | undefined {
    const {subconv, qualified_conversation: deliveringConversationId} = event;
    if (isUndefined(subconv) || isUndefined(deliveringConversationId)) {
      return undefined;
    }
    const deliveringConversation = this.getConversationById(deliveringConversationId);
    if (isUndefined(deliveringConversation)) {
      return undefined;
    }
    return this.isCallGuestConversation(deliveringConversation) || deliveringConversation.is1to1()
      ? deliveringConversation
      : undefined;
  }

  /** Whether a calling message received through the conference subconversation of a 1:1 conversation is processed */
  private isAcceptedCallGuestsMessage(conversation: Conversation, senderId: QualifiedId, messageType: string): boolean {
    if (this.isCallGuestConversation(conversation)) {
      // A guest takes part in the call, nobody moderates it nor sets up another call with it
      if (!isMessageTypeForCallGuests(messageType)) {
        this.logger.warn('Ignoring a calling message not meant for call guests', {messageType});
        return false;
      }
      return true;
    }

    if (this.isSelf(senderId) || this.isConversationMember(conversation, senderId)) {
      // Members copy their messages to the subconversation for the call guests only,
      // the other members already got them through the conversation itself.
      return false;
    }

    if (!isMessageTypeAcceptedFromCallGuest(messageType)) {
      this.logger.warn('Ignoring a calling message not accepted from call guests', {messageType});
      return false;
    }
    const isFromCallGuest = this.callGuestState.isGuest(
      conversation.qualifiedId,
      senderId,
      this.serverTimeHandler.toServerTimestamp(),
    );
    // A guest takes part in a call the self user is in: it can never make the self user ring
    const joinedCall = this.callState.joinedCall();
    const hasJoinedCall =
      joinedCall?.conversationType === CONV_TYPE.CONFERENCE_MLS &&
      matchQualifiedIds(joinedCall.conversation.qualifiedId, conversation.qualifiedId);
    if (!isFromCallGuest || !hasJoinedCall) {
      this.logger.warn('Ignoring a calling message of a user that is not a guest of the joined call');
      return false;
    }
    return true;
  }

  /** Whether the self user takes part in the 1:1 conference of the conversation (it started or answered it) */
  private isTakingPartInConference(conversationId: QualifiedId): boolean {
    const call = this.findCall(conversationId);
    return call?.conversationType === CONV_TYPE.CONFERENCE_MLS && call.isActive();
  }

  /** Keeps the latest announcement of a 1:1 conference the self user takes part in, to relay it to new guests */
  private rememberConferenceSetupPayload(conversation: Conversation, payload: string): void {
    if (
      this.isCallGuestConversation(conversation) ||
      !conversation.is1to1() ||
      !this.isTakingPartInConference(conversation.qualifiedId)
    ) {
      return;
    }
    this.lastConferenceSetupPayloads.set(this.serializeQualifiedId(conversation.qualifiedId), payload);
  }

  /** Guests are invited into one call: they are loaded again when the next call is joined */
  private forgetCallGuests(conversationId: QualifiedId): void {
    this.callGuestState.setGuests(conversationId, []);
    this.subconversationService.setConferenceCallGuests(conversationId, []);
    this.clearCallGuestExpiryTimer(conversationId);
  }

  private forgetConferenceSetup(conversationId: QualifiedId): void {
    const key = this.serializeQualifiedId(conversationId);
    this.lastConferenceSetupPayloads.delete(key);
    this.callGuestClientsInSubconversation.delete(key);
    this.callGuestClientsWithConferenceSetup.delete(key);
  }

  /** The invitations meant for the current call: invitations outlive a call and the next call is another one */
  private getInvitationsOfCurrentCall(conversationId: QualifiedId, guests: readonly CallGuest[]): CallGuest[] {
    const callStartedAt = this.callStartTimes.get(this.serializeQualifiedId(conversationId));
    return guests.filter(guest => {
      return isInvitationOfCall(guest, callStartedAt);
    });
  }

  private getActiveCallGuests(conversationId: QualifiedId): readonly CallGuest[] {
    return this.callGuestState.getActiveGuests(conversationId, this.serverTimeHandler.toServerTimestamp());
  }

  /** Shows the reactions sent by a participant of the joined call */
  private showInCallEmojis(conversationId: QualifiedId, userId: QualifiedId, reactions: Record<string, number>): void {
    const currentCall = this.callState.joinedCall();
    if (
      isUndefined(currentCall) ||
      !matchQualifiedIds(currentCall.conversation.qualifiedId, conversationId) ||
      isNullOrUndefined(this.selfUser)
    ) {
      return;
    }

    const senderParticipant = currentCall.participants().find(participant => {
      return matchQualifiedIds(participant.user.qualifiedId, userId);
    });

    // Reactions come from other users: only a few are shown, whatever they ask for
    const emojis: string[] = Object.entries(sanitizeInCallEmojis(reactions)).flatMap(([key, value]) => {
      return Array<string>(value).fill(key);
    });

    const isSelf = this.isSelf(userId);

    const newEmojis = emojis.map(emoji => {
      const id = createUuid();

      return {
        id: `${Date.now()}-${id}`,
        emoji,
        left: Math.random() * emojiHorizontalRangeInPixels,
        from: isSelf ? this.translate('conversationYouAccusative') : (senderParticipant?.user.name() ?? ''),
      };
    });

    this.callState.emojis([...this.callState.emojis(), ...newEmojis]);

    setTimeout(() => {
      const remainingEmojis = this.callState.emojis().filter(item => {
        return !newEmojis.some(newItem => {
          return newItem.id === item.id;
        });
      });
      this.callState.emojis(remainingEmojis);
    }, CallingRepository.EMOJI_TIME_OUT_DURATION);
  }

  /** Updates the raised hand of a participant of the joined call */
  private updateRaisedHand(
    conversationId: QualifiedId,
    userId: QualifiedId,
    isHandUp: boolean,
    time: string | undefined,
  ): void {
    const currentCall = this.callState.joinedCall();
    if (
      isUndefined(currentCall) ||
      !matchQualifiedIds(currentCall.conversation.qualifiedId, conversationId) ||
      isNullOrUndefined(this.selfUser)
    ) {
      this.logger.info('Ignored hand raise event because no active call was found');
      return;
    }

    const participant = currentCall.participants().find(participant => {
      return matchQualifiedIds(participant.user.qualifiedId, userId);
    });

    if (isUndefined(participant)) {
      this.logger.info('Ignored hand raise event because no active participant was found');
      return;
    }

    const isSelf = this.isSelf(userId);

    const handRaisedAt = isNonEmptyString(time) ? new Date(time).getTime() : new Date().getTime();
    participant.handRaisedAt(isHandUp ? handRaisedAt : null);

    if (!isHandUp) {
      return;
    }

    const name = participant.user.name();
    const handUpMessage = isSelf
      ? this.translate('videoCallParticipantRaisedSelfHandUp')
      : this.translate('videoCallParticipantRaisedTheirHandUp', {name});

    window.dispatchEvent(
      new CustomEvent(WebAppEvents.CALL.HAND_RAISED, {
        detail: {
          notificationMessage: handUpMessage,
        },
      }),
    );
  }

  /**
   * Whether this client is the one member client copying the calling messages to the call guests, and removing the
   * clients that must no longer take part in the call
   */
  private isSelfCallGuestForwarder(conversationId: QualifiedId): boolean {
    const call = this.findCall(conversationId);
    const selfUser = this.selfUser;
    const selfClientId = this.selfClientId;
    if (isUndefined(call) || isNullOrUndefined(selfUser) || !isNonEmptyString(selfClientId)) {
      return false;
    }
    const memberClientsInCall = call
      .participants()
      .filter(participant => {
        const userId = participant.user.qualifiedId;
        return this.isSelf(userId) || this.isConversationMember(call.conversation, userId);
      })
      .map(participant => {
        return {userId: participant.user.qualifiedId, clientId: participant.clientId};
      });
    return isCallGuestForwarder({
      self: {userId: selfUser.qualifiedId, clientId: selfClientId},
      guests: this.getActiveCallGuests(conversationId),
      memberClientsInCall,
    });
  }

  /** Whether clients of call guests are in the conference subconversation */
  private hasCallGuestClients(conversationId: QualifiedId): boolean {
    return (this.callGuestClientsInSubconversation.get(this.serializeQualifiedId(conversationId))?.size ?? 0) > 0;
  }

  /**
   * Sends a calling message of the conversation to the call guests, when some are in the call and this client is the
   * forwarding one. Once an announcement got through, the guests in the call know about the call.
   */
  private relayToCallGuests(
    conversationId: QualifiedId,
    payload: string,
    messageType: string | undefined,
    what: string,
  ): void {
    if (!this.hasCallGuestClients(conversationId) || !this.isSelfCallGuestForwarder(conversationId)) {
      return;
    }
    const key = this.serializeQualifiedId(conversationId);
    // The clients in the subconversation get the announcement: they are not sent it again while it is on its way
    const recipients = isConferenceSetupMessageType(messageType)
      ? [...(this.callGuestClientsInSubconversation.get(key) ?? [])].filter(client => {
          return !(this.callGuestClientsWithConferenceSetup.get(key)?.has(client) ?? false);
        })
      : [];
    if (recipients.length > 0) {
      this.callGuestClientsWithConferenceSetup.set(
        key,
        new Set([...(this.callGuestClientsWithConferenceSetup.get(key) ?? []), ...recipients]),
      );
    }
    this.fireAndForgetInvoker.fireAndForget(async () => {
      try {
        await this.sendCallingMessageToConferenceSubconversation(conversationId, payload);
      } catch (error: unknown) {
        this.logger.warn(`Failed to ${what}`, {error});
        // They get the announcement again with the next epoch, or the next announcement
        const clientsWithSetup = [...(this.callGuestClientsWithConferenceSetup.get(key) ?? [])].filter(client => {
          return !recipients.includes(client);
        });
        this.callGuestClientsWithConferenceSetup.set(key, new Set(clientsWithSetup));
      }
    });
  }

  /**
   * Call guests only receive the messages of the conference subconversation.
   * While some of them are in the call, the calling messages meant for them are copied there.
   */
  private mirrorCallingMessageToCallGuests(conversationId: QualifiedId, payload: string): void {
    const messageType = getCallingMessageType(payload);
    if (!isMessageTypeForCallGuests(messageType)) {
      return;
    }
    const conversation = this.getConversationById(conversationId);
    if (
      isUndefined(conversation) ||
      !conversation.is1to1() ||
      this.isCallGuestConversation(conversation) ||
      this.findCall(conversationId)?.conversationType !== CONV_TYPE.CONFERENCE_MLS
    ) {
      return;
    }
    if (isConferenceSetupMessageType(messageType)) {
      this.rememberConferenceSetupPayload(conversation, payload);
    }
    this.relayToCallGuests(conversationId, payload, messageType, 'copy a calling message to the call guests');
  }

  /**
   * The announcements of the call (CONFSTART, CONFCHECK) are sent by whichever client AVS picks, which may be the
   * other member rather than the forwarding one. The forwarding client copies them to the call guests too, so they
   * keep hearing about the call whoever announces it. Its own announcements are copied when they are sent.
   */
  private forwardMemberConferenceSetupToCallGuests(
    conversation: Conversation,
    senderId: QualifiedId,
    payload: string,
    messageType: string,
  ): void {
    if (this.isCallGuestConversation(conversation) || !conversation.is1to1() || this.isSelf(senderId)) {
      return;
    }
    const conversationId = conversation.qualifiedId;
    if (this.findCall(conversationId)?.conversationType !== CONV_TYPE.CONFERENCE_MLS) {
      return;
    }
    this.relayToCallGuests(
      conversationId,
      payload,
      messageType,
      'forward a conference announcement to the call guests',
    );
  }

  /** The clients of the conference subconversation changed (new epoch) */
  private onConferenceMembersUpdated(conversationId: QualifiedId, members: SubconversationEpochInfoMember[]): void {
    this.relayConferenceSetupToNewCallGuests(conversationId, members);
    this.removeClientsNoLongerInCall(conversationId);
  }

  /**
   * A call guest joining the subconversation does not know about the call yet.
   * Once its clients show up in the subconversation, the latest conference announcement is sent to them.
   * The message gets a fresh timestamp, so AVS considers the call as current and lets the guest join it.
   * Without any announcement yet, they get the next one.
   */
  private relayConferenceSetupToNewCallGuests(
    conversationId: QualifiedId,
    members: SubconversationEpochInfoMember[],
  ): void {
    const key = this.serializeQualifiedId(conversationId);
    const guests = this.getActiveCallGuests(conversationId);
    const toClientKey = ({userid, clientid}: SubconversationEpochInfoMember): string => {
      return `${userid}:${clientid}`;
    };
    const guestClients = new Set(
      members
        .filter(member => {
          const memberId = this.parseQualifiedId(member.userid);
          return (
            member.in_subconv &&
            guests.some(guest => {
              return matchQualifiedIds(guest.qualified_id, memberId);
            })
          );
        })
        .map(toClientKey),
    );
    if (guestClients.size === 0) {
      this.callGuestClientsInSubconversation.delete(key);
      this.callGuestClientsWithConferenceSetup.delete(key);
      return;
    }

    // Clients that left are forgotten, so that they get the announcement again when they come back
    const clientsWithSetup = [...(this.callGuestClientsWithConferenceSetup.get(key) ?? [])].filter(client => {
      return guestClients.has(client);
    });
    this.callGuestClientsInSubconversation.set(key, guestClients);
    this.callGuestClientsWithConferenceSetup.set(key, new Set(clientsWithSetup));
    if (clientsWithSetup.length === guestClients.size) {
      return;
    }

    const payload = this.lastConferenceSetupPayloads.get(key);
    if (isUndefined(payload)) {
      this.logger.info('No conference announcement known yet, the call guests get the next one');
      return;
    }
    this.relayToCallGuests(
      conversationId,
      payload,
      getCallingMessageType(payload),
      'relay the conference announcement to the call guests',
    );
  }

  /** Forgets the clients of users that are no longer guests of the call */
  private forgetCallGuestClients(conversationId: QualifiedId, userIds: readonly QualifiedId[]): void {
    const key = this.serializeQualifiedId(conversationId);
    const isOfRemainingGuest = (client: string): boolean => {
      const [userid = ''] = client.split(':');
      const clientUserId = this.parseQualifiedId(userid);
      return !userIds.some(userId => {
        return matchQualifiedIds(userId, clientUserId);
      });
    };
    [this.callGuestClientsInSubconversation, this.callGuestClientsWithConferenceSetup].forEach(clientsByCall => {
      const remainingClients = [...(clientsByCall.get(key) ?? [])].filter(isOfRemainingGuest);
      if (remainingClients.length === 0) {
        clientsByCall.delete(key);
      } else {
        clientsByCall.set(key, new Set(remainingClients));
      }
    });
  }

  /**
   * Clients of users that are neither members of the conversation nor current guests of the call (e.g. guests whose
   * invitation expired, or who were removed while no member was online) must not derive the keys of the call anymore.
   * The forwarding client removes them from the subconversation.
   */
  private removeClientsNoLongerInCall(conversationId: QualifiedId): void {
    const conversation = this.conversationState.findConversation(conversationId);
    if (
      isUndefined(conversation) ||
      !isMLSConversation(conversation) ||
      !conversation.is1to1() ||
      !this.callGuestState.isSupportedByBackend() ||
      !this.isTakingPartInConference(conversationId) ||
      !this.isSelfCallGuestForwarder(conversationId)
    ) {
      return;
    }
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.subconversationService
        .removeStrangersFromConferenceSubconversation(conversationId, conversation.groupId)
        .catch((error: unknown) => {
          this.logger.warn('Failed to remove the clients no longer in the call from the subconversation', {error});
        });
    });
  }

  private async sendCallingMessageToConferenceSubconversation(
    conversationId: QualifiedId,
    content: string,
  ): Promise<void> {
    await this.sendToConferenceSubconversation(
      conversationId,
      MessageBuilder.buildCallMessage({content, qualifiedConversationId: conversationId}),
    );
  }

  /**
   * Sends a message of their own (reaction, raised hand) to the call guests: they are not members of the
   * conversation, the other members already got it there. Every sender copies its own messages, so there is no
   * duplicate.
   */
  private async copyToCallGuests(conversationId: QualifiedId, payload: GenericMessage): Promise<void> {
    if (!this.hasCallGuestClients(conversationId)) {
      return;
    }
    await this.sendToConferenceSubconversation(conversationId, payload).catch((error: unknown) => {
      this.logger.warn('Failed to copy a message to the call guests', {error});
    });
  }

  private async sendToConferenceSubconversation(conversationId: QualifiedId, payload: GenericMessage): Promise<void> {
    const coreServices = this.core.service;
    if (isUndefined(coreServices)) {
      throw new Error('Core services are not initialized');
    }
    const groupId = await this.subconversationService.getSubconversationGroupId(
      conversationId,
      SUBCONVERSATION_ID.CONFERENCE,
    );
    if (!isNonEmptyString(groupId)) {
      throw new Error('The conference subconversation is not joined');
    }

    await coreServices.conversation.send({
      protocol: CONVERSATION_PROTOCOL.MLS,
      groupId,
      conversationId,
      payload,
    });
  }

  /** Handles the backend events announcing that call guests were added to or removed from a 1:1 call */
  async handleCallGuestEvent(
    event: ConversationCallGuestAddEvent | ConversationCallGuestRemoveEvent,
    source?: EventSource,
  ): Promise<void> {
    if (this.isSoftLock) {
      return;
    }
    const conversationId = event.qualified_conversation;
    if (isUndefined(conversationId)) {
      // Call guests come with API versions that always qualify conversation ids
      this.logger.warn('Ignoring call guest event without qualified conversation', {type: event.type});
      return;
    }

    if (event.type === CONVERSATION_EVENT.CALL_GUEST_ADD) {
      const parsedData = conversationCallGuestAddDataSchema.safeParse(event.data);
      if (!parsedData.success) {
        this.logger.warn('Ignoring malformed call guest event', {type: event.type});
        return;
      }
      await this.onCallGuestsAdded(conversationId, parsedData.data.guests, event.time, source);
      return;
    }

    const parsedData = conversationCallGuestRemoveDataSchema.safeParse(event.data);
    if (!parsedData.success) {
      this.logger.warn('Ignoring malformed call guest event', {type: event.type});
      return;
    }
    await this.onCallGuestsRemoved(conversationId, parsedData.data.qualified_users);
  }

  private async onCallGuestsAdded(
    conversationId: QualifiedId,
    guests: CallGuest[],
    time: string,
    source?: EventSource,
  ): Promise<void> {
    const conversation = this.conversationState.findConversation(conversationId);
    if (!isUndefined(conversation)) {
      if (isUndefined(this.findCall(conversationId))) {
        // Guests are invited into a call: they are loaded when the call is joined
        return;
      }
      // Only guests invited by a member of the conversation take part in its calls
      const invitedGuests = guests.filter(guest => {
        return this.isSelf(guest.inviter) || this.isConversationMember(conversation, guest.inviter);
      });
      this.callGuestState.addGuests(conversationId, this.getInvitationsOfCurrentCall(conversationId, invitedGuests));
      await this.syncCallGuests(conversationId);
      return;
    }

    const selfUser = this.selfUser;
    const invitation = isNullOrUndefined(selfUser)
      ? undefined
      : guests.find(guest => {
          return matchQualifiedIds(guest.qualified_id, selfUser.qualifiedId);
        });
    if (isUndefined(invitation)) {
      this.logger.info('Ignoring call guest event of an unknown conversation');
      return;
    }
    await this.receiveCallInvitation(conversationId, invitation, time, source);
  }

  private async onCallGuestsRemoved(conversationId: QualifiedId, userIds: QualifiedId[]): Promise<void> {
    const callGuestSession = this.getCallGuestSession(conversationId);
    if (!isUndefined(callGuestSession)) {
      if (
        userIds.some(userId => {
          return this.isSelf(userId);
        })
      ) {
        this.logger.info('The self user was removed from the call guests');
        await this.endCallAsGuest(conversationId, false);
      }
      return;
    }

    const conversation = this.conversationState.findConversation(conversationId);
    if (isUndefined(conversation)) {
      return;
    }
    // Members and the self user are never removed from the call, whatever the event says
    const removedGuestIds = userIds.filter(userId => {
      return (
        this.callGuestState.isGuest(conversationId, userId) &&
        !this.isSelf(userId) &&
        !this.isConversationMember(conversation, userId)
      );
    });
    this.callGuestState.removeGuests(conversationId, userIds);
    this.forgetCallGuestClients(conversationId, userIds);
    await this.syncCallGuests(conversationId);

    // Guests already forgotten were removed by this client when it withdrew their invitation.
    // One member client only removes their clients, the others would send concurrent commits.
    if (removedGuestIds.length === 0 || !this.isSelfCallGuestForwarder(conversationId)) {
      return;
    }
    await this.subconversationService
      .removeUsersFromConferenceSubconversation(conversationId, removedGuestIds)
      .catch((error: unknown) => {
        this.logger.warn('Failed to remove call guests from the conference subconversation', {error});
      });
  }

  /**
   * Makes the current guests part of the call: their clients are reported to AVS from now on.
   * Their profiles are loaded so that they can be shown in the call.
   */
  private async syncCallGuests(conversationId: QualifiedId): Promise<void> {
    const activeGuests = this.getActiveCallGuests(conversationId);
    const guestIds = activeGuests.map(guest => {
      return guest.qualified_id;
    });
    this.subconversationService.setConferenceCallGuests(conversationId, guestIds);

    const call = this.findCall(conversationId);
    this.scheduleCallGuestsExpiry(conversationId, isUndefined(call) ? [] : activeGuests);
    if (call?.conversationType === CONV_TYPE.CONFERENCE_MLS && call.state() !== CALL_STATE.INCOMING) {
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.updateConferenceSubconversationEpoch(conversationId);
      });
    }
    await this.prefetchUsers(guestIds);
  }

  private clearCallGuestExpiryTimer(conversationId: QualifiedId): void {
    const key = this.serializeQualifiedId(conversationId);
    window.clearTimeout(this.callGuestExpiryTimers.get(key));
    this.callGuestExpiryTimers.delete(key);
  }

  /** The guests are synced again once the next invitation expires, which drops its clients from the call */
  private scheduleCallGuestsExpiry(conversationId: QualifiedId, activeGuests: readonly CallGuest[]): void {
    this.clearCallGuestExpiryTimer(conversationId);
    const expiryTimes = activeGuests.map(guest => {
      return Date.parse(guest.expires_at);
    });
    if (expiryTimes.length === 0) {
      return;
    }
    const delay = Math.min(
      maxTimerDelayInMilliseconds,
      Math.max(0, Math.min(...expiryTimes) - this.serverTimeHandler.toServerTimestamp()) +
        callGuestExpiryMarginInMilliseconds,
    );
    const key = this.serializeQualifiedId(conversationId);
    const timer = window.setTimeout(() => {
      if (this.callGuestExpiryTimers.get(key) !== timer) {
        return;
      }
      this.callGuestExpiryTimers.delete(key);
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.syncCallGuests(conversationId);
      });
    }, delay);
    this.callGuestExpiryTimers.set(key, timer);
  }

  private async prefetchUsers(userIds: QualifiedId[]): Promise<void> {
    const unknownUserIds = userIds.filter(userId => {
      return isUndefined(this.userRepository.findUserById(userId));
    });
    if (unknownUserIds.length === 0) {
      return;
    }
    try {
      await this.userRepository.getUsersById(unknownUserIds);
    } catch (error: unknown) {
      this.logger.warn('Failed to load the users of a call', {error});
    }
  }

  /**
   * Loads the guests of a 1:1 call, e.g. when joining a call that already has guests.
   * They are merged with the known ones: guests announced by events meanwhile are kept, and so are the known ones
   * when the guests cannot be loaded.
   */
  private async refreshCallGuests(conversationId: QualifiedId): Promise<void> {
    try {
      const {guests} = await this.apiClient.api.conversation.getSubconversationGuests(
        conversationId,
        SUBCONVERSATION_ID.CONFERENCE,
      );
      this.callGuestState.addGuests(conversationId, this.getInvitationsOfCurrentCall(conversationId, guests));
    } catch (error: unknown) {
      this.logger.info('Could not load the call guests', {error});
    }
    await this.syncCallGuests(conversationId);
  }

  /** Invites users into the call of a 1:1 conversation (they do not join the conversation itself) */
  async addCallGuests(conversationId: QualifiedId, userIds: QualifiedId[]): Promise<void> {
    const {guests} = await this.apiClient.api.conversation.postSubconversationGuests(
      conversationId,
      SUBCONVERSATION_ID.CONFERENCE,
      {qualified_users: userIds},
    );
    this.callGuestState.addGuests(conversationId, this.getInvitationsOfCurrentCall(conversationId, guests));
    await this.syncCallGuests(conversationId);
  }

  /** Removes a guest from the call of a 1:1 conversation */
  async removeCallGuest(conversationId: QualifiedId, userId: QualifiedId): Promise<void> {
    await this.apiClient.api.conversation.deleteSubconversationGuest(
      conversationId,
      SUBCONVERSATION_ID.CONFERENCE,
      userId,
    );
    await this.onCallGuestsRemoved(conversationId, [userId]);
  }

  /** The self user was invited into the call of a 1:1 conversation it is not a member of: it rings */
  private async receiveCallInvitation(
    conversationId: QualifiedId,
    invitation: CallGuest,
    time: string,
    source?: EventSource,
  ): Promise<void> {
    const selfUser = this.selfUser;
    const selfClientId = this.selfClientId;
    if (isNullOrUndefined(selfUser) || !isNonEmptyString(selfClientId)) {
      return;
    }
    if (!isUndefined(this.getCallGuestSession(conversationId))) {
      return;
    }
    if (!isUndefined(this.findCall(conversationId))) {
      return;
    }

    const now = this.serverTimeHandler.toServerTimestamp();
    const expiresAt = new Date(invitation.expires_at).getTime();
    const invitedAt = new Date(time).getTime();
    // Unreadable times are considered outdated
    const isExpired = !Number.isFinite(expiresAt) || expiresAt <= now;
    const isStale = !Number.isFinite(invitedAt) || now - invitedAt > EventRepository.CONFIG.E_CALL_EVENT_LIFETIME;
    if (isExpired || isStale) {
      this.logger.info('Ignoring an outdated call invitation', {source});
      return;
    }

    const inviter = await this.userRepository.getUserById(invitation.inviter).catch((error: unknown) => {
      this.logger.warn('Failed to load the user inviting into a call', {error});
      return undefined;
    });
    if (isUndefined(inviter) || inviter.isBlocked()) {
      this.logger.info('Ignoring a call invitation of an unknown or blocked user');
      return;
    }
    if (!isUndefined(this.getCallGuestSession(conversationId))) {
      return;
    }

    const conversation = this.createCallGuestConversation(conversationId, selfUser, inviter);

    const isMuted = Config.getConfig().FEATURE.CONFERENCE_AUTO_MUTE;
    const call = new Call(
      invitation.inviter,
      conversation,
      CONV_TYPE.CONFERENCE_MLS,
      new Participant(selfUser, selfClientId, this.clock),
      CALL_TYPE.NORMAL,
      this.mediaDevicesHandler,
      isMuted,
      true,
    );
    call.state(CALL_STATE.INCOMING);

    const session: CallGuestSession = {
      call,
      phase: 'ringing',
      callType: CALL_TYPE.NORMAL,
      hasIncomingCall: false,
      // Set when the call is ended: only hanging up leaves the guests
      shouldLeaveGuestList: false,
    };
    session.timeout = window.setTimeout(() => {
      if (this.isCurrentCallGuestSession(session)) {
        this.logger.info('Call invitation was not answered in time');
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.endCallAsGuest(conversationId, false);
        });
      }
    }, TIME_IN_MILLIS.SECOND * callGuestRingTimeoutInSeconds);
    this.callGuestSessions.set(this.serializeQualifiedId(conversationId), session);

    this.storeCall(call);
    this.incomingCallCallback(call);
  }

  /**
   * Builds the conversation a call guest sees for the call: a 1:1 with the inviter.
   * It lives only as long as the call and is never stored nor listed.
   */
  private createCallGuestConversation(conversationId: QualifiedId, selfUser: User, inviter?: User): Conversation {
    const conversation = new Conversation(
      conversationId.id,
      conversationId.domain,
      CONVERSATION_PROTOCOL.MLS,
      this.translate,
    );
    conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
    conversation.selfUser(selfUser);
    if (!isUndefined(inviter)) {
      conversation.participating_user_ids([inviter.qualifiedId]);
      conversation.participating_user_ets([inviter]);
    }
    return conversation;
  }

  private async answerCallAsGuest(call: Call, callType?: CALL_TYPE, media?: CallMediaChoice): Promise<void> {
    const conversationId = call.conversation.qualifiedId;
    const session = this.getCallGuestSession(conversationId);
    if (isUndefined(session) || session.call !== call || session.phase !== 'ringing') {
      return;
    }
    window.clearTimeout(session.timeout);
    session.phase = 'joining';
    this.pendingCallSetups.add(call);
    this.setSetupSftConfig(call);

    this.tellOwnClientsCallGuestJoined(conversationId);

    try {
      const answerCallType = this.resolveAnswerCallType(call, callType, media);
      const isVideoCall = answerCallType === CALL_TYPE.VIDEO;
      if (!isVideoCall) {
        call.getSelfParticipant().releaseVideoStream(true);
      }
      await this.warmupMediaStreams(call, true, isVideoCall);
      if (!this.isCurrentCallGuestSession(session)) {
        // Hung up while the media were prepared: nothing was joined yet
        return;
      }
      if (!isUndefined(media)) {
        this.applyChosenMicrophone(call, media.microphoneEnabled);
      } else {
        this.setMute(call.muteState() !== MuteState.NOT_MUTED);
      }
      session.callType = answerCallType;
      call.state(CALL_STATE.ANSWERED);

      // Epoch infos are kept until AVS knows the call, then given to it at once
      call.epochCache.enable();
      const unsubscribe = await this.subconversationService.subscribeToEpochUpdates(
        conversationId,
        undefined,
        () => {
          return undefined;
        },
        data => {
          this.fireAndForgetInvoker.fireAndForget(async () => {
            await this.prefetchUsers(
              data.members.map(({userid}) => {
                return this.parseQualifiedId(userid);
              }),
            );
          });
          return this.setEpochInfo(conversationId, data);
        },
      );
      if (!this.isCurrentCallGuestSession(session)) {
        // Hung up while the subconversation was joined: the cleanup may have run before the join completed
        unsubscribe();
        await this.subconversationService.leaveConferenceSubconversation(conversationId).catch((error: unknown) => {
          this.logger.warn('Failed to leave the conference subconversation as call guest', {error});
        });
        return;
      }
      callingSubscriptions.addCall(conversationId, unsubscribe);

      if (session.hasIncomingCall) {
        this.answerAnnouncedCallAsGuest(session, conversationId);
        return;
      }
      session.phase = 'awaitingCall';
      session.timeout = window.setTimeout(() => {
        if (this.isCurrentCallGuestSession(session) && session.phase === 'awaitingCall') {
          this.logger.warn('The call was not announced to the call guest in time');
          call.reason(REASON.ERROR);
          this.showCallGuestJoinFailedModal();
          // The invitation is kept: the self user did not hang up
          this.fireAndForgetInvoker.fireAndForget(async () => {
            await this.endCallAsGuest(conversationId, false);
          });
        }
      }, TIME_IN_MILLIS.SECOND * callGuestJoinTimeoutInSeconds);
    } catch (error: unknown) {
      if (!this.isCurrentCallGuestSession(session)) {
        // The self user hung up while joining, which aborted the join
        this.logger.info('Joining the call as call guest was aborted', {error});
        return;
      }
      if (error instanceof NoAudioInputError) {
        this.showNoAudioInputModal();
      } else {
        this.logger.error('Failed to join a call as call guest', {error});
        this.showCallGuestJoinFailedModal();
      }
      call.reason(REASON.ERROR);
      await this.endCallAsGuest(conversationId, false);
    }
  }

  /**
   * Every client of a call guest rings for the invitation. Once one of them accepts, the others stop ringing:
   * the guest is a member of its own self conversation, which carries the message to its other clients only.
   */
  private tellOwnClientsCallGuestJoined(conversationId: QualifiedId): void {
    const payload = JSON.stringify({type: CALL_MESSAGE_TYPE.REJECT, version: '3.0'});
    this.fireAndForgetInvoker.fireAndForget(async () => {
      try {
        await this.messageRepository.sendCallingMessageToSelfMLSConversation(payload, conversationId);
      } catch (error: unknown) {
        this.logger.info('Could not tell the other clients that the call was accepted as call guest', {error});
      }
    });
  }

  /** Another client of the self user accepted the invitation: this one stops ringing, the invitation is kept */
  private onCallGuestJoinedOnOtherClient(session: CallGuestSession, conversationId: QualifiedId): void {
    if (session.phase !== 'ringing') {
      return;
    }
    this.logger.info('The call invitation was accepted on another client');
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.endCallAsGuest(conversationId, false);
    });
  }

  private showCallGuestJoinFailedModal(): void {
    const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();
    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        close: restoreFocusCallback(),
        text: {
          message: this.translate('callGuestsJoinFailedMessage'),
          title: this.translate('callGuestsJoinFailedTitle'),
        },
        container,
      },
      'call-guest-join-failed',
      this.translate,
    );
  }

  /** AVS got the conference announcement relayed by a member: the call guest joins it */
  private onCallAnnouncedToGuest(session: CallGuestSession, conversationId: QualifiedId): void {
    switch (session.phase) {
      case 'joining': {
        session.hasIncomingCall = true;
        return;
      }
      case 'awaitingCall': {
        window.clearTimeout(session.timeout);
        this.answerAnnouncedCallAsGuest(session, conversationId);
        return;
      }
      default: {
        this.logger.info('Ignoring a call announcement for a call guest that did not accept or already joined');
      }
    }
  }

  private answerAnnouncedCallAsGuest(session: CallGuestSession, conversationId: QualifiedId): void {
    session.phase = 'joined';
    // AVS announces the call from within the received message, it is answered once that is done
    window.setTimeout(() => {
      if (!this.isCurrentCallGuestSession(session)) {
        return;
      }
      const answerResult = this.wCall?.answer(
        this.wUser,
        this.serializeQualifiedId(conversationId),
        session.callType,
        this.callState.cbrEncoding(),
      );
      if (answerResult !== 0) {
        this.logger.warn('AVS refused to join the call as call guest', {answerResult});
        session.call.reason(REASON.ERROR);
        // The invitation is kept: the self user did not hang up
        session.shouldLeaveGuestList = false;
        this.showCallGuestJoinFailedModal();
        this.fireAndForgetInvoker.fireAndForget(async () => {
          await this.cleanupCallAsGuest(session, conversationId);
        });
        return;
      }
      this.pendingCallSetups.delete(session.call);
      this.setCachedEpochInfos(session.call);
    }, 0);
  }

  /**
   * Ends the call the self user was invited into.
   * @param shouldLeaveGuestList whether the backend should be told that the self user is no longer a guest
   */
  private async endCallAsGuest(conversationId: QualifiedId, shouldLeaveGuestList: boolean): Promise<void> {
    const session = this.getCallGuestSession(conversationId);
    if (isUndefined(session)) {
      return;
    }
    session.shouldLeaveGuestList = shouldLeaveGuestList;
    if (session.phase === 'joined') {
      // AVS closes the call, which then cleans everything up
      this.wCall?.end(this.wUser, this.serializeQualifiedId(conversationId));
      return;
    }
    await this.cleanupCallAsGuest(session, conversationId);
  }

  /**
   * @param shouldEndAvsCall whether AVS may still know the call: it is ended, so that no call is left dangling there
   */
  private async cleanupCallAsGuest(
    session: CallGuestSession,
    conversationId: QualifiedId,
    shouldEndAvsCall: boolean = true,
  ): Promise<void> {
    const key = this.serializeQualifiedId(conversationId);
    if (!this.isCurrentCallGuestSession(session)) {
      return;
    }
    this.callGuestSessions.delete(key);
    window.clearTimeout(session.timeout);

    const {call} = session;
    const hasJoined = session.phase !== 'ringing';
    call.endedAt(Date.now());
    // Stops the ringing
    call.state(CALL_STATE.NONE);
    call.epochCache.clean();
    call.epochCache.disable();
    callingSubscriptions.removeCall(conversationId);
    this.pendingCallSetups.delete(call);
    this.removeCall(call);
    // Once the call is removed, AVS closing it has nothing left to clean up
    if (hasJoined && shouldEndAvsCall) {
      this.wCall?.end(this.wUser, this.serializeQualifiedId(conversationId));
    }

    if (hasJoined) {
      await this.subconversationService.leaveConferenceSubconversation(conversationId).catch((error: unknown) => {
        this.logger.warn('Failed to leave the conference subconversation as call guest', {error});
      });
    }

    const selfUser = this.selfUser;
    if (session.shouldLeaveGuestList && !isNullOrUndefined(selfUser)) {
      await this.apiClient.api.conversation
        .deleteSubconversationGuest(conversationId, SUBCONVERSATION_ID.CONFERENCE, selfUser.qualifiedId)
        .catch((error: unknown) => {
          this.logger.info('Could not leave the call guests', {error});
        });
    }
  }

  /**
   * Leave a call we joined immediately in case the browser window is closed.
   * @note Should only used by "window.onbeforeunload".
   */
  destroy(): void {
    const connectionTest = this.connectionTest;
    if (!isUndefined(connectionTest)) {
      this.wCall?.end(this.wUser, connectionTest.id);
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.callClosed(REASON.CANCELED, connectionTest.id);
      });
    }
    this.callState.calls().forEach((call: Call) => {
      this.wCall?.end(this.wUser, this.serializeQualifiedId(call.conversation.qualifiedId));
    });

    AvsDebugger.reset();
    this.wCall?.destroy(this.wUser);
  }

  //##############################################################################
  // Calling config
  //##############################################################################

  fetchConfig(limit?: number): Promise<CallConfigData> {
    return this.apiClient.api.account.getCallConfig(limit);
  }

  public showNoAudioInputModal(): void {
    const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();
    showNoAudioInputModal(this.translate, {container, close: restoreFocusCallback()});
  }

  public showNoCameraModal(): void {
    const {container, restoreFocusCallback} = this.getModalContainerAndRestoreFocusCallback();
    showNoCameraModal(this.translate, {container, close: restoreFocusCallback()});
  }

  /**
   * Helper method to get modal container and restore focus callback
   * Call this method immediately before showing a modal to ensure the correct active element is captured.
   * Prefer the currently focused window so detached calls still show modals in the window the user interacted with.
   * @returns Object containing container and focus restoration callback
   */
  getModalContainerAndRestoreFocusCallback(): ModalContainerAndRestoreFocus {
    const detachedWindow = this.callState.detachedWindow();
    const isDetachedWindow = this.callState.viewMode() === CallingViewMode.DETACHED_WINDOW;
    const activeWindow = useActiveWindowState.getState().activeWindow;
    const modalWindow =
      isDetachedWindow && !isNullOrUndefined(detachedWindow) && activeWindow === detachedWindow
        ? detachedWindow
        : window;

    const context = captureModalFocusContext({
      targetDocument: modalWindow.document,
      container: modalWindow === window ? undefined : modalWindow.document.body,
    });

    return {
      container: context.container,
      restoreFocusCallback: context.createFocusRestorationCallback,
    };
  }

  private isSelfUser(participant: Participant): boolean {
    if (this.selfUser == null || this.selfClientId == null) {
      return false;
    }
    return participant.doesMatchIds(this.selfUser.qualifiedId, this.selfClientId);
  }

  /**
   * Set the notification handling state in AVS.
   *
   * @note Inform AVS that now obsolete Call events may arrive. This prevents old calls from being displayed as missed.
   * the events NOTIFICATION_HANDLING_STATE.RECOVERY and NOTIFICATION_HANDLING_STATE.STREAM switch AVS to standby mode.
   * Both events will be ended again by NOTIFICATION_HANDLING_STATE.WEB_SOCKET.
   *
   * @param handlingState State of the notifications stream handling
   */
  private readonly setNotificationHandlingState = (handlingState: NOTIFICATION_HANDLING_STATE): void => {
    const isFetchingFromStream = handlingState !== NOTIFICATION_HANDLING_STATE.WEB_SOCKET;

    if (isFetchingFromStream) {
      this.wCall?.processNotifications(this.wUser, 1);
      this.logger.debug(`Block avs call notification handling`);
    } else {
      this.wCall?.processNotifications(this.wUser, 0);
      this.logger.debug(`Finish blocking avs call notification handling`);
    }
  };

  //##############################################################################
  // Logging
  //##############################################################################

  /**
   * Returns the call log if it is a meaningful log.
   * An avs log is considered meaningful if more lines have been added after the webapp was first initiated
   */
  public getCallLog(): string[] | undefined {
    return this.callLog.length > this.avsInitLogLength ? this.callLog : undefined;
  }

  public getMediaStreamHandler(): MediaStreamHandler {
    return this.mediaStreamHandler;
  }
}
