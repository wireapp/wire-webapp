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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../util/test/mock/wireEnvMock';
import 'core-js/full/reflect';
import '../../../../../test/vitest/teamStateTestSetup';

import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {act, fireEvent, render, screen} from '@testing-library/react';
import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {Maybe} from 'true-myth';
import {container} from 'tsyringe';
import {FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import {TeamState} from '../../../repositories/team/teamState';

import {MeetingInvitees} from './meetingInvitees';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {User} from '../../../repositories/entity/user/user';
import {AssetRepository} from '../../../repositories/assets/assetRepository';
import {Core} from '../../../service/coreSingleton';
import {translateForTest} from '../../../util/test/translateForTest';

const createUser = (id: string, name: string): User => {
  const user = new User(id, 'wire.test', translateForTest);
  user.name(name);
  return user;
};

const invitees = [createUser('ada', 'Ada'), createUser('self', 'Kim'), createUser('bo', 'Bo')];

const renderInvitees = (
  organizerId = Maybe.just({id: 'ada', domain: 'wire.test'}),
  invitedEmails: readonly string[] = [],
  users: readonly User[] = invitees,
): {onModalKeyDown: Mock} => {
  const onModalKeyDown = vi.fn();
  render(
    <div onKeyDown={onModalKeyDown}>
      <MeetingInvitees invitees={users} invitedEmails={invitedEmails} organizerId={organizerId} />
      <button type="button">outside</button>
    </div>,
    {wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}))},
  );
  return {onModalKeyDown};
};

const trigger = (): HTMLElement => {
  return screen.getByTestId('meeting-invitees');
};

describe('MeetingInvitees', () => {
  beforeEach(() => {
    container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.ENABLED}});
    container.registerInstance(Core, {} as Core);
    container.registerInstance(AssetRepository, {
      getObjectUrl: vi.fn(),
    } as unknown as AssetRepository);
  });

  it('labels the organizer avatar for hover in the green room', () => {
    renderInvitees();

    expect(screen.getByLabelText('meetings.participant.nameWithOrganizer')).toBeInTheDocument();
    expect(screen.getByLabelText('Kim')).toBeInTheDocument();
  });

  it('opens the list of invitees with the organizer marked', () => {
    renderInvitees();
    expect(trigger()).toHaveAttribute('aria-label', 'meetings.prep.inviteesTitle');
    fireEvent.click(trigger());

    const list = screen.getByRole('region', {name: 'meetings.prep.inviteesTitle'});
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(list).toHaveTextContent('Kim');
    expect(list).toHaveTextContent('Ada');
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getAllByText('meetings.participant.organizer')).toHaveLength(1);
  });

  it('marks nobody when the organizer is unknown', () => {
    renderInvitees(Maybe.nothing());
    fireEvent.click(trigger());

    expect(screen.queryByText('meetings.participant.organizer')).not.toBeInTheDocument();
  });

  it('shows email invitations as separate rows and deduplicates addresses like the picker', () => {
    const participant = createUser('guest', 'Guest');
    participant.email('guest@example.com');
    renderInvitees(Maybe.nothing(), [' guest@example.com ', 'GUEST@example.com', 'other@example.com'], [participant]);
    fireEvent.click(trigger());

    const list = screen.getByRole('region');
    expect(list.querySelectorAll('li')).toHaveLength(3);
    expect(
      screen.getAllByRole('heading').map(heading => {
        return heading.textContent;
      }),
    ).toEqual(['meetings.prep.inviteesTitle', 'meetings.prep.emailInviteesTitle']);
    expect(list.querySelectorAll('ul')[0]).toHaveTextContent('Guest');
    expect(list.querySelectorAll('ul')[1]).toHaveTextContent('other@example.com');
    expect(screen.getByRole('list', {name: 'meetings.prep.emailInviteesTitle'})).toHaveTextContent('guest@example.com');
    expect(list).toHaveTextContent('Guest');
    expect(screen.getAllByText('guest@example.com')).toHaveLength(1);
    expect(list).toHaveTextContent('other@example.com');
  });

  it('hides email invitations when premium is disabled', () => {
    renderInvitees(Maybe.nothing(), ['guest@example.com']);
    fireEvent.click(trigger());
    expect(screen.getByRole('region')).toHaveTextContent('guest@example.com');

    act(() => {
      container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.DISABLED}});
    });

    expect(screen.getByRole('region')).not.toHaveTextContent('guest@example.com');
    expect(screen.queryByRole('heading', {name: 'meetings.prep.emailInviteesTitle'})).not.toBeInTheDocument();
  });

  it('closes on Escape without reaching the modal, and gives focus back to the row', () => {
    const {onModalKeyDown} = renderInvitees();
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole('button', {name: 'meetings.prep.closeInvitees'}), {key: 'Escape'});

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(onModalKeyDown).not.toHaveBeenCalled();
    expect(trigger()).toHaveFocus();
  });

  it('closes from its close button and on a press outside', () => {
    renderInvitees();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('button', {name: 'meetings.prep.closeInvitees'}));
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();

    fireEvent.click(trigger());
    fireEvent.mouseDown(screen.getByRole('button', {name: 'outside'}));
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('keeps Escape on the list after a click on a name', () => {
    const {onModalKeyDown} = renderInvitees();
    fireEvent.click(trigger());
    const name = screen.getByText('Ada');
    fireEvent.mouseDown(name);
    // A browser moves focus to the nearest focusable ancestor of a clicked name: the list root.
    act(() => {
      trigger().parentElement?.focus();
    });
    fireEvent.keyDown(name, {key: 'Escape'});

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(onModalKeyDown).not.toHaveBeenCalled();
  });

  it('closes when keyboard focus leaves the list', () => {
    renderInvitees();
    fireEvent.click(trigger());
    act(() => {
      screen.getByRole('button', {name: 'outside'}).focus();
    });

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
