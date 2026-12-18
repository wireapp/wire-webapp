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
import '../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../../../../util/localizerUtil/translate';

import '../../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../../test/vitest/reactActTestSetup';

import {render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../../apiClient/team/feature/featureList.types';
import {container} from 'tsyringe';

import {randomUUID} from 'crypto';

import {ClientEntity} from '../../../../../repositories/client/clientEntity';
import {ClientState} from '../../../../../repositories/client/clientState';
import {ConversationState} from '../../../../../repositories/conversation/conversationState';
import {CryptographyRepository} from '../../../../../repositories/cryptography/cryptographyRepository';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {User} from '../../../../../repositories/entity/user/user';
import {ThemeProvider} from '../../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import {Core} from '../../../../../service/coreSingleton';
import {createUuid} from '../../../../../util/uuid';

import {DevicesPreferences} from './devicesPreference';
import {translateForTest} from '../../../../../util/test/translateForTest';
import {createCoreTestFixture} from '../../../../../util/test/createCoreTestFixture';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

function createDevice(): ClientEntity {
  const device = new ClientEntity(true, '', createUuid());
  device.model = 'test device';
  device.time = new Date().toISOString();
  return device;
}

function createConversation(
  protocol: CONVERSATION_PROTOCOL = CONVERSATION_PROTOCOL.PROTEUS,
  type?: CONVERSATION_TYPE,
): Conversation {
  const conversation = new Conversation(randomUUID(), '', protocol, translateForTest);
  if (protocol === CONVERSATION_PROTOCOL.MLS) {
    conversation.groupId = `groupid-${randomUUID()}`;
    conversation.epoch = 0;
  }
  if (type) {
    conversation.type(type);
  }
  return conversation;
}

Object.defineProperty(window, 'matchMedia', {
  value: vi.fn((query: string): MediaQueryList => {
    return {
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    } as MediaQueryList;
  }),
  writable: true,
});

describe('DevicesPreferences', () => {
  const rootContextValue = createRootContextValueForTest({translate: translateForTest});
  const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);
  const selfProteusConversation = createConversation(CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.SELF);
  const selfMLSConversation = createConversation(CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.SELF);
  const regularConversation = createConversation();

  beforeEach(() => {
    container.registerInstance(
      Core,
      createCoreTestFixture({
        isMLSActiveForClient: vi.fn().mockReturnValue(true),
        service: {e2eIdentity: {getUsersIdentities: vi.fn().mockResolvedValue(new Map())}},
      }),
    );
  });

  afterEach(() => {
    container.clearInstances();
  });

  const selfUser = new User(createUuid(), '', translateForTest);
  selfUser.devices([createDevice(), createDevice()]);

  const clientState = new ClientState();
  clientState.currentClient = createDevice();
  const defaultParams = {
    clientState,
    conversationState: new ConversationState(),
    cryptographyRepository: {
      getLocalFingerprint: vi.fn().mockResolvedValue('0000000000000'),
      getRemoteFingerprint: vi.fn().mockResolvedValue('1111111111'),
    } as unknown as CryptographyRepository,
    removeDevice: vi.fn(),
    resetSession: vi.fn(),
    verifyDevice: vi.fn(),
    selfUser,
  };

  defaultParams.conversationState.conversations([selfProteusConversation, selfMLSConversation, regularConversation]);

  it('displays all devices', async () => {
    const {getByText, getAllByText} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({children: <DevicesPreferences {...defaultParams} />})}
      </ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );

    await waitFor(() => {
      return getByText('preferencesDevicesCurrent');
    });
    expect(getByText('preferencesDevicesCurrent')).toBeDefined();
    expect(getAllByText('preferencesDevicesId')).toHaveLength(selfUser.devices().length);
  });
});
