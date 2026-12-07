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

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {CredentialType, E2eiConversationState} from '@wireapp/core-crypto';
import {asyncNoop, noop} from 'noop-esm';
import {container} from 'tsyringe';

import {Conversation} from '../../../entity/conversation';
import {E2EIHandler} from '../../../../e2eIdentity/e2eIdentityEnrollment';
import {
  getActiveWireIdentity,
  getConversationVerificationState,
  type WireIdentity,
} from '../../../../e2eIdentity/e2eIdentityVerification';
import {MLSStatuses} from '../../../../e2eIdentity/mlsStatus';
import {requireValueForTest} from '../../../../page/testSupport/rootContextTestSupport';
import {Core} from '../../../../service/coreSingleton';
import {createUuid} from '../../../../util/uuid';
import {waitFor} from '../../../../util/waitFor';

import {MLSConversationVerificationStateHandler} from './mlsStateHandler';

import {ConversationState} from '../../conversationState';
import {ConversationVerificationState} from '../../conversationVerificationState';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createCoreTestFixture} from '../../../../util/test/createCoreTestFixture';

jest.mock('../../../../e2eIdentity/e2eIdentityVerification', () => {
  return {
    ...jest.requireActual('../../../../e2eIdentity/e2eIdentityVerification'),
    getConversationVerificationState: jest.fn(),
    getActiveWireIdentity: jest.fn(),
  };
});

describe('MLSConversationVerificationStateHandler', () => {
  function getCoreServiceForTest(): NonNullable<Core['service']> {
    return requireValueForTest(core.service);
  }

  function getMlsServiceForTest(): NonNullable<NonNullable<Core['service']>['mls']> {
    return requireValueForTest(getCoreServiceForTest().mls);
  }

  function getE2EIServiceForTest(): NonNullable<NonNullable<Core['service']>['e2eIdentity']> {
    return requireValueForTest(getCoreServiceForTest().e2eIdentity);
  }

  const getActiveWireIdentityMock = getActiveWireIdentity as jest.MockedFunction<typeof getActiveWireIdentity>;
  const getConversationVerificationStateMock = getConversationVerificationState as jest.MockedFunction<
    typeof getConversationVerificationState
  >;

  const createRevokedWireIdentity = (): WireIdentity => {
    return {
      x509Identity: {
        certificate: '',
        displayName: 'John Doe',
        domain: 'wire.com',
        handle: 'wireapp://%40john.doe@wire.com',
        notAfter: new Date(0),
        notBefore: new Date(0),
        serialNumber: '',
      },
      thumbprint: '',
      credentialType: CredentialType.X509,
      status: MLSStatuses.REVOKED,
      clientId: 'client-id',
      deviceId: 'device-id',
      qualifiedUserId: {id: 'user-id', domain: 'wire.com'},
    };
  };

  const conversationState = new ConversationState();
  let core: Core;
  let getE2EIHandlerSpy: jest.SpiedFunction<typeof E2EIHandler.getInstance>;
  const e2eiHandler = {isE2EIEnabled: jest.fn()};
  const groupId = 'AAEAAKA0LuGtiU7NjqqlZIE2dQUAZWxuYS53aXJlLmxpbms=';
  const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MLS, translateForTest);
  conversationState.conversations.push(conversation);
  conversation.groupId = groupId;

  beforeEach(() => {
    core = createCoreTestFixture({
      get hasMLSDevice() {
        return true;
      },
      isMLSActiveForClient: jest.fn().mockReturnValue(true),
      service: {
        mls: {conversationExists: jest.fn(), on: jest.fn()},
        e2eIdentity: {on: jest.fn(), getAllGroupUsersIdentities: jest.fn().mockResolvedValue(new Map())},
      },
    });
    container.registerInstance(Core, core);
    jest.clearAllMocks();
    core.isMLSActiveForClient = jest.fn().mockReturnValue(true);
    e2eiHandler.isE2EIEnabled.mockReturnValue(true);
    getE2EIHandlerSpy = jest.spyOn(E2EIHandler, 'getInstance').mockReturnValue(e2eiHandler as unknown as E2EIHandler);
  });

  afterEach(() => {
    getE2EIHandlerSpy.mockRestore();
    container.clearInstances();
  });

  it('should do nothing if MLS feature is not active', () => {
    core.isMLSActiveForClient = jest.fn().mockReturnValue(false);

    new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

    expect(core.service?.mls?.conversationExists).not.toHaveBeenCalled();
  });

  it('should do nothing if E2EI feature is not active', () => {
    e2eiHandler.isE2EIEnabled = jest.fn().mockReturnValue(false);

    new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

    expect(core.service?.mls?.conversationExists).not.toHaveBeenCalled();
  });

  it('should do nothing if MLS service is not available', () => {
    getCoreServiceForTest().mls = undefined;

    const t = (): MLSConversationVerificationStateHandler => {
      return new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);
    };

    expect(t).not.toThrow();
  });

  it('should do nothing if e2eIdentity service is not available', () => {
    getCoreServiceForTest().e2eIdentity = undefined;

    new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

    expect(core.service?.mls?.on).not.toHaveBeenCalled();
  });

  it('should do nothing if the user does not have an mls device', () => {
    jest.spyOn(core, 'hasMLSDevice', 'get').mockReturnValue(false);

    new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

    expect(core.service?.mls?.on).not.toHaveBeenCalled();
  });

  describe('handleCredentialsChecked', () => {
    it('re-evaluates conversation verification after a successful credentials check', async () => {
      const localConversationState = new ConversationState();
      const localConversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MLS, translateForTest);
      localConversation.groupId = groupId;
      localConversation.mlsVerificationState(ConversationVerificationState.VERIFIED);
      localConversationState.conversations.push(localConversation);

      let triggerCredentialsChecked: () => void = noop;
      getActiveWireIdentityMock.mockResolvedValue({
        ...createRevokedWireIdentity(),
        status: MLSStatuses.VALID,
      });
      jest.spyOn(getE2EIServiceForTest(), 'on').mockImplementation((event, listener) => {
        if (event === 'credentialsChecked') {
          triggerCredentialsChecked = listener;
        }

        return getE2EIServiceForTest();
      });
      jest.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValue(true);
      getConversationVerificationStateMock.mockResolvedValue(E2eiConversationState.NotVerified);

      new MLSConversationVerificationStateHandler(noop, asyncNoop, localConversationState, core);

      await triggerCredentialsChecked();

      await waitFor(() => {
        return localConversation.mlsVerificationState() === ConversationVerificationState.DEGRADED;
      });
      expect(getConversationVerificationStateMock).toHaveBeenCalledWith(groupId);
    });

    it('triggers the revoked certificate callback when the self certificate is revoked', async () => {
      const localConversationState = new ConversationState();
      let triggerCredentialsChecked: () => void = noop;
      const onSelfClientCertificateRevoked = jest.fn().mockResolvedValue(undefined);

      getActiveWireIdentityMock.mockResolvedValue(createRevokedWireIdentity());
      jest.spyOn(getE2EIServiceForTest(), 'on').mockImplementation((event, listener) => {
        if (event === 'credentialsChecked') {
          triggerCredentialsChecked = listener;
        }

        return getE2EIServiceForTest();
      });

      new MLSConversationVerificationStateHandler(noop, onSelfClientCertificateRevoked, localConversationState, core);

      await triggerCredentialsChecked();

      expect(getActiveWireIdentity).toHaveBeenCalledTimes(1);
      expect(onSelfClientCertificateRevoked).toHaveBeenCalledTimes(1);
    });

    it('does not trigger the revoked certificate callback for a valid self certificate', async () => {
      const localConversationState = new ConversationState();
      let triggerCredentialsChecked: () => void = noop;
      const onSelfClientCertificateRevoked = jest.fn().mockResolvedValue(undefined);

      getActiveWireIdentityMock.mockResolvedValue({
        ...createRevokedWireIdentity(),
        status: MLSStatuses.VALID,
      });
      jest.spyOn(getE2EIServiceForTest(), 'on').mockImplementation((event, listener) => {
        if (event === 'credentialsChecked') {
          triggerCredentialsChecked = listener;
        }

        return getE2EIServiceForTest();
      });

      new MLSConversationVerificationStateHandler(noop, onSelfClientCertificateRevoked, localConversationState, core);

      await triggerCredentialsChecked();

      expect(getActiveWireIdentity).toHaveBeenCalledTimes(1);
      expect(onSelfClientCertificateRevoked).not.toHaveBeenCalled();
    });
  });

  describe('checkConversationVerificationState', () => {
    it('should reset to unverified if mls group does not exist anymore', async () => {
      let triggerEpochChange: Function = noop;
      conversation.mlsVerificationState(ConversationVerificationState.VERIFIED);
      jest.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(false);

      jest.spyOn(getMlsServiceForTest(), 'on').mockImplementation((_event, listener) => {
        return (triggerEpochChange = listener) as any;
      });

      new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

      triggerEpochChange({groupId});
      await new Promise(resolve => {
        return setTimeout(resolve, 0);
      });
      expect(conversation.mlsVerificationState()).toBe(ConversationVerificationState.UNVERIFIED);
    });

    it('should degrade conversation', async () => {
      let triggerEpochChange: Function = noop;
      conversation.mlsVerificationState(ConversationVerificationState.VERIFIED);
      jest.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(true);

      getConversationVerificationStateMock.mockResolvedValue(E2eiConversationState.NotVerified);
      jest.spyOn(getMlsServiceForTest(), 'on').mockImplementation((_event, listener) => {
        return (triggerEpochChange = listener) as any;
      });

      new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

      triggerEpochChange({groupId});
      await new Promise(resolve => {
        return setTimeout(resolve, 0);
      });
      expect(conversation.mlsVerificationState()).toBe(ConversationVerificationState.DEGRADED);
    });

    it('should not degrade conversation if it is not verified', async () => {
      let triggerEpochChange: Function = noop;
      conversation.mlsVerificationState(ConversationVerificationState.UNVERIFIED);

      jest.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(true);

      getConversationVerificationStateMock.mockResolvedValue(E2eiConversationState.NotVerified);
      jest.spyOn(getMlsServiceForTest(), 'on').mockImplementation((_event, listener) => {
        return (triggerEpochChange = listener) as any;
      });

      new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

      triggerEpochChange({groupId});
      await new Promise(resolve => {
        return setTimeout(resolve, 0);
      });
      expect(conversation.mlsVerificationState()).toBe(ConversationVerificationState.UNVERIFIED);
    });

    it('should verify conversation', async () => {
      let triggerEpochChange: Function = noop;
      conversation.mlsVerificationState(ConversationVerificationState.DEGRADED);

      jest.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(true);

      getConversationVerificationStateMock.mockResolvedValue(E2eiConversationState.Verified);
      jest.spyOn(getMlsServiceForTest(), 'on').mockImplementation((_event, listener) => {
        return (triggerEpochChange = listener) as any;
      });

      new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

      triggerEpochChange({groupId});
      await new Promise(resolve => {
        return setTimeout(resolve, 0);
      });
      expect(conversation.mlsVerificationState()).toBe(ConversationVerificationState.VERIFIED);
    });

    it('should wait for conversation to be known', async () => {
      let triggerEpochChange: Function = noop;

      jest.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(true);

      const newConversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MLS, translateForTest);
      newConversation.groupId = 'AAEAAAOygT3TL0wljoaNabgK4yIAZWxuYS53aXJlLmxpbms=';

      getConversationVerificationStateMock.mockResolvedValue(E2eiConversationState.Verified);
      jest.spyOn(getMlsServiceForTest(), 'on').mockImplementation((_event, listener) => {
        return (triggerEpochChange = listener) as any;
      });

      new MLSConversationVerificationStateHandler(noop, asyncNoop, conversationState, core);

      triggerEpochChange({groupId: newConversation.groupId});
      setTimeout(() => {
        // adding the conversation after the epoch change event was triggered
        conversationState.conversations.push(newConversation);
      }, 100);
      await waitFor(() => {
        return newConversation.mlsVerificationState() === ConversationVerificationState.VERIFIED;
      });
      expect(newConversation.mlsVerificationState()).toBe(ConversationVerificationState.VERIFIED);
    });
  });
});
