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
import '../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../../../test/vitest/testIdAttributeTestSetup';
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import '../../../../../test/vitest/teamStateTestSetup';

import '../../../../../test/vitest/reactTestSetup';

import {beforeEach, describe, expect, it, vi} from 'vitest';
import {type FunctionComponent, useState} from 'react';

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {User} from '../../../repositories/entity/user/user';
import type {Conversation} from '../../../repositories/entity/conversation';
import type {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import type {SearchRepository} from '../../../repositories/search/searchRepository';
import type {TeamRepository} from '../../../repositories/team/teamRepository';
import type {TeamState} from '../../../repositories/team/teamState';
import {TeamState as TeamStateClass} from '../../../repositories/team/teamState';
import {FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import type {ConversationState} from '../../../repositories/conversation/conversationState';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../util/test/translateForTest';

import {formatParticipantsFieldLabel} from './formatParticipantsFieldLabel';
import {MeetingParticipantsPicker} from './meetingParticipantsPicker';
import {mergeUsersIntoSelection, searchUsersByQuery} from './participantPickerUtils';

const SEARCH_PLACEHOLDER = 'meetings.scheduleModal.participantsPlaceholder';
const PARTICIPANTS_LABEL = 'Participants';
const PARTICIPANTS_LABEL_WITH_COUNT = 'meetings.scheduleModal.participantsLabelWithCount';
const GROUPS_AND_CHANNELS_LABEL = 'meetings.scheduleModal.groupsAndChannelsWithCount';
const CONTACTS_LABEL = 'userListContactsWithCount';
const SELECTED_CONTACTS_LABEL = 'userListSelectedContacts';
const NO_MATCHES_LABEL = 'searchListNoMatches';

const createUser = (id: string, name: string, handle: string): User => {
  const user = new User(id, 'example.com', translateForTest);
  user.name(name);
  user.username(handle);
  return user;
};

const createConversation = (
  id: string,
  name: string,
  members: User[],
  channel = false,
  {removed = false, archived = false, cleared = false}: {removed?: boolean; archived?: boolean; cleared?: boolean} = {},
): Conversation => {
  return {
    display_name: () => {
      return name;
    },
    isSelfUserRemoved: () => {
      return removed;
    },
    is_archived: () => {
      return archived;
    },
    is_cleared: () => {
      return cleared;
    },
    isChannel: () => {
      return channel;
    },
    participating_user_ets: () => {
      return members;
    },
    qualifiedId: {domain: 'example.com', id},
  } as unknown as Conversation;
};

const users = [
  createUser('1', 'Thomas Goodwin', 'thomas'),
  createUser('2', 'Alice Anderson', 'alice'),
  createUser('3', 'Bob Baker', 'bob'),
];

const searchRepositoryDouble = {
  normalizeQuery: (query: string) => {
    return {query: query.trim().toLowerCase(), isHandleQuery: false};
  },
  searchByName: async () => {
    return [];
  },
  searchUserInSet: (query: string, candidateUsers: User[]) => {
    return searchUsersByQuery(candidateUsers, query);
  },
} satisfies Pick<SearchRepository, 'normalizeQuery' | 'searchByName' | 'searchUserInSet'>;

const teamRepositoryDouble = {
  filterExternals: async (candidateUsers: User[]) => {
    return candidateUsers;
  },
  filterRemoteDomainUsers: async (candidateUsers: User[]) => {
    return candidateUsers;
  },
  isSelfConnectedTo: () => {
    return false;
  },
} satisfies Pick<TeamRepository, 'filterExternals' | 'filterRemoteDomainUsers' | 'isSelfConnectedTo'>;

const teamStateDouble = {
  isInTeam: () => {
    return true;
  },
} satisfies Pick<TeamState, 'isInTeam'>;

const conversationStateDouble = {
  hasConversationWith: () => {
    return false;
  },
} satisfies Pick<ConversationState, 'hasConversationWith'>;

const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    fireAndForgetInvoker,
    translate: translateForTest,
  }),
);

const ControlledPicker: FunctionComponent<{
  initialSelected?: User[];
  initialEmails?: string[];
  initialFilter?: string;
  searchByName?: (query: string, teamId?: string) => Promise<User[]>;
  searchRepository?: Pick<SearchRepository, 'normalizeQuery' | 'searchByName' | 'searchUserInSet'>;
  availableUsers?: User[];
  label?: string;
  conversationRepository?: Pick<ConversationRepository, 'getAllGroupConversations'>;
}> = ({
  initialSelected = [],
  initialEmails,
  initialFilter = '',
  searchByName = searchRepositoryDouble.searchByName,
  searchRepository,
  availableUsers = users,
  label = PARTICIPANTS_LABEL,
  conversationRepository,
}: {
  initialSelected?: User[];
  initialEmails?: string[];
  initialFilter?: string;
  searchByName?: (query: string, teamId?: string) => Promise<User[]>;
  searchRepository?: Pick<SearchRepository, 'normalizeQuery' | 'searchByName' | 'searchUserInSet'>;
  availableUsers?: User[];
  label?: string;
  conversationRepository?: Pick<ConversationRepository, 'getAllGroupConversations'>;
}) => {
  const [selectedUsers, setSelectedUsers] = useState<User[]>(initialSelected);
  const [invitedEmails, setInvitedEmails] = useState(initialEmails ?? []);
  const [filter, setFilter] = useState(initialFilter);
  const selfUser = availableUsers[0] ?? users[0];

  return (
    <MeetingParticipantsPicker
      id="meeting-participants-picker"
      dataUieName="meeting-participants-picker"
      label={label}
      users={availableUsers}
      selectedUsers={selectedUsers}
      invitedEmails={isUndefined(initialEmails) ? undefined : invitedEmails}
      onInvitedEmailsChange={isUndefined(initialEmails) ? undefined : setInvitedEmails}
      onSelectedUsersChange={setSelectedUsers}
      filter={filter}
      onFilterChange={setFilter}
      placeholder={isUndefined(initialEmails) ? undefined : 'meetings.scheduleModal.participantsEmailPlaceholder'}
      selfUser={selfUser}
      searchRepository={searchRepository ?? {...searchRepositoryDouble, searchByName}}
      teamRepository={teamRepositoryDouble}
      conversationRepository={conversationRepository as ConversationRepository | undefined}
      conversationState={conversationStateDouble}
      teamState={teamStateDouble}
    />
  );
};

const getSearchInput = (accessibleName = PARTICIPANTS_LABEL): HTMLElement => {
  return screen.getByRole('combobox', {name: accessibleName});
};

describe('MeetingParticipantsPicker', () => {
  beforeEach(() => {
    container.resolve(TeamStateClass).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.ENABLED}});
  });

  it('disables browser autocomplete for participant search', () => {
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    expect(getSearchInput()).toHaveAttribute('autocomplete', 'off');
  });

  it('opens with a search repository whose methods are on its prototype', async () => {
    class PrototypeSearchRepository {
      normalizeQuery(query: string): ReturnType<SearchRepository['normalizeQuery']> {
        return searchRepositoryDouble.normalizeQuery(query);
      }

      searchUserInSet(query: string, candidateUsers: User[]): User[] {
        return searchRepositoryDouble.searchUserInSet(query, candidateUsers);
      }

      async searchByName(): Promise<User[]> {
        return [];
      }
    }

    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker searchRepository={new PrototypeSearchRepository()} />})}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.type(getSearchInput(), 'Alice');
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));
    expect(await screen.findByText('Alice Anderson')).toBeInTheDocument();
  });

  it('validates typed and pasted emails separately from a selected Wire user', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const wireUser = createUser('email-owner', 'Email Owner', 'email-owner');
    wireUser.email('guest@example.com');
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <form
              onSubmit={event => {
                event.preventDefault();
                onSubmit();
              }}
            >
              <ControlledPicker availableUsers={[wireUser]} initialSelected={[wireUser]} initialEmails={[]} />
              <button type="submit">Submit meeting</button>
            </form>
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    const input = getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT);
    expect(input).toHaveAttribute('placeholder', 'meetings.scheduleModal.participantsEmailPlaceholder');
    await user.type(input, '  guest@example.com  {Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', {name: SELECTED_CONTACTS_LABEL})).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('guest@example.com')).toBeInTheDocument();
    expect(screen.getByText('guest@example.com').closest('[data-uie-name="selected-search-list"]')).toHaveAttribute(
      'data-uie-value',
      '2',
    );

    await user.type(input, 'GUEST@example.com{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('meetings.scheduleModal.emailDuplicate');
    expect(screen.getByRole('alert').parentElement).toContainElement(input);
    expect(screen.getByRole('listbox')).not.toContainElement(screen.getByRole('alert'));
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const pickerToggle = screen.getByRole('button', {name: PARTICIPANTS_LABEL_WITH_COUNT});
    await user.click(pickerToggle);
    await user.click(pickerToggle);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'false');
    await user.clear(input);
    await user.type(input, 'invalid@{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('meetings.scheduleModal.emailInvalid');
    await user.clear(input);
    await user.paste('second@example.com');
    await user.keyboard('{Enter}');
    expect(screen.getByText('second@example.com')).toBeInTheDocument();
    await user.click(screen.getAllByRole('checkbox', {name: 'meetings.scheduleModal.emailUnselect'})[0]);
    expect(screen.queryByText('guest@example.com')).not.toBeInTheDocument();
    expect(screen.getByText('Email Owner')).toBeInTheDocument();
  });

  it('keeps email entry disabled in the name-only picker', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    const input = getSearchInput();
    await user.type(input, 'guest@example.com{Enter}');
    expect(input).toHaveValue('guest@example.com');
    expect(screen.queryByRole('button', {name: SELECTED_CONTACTS_LABEL})).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows Invite by email before No matches and adds the trimmed address when clicked', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker initialEmails={[]} />})}</ThemeProvider>);

    await user.click(getSearchInput());
    fireEvent.change(getSearchInput(), {target: {value: '  guest@example.com  '}});

    const inviteButton = screen.getByRole('button', {name: 'meetings.scheduleModal.inviteByEmail'});
    const noMatches = await screen.findByText(NO_MATCHES_LABEL);
    expect(inviteButton.compareDocumentPosition(noMatches) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(inviteButton);
    expect(screen.getByText('guest@example.com')).toBeInTheDocument();
    expect(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT)).toHaveValue('');
  });

  it('does not show Invite by email for invalid text or a name-only picker', async () => {
    const user = userEvent.setup();
    const {unmount} = render(
      <ThemeProvider>{rootProviderWrapper({children: <ControlledPicker initialEmails={[]} />})}</ThemeProvider>,
    );

    await user.click(getSearchInput());
    fireEvent.change(getSearchInput(), {target: {value: 'invalid@'}});
    expect(screen.queryByRole('button', {name: 'meetings.scheduleModal.inviteByEmail'})).not.toBeInTheDocument();

    unmount();
    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker initialFilter="guest@example.com" />})}
      </ThemeProvider>,
    );
    await user.click(getSearchInput());
    expect(screen.queryByRole('button', {name: 'meetings.scheduleModal.inviteByEmail'})).not.toBeInTheDocument();
  });

  it('does not send email queries to remote people search', async () => {
    const aliceSearchStarted = Promise.withResolvers<void>();
    const searchByName = vi.fn().mockImplementation((query: string) => {
      if (query === 'Alice') {
        aliceSearchStarted.resolve();
      }

      return Promise.resolve([]);
    });
    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker initialEmails={[]} searchByName={searchByName} />})}
      </ThemeProvider>,
    );

    fireEvent.change(getSearchInput(), {target: {value: 'guest@test.copm'}});
    await act(async () => {
      await new Promise<void>(resolve => {
        setTimeout(resolve, 400);
      });
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(searchByName).not.toHaveBeenCalled();

    fireEvent.change(getSearchInput(), {target: {value: 'Alice'}});
    await act(async () => {
      await aliceSearchStarted.promise;
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(searchByName).toHaveBeenCalledWith('Alice', undefined);
  });

  it('keeps @handle searches available on non-federated backends', async () => {
    const searchByName = vi.fn().mockResolvedValue([]);
    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker initialEmails={[]} searchByName={searchByName} />})}
      </ThemeProvider>,
    );

    fireEvent.change(getSearchInput(), {target: {value: '@jane.doe'}});
    await waitFor(() => {
      expect(searchByName).toHaveBeenCalledWith('@jane.doe', undefined);
    });
    expect(screen.queryByRole('button', {name: 'meetings.scheduleModal.inviteByEmail'})).not.toBeInTheDocument();
  });

  it('remains usable when remote people search rejects a query', async () => {
    const searchByName = vi.fn().mockRejectedValue(new Error('domain not allowed'));
    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker searchByName={searchByName} />})}
      </ThemeProvider>,
    );

    fireEvent.change(getSearchInput(), {target: {value: 'unknown'}});
    await waitFor(() => {
      expect(searchByName).toHaveBeenCalled();
    });
    expect(getSearchInput()).toHaveValue('unknown');
  });

  it('opens Selected when the first invitee is an email address', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker availableUsers={[]} initialEmails={[]} />})}
      </ThemeProvider>,
    );

    await user.type(getSearchInput(), 'first@example.com{Enter}');
    expect(screen.getByRole('button', {name: SELECTED_CONTACTS_LABEL})).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('first@example.com')).toBeInTheDocument();
  });

  it('shows email invitees with Wire users in the selected collapsible section', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: <ControlledPicker initialSelected={[users[1]]} initialEmails={['guest@example.com']} />,
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    const selectedToggle = screen.getByRole('button', {name: SELECTED_CONTACTS_LABEL});
    expect(selectedToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('guest@example.com')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'meetings.scheduleModal.emailUnselect'})).toBeChecked();
    expect(screen.getByText('guest@example.com').closest('[data-uie-name="selected-search-list"]')).toHaveAttribute(
      'data-uie-value',
      '2',
    );
    await user.click(selectedToggle);
    expect(screen.queryByText('guest@example.com')).not.toBeInTheDocument();
  });

  it('hides selected emails and clears email validation after premium is disabled', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: <ControlledPicker initialSelected={[users[1]]} initialEmails={['guest@example.com']} />,
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    expect(screen.getByText('guest@example.com')).toBeInTheDocument();
    await user.type(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT), 'invalid@{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('meetings.scheduleModal.emailInvalid');

    await act(async () => {
      container.resolve(TeamStateClass).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.DISABLED}});
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    const input = getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT);
    expect(screen.queryByText('guest@example.com')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('button', {name: 'meetings.scheduleModal.inviteByEmail'})).not.toBeInTheDocument();
  });
  it('renders label and search input', () => {
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    expect(screen.getByText(PARTICIPANTS_LABEL)).toBeInTheDocument();
    expect(getSearchInput()).toBeInTheDocument();
    expect(getSearchInput()).toHaveAttribute('placeholder', SEARCH_PLACEHOLDER);
  });

  it('shows selected count on the label', () => {
    const selected = users.slice(0, 2);

    render(
      <ThemeProvider>{rootProviderWrapper({children: <ControlledPicker initialSelected={selected} />})}</ThemeProvider>,
    );

    expect(screen.getByText(PARTICIPANTS_LABEL_WITH_COUNT)).toBeInTheDocument();
    expect(screen.getByRole('combobox', {name: PARTICIPANTS_LABEL_WITH_COUNT})).toBeInTheDocument();
    expect(screen.queryByRole('combobox', {name: SEARCH_PLACEHOLDER})).not.toBeInTheDocument();
    expect(screen.queryByTestId('meeting-participants-picker-summary')).not.toBeInTheDocument();
  });

  it('keeps search available after selecting more than three participants', async () => {
    const carol = createUser('4', 'Carol Chen', 'carol');
    const availableUsers = [...users, carol];
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: <ControlledPicker availableUsers={availableUsers} initialSelected={availableUsers.slice(0, 3)} />,
        })}
      </ThemeProvider>,
    );

    const input = getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT);

    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', SEARCH_PLACEHOLDER);
    expect(input).toBeEnabled();
    expect(screen.queryByText('Carol Chen')).not.toBeInTheDocument();

    await user.click(input);
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));
    await user.type(input, 'carol');

    expect(input).toHaveValue('carol');

    await waitFor(() => {
      expect(screen.getByText('Carol Chen')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Carol Chen'));

    expect(screen.getByRole('combobox', {name: PARTICIPANTS_LABEL_WITH_COUNT})).toBeInTheDocument();
    expect(screen.getByRole('combobox', {name: PARTICIPANTS_LABEL_WITH_COUNT})).toHaveValue('');
  });

  it('opens the menu and filters users locally', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    fireEvent.change(getSearchInput(), {target: {value: 'alice'}});
    await waitFor(() => {
      expect(screen.getByRole('button', {name: CONTACTS_LABEL})).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));

    await waitFor(() => {
      expect(screen.getByText('Alice Anderson')).toBeInTheDocument();
      expect(screen.queryByText('Thomas Goodwin')).not.toBeInTheDocument();
    });
  });

  it('shows team members without requiring an existing conversation', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    await user.click(getSearchInput());
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));

    await waitFor(() => {
      expect(screen.getByText('Thomas Goodwin')).toBeInTheDocument();
      expect(screen.getByText('Alice Anderson')).toBeInTheDocument();
      expect(screen.getByText('Bob Baker')).toBeInTheDocument();
    });
  });

  it('does not show services in Contacts', async () => {
    const service = createUser('service', 'Service User', 'service');
    service.isService = true;
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker availableUsers={[...users, service]} />})}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));

    await waitFor(() => {
      expect(screen.getByText('Thomas Goodwin')).toBeInTheDocument();
    });
    expect(screen.queryByText('Service User')).not.toBeInTheDocument();
  });

  it('shows local groups and channels below contacts and filters them with the same input', async () => {
    const group = createConversation('group', 'Engineering', [users[0]]);
    const channel = createConversation('channel', 'Announcements', [users[1]], true);
    const getAllGroupConversations = vi.fn(() => {
      return [group, channel];
    });
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker conversationRepository={{getAllGroupConversations}} />})}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    expect(screen.getByText(CONTACTS_LABEL)).toBeInTheDocument();
    expect(screen.getByText(GROUPS_AND_CHANNELS_LABEL)).toBeInTheDocument();
    expect(screen.queryByText('Engineering')).not.toBeInTheDocument();
    expect(screen.queryByText('Announcements')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    expect(screen.getByText('Engineering')).toBeInTheDocument();
    expect(screen.getByText('Announcements')).toBeInTheDocument();
    expect(screen.getByText('Announcements').parentElement?.querySelector('svg')).toBeInTheDocument();
    expect(screen.getByText('Engineering').parentElement?.querySelector('svg')).toBeInTheDocument();
    expect(getAllGroupConversations).toHaveBeenCalled();

    await user.type(getSearchInput(), 'announce');
    expect(screen.getByText('Announcements')).toBeInTheDocument();
    expect(screen.queryByText('Engineering')).not.toBeInTheDocument();
    expect(screen.queryByText('Thomas Goodwin')).not.toBeInTheDocument();
  });

  it('does not show removed, archived, or cleared conversations as participant sources', async () => {
    const active = createConversation('active', 'Active group', [users[0]]);
    const removed = createConversation('removed', 'Removed group', [users[0]], false, {removed: true});
    const archived = createConversation('archived', 'Archived group', [users[0]], false, {archived: true});
    const cleared = createConversation('cleared', 'Cleared group', [users[0]], false, {cleared: true});
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [active, removed, archived, cleared];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.type(getSearchInput(), 'active');
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));

    expect(screen.getByText('Active group')).toBeInTheDocument();
    expect(screen.queryByText('Removed group')).not.toBeInTheDocument();
    expect(screen.queryByText('Archived group')).not.toBeInTheDocument();
    expect(screen.queryByText('Cleared group')).not.toBeInTheDocument();
  });

  it('allows groups and channels to be manually collapsed and expanded', async () => {
    const conversation = createConversation('group', 'Engineering', [users[0]]);
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    const input = getSearchInput();
    await user.click(input);

    expect(screen.queryByText('Engineering')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    expect(screen.getByText('Engineering')).toBeInTheDocument();

    await user.click(input);
    expect(screen.getByText('Engineering')).toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    expect(screen.queryByText('Engineering')).not.toBeInTheDocument();

    await user.type(input, 'eng');
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    expect(screen.getByText('Engineering')).toBeInTheDocument();
  });

  it('starts both result sections collapsed and preserves manual expansion on input clicks', async () => {
    const conversation = createConversation('group', 'Engineering', [users[0]]);
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    const input = getSearchInput();
    await user.click(input);

    expect(screen.getByRole('button', {name: CONTACTS_LABEL})).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL})).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));

    await user.click(input);
    expect(screen.getByRole('button', {name: CONTACTS_LABEL})).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL})).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', {name: PARTICIPANTS_LABEL}));
    await user.click(input);

    expect(screen.getByRole('button', {name: CONTACTS_LABEL})).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL})).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps groups and channels collapsed when opened with the chevron', async () => {
    const conversation = createConversation('group', 'Engineering', [users[0]]);
    const user = userEvent.setup();

    const {unmount} = render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', {name: PARTICIPANTS_LABEL}));
    expect(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL})).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Engineering')).not.toBeInTheDocument();

    unmount();
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await act(async () => {
      fireEvent.change(getSearchInput(), {target: {value: 'eng'}});
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(screen.queryByText('Engineering')).not.toBeInTheDocument();
  });

  it('imports all conversation members additively and keeps the dropdown open', async () => {
    const selected = users[0];
    const guest = createUser('guest', 'Guest User', 'guest');
    const conversation = createConversation('group', 'Project', [selected, guest]);
    const user = userEvent.setup();
    const getAllGroupConversations = vi.fn(() => {
      return [conversation];
    });

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker initialSelected={[selected]} conversationRepository={{getAllGroupConversations}} />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    await user.click(screen.getByText('Project'));

    expect(screen.getByText(PARTICIPANTS_LABEL_WITH_COUNT)).toBeInTheDocument();
    expect(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT)).toHaveValue('');
  });

  it('removes only users unique to an unselected conversation', async () => {
    const shared = createUser('shared', 'Shared User', 'shared');
    const onlyInFirst = createUser('first', 'First User', 'first');
    const first = createConversation('first', 'First group', [shared, onlyInFirst]);
    const second = createConversation('second', 'Second group', [shared]);
    const user = userEvent.setup();
    const getAllGroupConversations = vi.fn(() => {
      return [first, second];
    });

    render(
      <ThemeProvider>
        {rootProviderWrapper({children: <ControlledPicker conversationRepository={{getAllGroupConversations}} />})}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    await user.click(screen.getByText('First group'));
    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    await user.click(screen.getByText('Second group'));
    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    await user.click(screen.getByRole('checkbox', {name: /First group/}));

    expect(screen.getByText(PARTICIPANTS_LABEL_WITH_COUNT)).toBeInTheDocument();
  });

  it('preserves manually selected users when a conversation is deselected', async () => {
    const manual = users[0];
    const imported = users[1];
    const conversation = createConversation('group', 'Engineering', [imported]);
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              initialSelected={[manual]}
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    await user.click(screen.getByText('Engineering'));
    await user.click(screen.getByText('Engineering'));

    expect(screen.getByText(PARTICIPANTS_LABEL_WITH_COUNT)).toBeInTheDocument();
    await user.click(screen.getByText(SELECTED_CONTACTS_LABEL));
    expect(screen.getByText('Thomas Goodwin')).toBeInTheDocument();
  });

  it('hides the groups and channels section when there are no matches', async () => {
    const conversation = createConversation('group', 'Engineering', [users[0]]);
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.type(getSearchInput(), 'missing');

    expect(screen.queryByText(GROUPS_AND_CHANNELS_LABEL)).not.toBeInTheDocument();
    expect(getSearchInput()).toBeEnabled();
    expect(screen.getByText(NO_MATCHES_LABEL)).toBeInTheDocument();
  });

  it('hides the no matching results message when a group or channel still matches', async () => {
    const conversation = createConversation('group', 'Test WPB-21813', [users[0]]);
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));
    await user.type(getSearchInput(), 'test');
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));

    expect(screen.getByText('Test WPB-21813')).toBeInTheDocument();
    expect(screen.queryByText(NO_MATCHES_LABEL)).not.toBeInTheDocument();
  });

  it('keeps already-selected participants visible when the search text no longer matches them', async () => {
    const guest = createUser('guest', 'Guest User', 'guest');
    const conversation = createConversation('group', 'Test channel', [guest]);
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [conversation];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.click(screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL}));
    await user.click(screen.getByText('Test channel'));

    await user.click(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT));
    await user.type(getSearchInput(PARTICIPANTS_LABEL_WITH_COUNT), 'test');

    expect(screen.getByText(SELECTED_CONTACTS_LABEL)).toBeInTheDocument();
    expect(screen.queryByText(NO_MATCHES_LABEL)).not.toBeInTheDocument();

    await user.click(screen.getByText(SELECTED_CONTACTS_LABEL));

    expect(screen.getByText('Guest User')).toBeInTheDocument();
  });

  it('shows all provided users when there are more than the truncated default', async () => {
    const manyUsers = Array.from({length: 8}, (_, index) => {
      return createUser(`user-${index}`, `User ${index}`, `user${index}`);
    });
    const user = userEvent.setup();

    render(
      <ThemeProvider>{rootProviderWrapper({children: <ControlledPicker availableUsers={manyUsers} />})}</ThemeProvider>,
    );

    await user.click(getSearchInput());
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));

    await waitFor(() => {
      expect(screen.getByText('User 0')).toBeInTheDocument();
      expect(screen.getByText('User 7')).toBeInTheDocument();
    });
  });

  it('allows typing in the search input to filter users', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    const input = getSearchInput();
    await user.click(input);
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));
    await user.type(input, 'bob');

    expect(input).toHaveValue('bob');

    await waitFor(() => {
      expect(screen.getByText('Bob Baker')).toBeInTheDocument();
      expect(screen.queryByText('Alice Anderson')).not.toBeInTheDocument();
    });
  });

  it('selects a participant from the list', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    const input = getSearchInput();
    await user.click(input);
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));

    await waitFor(() => {
      expect(screen.getByText('Alice Anderson')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Alice Anderson'));

    expect(screen.getByText(PARTICIPANTS_LABEL_WITH_COUNT)).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', SEARCH_PLACEHOLDER);
    expect(screen.queryByTestId('meeting-participants-picker-summary')).not.toBeInTheDocument();
  });

  it('clears the search filter after selecting a participant', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider>{rootProviderWrapper({children: <ControlledPicker />})}</ThemeProvider>);

    const input = getSearchInput();
    await user.click(input);
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));
    await user.type(input, 'alice');

    expect(input).toHaveValue('alice');

    await waitFor(() => {
      expect(screen.getByText('Alice Anderson')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Alice Anderson'));

    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', SEARCH_PLACEHOLDER);
    expect(screen.getByText(PARTICIPANTS_LABEL_WITH_COUNT)).toBeInTheDocument();
  });

  it('shows eligible fetched team members only', async () => {
    const selfUser = createUser('self', 'Self User', 'self');
    selfUser.teamId = 'self-team';
    const remoteUser = createUser('remote-1', 'Remote Member', 'remote');
    remoteUser.teamId = selfUser.teamId;
    const otherTeamUser = createUser('other-team', 'Remote Other Team', 'other-team');
    otherTeamUser.teamId = 'other-team';
    const guest = createUser('guest', 'Remote Guest', 'guest');
    guest.teamId = selfUser.teamId;
    guest.isGuest(true);
    const service = createUser('service', 'Remote Service', 'service');
    service.teamId = selfUser.teamId;
    service.isService = true;
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              availableUsers={[selfUser]}
              searchByName={async () => {
                return [remoteUser, otherTeamUser, guest, service];
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    fireEvent.change(getSearchInput(), {target: {value: 'remote'}});

    await waitFor(() => {
      expect(screen.getByRole('button', {name: CONTACTS_LABEL})).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', {name: CONTACTS_LABEL}));

    await waitFor(() => {
      expect(screen.getByText('Remote Member')).toBeInTheDocument();
    });
    expect(screen.queryByText('Remote Other Team')).not.toBeInTheDocument();
    expect(screen.queryByText('Remote Guest')).not.toBeInTheDocument();
    expect(screen.queryByText('Remote Service')).not.toBeInTheDocument();
  });

  it('closes the menu when clicking outside', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <div>
              <ControlledPicker />
              <button type="button">Outside</button>
            </div>
          ),
        })}
      </ThemeProvider>,
    );

    const input = getSearchInput();
    await user.click(input);

    expect(screen.getByTestId('dropdown-meeting-participants-picker')).toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: 'Outside'}));

    await waitFor(() => {
      expect(screen.queryByTestId('dropdown-meeting-participants-picker')).not.toBeInTheDocument();
    });
  });

  it('closes the menu when Escape is pressed from a result section toggle', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <ControlledPicker
              conversationRepository={{
                getAllGroupConversations: () => {
                  return [createConversation('group', 'Engineering', [users[0]])];
                },
              }}
            />
          ),
        })}
      </ThemeProvider>,
    );

    await user.click(getSearchInput());
    const sectionToggle = screen.getByRole('button', {name: GROUPS_AND_CHANNELS_LABEL});
    await user.click(sectionToggle);
    fireEvent.keyDown(sectionToggle, {key: 'Escape'});

    await waitFor(() => {
      expect(screen.queryByTestId('dropdown-meeting-participants-picker')).not.toBeInTheDocument();
    });
  });

  it('clears the search filter when clicking outside', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        {rootProviderWrapper({
          children: (
            <div>
              <ControlledPicker />
              <button type="button">Outside</button>
            </div>
          ),
        })}
      </ThemeProvider>,
    );

    const input = getSearchInput();
    fireEvent.click(input);
    fireEvent.change(input, {target: {value: 'alice'}});

    expect(input).toHaveValue('alice');

    await user.click(screen.getByRole('button', {name: 'Outside'}));

    await waitFor(() => {
      expect(screen.queryByTestId('dropdown-meeting-participants-picker')).not.toBeInTheDocument();
      expect(input).toHaveValue('');
    });
  });
});

describe('formatParticipantsFieldLabel', () => {
  it('returns the base label when no participants are selected', () => {
    expect(formatParticipantsFieldLabel('Participants', 0, translateForTest)).toBe('Participants');
  });

  it('appends the selected count to the label', () => {
    expect(formatParticipantsFieldLabel('Participants', 2, translateForTest)).toBe(PARTICIPANTS_LABEL_WITH_COUNT);
  });
});

describe('participantPickerUtils', () => {
  it('searchUsersByQuery filters by name and handle', () => {
    expect(searchUsersByQuery(users, 'alice')).toEqual([users[1]]);
    expect(searchUsersByQuery(users, 'bob')).toEqual([users[2]]);
    expect(searchUsersByQuery(users, '')).toEqual(users);
  });

  it('merges imported users with the existing selection without duplicating qualified ids', () => {
    const selectedUser = createUser('1', 'Thomas Goodwin', 'thomas');
    const importedGuest = createUser('guest', 'Guest User', 'guest');
    const duplicateWithSameId = createUser('1', 'Updated Thomas', 'thomas-updated');

    expect(mergeUsersIntoSelection([selectedUser], [duplicateWithSameId, importedGuest])).toEqual([
      selectedUser,
      importedGuest,
    ]);
  });
});
