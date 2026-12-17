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

/** @vitest-environment jsdom */

import '../../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../../test/vitest/reactTestSetup';

import {act, render, type RenderResult} from '@testing-library/react';
import type {ReactElement} from 'react';
import type {QualifiedUserClients} from '../../../../../../apiClient/conversation/qualifiedUserClients';
import type {QualifiedId} from '../../../../../../apiClient/user/qualifiedId';

import {RootProvider} from '../../../../../../page/rootProvider';
import {createRootContextValueForTest} from '../../../../../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../../../../uiKit/layout/styledApp/styledApp';
import {registerTestIdAttributeForEachTest} from '../../../../../../util/test/registerTestIdAttributeForEachTest';
import {translateForTest} from '../../../../../../util/test/translateForTest';

import {PartialFailureToSendWarning} from './partialFailureToSend';
import type {User as PartialFailureUser} from './partialFailureToSend';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

type CreateNamedUserOptions = Readonly<{
  id: string;
  domain: string;
  name: string;
}>;

function createNamedUser(options: CreateNamedUserOptions): PartialFailureUser {
  const {id, domain, name} = options;

  return {
    qualifiedId: {id, domain},
    name: () => {
      return name;
    },
  };
}

function createQualifiedId(id: string, domain: string): QualifiedId {
  return {id, domain};
}

function createQueuedUserClients(users: readonly PartialFailureUser[]): QualifiedUserClients {
  const queuedUserClients: QualifiedUserClients = {};

  users.forEach(user => {
    const userQualifiedId = user.qualifiedId;
    const domainClients = queuedUserClients[userQualifiedId.domain] ?? {};
    domainClients[userQualifiedId.id] = [];
    queuedUserClients[userQualifiedId.domain] = domainClients;
  });

  return queuedUserClients;
}

function renderWarning(warning: ReactElement): RenderResult {
  return render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <RootProvider value={createRootContextValueForTest({translate: translateForTest})}>{warning}</RootProvider>
    </StyledApp>,
  );
}

describe('PartialFailureToSendWarning', () => {
  registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

  it('displays the number of users that did not get the message', () => {
    const users = [
      createNamedUser({id: 'recipient-1', domain: 'domain', name: 'Recipient 1'}),
      createNamedUser({id: 'recipient-2', domain: 'domain', name: 'Recipient 2'}),
      createNamedUser({id: 'recipient-3', domain: 'domain', name: 'Recipient 3'}),
    ];
    const queued = createQueuedUserClients(users);
    const {container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[]} failedToSend={{queued}} />,
    );

    expect(container.textContent).toContain('messageFailedToSendParticipants');
    expect(container.textContent).toContain('messageFailedToSendPlural');
  });

  it('displays the number of named users that did not get the message across multiple domains', () => {
    const users = [
      createNamedUser({id: 'domain-one-user-1', domain: 'domain1', name: 'Domain One User 1'}),
      createNamedUser({id: 'domain-one-user-2', domain: 'domain1', name: 'Domain One User 2'}),
      createNamedUser({id: 'domain-two-user-1', domain: 'domain2', name: 'Domain Two User 1'}),
    ];
    const queued = createQueuedUserClients(users);
    const {container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={users} failedToSend={{queued}} />,
    );

    expect(container.textContent).toContain('messageFailedToSendParticipants');
    expect(container.textContent).toContain('messageFailedToSendPlural');
  });

  it('displays the number of unreachable users that did not get the message across multiple domains', () => {
    const failed = [
      createQualifiedId('domain-one-unreachable-1', 'domain1'),
      createQualifiedId('domain-one-unreachable-2', 'domain1'),
      createQualifiedId('domain-two-unreachable-1', 'domain2'),
    ];
    const {container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[]} failedToSend={{failed}} />,
    );

    expect(container.textContent).toContain('messageFailedToSendParticipants');
    expect(container.textContent).toContain('messageFailedToSendPlural');
  });

  it('displays the number of users, named or unreachable that did not get the message across multiple domains', () => {
    const namedUsers = [
      createNamedUser({id: 'domain-one-named-1', domain: 'domain1', name: 'Domain One Named 1'}),
      createNamedUser({id: 'domain-two-named-1', domain: 'domain2', name: 'Domain Two Named 1'}),
    ];
    const queued = createQueuedUserClients(namedUsers);
    const failed = [
      createQualifiedId('domain-one-unreachable-1', 'domain1'),
      createQualifiedId('domain-two-unreachable-1', 'domain2'),
    ];
    const {container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={namedUsers} failedToSend={{queued, failed}} />,
    );

    expect(container.textContent).toContain('messageFailedToSendParticipants');
    expect(container.textContent).toContain('messageFailedToSendPlural');
  });

  it('does not show the extra info toggle if there is only a single named user', () => {
    const user = createNamedUser({id: 'single-named-user', domain: 'domain', name: 'Single Named User'});
    const queued = createQueuedUserClients([user]);
    const {queryByText, container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[user]} failedToSend={{queued}} />,
    );

    expect(queryByText('messageFailedToSendShowDetails')).toBeNull();
    expect(container.textContent).toContain(user.name());
    expect(container.textContent).toContain('messageFailedToSendWillReceiveSingular');
  });

  it('does not show the extra info toggle if there is only a single unreachable user', () => {
    const failed = [createQualifiedId('single-unreachable-user', 'domain')];
    const {queryByText, container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[]} failedToSend={{failed}} />,
    );

    expect(queryByText('messageFailedToSendShowDetails')).toBeNull();
    expect(container.textContent).toContain('messageFailedToSendParticipantsFromDomainSingular');
    expect(container.textContent).toContain('messageFailedToSendWillNotReceiveSingular');
  });

  it('toggles the extra info', () => {
    const queued = createQueuedUserClients([
      createNamedUser({id: 'toggle-user-1', domain: 'domain', name: 'Toggle User 1'}),
      createNamedUser({id: 'toggle-user-2', domain: 'domain', name: 'Toggle User 2'}),
    ]);
    const {getByText} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[]} failedToSend={{queued}} />,
    );

    act(() => {
      getByText('messageFailedToSendShowDetails').click();
    });

    expect(getByText('messageFailedToSendHideDetails')).not.toBeNull();

    act(() => {
      getByText('messageFailedToSendHideDetails').click();
    });

    expect(getByText('messageFailedToSendShowDetails')).not.toBeNull();
  });

  it('displays the username of participant that could not receive the message', () => {
    const namedUsers = [
      createNamedUser({id: 'visible-named-user-1', domain: 'domain', name: 'Visible Named User 1'}),
      createNamedUser({id: 'visible-named-user-2', domain: 'domain', name: 'Visible Named User 2'}),
      createNamedUser({id: 'visible-named-user-3', domain: 'domain', name: 'Visible Named User 3'}),
    ];
    const queued = createQueuedUserClients(namedUsers);
    const {getByText, getAllByTestId} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={namedUsers} failedToSend={{queued}} />,
    );

    act(() => {
      getByText('messageFailedToSendShowDetails').click();
    });

    expect(getAllByTestId('named-user')).toHaveLength(namedUsers.length);
    expect(getByText('messageFailedToSendHideDetails')).not.toBeNull();
  });

  it('displays both the username of named participants and the correct domain of unreachable users when applicable', () => {
    const namedUsers = [
      createNamedUser({id: 'mixed-named-user-1', domain: 'named-domain', name: 'Mixed Named User 1'}),
      createNamedUser({id: 'mixed-named-user-2', domain: 'named-domain', name: 'Mixed Named User 2'}),
    ];
    const queued = createQueuedUserClients(namedUsers);
    const failed = [
      createQualifiedId('first-unreachable-1', 'domain1'),
      createQualifiedId('first-unreachable-2', 'domain1'),
      createQualifiedId('second-unreachable-1', 'domain2'),
      createQualifiedId('second-unreachable-2', 'domain2'),
    ];
    const {getByText, getAllByTestId, container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={namedUsers} failedToSend={{queued, failed}} />,
    );

    act(() => {
      getByText('messageFailedToSendShowDetails').click();
    });

    expect(getAllByTestId('named-user')).toHaveLength(namedUsers.length);
    expect(container.textContent).toContain('messageFailedToSendParticipantsFromDomainPlural');
    expect(container.textContent).toContain('messageFailedToSendWillNotReceivePlural');
  });

  it('displays the info toggle when there is a single named user and a single unreachable user', () => {
    const namedUser = createNamedUser({id: 'single-named-user', domain: 'domain1', name: 'Single Named User'});
    const queued = createQueuedUserClients([namedUser]);
    const failed = [createQualifiedId('single-unreachable-user', 'domain2')];
    const {getByText} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[namedUser]} failedToSend={{queued, failed}} />,
    );

    act(() => {
      getByText('messageFailedToSendShowDetails').click();
    });

    expect(getByText('messageFailedToSendHideDetails')).not.toBeNull();

    act(() => {
      getByText('messageFailedToSendHideDetails').click();
    });

    expect(getByText('messageFailedToSendShowDetails')).not.toBeNull();
  });

  it('does not display an unreachable user warning if there are no unreachable users', () => {
    const namedUsers = [
      createNamedUser({id: 'only-named-user-1', domain: 'domain1', name: 'Only Named User 1'}),
      createNamedUser({id: 'only-named-user-2', domain: 'domain1', name: 'Only Named User 2'}),
    ];
    const queued = createQueuedUserClients(namedUsers);
    const failed: QualifiedId[] = [];
    const {getByText, container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={namedUsers} failedToSend={{queued, failed}} />,
    );

    act(() => {
      getByText('messageFailedToSendShowDetails').click();
    });

    expect(container.textContent).not.toContain('messageFailedToSendWillNotReceiveSingular');
    expect(container.textContent).not.toContain('messageFailedToSendWillNotReceivePlural');
  });

  it('does not display a named user warning if there are no named users', () => {
    const failed = [
      createQualifiedId('only-unreachable-user-1', 'domain2'),
      createQualifiedId('only-unreachable-user-2', 'domain2'),
    ];
    const queued: QualifiedUserClients = {};
    const {getByText, container} = renderWarning(
      <PartialFailureToSendWarning isMessageFocused knownUsers={[]} failedToSend={{queued, failed}} />,
    );

    act(() => {
      getByText('messageFailedToSendShowDetails').click();
    });

    expect(container.textContent).not.toContain('messageFailedToSendWillReceiveSingular');
    expect(container.textContent).not.toContain('messageFailedToSendWillReceivePlural');
  });
});
