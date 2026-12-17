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

/** @vitest-environment jsdom */

import '../../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../../test/vitest/reactTestSetup';

import {act, fireEvent, render, waitFor, within, type RenderResult} from '@testing-library/react';
import type {ReactNode} from 'react';
import {describe, expect, it, vi} from 'vitest';

import {User} from '../../../../../../repositories/entity/user/user';
import type {ReactionMap} from '../../../../../../repositories/storage/record/eventRecord';
import {StyledApp} from '../../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../../uiKit/identity/theme/theme';
import {generateQualifiedId} from '../../../../../../../../test/helper/userGenerator';
import type {Translate} from '../../../../../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../../../../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../page/testSupport/rootContextTestSupport';

import {MessageReactionsList, type MessageReactionsListProps} from './messageReactionsList';

type MessageReactionsTestFixture = {
  readonly defaultProps: MessageReactionsListProps;
  readonly fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  readonly users: readonly [User, User, User];
};

function createMessageReactionsTestFixture(): MessageReactionsTestFixture {
  const firstUser = new User('', '', translateForTest);
  const secondUser = new User('', '', translateForTest);
  const thirdUser = new User('', '', translateForTest);
  firstUser.name('User One');
  secondUser.name('User Two');
  thirdUser.name('User Three');
  const users: readonly [User, User, User] = [firstUser, secondUser, thirdUser];
  const reactions: ReactionMap = [
    ['😇', [firstUser.qualifiedId, secondUser.qualifiedId, thirdUser.qualifiedId]],
    ['😊', [firstUser.qualifiedId, secondUser.qualifiedId]],
    ['👍', [secondUser.qualifiedId]],
    ['😉', [secondUser.qualifiedId]],
  ];
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const defaultProps: MessageReactionsListProps = {
    fireAndForgetInvoker,
    translate: translateForTest,
    reactions,
    handleReactionClick: vi.fn(),
    onTooltipReactionCountClick: vi.fn(),
    isMessageFocused: false,
    onLastReactionKeyEvent: vi.fn(),
    isRemovedFromConversation: false,
    selfUserId: generateQualifiedId(),
    users: [...users],
    loadUsersByIdsFromDb: vi.fn().mockResolvedValue([]),
  };

  return {defaultProps, fireAndForgetInvoker, users};
}

function renderMessageReactionsList(
  component: ReactNode,
  fireAndForgetInvoker: MessageReactionsListProps['fireAndForgetInvoker'],
): RenderResult {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: translateForTest,
      fireAndForgetInvoker,
    }),
  );

  return render(<StyledApp themeId={THEME_ID.DEFAULT}>{rootProviderWrapper({children: component})}</StyledApp>);
}

describe('MessageReactionsList', () => {
  it('renders a button for each reaction and user count', () => {
    const {defaultProps, fireAndForgetInvoker} = createMessageReactionsTestFixture();
    const {getAllByTitle} = renderMessageReactionsList(
      <MessageReactionsList {...defaultProps} />,
      fireAndForgetInvoker,
    );

    const winkButton = getAllByTitle('wink');
    const smileyFace1 = getAllByTitle('innocent');
    const thumbsUpButton = getAllByTitle('+1');
    const smileyFace2 = getAllByTitle('blush');

    expect(smileyFace1).toHaveLength(1);
    expect(smileyFace2).toHaveLength(1);
    expect(winkButton).toHaveLength(1);
    expect(thumbsUpButton).toHaveLength(1);

    const smileyFaceCount = within(smileyFace1[0]).getByText('3');
    expect(smileyFaceCount).toBeDefined();

    const winkFaceCount = within(winkButton[0]).getByText('1');
    expect(winkFaceCount).toBeDefined();

    const thumbsUpButtonCount = within(winkButton[0]).getByText('1');
    expect(thumbsUpButtonCount).toBeDefined();

    const smileyFace2Count = within(winkButton[0]).getByText('1');
    expect(smileyFace2Count).toBeDefined();
  });

  it('counts reactions from users who are no longer conversation members', () => {
    const {defaultProps, fireAndForgetInvoker, users} = createMessageReactionsTestFixture();
    const [firstUser, secondUser, thirdUser] = users;
    const departedUserId = generateQualifiedId();
    const reactionsWithDepartedUser: ReactionMap = [
      ['❤️', [firstUser.qualifiedId, secondUser.qualifiedId, thirdUser.qualifiedId, departedUserId]],
    ];

    const {getByTitle} = renderMessageReactionsList(
      <MessageReactionsList {...defaultProps} reactions={reactionsWithDepartedUser} />,
      fireAndForgetInvoker,
    );

    expect(within(getByTitle('heart')).getByText('4')).toBeDefined();
  });

  it('loads missing reactor names from the local database when the tooltip is opened', async () => {
    const {defaultProps, fireAndForgetInvoker, users} = createMessageReactionsTestFixture();
    const [firstUser] = users;
    const departedUser = new User('departed-user', 'test.wire.link', translateForTest);
    departedUser.name('Former Member');
    const loadUsersByIdsFromDb = vi.fn().mockResolvedValue([departedUser]);
    const translate: Translate = (identifier, substitutions): string => {
      if (identifier === 'conversationLikesCaptionPlural') {
        return `${substitutions?.firstUser}, ${substitutions?.secondUser}`;
      }

      return translateForTest(identifier);
    };
    const reactionsWithDepartedUser: ReactionMap = [['❤️', [departedUser.qualifiedId, firstUser.qualifiedId]]];

    const {getByTitle} = renderMessageReactionsList(
      <div id="wire-app">
        <MessageReactionsList
          {...defaultProps}
          translate={translate}
          reactions={reactionsWithDepartedUser}
          users={[firstUser]}
          loadUsersByIdsFromDb={loadUsersByIdsFromDb}
        />
      </div>,
      fireAndForgetInvoker,
    );

    expect(loadUsersByIdsFromDb).not.toHaveBeenCalled();
    fireEvent.focus(getByTitle('heart'));

    await waitFor(() => {
      return expect(loadUsersByIdsFromDb).toHaveBeenCalledWith([departedUser.qualifiedId]);
    });
    await waitFor(() => {
      expect(within(document.body).getByRole('tooltip').textContent).toContain('Former Member');
    });
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
  });

  it('loads only the first two missing reactor names in stored reaction order', async () => {
    const {defaultProps, fireAndForgetInvoker} = createMessageReactionsTestFixture();
    const firstDepartedUser = new User('first-departed-user', 'test.wire.link', translateForTest);
    const secondDepartedUser = new User('second-departed-user', 'test.wire.link', translateForTest);
    const thirdDepartedUser = new User('third-departed-user', 'test.wire.link', translateForTest);
    firstDepartedUser.name('First Former Member');
    secondDepartedUser.name('Second Former Member');
    thirdDepartedUser.name('Third Former Member');
    const loadUsersByIdsFromDb = vi.fn().mockResolvedValue([secondDepartedUser, firstDepartedUser]);
    const translate: Translate = (identifier, substitutions): string => {
      if (identifier === 'conversationLikesCaptionPluralMoreThan2') {
        return String(substitutions?.userNames ?? '');
      }

      return translateForTest(identifier);
    };
    const reactionsWithThreeDepartedUsers: ReactionMap = [
      ['❤️', [secondDepartedUser.qualifiedId, firstDepartedUser.qualifiedId, thirdDepartedUser.qualifiedId]],
    ];

    const {getByTitle} = renderMessageReactionsList(
      <div id="wire-app">
        <MessageReactionsList
          {...defaultProps}
          translate={translate}
          reactions={reactionsWithThreeDepartedUsers}
          users={[]}
          loadUsersByIdsFromDb={loadUsersByIdsFromDb}
        />
      </div>,
      fireAndForgetInvoker,
    );

    fireEvent.mouseEnter(getByTitle('heart'));

    await waitFor(() => {
      return expect(loadUsersByIdsFromDb).toHaveBeenCalledWith([
        secondDepartedUser.qualifiedId,
        firstDepartedUser.qualifiedId,
      ]);
    });
    await waitFor(() => {
      expect(within(document.body).getByRole('tooltip').textContent).toContain(
        'Second Former Member, First Former Member',
      );
    });
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
  });

  it('does not repeat a local lookup after successfully resolving tooltip names', async () => {
    const {defaultProps, fireAndForgetInvoker} = createMessageReactionsTestFixture();
    const departedUser = new User('departed-user', 'test.wire.link', translateForTest);
    departedUser.name('Former Member');
    const loadUsersByIdsFromDb = vi.fn().mockResolvedValue([departedUser]);
    const translate: Translate = (identifier, substitutions): string => {
      if (identifier === 'conversationLikesCaptionSingular') {
        return String(substitutions?.userName ?? '');
      }

      return translateForTest(identifier);
    };
    const reactionsWithDepartedUser: ReactionMap = [['❤️', [departedUser.qualifiedId]]];
    const {getByTitle} = renderMessageReactionsList(
      <div id="wire-app">
        <MessageReactionsList
          {...defaultProps}
          translate={translate}
          reactions={reactionsWithDepartedUser}
          users={[]}
          loadUsersByIdsFromDb={loadUsersByIdsFromDb}
        />
      </div>,
      fireAndForgetInvoker,
    );

    const reactionButton = getByTitle('heart');
    fireEvent.focus(reactionButton);
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    await waitFor(() => {
      expect(within(document.body).getByRole('tooltip').textContent).toContain('Former Member');
    });

    fireEvent.blur(reactionButton);
    fireEvent.focus(reactionButton);
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(loadUsersByIdsFromDb).toHaveBeenCalledTimes(1);
  });

  it('allows a later tooltip interaction to retry a failed local lookup', async () => {
    const {defaultProps, fireAndForgetInvoker} = createMessageReactionsTestFixture();
    const departedUser = new User('departed-user', 'test.wire.link', translateForTest);
    departedUser.name('Former Member');
    let firstLookupWasRejected = false;
    let rejectFirstLookup: ((error: Error) => void) | undefined;
    const firstLookup = new Promise<User[]>((_, reject): void => {
      rejectFirstLookup = error => {
        firstLookupWasRejected = true;
        reject(error);
      };
    });
    const loadUsersByIdsFromDb = vi.fn().mockReturnValueOnce(firstLookup).mockResolvedValueOnce([departedUser]);
    const translate: Translate = (identifier, substitutions): string => {
      if (identifier === 'conversationLikesCaptionSingular') {
        return String(substitutions?.userName ?? '');
      }

      return translateForTest(identifier);
    };
    const reactionsWithDepartedUser: ReactionMap = [['❤️', [departedUser.qualifiedId]]];
    const {getByTitle} = renderMessageReactionsList(
      <div id="wire-app">
        <MessageReactionsList
          {...defaultProps}
          translate={translate}
          reactions={reactionsWithDepartedUser}
          users={[]}
          loadUsersByIdsFromDb={loadUsersByIdsFromDb}
        />
      </div>,
      fireAndForgetInvoker,
    );

    try {
      fireEvent.focus(getByTitle('heart'));
      await waitFor(() => {
        return expect(loadUsersByIdsFromDb).toHaveBeenCalledTimes(1);
      });

      const rejectLookup = rejectFirstLookup;
      if (typeof rejectLookup !== 'function') {
        throw new Error('The first lookup rejector was not initialized');
      }

      await act(async (): Promise<void> => {
        rejectLookup(new Error('IndexedDB unavailable'));
        try {
          await firstLookup;
        } catch {
          // The rejected lookup is expected and the component handles the failure.
        }
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      fireEvent.mouseEnter(getByTitle('heart'));
      await act(async () => {
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      await waitFor(() => {
        expect(within(document.body).getByRole('tooltip').textContent).toContain('Former Member');
      });
      expect(loadUsersByIdsFromDb).toHaveBeenCalledTimes(2);
    } finally {
      const rejectLookup = rejectFirstLookup;
      if (firstLookupWasRejected === false && typeof rejectLookup === 'function') {
        rejectLookup(new Error('IndexedDB unavailable'));
      }
      await act(async (): Promise<void> => {
        try {
          await firstLookup;
        } catch {
          // The rejected lookup is expected and the component handles the failure.
        }
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    }
  });

  it('handles click on reaction button', () => {
    const {defaultProps, fireAndForgetInvoker} = createMessageReactionsTestFixture();
    const {getByTitle} = renderMessageReactionsList(<MessageReactionsList {...defaultProps} />, fireAndForgetInvoker);

    fireEvent.click(getByTitle('+1'));
    const {handleReactionClick} = defaultProps;
    expect(handleReactionClick).toHaveBeenCalled();
    expect(handleReactionClick).toHaveBeenCalledWith('👍');
  });
});
