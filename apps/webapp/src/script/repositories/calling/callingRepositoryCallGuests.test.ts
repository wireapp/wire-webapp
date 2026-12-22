/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import 'core-js/full/reflect';
import 'fake-indexeddb/auto';

import '../../util/test/mock/wireEnvMock';
import '../../util/test/mock/webRtcMock';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CALL_TYPE, CONV_TYPE, REASON, STATE as CALL_STATE, type Wcall} from '@wireapp/avs';
import {noop} from 'noop-esm';

import {Call} from './call';
import {CallingRepository} from './callingRepository';
import {createCallGuestState, type CallGuestState} from './callGuestState';
import {CallState} from './callState';
import {CALL_MESSAGE_TYPE} from './enum/callMessageType';
import {LEAVE_CALL_REASON} from './enum/leaveCallReason';
import {Participant} from './participant';

import type {CallGuest} from '../../apiClient/conversation/callGuest';
import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {SUBCONVERSATION_ID} from '../../apiClient/conversation/subconversation';
import {
  CONVERSATION_EVENT,
  type ConversationCallGuestAddEvent,
  type ConversationCallGuestRemoveEvent,
} from '../../apiClient/event/conversationEvent';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import type {SubconversationEpochInfoMember} from '../../core/conversation/subconversationService/subconversationService';
import {TaskScheduler} from '../../core/util/taskScheduler/taskScheduler';
import type {APIClient} from '../../service/apiClientSingleton';
import type {ServerTimeHandler} from '../../time/serverTimeHandler';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';
import {translateForTest} from '../../util/test/translateForTest';
import type {ConversationState} from '../conversation/conversationState';
import type {MessageRepository} from '../conversation/messageRepository';
import {Conversation} from '../entity/conversation';
import {User} from '../entity/user/user';
import type {CallingEvent} from '../event/callingEvent';
import {CALL as CLIENT_CALL_EVENT} from '../event/client';
import type {EventRepository} from '../event/eventRepository';
import type {BackgroundEffectsHandler} from '../media/backgroundEffectsHandler';
import type {MediaStreamHandler} from '../media/mediaStreamHandler';
import {createMediaDevicesHandlerForTest} from '../media/testSupport/mediaDevicesHandlerTestSupport';
import {TeamState} from '../team/teamState';
import type {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';

const millisecondsPerMinute = 60_000;
const domain = 'wire.example';
const now = Date.parse('2026-12-22T10:00:00.000Z');
const selfUserId: QualifiedId = {domain, id: 'self-id'};
const selfClientId = 'self-client';
const inviterId: QualifiedId = {domain, id: 'inviter-id'};
const guestId: QualifiedId = {domain, id: 'guest-id'};
const strangerId: QualifiedId = {domain, id: 'stranger-id'};
const conversationId: QualifiedId = {domain, id: 'conversation-id'};
const otherConversationId: QualifiedId = {domain, id: 'other-conversation-id'};
const selfConversationId: QualifiedId = {domain, id: 'self-conversation-id'};
/** Without federation, AVS and the epoch infos name users and conversations without their domain */
const guestMember: SubconversationEpochInfoMember = {userid: guestId.id, clientid: 'guest-client', in_subconv: true};

type MockFunction = ReturnType<typeof vi.fn>;

type CallGuestTestSetup = {
  readonly repository: CallingRepository;
  readonly callState: CallState;
  readonly callGuestState: CallGuestState;
  readonly teamState: TeamState;
  readonly conversation: Conversation;
  readonly findConversation: MockFunction;
  readonly setConferenceCallGuests: MockFunction;
  readonly removeUsersFromConferenceSubconversation: MockFunction;
  readonly removeStrangersFromConferenceSubconversation: MockFunction;
  readonly subscribeToEpochUpdates: MockFunction;
  readonly leaveConferenceSubconversation: MockFunction;
  readonly deleteSubconversationGuest: MockFunction;
  readonly getSubconversationGuests: MockFunction;
  readonly sendCallingMessageToSelfMLSConversation: MockFunction;
  readonly messageRepository: Record<string, MockFunction>;
  readonly getUsersById: MockFunction;
  readonly incomingCallCallback: MockFunction;
  readonly wCall: Record<string, MockFunction>;
  readonly setServerTime: (time: number) => void;
};

registerCallCanvasContextForTest({afterEach, beforeEach});

const createdRepositories = new Set<CallingRepository>();

function createUserForTest({id, domain: userDomain}: QualifiedId): User {
  return new User(id, userDomain, translateForTest);
}

function createMlsOneToOneConversation(id: QualifiedId = conversationId): Conversation {
  const conversation = new Conversation(id.id, id.domain, CONVERSATION_PROTOCOL.MLS, translateForTest);
  conversation.groupId = `${id.id}-group-id`;
  conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
  conversation.participating_user_ids([inviterId]);
  return conversation;
}

function createSetupForTest({apiVersion = 20}: {apiVersion?: number} = {}): CallGuestTestSetup {
  const callState = new CallState();
  const callGuestState = createCallGuestState();
  callGuestState.isSupportedByBackend(apiVersion >= 20);
  const teamState = new TeamState(new UserState());
  const conversation = createMlsOneToOneConversation();
  const findConversation = vi.fn();
  const setConferenceCallGuests = vi.fn();
  const removeUsersFromConferenceSubconversation = vi.fn().mockResolvedValue(undefined);
  const removeStrangersFromConferenceSubconversation = vi.fn().mockResolvedValue(undefined);
  const subscribeToEpochUpdates = vi.fn().mockResolvedValue(noop);
  const leaveConferenceSubconversation = vi.fn().mockResolvedValue(undefined);
  const deleteSubconversationGuest = vi.fn().mockResolvedValue(undefined);
  const getSubconversationGuests = vi.fn().mockResolvedValue({guests: []});
  const sendCallingMessageToSelfMLSConversation = vi.fn().mockResolvedValue(undefined);
  const getUsersById = vi.fn().mockResolvedValue([]);
  const incomingCallCallback = vi.fn();
  let serverTime = now;

  const messageRepository = {
    sendCallingMessageToSelfMLSConversation,
    sendCallingMessage: vi.fn().mockResolvedValue({}),
    sendInCallEmoji: vi.fn().mockResolvedValue(undefined),
    sendInCallHandRaised: vi.fn().mockResolvedValue(undefined),
  };
  const userRepository = {
    findUserById: vi.fn().mockReturnValue(undefined),
    getUsersById,
    getUserById: vi.fn().mockImplementation((userId: QualifiedId) => {
      return Promise.resolve(createUserForTest(userId));
    }),
  } as unknown as UserRepository;
  const apiClient = {
    api: {conversation: {deleteSubconversationGuest, getSubconversationGuests}},
  } as unknown as APIClient;
  const conversationState = {
    findConversation,
    isSelfConversation: (id: QualifiedId) => {
      return id.id === selfConversationId.id;
    },
  } as unknown as ConversationState;
  const core = createCoreTestFixture({
    backendFeatures: {isFederated: false, version: apiVersion},
    service: {
      subconversation: {
        setConferenceCallGuests,
        removeUsersFromConferenceSubconversation,
        removeStrangersFromConferenceSubconversation,
        subscribeToEpochUpdates,
        leaveConferenceSubconversation,
        getSubconversationEpochInfo: vi.fn().mockResolvedValue(undefined),
        getSubconversationGroupId: vi.fn().mockResolvedValue('subconversation-group-id'),
      },
    },
  });

  const subscribeToEvents = vi.spyOn(CallingRepository.prototype, 'subscribeToEvents').mockImplementation(noop);
  let repository: CallingRepository;
  try {
    repository = new CallingRepository(
      messageRepository as unknown as MessageRepository,
      {} as EventRepository,
      userRepository,
      {} as MediaStreamHandler,
      createMediaDevicesHandlerForTest(),
      {
        toServerTimestamp: () => {
          return serverTime;
        },
      } as ServerTimeHandler,
      {} as BackgroundEffectsHandler,
      translateForTest,
      createExecutingFireAndForgetInvokerForTest(),
      apiClient,
      conversationState,
      callState,
      teamState,
      core,
      undefined,
      undefined,
      callGuestState,
    );
  } finally {
    subscribeToEvents.mockRestore();
  }

  const wCall = {
    recvMsg: vi.fn().mockReturnValue(0),
    answer: vi.fn().mockReturnValue(0),
    end: vi.fn(),
    reject: vi.fn(),
    setMute: vi.fn(),
    setEpochInfo: vi.fn().mockReturnValue(0),
    requestVideoStreams: vi.fn(),
  };
  repository['wCall'] = wCall as unknown as Wcall;
  const selfUser = createUserForTest(selfUserId);
  selfUser.isMe = true;
  repository['selfUser'] = selfUser;
  repository['selfClientId'] = selfClientId;
  repository.onIncomingCall(incomingCallCallback);
  createdRepositories.add(repository);

  return {
    repository,
    callState,
    callGuestState,
    teamState,
    conversation,
    findConversation,
    setConferenceCallGuests,
    removeUsersFromConferenceSubconversation,
    removeStrangersFromConferenceSubconversation,
    subscribeToEpochUpdates,
    leaveConferenceSubconversation,
    deleteSubconversationGuest,
    getSubconversationGuests,
    sendCallingMessageToSelfMLSConversation,
    messageRepository,
    getUsersById,
    incomingCallCallback,
    wCall,
    setServerTime: (time: number) => {
      serverTime = time;
    },
  };
}

/** The self user is a member of the conversation, which shares another 1:1 with the inviter */
function createMemberSetupForTest(options?: {apiVersion?: number}): CallGuestTestSetup {
  const setup = createSetupForTest(options);
  const otherConversation = createMlsOneToOneConversation(otherConversationId);
  const selfConversation = createMlsOneToOneConversation(selfConversationId);
  setup.findConversation.mockImplementation((id: QualifiedId) => {
    return {
      [conversationId.id]: setup.conversation,
      [otherConversationId.id]: otherConversation,
      [selfConversationId.id]: selfConversation,
    }[id.id];
  });
  return setup;
}

function enableCallInvitations(teamState: TeamState): void {
  teamState.teamFeatures({callInvitations: {status: FEATURE_STATUS.ENABLED, config: {maxGuests: 2}}});
}

function createMemberCall(
  setup: CallGuestTestSetup,
  {state = CALL_STATE.MEDIA_ESTAB, otherClients = []}: {state?: CALL_STATE; otherClients?: Participant[]} = {},
): Call {
  const selfUser = createUserForTest(selfUserId);
  selfUser.isMe = true;
  const call = new Call(
    selfUserId,
    setup.conversation,
    CONV_TYPE.CONFERENCE_MLS,
    new Participant(selfUser, selfClientId),
    CALL_TYPE.NORMAL,
    createMediaDevicesHandlerForTest(),
  );
  call.state(state);
  otherClients.forEach(participant => {
    call.addParticipant(participant);
  });
  setup.callState.calls.push(call);
  return call;
}

function createInviterClient(clientId = 'inviter-client'): Participant {
  return new Participant(createUserForTest(inviterId), clientId);
}

function createCallGuest(
  userId: QualifiedId,
  {expiresAt = '2026-12-22T11:00:00.000Z', createdAt = '2026-12-22T10:00:00.000Z'} = {},
): CallGuest {
  return {qualified_id: userId, inviter: inviterId, created_at: createdAt, expires_at: expiresAt};
}

function createAddEvent(guests: unknown[], time = '2026-12-22T10:00:00.000Z'): ConversationCallGuestAddEvent {
  return {
    type: CONVERSATION_EVENT.CALL_GUEST_ADD,
    conversation: conversationId.id,
    qualified_conversation: conversationId,
    from: inviterId.id,
    qualified_from: inviterId,
    time,
    data: {subconv: SUBCONVERSATION_ID.CONFERENCE, guests},
  } as ConversationCallGuestAddEvent;
}

function createRemoveEvent(userIds: QualifiedId[]): ConversationCallGuestRemoveEvent {
  return {
    type: CONVERSATION_EVENT.CALL_GUEST_REMOVE,
    conversation: conversationId.id,
    qualified_conversation: conversationId,
    from: inviterId.id,
    qualified_from: inviterId,
    time: '2026-12-22T10:01:00.000Z',
    data: {subconv: SUBCONVERSATION_ID.CONFERENCE, qualified_users: userIds},
  } as ConversationCallGuestRemoveEvent;
}

/** A calling message of the sender, delivered in a conversation (by default in the call's own conversation) */
function createCallingEvent(
  senderId: QualifiedId,
  type: string,
  {
    deliveredIn = conversationId,
    subconv,
    targetConversation,
    content,
  }: {
    deliveredIn?: QualifiedId;
    subconv?: SUBCONVERSATION_ID;
    targetConversation?: QualifiedId;
    content?: Record<string, unknown>;
  } = {},
): CallingEvent {
  return {
    type: CLIENT_CALL_EVENT.E_CALL,
    conversation: deliveredIn.id,
    qualified_conversation: deliveredIn,
    targetConversation,
    from: senderId.id,
    qualified_from: senderId,
    sender: 'sender-client',
    senderClientId: `${senderId.id}:sender-client@${domain}`,
    subconv,
    time: new Date(now).toISOString(),
    content: {type, version: '3.0', ...content},
  } as unknown as CallingEvent;
}

function createSubconversationEvent(
  senderId: QualifiedId,
  type: string,
  content?: Record<string, unknown>,
): CallingEvent {
  // A forged target: messages of the subconversation always concern its own conversation
  return createCallingEvent(senderId, type, {
    subconv: SUBCONVERSATION_ID.CONFERENCE,
    targetConversation: otherConversationId,
    content,
  });
}

function spyOnSubconversationSends(repository: CallingRepository): MockFunction {
  return vi.spyOn(repository as any, 'sendToConferenceSubconversation').mockResolvedValue(undefined) as MockFunction;
}

/** The epoch info reports the clients of the subconversation, as after a new epoch */
function reportConferenceMembers(repository: CallingRepository, members: SubconversationEpochInfoMember[]): void {
  repository['onConferenceMembersUpdated'](conversationId, members);
}

/** Lets AVS send a calling message of the self client */
function sendFromAvs(repository: CallingRepository, payload: string): void {
  repository['sendMessage'](0, conversationId.id, '', '', null, null, payload, payload.length, 0, 0);
}

/** A member in a joined 1:1 conference, with a guest whose client is in the subconversation */
function createMemberCallWithGuest(otherClients: Participant[] = []): CallGuestTestSetup & {readonly call: Call} {
  const setup = createMemberSetupForTest();
  const call = createMemberCall(setup, {otherClients});
  setup.callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);
  reportConferenceMembers(setup.repository, [guestMember]);
  return {...setup, call};
}

async function receiveInvitation(setup: CallGuestTestSetup): Promise<Call> {
  await setup.repository.handleCallGuestEvent(createAddEvent([createCallGuest(selfUserId)]));
  const [call] = setup.callState.calls();
  if (call === undefined) {
    throw new Error('Expected a call to ring');
  }
  return call;
}

function flushPromises(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}

function createDeferred<Value>(): {promise: Promise<Value>; resolve: (value: Value) => void} {
  let resolve: (value: Value) => void = noop;
  const promise = new Promise<Value>(resolvePromise => {
    resolve = resolvePromise;
  });
  return {promise, resolve};
}

/** A guest that accepted the invitation and joined the subconversation: it waits for the call to be announced */
async function createAwaitingGuestForTest(): Promise<CallGuestTestSetup & {readonly call: Call}> {
  const setup = createSetupForTest();
  vi.spyOn(setup.repository as any, 'warmupMediaStreams').mockResolvedValue(true);
  vi.spyOn(setup.repository as any, 'showCallGuestJoinFailedModal').mockImplementation(noop);
  const call = await receiveInvitation(setup);
  await setup.repository.answerCall(call, CALL_TYPE.NORMAL);
  return {...setup, call};
}

function announceCallToGuest(repository: CallingRepository): void {
  repository['incomingCall'](
    conversationId.id,
    now / 1000,
    inviterId.id,
    'inviter-client',
    0,
    1,
    CONV_TYPE.CONFERENCE_MLS,
  );
}

describe('CallingRepository call guests', () => {
  afterEach(() => {
    createdRepositories.forEach(repository => {
      repository['callGuestSessions'].forEach(session => {
        window.clearTimeout(session.timeout);
      });
      repository['callGuestExpiryTimers'].forEach(timer => {
        window.clearTimeout(timer);
      });
      repository['callState'].calls([]);
    });
    createdRepositories.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('conversation type of 1:1 MLS calls', () => {
    it('places 1:1 MLS calls through the SFT when call invitations are enabled', () => {
      const {repository, teamState} = createSetupForTest();
      enableCallInvitations(teamState);

      expect(repository['getConversationType'](createMlsOneToOneConversation())).toBe(CONV_TYPE.CONFERENCE_MLS);
    });

    it('keeps direct 1:1 calls when call invitations are disabled', () => {
      const {repository} = createSetupForTest();

      expect(repository['getConversationType'](createMlsOneToOneConversation())).toBe(CONV_TYPE.ONEONONE);
    });

    it('keeps direct 1:1 calls when the backend API does not support call guests', () => {
      const {repository, teamState} = createSetupForTest({apiVersion: 19});
      enableCallInvitations(teamState);

      expect(repository['getConversationType'](createMlsOneToOneConversation())).toBe(CONV_TYPE.ONEONONE);
    });

    it.each([
      ['disabled', false],
      ['enabled', true],
    ])('joins announced conferences and rings for direct calls when call invitations are %s', (_state, isEnabled) => {
      const {repository, teamState} = createSetupForTest();
      if (isEnabled) {
        enableCallInvitations(teamState);
      }

      expect(repository['getConversationTypeForIncomingMessage'](createMlsOneToOneConversation(), 'CONFSTART')).toBe(
        CONV_TYPE.CONFERENCE_MLS,
      );
      expect(repository['getConversationTypeForIncomingMessage'](createMlsOneToOneConversation(), 'SETUP')).toBe(
        CONV_TYPE.ONEONONE,
      );
    });

    it('lets AVS ring for a direct call placed by a client without call invitations', async () => {
      const {repository, teamState, wCall} = createMemberSetupForTest();
      enableCallInvitations(teamState);

      await repository.onCallEvent(createCallingEvent(inviterId, 'SETUP'), 'web_socket');

      expect(wCall.recvMsg).toHaveBeenCalledTimes(1);
      expect(wCall.recvMsg.mock.calls[0]?.[8]).toBe(CONV_TYPE.ONEONONE);
    });

    it('does not join the conference subconversation for an incoming direct call', () => {
      const setup = createMemberSetupForTest();
      enableCallInvitations(setup.teamState);
      setup.callState.calls.push(
        new Call(
          inviterId,
          setup.conversation,
          CONV_TYPE.ONEONONE,
          new Participant(createUserForTest(selfUserId), selfClientId),
          CALL_TYPE.NORMAL,
          createMediaDevicesHandlerForTest(),
        ),
      );

      expect(setup.repository['isMLSConference'](setup.conversation)).toBe(false);
    });
  });

  describe('conversation targeted by calling messages', () => {
    it('ignores the conversation a message names when it is delivered in another conversation', async () => {
      const setup = createMemberSetupForTest();
      const {repository, wCall} = setup;
      createMemberCall(setup);
      const leaveCall = vi.spyOn(repository, 'leaveCall');

      await repository.onCallEvent(
        createCallingEvent(inviterId, 'REMOTEKICK', {
          deliveredIn: otherConversationId,
          targetConversation: conversationId,
        }),
        'web_socket',
      );

      expect(leaveCall).not.toHaveBeenCalledWith(conversationId, expect.anything());
      expect(wCall.recvMsg.mock.calls[0]?.[5]).toBe(otherConversationId.id);
    });

    it('honours the conversation named by the self user through its self conversation', async () => {
      const {repository, wCall} = createMemberSetupForTest();

      await repository.onCallEvent(
        createCallingEvent(selfUserId, 'REJECT', {deliveredIn: selfConversationId, targetConversation: conversationId}),
        'web_socket',
      );

      expect(wCall.recvMsg.mock.calls[0]?.[5]).toBe(conversationId.id);
    });

    it('ignores the conversation named by another user, even in the self conversation', async () => {
      const {repository, wCall} = createMemberSetupForTest();

      await repository.onCallEvent(
        createCallingEvent(inviterId, 'REJECT', {deliveredIn: selfConversationId, targetConversation: conversationId}),
        'web_socket',
      );

      expect(wCall.recvMsg.mock.calls[0]?.[5]).toBe(selfConversationId.id);
    });

    it('never relays the announcement of a user that is not a member of the conversation', async () => {
      const setup = createMemberCallWithGuest();
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);

      await setup.repository.onCallEvent(createCallingEvent(strangerId, 'CONFSTART'), 'web_socket');

      expect(setup.repository['lastConferenceSetupPayloads'].size).toBe(0);
      expect(sendToSubconversation).not.toHaveBeenCalled();
    });

    it('never relays an announcement of a member delivered in another conversation', async () => {
      const setup = createMemberCallWithGuest();
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);

      await setup.repository.onCallEvent(
        createCallingEvent(inviterId, 'CONFSTART', {deliveredIn: otherConversationId}),
        'web_socket',
      );

      expect(setup.repository['lastConferenceSetupPayloads'].size).toBe(0);
      expect(sendToSubconversation).not.toHaveBeenCalled();
    });
  });

  describe('as member of the conversation', () => {
    it('stores the guests added to the call and reports them to the subconversation service', async () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);

      await setup.repository.handleCallGuestEvent(createAddEvent([createCallGuest(guestId)]));

      expect(setup.callGuestState.isGuest(conversationId, guestId)).toBe(true);
      expect(setup.setConferenceCallGuests).toHaveBeenCalledWith(conversationId, [guestId]);
      expect(setup.getUsersById).toHaveBeenCalledWith([guestId]);
    });

    it('ignores guests added while no call is going on, they are loaded when the call is joined', async () => {
      const {repository, callGuestState, setConferenceCallGuests} = createMemberSetupForTest();

      await repository.handleCallGuestEvent(createAddEvent([createCallGuest(guestId)]));

      expect(callGuestState.getGuests(conversationId)).toEqual([]);
      expect(setConferenceCallGuests).not.toHaveBeenCalled();
    });

    it('ignores guests that were not invited by a member of the conversation', async () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);

      await setup.repository.handleCallGuestEvent(createAddEvent([{...createCallGuest(guestId), inviter: strangerId}]));

      expect(setup.callGuestState.isGuest(conversationId, guestId)).toBe(false);
    });

    it('forgets removed guests', async () => {
      const {repository, callGuestState, setConferenceCallGuests} = createMemberSetupForTest();
      callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);

      await repository.handleCallGuestEvent(createRemoveEvent([guestId]));

      expect(callGuestState.getGuests(conversationId)).toEqual([]);
      expect(setConferenceCallGuests).toHaveBeenLastCalledWith(conversationId, []);
    });

    it('ignores malformed call guest events', async () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);

      await setup.repository.handleCallGuestEvent(createAddEvent([{qualified_id: 'not-a-qualified-id'}]));

      expect(setup.callGuestState.guestsByConversation()).toEqual({});
      expect(setup.setConferenceCallGuests).not.toHaveBeenCalled();
    });

    describe('invitations of an earlier call', () => {
      const morningGuestId = {domain, id: 'morning-guest-id'};
      const morningGuest = createCallGuest(morningGuestId, {createdAt: '2026-12-22T08:00:00.000Z'});

      it('are not part of a call whose start is known', async () => {
        const setup = createMemberSetupForTest();
        createMemberCall(setup);
        // The self client started the call
        setup.repository['callStartTimes'].set(conversationId.id, now);
        setup.getSubconversationGuests.mockResolvedValue({guests: [morningGuest, createCallGuest(guestId)]});

        await setup.repository['refreshCallGuests'](conversationId);

        expect(
          setup.callGuestState.getGuests(conversationId).map(guest => {
            return guest.qualified_id;
          }),
        ).toEqual([guestId]);
      });

      it('are kept when the start of the call is unknown, e.g. for an incoming call', async () => {
        const setup = createMemberSetupForTest();
        createMemberCall(setup);
        setup.getSubconversationGuests.mockResolvedValue({guests: [morningGuest]});

        await setup.repository['refreshCallGuests'](conversationId);

        expect(setup.callGuestState.isGuest(conversationId, morningGuestId)).toBe(true);
      });
    });

    it('merges loaded guests with the known ones, and keeps them when they cannot be loaded', async () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);
      const otherGuestId = {domain, id: 'other-guest-id'};
      setup.callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);
      setup.getSubconversationGuests.mockResolvedValueOnce({guests: [createCallGuest(otherGuestId)]});

      await setup.repository['refreshCallGuests'](conversationId);
      setup.getSubconversationGuests.mockRejectedValueOnce(new Error('offline'));
      await setup.repository['refreshCallGuests'](conversationId);

      expect(setup.callGuestState.isGuest(conversationId, guestId)).toBe(true);
      expect(setup.callGuestState.isGuest(conversationId, otherGuestId)).toBe(true);
    });

    describe('removal of guests', () => {
      it('lets the forwarding client remove the clients of a removed guest', async () => {
        const setup = createMemberCallWithGuest();

        await setup.repository.handleCallGuestEvent(createRemoveEvent([guestId]));

        expect(setup.removeUsersFromConferenceSubconversation).toHaveBeenCalledTimes(1);
        expect(setup.removeUsersFromConferenceSubconversation).toHaveBeenCalledWith(conversationId, [guestId]);
        expect(setup.repository['hasCallGuestClients'](conversationId)).toBe(false);
      });

      it('leaves the removal to the forwarding client', async () => {
        // The guest was invited by the other member, who is in the call: that member forwards
        const setup = createMemberCallWithGuest([createInviterClient()]);

        await setup.repository.handleCallGuestEvent(createRemoveEvent([guestId]));

        expect(setup.removeUsersFromConferenceSubconversation).not.toHaveBeenCalled();
      });

      it('removes the clients once when this client withdrew the invitation', async () => {
        const setup = createMemberCallWithGuest();

        await setup.repository.removeCallGuest(conversationId, guestId);
        await setup.repository.handleCallGuestEvent(createRemoveEvent([guestId]));

        expect(setup.deleteSubconversationGuest).toHaveBeenCalledWith(
          conversationId,
          SUBCONVERSATION_ID.CONFERENCE,
          guestId,
        );
        expect(setup.removeUsersFromConferenceSubconversation).toHaveBeenCalledTimes(1);
      });

      it('never removes the self user nor the members of the conversation', async () => {
        const setup = createMemberCallWithGuest();
        setup.callGuestState.addGuests(conversationId, [createCallGuest(inviterId), createCallGuest(selfUserId)]);

        await setup.repository.handleCallGuestEvent(createRemoveEvent([guestId, inviterId, selfUserId]));

        expect(setup.removeUsersFromConferenceSubconversation).toHaveBeenCalledWith(conversationId, [guestId]);
      });
    });

    describe('clients no longer in the call', () => {
      it('are removed by the forwarding client when the members of the subconversation change', () => {
        const setup = createMemberSetupForTest();
        createMemberCall(setup);

        reportConferenceMembers(setup.repository, []);

        expect(setup.removeStrangersFromConferenceSubconversation).toHaveBeenCalledWith(
          conversationId,
          setup.conversation.groupId,
        );
      });

      it('are left to the forwarding client', () => {
        // Without guests, the member client with the lowest id acts
        const setup = createMemberSetupForTest();
        createMemberCall(setup, {otherClients: [createInviterClient('a-inviter-client')]});

        reportConferenceMembers(setup.repository, []);

        expect(setup.removeStrangersFromConferenceSubconversation).not.toHaveBeenCalled();
      });

      it('are not removed by a client that does not take part in the call', () => {
        const setup = createMemberSetupForTest();
        createMemberCall(setup, {state: CALL_STATE.INCOMING});

        reportConferenceMembers(setup.repository, []);

        expect(setup.removeStrangersFromConferenceSubconversation).not.toHaveBeenCalled();
      });

      it('are dropped from the call once the invitation expires', async () => {
        vi.useFakeTimers({now});
        const setup = createMemberSetupForTest();
        createMemberCall(setup);
        const expiresAt = now + millisecondsPerMinute * 5;
        await setup.repository.handleCallGuestEvent(
          createAddEvent([createCallGuest(guestId, {expiresAt: new Date(expiresAt).toISOString()})]),
        );
        expect(setup.setConferenceCallGuests).toHaveBeenLastCalledWith(conversationId, [guestId]);

        setup.setServerTime(expiresAt + 1);
        await vi.advanceTimersByTimeAsync(millisecondsPerMinute * 5 + 2000);

        expect(setup.setConferenceCallGuests).toHaveBeenLastCalledWith(conversationId, []);
      });
    });
  });

  describe('calling messages received through the conference subconversation', () => {
    it('processes a message of a guest for the conversation of the subconversation only', async () => {
      const {repository, wCall} = createMemberCallWithGuest();

      await repository.onCallEvent(createSubconversationEvent(guestId, 'CONFCHECK'), 'web_socket');

      expect(wCall.recvMsg).toHaveBeenCalledTimes(1);
      // Without federation, AVS gets unqualified conversation ids
      expect(wCall.recvMsg.mock.calls[0]?.[5]).toBe(conversationId.id);
    });

    it('ignores messages of users that are not guests of the call', async () => {
      const {repository, wCall} = createMemberCallWithGuest();

      await repository.onCallEvent(createSubconversationEvent(strangerId, 'CONFSTART'), 'web_socket');

      expect(wCall.recvMsg).not.toHaveBeenCalled();
    });

    it.each([
      ['no call is going on', undefined],
      ['the self user did not join the call', CALL_STATE.INCOMING],
    ])('ignores messages of guests when %s, they never make a member ring', async (_reason, state) => {
      const setup = createMemberSetupForTest();
      setup.callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);
      if (state !== undefined) {
        createMemberCall(setup, {state});
      }

      await setup.repository.onCallEvent(createSubconversationEvent(guestId, 'CONFSTART'), 'web_socket');

      expect(setup.wCall.recvMsg).not.toHaveBeenCalled();
    });

    it.each(['REMOTEKICK', 'REMOTEMUTE', 'CONFKEY', 'CONFEND', 'SETUP'])(
      'never processes a %s message of a guest',
      async type => {
        const {repository, wCall} = createMemberCallWithGuest();
        const leaveCall = vi.spyOn(repository, 'leaveCall');

        await repository.onCallEvent(createSubconversationEvent(guestId, type), 'web_socket');

        expect(leaveCall).not.toHaveBeenCalled();
        expect(wCall.recvMsg).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['calling messages', 'CONFCHECK', {}],
      ['reactions', CALL_MESSAGE_TYPE.EMOJIS, {emojis: {'+1': 1}}],
    ])('ignores the copies of %s members send for the guests', async (_kind, type, content) => {
      const {repository, wCall} = createMemberCallWithGuest();
      const showInCallEmojis = vi.spyOn(repository as any, 'showInCallEmojis').mockImplementation(noop);

      await repository.onCallEvent(createSubconversationEvent(inviterId, type, content), 'web_socket');

      expect(wCall.recvMsg).not.toHaveBeenCalled();
      expect(showInCallEmojis).not.toHaveBeenCalled();
    });

    it('shows the reactions and raised hands of guests', async () => {
      const {repository} = createMemberCallWithGuest();
      const showInCallEmojis = vi.spyOn(repository as any, 'showInCallEmojis').mockImplementation(noop);
      const updateRaisedHand = vi.spyOn(repository as any, 'updateRaisedHand').mockImplementation(noop);

      await repository.onCallEvent(
        createSubconversationEvent(guestId, CALL_MESSAGE_TYPE.EMOJIS, {emojis: {'+1': 1}}),
        'web_socket',
      );
      await repository.onCallEvent(
        createSubconversationEvent(guestId, CALL_MESSAGE_TYPE.HAND_RAISED, {isHandUp: true}),
        'web_socket',
      );

      // Without federation, the sender only comes with its id
      const fromGuest = expect.objectContaining({id: guestId.id});
      expect(showInCallEmojis).toHaveBeenCalledWith(conversationId, fromGuest, {'+1': 1});
      expect(updateRaisedHand).toHaveBeenCalledWith(conversationId, fromGuest, true, expect.any(String));
    });

    it('shows a few reactions only, whatever the sender asks for', () => {
      const {repository, callState} = createMemberCallWithGuest();

      repository['showInCallEmojis'](conversationId, guestId, {x: 2_000_000_000, y: 3});

      expect(callState.emojis()).toHaveLength(8);
    });

    describe('announcements of the other member', () => {
      it('forwards them to the guests when this client is the forwarder', async () => {
        const {repository, wCall} = createMemberCallWithGuest();
        const sendToSubconversation = spyOnSubconversationSends(repository);

        // The guest was invited by the other member, who is not in the call: this client forwards
        await repository.onCallEvent(createCallingEvent(inviterId, 'CONFCHECK'), 'web_socket');

        expect(wCall.recvMsg).toHaveBeenCalledTimes(1);
        expect(sendToSubconversation).toHaveBeenCalledTimes(1);
      });

      it('lets the inviter forward them when the inviter is in the call', async () => {
        const {repository} = createMemberCallWithGuest([createInviterClient()]);
        const sendToSubconversation = spyOnSubconversationSends(repository);

        await repository.onCallEvent(createCallingEvent(inviterId, 'CONFCHECK'), 'web_socket');

        expect(sendToSubconversation).not.toHaveBeenCalled();
      });

      it('does not forward other calling messages, nor announcements while no guest is in the call', async () => {
        const setup = createMemberSetupForTest();
        createMemberCall(setup);
        const sendToSubconversation = spyOnSubconversationSends(setup.repository);

        await setup.repository.onCallEvent(createCallingEvent(inviterId, 'CONFCHECK'), 'web_socket');
        setup.callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);
        reportConferenceMembers(setup.repository, [guestMember]);
        sendToSubconversation.mockClear();
        await setup.repository.onCallEvent(createCallingEvent(inviterId, 'HANGUP'), 'web_socket');

        expect(sendToSubconversation).not.toHaveBeenCalled();
      });
    });
  });

  describe('calling messages sent by AVS during a call with guests', () => {
    const confCheck = JSON.stringify({type: 'CONFCHECK', version: '3.0'});

    it('copies the messages meant for guests when this client is the forwarder', () => {
      const {repository} = createMemberCallWithGuest();
      const sendToSubconversation = spyOnSubconversationSends(repository);

      sendFromAvs(repository, confCheck);
      sendFromAvs(repository, JSON.stringify({type: 'REMOTEMUTE', version: '3.0'}));

      expect(sendToSubconversation).toHaveBeenCalledTimes(1);
    });

    it('does not copy them when another client forwards', () => {
      const {repository} = createMemberCallWithGuest([createInviterClient()]);
      const sendToSubconversation = spyOnSubconversationSends(repository);

      sendFromAvs(repository, confCheck);

      expect(sendToSubconversation).not.toHaveBeenCalled();
    });

    it('does not copy them while no guest is in the call', () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);

      sendFromAvs(setup.repository, confCheck);

      expect(sendToSubconversation).not.toHaveBeenCalled();
    });

    it('only lets one client of the inviter forward when it is in the call on two devices', () => {
      // The self client and another client of the inviter: self is not the inviter, the inviter's client forwards
      const setup = createMemberSetupForTest();
      createMemberCall(setup, {otherClients: [createInviterClient('z-inviter-client')]});
      setup.callGuestState.setGuests(conversationId, [{...createCallGuest(guestId), inviter: selfUserId}]);
      reportConferenceMembers(setup.repository, [guestMember]);
      setup.callState.calls()[0]?.addParticipant(new Participant(createUserForTest(selfUserId), 'a-self-other-client'));
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);

      sendFromAvs(setup.repository, confCheck);

      expect(sendToSubconversation).not.toHaveBeenCalled();
    });
  });

  describe('conference announcement relayed to new guest clients', () => {
    const confStart = JSON.stringify({type: 'CONFSTART', version: '3.0'});

    function createSetupWithAnnouncement(): CallGuestTestSetup & {readonly sendToSubconversation: MockFunction} {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);
      setup.callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);
      sendFromAvs(setup.repository, confStart);
      return {...setup, sendToSubconversation: spyOnSubconversationSends(setup.repository)};
    }

    it('relays the latest announcement once to a guest client joining the subconversation', async () => {
      const {repository, sendToSubconversation} = createSetupWithAnnouncement();

      reportConferenceMembers(repository, [guestMember]);
      await vi.waitFor(() => {
        expect(sendToSubconversation).toHaveBeenCalledTimes(1);
      });
      reportConferenceMembers(repository, [guestMember]);

      expect(sendToSubconversation).toHaveBeenCalledTimes(1);
    });

    it('relays it again to a guest client that left and joined again', async () => {
      const {repository, sendToSubconversation} = createSetupWithAnnouncement();

      reportConferenceMembers(repository, [guestMember]);
      await vi.waitFor(() => {
        expect(sendToSubconversation).toHaveBeenCalledTimes(1);
      });
      reportConferenceMembers(repository, []);
      reportConferenceMembers(repository, [guestMember]);

      await vi.waitFor(() => {
        expect(sendToSubconversation).toHaveBeenCalledTimes(2);
      });
    });

    it('relays it again when it could not be sent', async () => {
      const {repository, sendToSubconversation} = createSetupWithAnnouncement();
      sendToSubconversation.mockRejectedValueOnce(new Error('offline'));

      reportConferenceMembers(repository, [guestMember]);
      await vi.waitFor(() => {
        expect(sendToSubconversation).toHaveBeenCalledTimes(1);
      });
      await flushPromises();
      reportConferenceMembers(repository, [guestMember]);

      await vi.waitFor(() => {
        expect(sendToSubconversation).toHaveBeenCalledTimes(2);
      });
    });

    it('gives a guest client the next announcement when none is known yet', async () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup);
      setup.callGuestState.setGuests(conversationId, [createCallGuest(guestId)]);
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);

      reportConferenceMembers(setup.repository, [guestMember]);
      expect(sendToSubconversation).not.toHaveBeenCalled();
      sendFromAvs(setup.repository, confStart);
      await vi.waitFor(() => {
        expect(sendToSubconversation).toHaveBeenCalledTimes(1);
      });
      reportConferenceMembers(setup.repository, [guestMember]);

      expect(sendToSubconversation).toHaveBeenCalledTimes(1);
    });

    it('is not remembered for a call the self user does not take part in', async () => {
      const setup = createMemberSetupForTest();
      createMemberCall(setup, {state: CALL_STATE.INCOMING});

      await setup.repository.onCallEvent(createCallingEvent(inviterId, 'CONFSTART'), 'web_socket');
      setup.repository.rejectCall(conversationId);

      expect(setup.repository['lastConferenceSetupPayloads'].size).toBe(0);
    });
  });

  describe('reactions and raised hands sent during a call with guests', () => {
    it('lets members copy their own reactions and raised hands to the guests in the call', async () => {
      const {repository, call, messageRepository} = createMemberCallWithGuest();
      const sendToSubconversation = spyOnSubconversationSends(repository);

      await repository.sendInCallEmoji('+1', call);
      await repository.sendInCallHandRaised(true, call);

      expect(messageRepository.sendInCallEmoji).toHaveBeenCalledWith(call.conversation, {'+1': 1});
      expect(messageRepository.sendInCallHandRaised).toHaveBeenCalledWith(call.conversation, true);
      expect(sendToSubconversation).toHaveBeenCalledTimes(2);
    });

    it('does not copy anything to the subconversation while no guest is in the call', async () => {
      const setup = createMemberSetupForTest();
      const call = createMemberCall(setup);
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);

      await setup.repository.sendInCallEmoji('+1', call);

      expect(setup.messageRepository.sendInCallEmoji).toHaveBeenCalledTimes(1);
      expect(sendToSubconversation).not.toHaveBeenCalled();
    });

    it('lets guests send their reactions and raised hands through the subconversation only', async () => {
      const setup = createSetupForTest();
      const call = await receiveInvitation(setup);
      const sendToSubconversation = spyOnSubconversationSends(setup.repository);
      const showInCallEmojis = vi.spyOn(setup.repository as any, 'showInCallEmojis').mockImplementation(noop);

      await setup.repository.sendInCallEmoji('+1', call);
      await setup.repository.sendInCallHandRaised(true, call);

      expect(sendToSubconversation).toHaveBeenCalledTimes(2);
      expect(showInCallEmojis).toHaveBeenCalledWith(conversationId, selfUserId, {'+1': 1});
      expect(setup.messageRepository.sendInCallEmoji).not.toHaveBeenCalled();
      expect(setup.messageRepository.sendInCallHandRaised).not.toHaveBeenCalled();
    });
  });

  describe('as invited guest', () => {
    it('rings an incoming conference for a conversation the self user is not a member of', async () => {
      const setup = createSetupForTest();

      const call = await receiveInvitation(setup);

      expect(call.conversationType).toBe(CONV_TYPE.CONFERENCE_MLS);
      expect(call.state()).toBe(CALL_STATE.INCOMING);
      expect(call.isSelfCallGuest).toBe(true);
      expect(call.conversation.is1to1()).toBe(true);
      expect(call.conversation.participating_user_ids()).toEqual([inviterId]);
      expect(setup.repository['getConversationById'](conversationId)).toBe(call.conversation);
      expect(setup.repository['getConversationType'](call.conversation)).toBe(CONV_TYPE.CONFERENCE_MLS);
      expect(setup.incomingCallCallback).toHaveBeenCalledWith(call);
    });

    it('does not ring for an expired invitation', async () => {
      const {repository, callState, incomingCallCallback} = createSetupForTest();

      await repository.handleCallGuestEvent(
        createAddEvent([createCallGuest(selfUserId, {expiresAt: '2026-12-22T09:59:00.000Z'})]),
      );

      expect(callState.calls()).toEqual([]);
      expect(incomingCallCallback).not.toHaveBeenCalled();
    });

    it('does not ring for an invitation of a blocked user', async () => {
      const {repository, callState} = createSetupForTest();
      const blockedInviter = createUserForTest(inviterId);
      vi.spyOn(blockedInviter, 'isBlocked').mockReturnValue(true);
      vi.spyOn(repository['userRepository'], 'getUserById').mockResolvedValue(blockedInviter);

      await repository.handleCallGuestEvent(createAddEvent([createCallGuest(selfUserId)]));

      expect(callState.calls()).toEqual([]);
    });

    it('does not ring for an invitation of other users', async () => {
      const {repository, callState} = createSetupForTest();

      await repository.handleCallGuestEvent(createAddEvent([createCallGuest(strangerId)]));

      expect(callState.calls()).toEqual([]);
    });

    it('stops ringing without leaving the guest list when the invitation is withdrawn', async () => {
      const setup = createSetupForTest();
      await receiveInvitation(setup);

      await setup.repository.handleCallGuestEvent(createRemoveEvent([selfUserId]));

      expect(setup.callState.calls()).toEqual([]);
      expect(setup.repository['getCallGuestSession'](conversationId)).toBeUndefined();
      expect(setup.deleteSubconversationGuest).not.toHaveBeenCalled();
    });

    it('never removes stale clients of the call, that is up to the members', async () => {
      const setup = createSetupForTest();
      await receiveInvitation(setup);
      const addTask = vi.spyOn(TaskScheduler, 'addTask');

      setup.repository['handleCallParticipantChange'](conversationId, [
        {userId: inviterId, clientid: 'inviter-client', aestab: 0, vrecv: 0, muted: 0},
      ] as any);

      expect(addTask).not.toHaveBeenCalled();
    });

    it('stops ringing but keeps the invitation when it is declined', async () => {
      const setup = createSetupForTest();
      await receiveInvitation(setup);

      setup.repository.rejectCall(conversationId);
      await vi.waitFor(() => {
        expect(setup.callState.calls()).toEqual([]);
      });

      expect(setup.deleteSubconversationGuest).not.toHaveBeenCalled();
    });

    it('stops ringing once another client of the self user accepted the invitation', async () => {
      const setup = createSetupForTest();
      await receiveInvitation(setup);

      await setup.repository.onCallEvent(
        createCallingEvent(selfUserId, 'REJECT', {deliveredIn: selfConversationId, targetConversation: conversationId}),
        'web_socket',
      );

      await vi.waitFor(() => {
        expect(setup.callState.calls()).toEqual([]);
      });
      expect(setup.deleteSubconversationGuest).not.toHaveBeenCalled();
      expect(setup.wCall.recvMsg).not.toHaveBeenCalled();
    });

    it('ignores calling messages for its call that were not sent in the call', async () => {
      const setup = createSetupForTest();
      setup.findConversation.mockImplementation((id: QualifiedId) => {
        return id.id === otherConversationId.id ? createMlsOneToOneConversation(otherConversationId) : undefined;
      });
      await receiveInvitation(setup);

      await setup.repository.onCallEvent(
        createCallingEvent(inviterId, 'REMOTEKICK', {
          deliveredIn: otherConversationId,
          targetConversation: conversationId,
        }),
        'web_socket',
      );
      await setup.repository.onCallEvent(
        createCallingEvent(strangerId, 'CONFSTART', {
          deliveredIn: selfConversationId,
          targetConversation: conversationId,
        }),
        'web_socket',
      );

      expect(setup.callState.calls()).toHaveLength(1);
      expect(
        setup.wCall.recvMsg.mock.calls.filter(call => {
          return call[5] === conversationId.id;
        }),
      ).toEqual([]);
    });

    it('accepts from the members only the messages meant for guests', async () => {
      const setup = createSetupForTest();
      await receiveInvitation(setup);
      const leaveCall = vi.spyOn(setup.repository, 'leaveCall');

      await setup.repository.onCallEvent(createSubconversationEvent(inviterId, 'REMOTEKICK'), 'web_socket');
      await setup.repository.onCallEvent(createSubconversationEvent(inviterId, 'REMOTEMUTE'), 'web_socket');
      await setup.repository.onCallEvent(createSubconversationEvent(inviterId, 'CONFSTART'), 'web_socket');

      expect(leaveCall).not.toHaveBeenCalled();
      expect(setup.wCall.recvMsg).toHaveBeenCalledTimes(1);
    });

    describe('answering the invitation', () => {
      it('tells the other clients of the self user, through its self conversation', async () => {
        const {sendCallingMessageToSelfMLSConversation} = await createAwaitingGuestForTest();

        expect(sendCallingMessageToSelfMLSConversation).toHaveBeenCalledWith(
          JSON.stringify({type: CALL_MESSAGE_TYPE.REJECT, version: '3.0'}),
          conversationId,
        );
      });

      it('leaves the guest list when hanging up while the subconversation is joined', async () => {
        const setup = createSetupForTest();
        vi.spyOn(setup.repository as any, 'warmupMediaStreams').mockResolvedValue(true);
        const join = createDeferred<() => void>();
        const unsubscribe = vi.fn();
        setup.subscribeToEpochUpdates.mockReturnValue(join.promise);
        const call = await receiveInvitation(setup);

        const answering = setup.repository.answerCall(call, CALL_TYPE.NORMAL);
        await vi.waitFor(() => {
          expect(setup.subscribeToEpochUpdates).toHaveBeenCalled();
        });
        setup.repository.leaveCall(conversationId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);
        join.resolve(unsubscribe);
        await answering;

        await vi.waitFor(() => {
          expect(setup.deleteSubconversationGuest).toHaveBeenCalledWith(
            conversationId,
            SUBCONVERSATION_ID.CONFERENCE,
            selfUserId,
          );
        });
        expect(unsubscribe).toHaveBeenCalled();
        expect(setup.leaveConferenceSubconversation).toHaveBeenCalled();
        expect(setup.callState.calls()).toEqual([]);
      });

      it('leaves the call and the guest list when hanging up while waiting for the call', async () => {
        const setup = await createAwaitingGuestForTest();

        setup.repository.leaveCall(conversationId, LEAVE_CALL_REASON.MANUAL_LEAVE_BY_UI_CLICK);

        await vi.waitFor(() => {
          expect(setup.deleteSubconversationGuest).toHaveBeenCalled();
        });
        expect(setup.leaveConferenceSubconversation).toHaveBeenCalledWith(conversationId);
        expect(setup.wCall.end).toHaveBeenCalledWith(0, conversationId.id);
        expect(setup.callState.calls()).toEqual([]);
      });

      it('gives up, ends the call in AVS and keeps the invitation when the call is not announced in time', async () => {
        vi.useFakeTimers({now});
        const setup = await createAwaitingGuestForTest();

        await vi.advanceTimersByTimeAsync(31_000);

        expect(setup.wCall.end).toHaveBeenCalledWith(0, conversationId.id);
        expect(setup.leaveConferenceSubconversation).toHaveBeenCalled();
        expect(setup.deleteSubconversationGuest).not.toHaveBeenCalled();
        expect(setup.callState.calls()).toEqual([]);
        expect(setup.repository['showCallGuestJoinFailedModal']).toHaveBeenCalled();
      });

      it('joins the call once it is announced', async () => {
        const setup = await createAwaitingGuestForTest();

        announceCallToGuest(setup.repository);

        await vi.waitFor(() => {
          expect(setup.wCall.answer).toHaveBeenCalledWith(0, conversationId.id, CALL_TYPE.NORMAL, expect.anything());
        });
        expect(setup.repository['getCallGuestSession'](conversationId)?.phase).toBe('joined');
        expect(setup.wCall.end).not.toHaveBeenCalled();
      });

      it('ends the call in AVS when AVS refuses to join it', async () => {
        const setup = await createAwaitingGuestForTest();
        setup.wCall.answer.mockReturnValue(1);

        announceCallToGuest(setup.repository);

        await vi.waitFor(() => {
          expect(setup.wCall.end).toHaveBeenCalledWith(0, conversationId.id);
        });
        expect(setup.callState.calls()).toEqual([]);
        expect(setup.deleteSubconversationGuest).not.toHaveBeenCalled();
      });

      it('lets AVS close a joined call before cleaning it up, leaving the guest list on hang-up', async () => {
        const setup = await createAwaitingGuestForTest();
        announceCallToGuest(setup.repository);
        await vi.waitFor(() => {
          expect(setup.wCall.answer).toHaveBeenCalled();
        });

        await setup.repository['endCallAsGuest'](conversationId, true);
        expect(setup.wCall.end).toHaveBeenCalledTimes(1);
        expect(setup.callState.calls()).toHaveLength(1);
        await setup.repository['callClosed'](REASON.NORMAL, conversationId.id);

        expect(setup.callState.calls()).toEqual([]);
        expect(setup.wCall.end).toHaveBeenCalledTimes(1);
        expect(setup.deleteSubconversationGuest).toHaveBeenCalledWith(
          conversationId,
          SUBCONVERSATION_ID.CONFERENCE,
          selfUserId,
        );
      });
    });
  });
});
