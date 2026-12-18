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
import '@testing-library/jest-dom/vitest';

import './../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../test/vitest/reactActTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import nodeAssert from 'node:assert';

import {
  type AddUsersFailure,
  AddUsersFailureReasons,
} from '../../../../core/conversation/conversationService/conversationService.types';
import {createElement} from 'react';

import {render} from '@testing-library/react';

import {PrimaryModal} from '../../../modals/primaryModal';
import {MessageContent} from '../../../modals/primaryModal/content/messageContent';
import en from '../../../../../i18n/en-US.json';
import {User} from '../../../../repositories/entity/user/user';
import type {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../../../util/localizerUtil/translate';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';

import {showMeetingPartialAddFailureModal} from './showMeetingPartialAddFailureModal';

setStrings({en});

function createQualifiedIdsForTest(userCount: number, domain: string): QualifiedId[] {
  return Array.from({length: userCount}, () => {
    return {id: createUuid(), domain};
  });
}

const createUser = (qualifiedId: {id: string; domain: string}, name: string): User => {
  const user = new User(qualifiedId.id, qualifiedId.domain, translateForTest);
  user.name(name);
  return user;
};

describe('showMeetingPartialAddFailureModal', () => {
  const showModalSpy = vi.spyOn(PrimaryModal, 'show');

  beforeEach(() => {
    vi.useFakeTimers();
    showModalSpy.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not show a modal when failedToAdd is empty', () => {
    showMeetingPartialAddFailureModal({failedToAdd: [], users: [], translate});

    vi.runAllTimers();

    expect(showModalSpy).not.toHaveBeenCalled();
  });

  it('shows an acknowledge modal with the partial failure message', () => {
    const [qualifiedId] = createQualifiedIdsForTest(1, 'offline.example');
    const user = createUser(qualifiedId, 'Felix');

    showMeetingPartialAddFailureModal({
      failedToAdd: [
        {
          users: [qualifiedId],
          backends: ['offline.example'],
          reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS,
        },
      ],
      users: [user],
      translate,
    });

    expect(showModalSpy).not.toHaveBeenCalled();

    vi.runAllTimers();

    expect(showModalSpy).toHaveBeenCalledWith(
      PrimaryModal.type.ACKNOWLEDGE,
      expect.objectContaining({
        text: expect.objectContaining({
          title: translate('meetings.scheduleModal.error.addParticipantsFailed'),
        }),
      }),
      undefined,
      translate,
    );
  });

  it('renders retry guidance when required encryption information could not be retrieved', () => {
    const [qualifiedId] = createQualifiedIdsForTest(1, 'participant.example');
    const user = createUser(qualifiedId, 'Felix');

    showMeetingPartialAddFailureModal({
      failedToAdd: [
        {
          users: [qualifiedId],
          reason: AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED,
        },
      ],
      users: [user],
      translate,
    });

    vi.runAllTimers();

    const translatedMessage = showModalSpy.mock.calls[0][1].text?.translatedMessage;
    expect(translatedMessage).toMatchObject({
      kind: 'translation',
      translationKey: 'failedToAddParticipantSingularKeyPackageClaimFailed',
    });

    const {container} = render(
      createElement(MessageContent, {
        message: null,
        translatedMessage,
        translate,
      }),
      {
        wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate})),
      },
    );

    expect(container).toHaveTextContent(
      'Felix could not be added because the required encryption information could not be retrieved. Please try again.',
    );
  });

  it('includes a React translation for every plural failure detail', () => {
    const qualifiedIds = createQualifiedIdsForTest(8, 'backend.example');
    const users = [
      createUser(qualifiedIds[0], 'R&D <Test>'),
      createUser(qualifiedIds[1], '[link]Admin[/link]'),
      createUser(qualifiedIds[2], 'Carol'),
      createUser(qualifiedIds[3], 'Dave'),
      createUser(qualifiedIds[4], 'Eve'),
      createUser(qualifiedIds[5], 'Frank'),
      createUser(qualifiedIds[6], 'Grace'),
      createUser(qualifiedIds[7], 'Heidi'),
    ];
    const failedToAdd: AddUsersFailure[] = [
      {
        users: [qualifiedIds[0], qualifiedIds[1]],
        backends: ['backend.<example>'],
        reason: AddUsersFailureReasons.NON_FEDERATING_BACKENDS,
      },
      {
        users: [qualifiedIds[2], qualifiedIds[3]],
        backends: ['backend.<example>'],
        reason: AddUsersFailureReasons.UNREACHABLE_BACKENDS,
      },
      {
        users: [qualifiedIds[4], qualifiedIds[5]],
        reason: AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG,
      },
      {
        users: [qualifiedIds[6], qualifiedIds[7]],
        reason: AddUsersFailureReasons.NOT_MLS_CAPABLE,
      },
    ];

    showMeetingPartialAddFailureModal({failedToAdd, users, translate});
    vi.runAllTimers();

    const translatedMessage = showModalSpy.mock.calls[0][1].text?.translatedMessage;
    expect(translatedMessage).toMatchObject({kind: 'sequence'});

    nodeAssert(translatedMessage?.kind === 'sequence');

    expect(
      translatedMessage.messages.map(message => {
        return message.translationKey;
      }),
    ).toEqual([
      'failedToAddParticipantsPlural',
      'failedToAddParticipantsPluralDetailsNonFederatingBackends',
      'failedToAddParticipantsPluralDetailsOfflineBackend',
      'failedToAddParticipantsPluralDetailsOfflineForTooLong',
      'failedToAddParticipantsPluralDetailsNotMlsCapable',
    ]);
    expect(translatedMessage.messages[0].values[0].runtimeText).toBe('8');
    expect(translatedMessage.messages[1].values).toEqual([
      expect.objectContaining({placeholder: 'name', runtimeText: 'R&D <Test>'}),
      expect.objectContaining({placeholder: 'names', runtimeText: '[link]Admin[/link]'}),
    ]);
    expect(translatedMessage.messages[2].values).toEqual([
      expect.objectContaining({placeholder: 'name', runtimeText: 'Carol'}),
      expect.objectContaining({placeholder: 'names', runtimeText: 'Dave'}),
      expect.objectContaining({placeholder: 'domain', runtimeText: 'backend.<example>'}),
    ]);

    const {container} = render(
      createElement(MessageContent, {
        message: null,
        translatedMessage,
        translate,
      }),
      {
        wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate})),
      },
    );

    expect(container.querySelectorAll('strong')).toHaveLength(10);
    expect(container.querySelectorAll('br')).toHaveLength(4);
    expect(container).toHaveTextContent('R&D <Test>');
    expect(container).toHaveTextContent('[link]Admin[/link]');
    expect(container).toHaveTextContent('backend.<example>');
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('test')).toBeNull();
    expect(container.querySelector('example')).toBeNull();
  });
});
