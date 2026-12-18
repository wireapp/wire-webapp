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
import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import ko from 'knockout';
import {container} from 'tsyringe';
import {noop} from 'noop-esm';
import {task} from 'true-myth';
import {createStore, type StoreApi} from 'zustand/vanilla';

import type {CreateMeetingSuccess} from '../shared/service/meetingService';
import type {MeetingStoreState} from '../meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../meetingStore/meetingStoreProvider';
import {meetingSubmitErrors} from '../meetingSubmitErrors';
import {MEETING_TITLE_MAX_LENGTH, meetingTitleErrorKeys} from '../shared/validation/meetingTitleValidation';
import {ConversationState} from '../../../repositories/conversation/conversationState';
import {User} from '../../../repositories/entity/user/user';
import {TeamState} from '../../../repositories/team/teamState';
import {teamStateToken} from '../../../repositories/team/teamStateToken';
import {UserState} from '../../../repositories/user/userState';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {MainViewModel} from '../../../viewModel/mainViewModel';
import {useWarningsState} from '../../../viewModel/warningsContainer/warningsState';
import {KEY} from '../../../util/keyboardUtil';
import {translateForTest} from '../../../util/test/translateForTest';

import {MeetNowModal} from './meetNowModal';
import {useMeetNowModal} from './useMeetNowModal';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

const qualifiedConversation = {id: 'conversation-id', domain: 'example.com'};
const qualifiedMeetingId = {id: 'meeting-id', domain: 'example.com'};
const meetingLink = 'https://wire.example/meeting';

type CreateDeferredMeetNowMeetingResult = {
  meetNowMeeting: Mock;
  resolveMeetNowMeeting: (value?: CreateMeetingSuccess) => void;
};
function createDeferredMeetNowMeeting(): CreateDeferredMeetNowMeetingResult {
  let deferredMeeting: PromiseWithResolvers<CreateMeetingSuccess> | undefined;

  return {
    meetNowMeeting: vi.fn(() => {
      const meeting = (deferredMeeting ??= Promise.withResolvers<CreateMeetingSuccess>());

      return task.tryOrElse(
        () => {
          return meetingSubmitErrors.createFailed;
        },
        () => {
          return meeting.promise;
        },
      );
    }),
    resolveMeetNowMeeting: (
      value: CreateMeetingSuccess = {
        failedToAdd: [],
        qualifiedConversation,
        qualifiedMeetingId,
        link: meetingLink,
        hasPassword: false,
      },
    ) => {
      if (deferredMeeting === undefined) {
        throw new Error('Expected the meeting submission to have started');
      }

      deferredMeeting.resolve(value);
    },
  };
}

const createMainViewModel = (): MainViewModel => {
  const safeGetConversationById = vi.fn().mockReturnValue(task.resolve({qualifiedId: qualifiedConversation}));
  const startAudio = vi.fn().mockReturnValue(Promise.resolve(undefined));

  return {
    content: {
      repositories: {
        conversation: {
          safeGetConversationById,
          hasConversationWith: vi.fn().mockReturnValue(false),
          getAllGroupConversations: () => {
            return [];
          },
        },
        calling: {
          findCall: vi.fn().mockReturnValue(undefined),
        },
        search: {
          normalizeQuery: (query: string) => {
            return {query: query.trim().toLowerCase(), isHandleQuery: false};
          },
          searchByName: async () => {
            return [];
          },
          searchUserInSet: () => {
            return [];
          },
        },
        team: {
          filterExternals: async (candidateUsers: User[]) => {
            return candidateUsers;
          },
          filterRemoteDomainUsers: async (candidateUsers: User[]) => {
            return candidateUsers;
          },
          isSelfConnectedTo: () => {
            return false;
          },
        },
      },
    },
    calling: {
      callActions: {
        startAudio,
      },
    },
  } as unknown as MainViewModel;
};

const createMeetingStore = (meetNowMeeting: MeetingStoreState['meetNowMeeting']): StoreApi<MeetingStoreState> => {
  return createStore<MeetingStoreState>(() => {
    return {
      meetingSeries: [],
      isLoading: false,
      hasLoadError: false,
      loadMeetings: vi.fn().mockResolvedValue(undefined),
      scheduleMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
      meetNowMeeting,
      updateMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
      rotateMeetingLink: vi.fn(),
      loadMeetingForEdit: vi.fn().mockReturnValue(task.reject(meetingSubmitErrors.updateFailed)),
      deleteMeetingForMe: vi.fn().mockReturnValue(task.resolve(undefined)),
      deleteMeetingForAll: vi.fn().mockReturnValue(task.resolve(undefined)),
      removeMeetingByQualifiedId: vi.fn(),
      syncMeetingByQualifiedId: vi.fn().mockReturnValue(task.reject('meetingNotFound')),
    };
  });
};

type SetupContainerMocksResult = {conversationState: ConversationState};
let setMeetingsPremiumEnabled: (enabled: boolean) => void = noop;
const setupContainerMocks = (isPremiumEnabled = false): SetupContainerMocksResult => {
  const selfUser = new User('self-id', 'example.com', translateForTest);
  const conversationState = {
    findConversation: vi.fn().mockReturnValue(undefined),
  } as unknown as ConversationState;
  const userState = {
    self: ko.observable(selfUser),
    connectedUsers: ko.pureComputed(() => {
      return [] as User[];
    }),
  } as unknown as UserState;
  const meetingsPremiumEnabled = ko.observable(isPremiumEnabled);
  setMeetingsPremiumEnabled = meetingsPremiumEnabled;
  const teamState = {
    isTeam: ko.pureComputed(() => {
      return false;
    }),
    teamUsers: ko.pureComputed(() => {
      return [] as User[];
    }),
    isMeetingsPremiumEnabled: meetingsPremiumEnabled,
  } as unknown as TeamState;

  vi.spyOn(container, 'resolve').mockImplementation(token => {
    if (token === ConversationState) {
      return conversationState;
    }

    if (token === UserState) {
      return userState;
    }

    if (token === TeamState || token === teamStateToken) {
      return teamState;
    }

    throw new Error(`Unexpected container token: ${String(token)}`);
  });

  return {conversationState};
};

type RenderMeetNowModalOptions = {
  meetNowMeeting?: MeetingStoreState['meetNowMeeting'];
  isMeetingsPremiumEnabled?: boolean;
};

type RenderMeetNowModalResult = {
  fireAndForgetInvoker: FireAndForgetInvoker;
  resolveMeetNowMeeting: (value?: CreateMeetingSuccess) => void;
};
const renderMeetNowModal = ({
  meetNowMeeting,
  isMeetingsPremiumEnabled = false,
}: RenderMeetNowModalOptions = {}): RenderMeetNowModalResult => {
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const deferredMeetNowMeeting = createDeferredMeetNowMeeting();
  const store = createMeetingStore(meetNowMeeting ?? deferredMeetNowMeeting.meetNowMeeting);
  setupContainerMocks(isMeetingsPremiumEnabled);
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: translateForTest,
      mainViewModel: createMainViewModel(),
      fireAndForgetInvoker,
    }),
  );

  render(
    <ThemeProvider>
      {rootProviderWrapper({
        children: (
          <MeetingStoreProvider store={store}>
            <MeetNowModal />
          </MeetingStoreProvider>
        ),
      })}
    </ThemeProvider>,
  );

  return {
    fireAndForgetInvoker,
    resolveMeetNowMeeting: deferredMeetNowMeeting.resolveMeetNowMeeting,
  };
};

const openModalWithTitle = async (title: string): Promise<void> => {
  act(() => {
    useMeetNowModal.getState().open();
  });

  await userEvent.type(screen.getByTestId('meet-now-title'), title);
};

const submitForm = async (): Promise<void> => {
  await userEvent.click(screen.getByRole('button', {name: 'meetings.meetNowModal.startMeeting'}));
};

const getModalOverlay = (): HTMLElement => {
  return screen.getByRole('dialog');
};

const getModalContent = (): Element => {
  const overlay = getModalOverlay();
  const content = overlay.firstElementChild;

  if (!content) {
    throw new Error('Expected modal content element');
  }

  return content;
};

describe('MeetNowModal', () => {
  beforeEach(() => {
    useWarningsState.setState({name: '', warnings: []});
  });

  afterEach(() => {
    act(() => {
      useMeetNowModal.getState().close();
      useMeetNowModal.getState().reset();
    });
    vi.restoreAllMocks();
  });

  it('disables browser autocomplete for the meeting title', async () => {
    renderMeetNowModal();

    act(() => {
      useMeetNowModal.getState().open();
    });

    expect(screen.getByTestId('meet-now-title')).toHaveAttribute('autocomplete', 'off');
  });

  it('hides the password form when meetingsPremium is disabled', () => {
    renderMeetNowModal();
    act(() => {
      useMeetNowModal.getState().open();
    });

    expect(screen.queryByText('meetings.meetingLink.title')).toBeNull();
  });

  it('shows the password form when meetingsPremium is enabled', () => {
    renderMeetNowModal({isMeetingsPremiumEnabled: true});
    act(() => {
      useMeetNowModal.getState().open();
    });

    expect(screen.getByText('meetings.meetingLink.title')).toBeInTheDocument();
  });

  it('ignores a password entered before meetingsPremium is disabled', async () => {
    const meetNowMeeting = vi.fn().mockReturnValue(
      task.resolve({
        failedToAdd: [],
        qualifiedConversation,
        qualifiedMeetingId,
        link: meetingLink,
        hasPassword: false,
      }),
    );
    renderMeetNowModal({meetNowMeeting, isMeetingsPremiumEnabled: true});
    await openModalWithTitle('Standup');
    await userEvent.type(screen.getByLabelText('modalGuestLinkJoinLabel'), 'ValidPassword1!');
    await userEvent.type(screen.getByLabelText('modalGuestLinkJoinConfirmLabel'), 'ValidPassword1!');
    act(() => {
      setMeetingsPremiumEnabled(false);
    });
    expect(screen.queryByLabelText('modalGuestLinkJoinLabel')).toBeNull();
    expect(screen.queryByLabelText('modalGuestLinkJoinConfirmLabel')).toBeNull();

    await submitForm();

    await waitFor(() => {
      expect(meetNowMeeting).toHaveBeenCalledTimes(1);
    });
    expect(meetNowMeeting.mock.calls[0][0]).not.toHaveProperty('password');
  });

  it('focuses the title when the modal opens', () => {
    renderMeetNowModal();

    act(() => {
      useMeetNowModal.getState().open();
    });

    expect(screen.getByTestId('meet-now-title')).toHaveFocus();
  });

  it('closes the modal when Escape is pressed after opening', () => {
    renderMeetNowModal();

    act(() => {
      useMeetNowModal.getState().open();
    });

    fireEvent.keyDown(screen.getByTestId('meet-now-title'), {key: KEY.ESC});

    expect(useMeetNowModal.getState().isOpen).toBe(false);
  });

  it('stays open when the overlay is clicked', () => {
    renderMeetNowModal();

    act(() => {
      useMeetNowModal.getState().open();
    });

    fireEvent.click(getModalOverlay());

    expect(useMeetNowModal.getState().isOpen).toBe(true);
  });

  it('closes when the close button is clicked', () => {
    renderMeetNowModal();

    act(() => {
      useMeetNowModal.getState().open();
    });

    fireEvent.click(screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'}));

    expect(useMeetNowModal.getState().isOpen).toBe(false);
  });

  it('does not dismiss the modal while submission is pending', async () => {
    const {fireAndForgetInvoker, resolveMeetNowMeeting} = renderMeetNowModal();

    await openModalWithTitle('Standup');
    const submitButton = screen.getByRole('button', {name: 'meetings.meetNowModal.startMeeting'});
    const closeButton = screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'});
    await userEvent.click(submitButton);

    await waitFor(() => {
      expect(submitButton).toBeDisabled();
      expect(closeButton).toBeDisabled();
    });

    await userEvent.click(getModalOverlay());
    fireEvent.keyDown(getModalContent(), {key: KEY.ESC});
    await userEvent.click(closeButton);

    expect(useMeetNowModal.getState().isOpen).toBe(true);

    await act(async () => {
      resolveMeetNowMeeting();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    await waitFor(() => {
      expect(useMeetNowModal.getState().isOpen).toBe(false);
    });
  });

  it('does not close a reopened modal when a stale submission completes', async () => {
    const {fireAndForgetInvoker, resolveMeetNowMeeting} = renderMeetNowModal();

    await openModalWithTitle('Standup');

    act(() => {
      fireEvent.click(screen.getByRole('button', {name: 'meetings.meetNowModal.startMeeting'}));
      fireEvent.click(screen.getByRole('button', {name: 'meetings.meetNowModal.closeAriaLabel'}));
    });

    expect(useMeetNowModal.getState().isOpen).toBe(false);

    act(() => {
      useMeetNowModal.getState().open();
    });
    expect(useMeetNowModal.getState().isOpen).toBe(true);

    await act(async () => {
      resolveMeetNowMeeting();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useMeetNowModal.getState().isOpen).toBe(true);
  });

  it('shows a title error and does not start the meeting when the title is too long', async () => {
    const meetNowMeeting = vi.fn().mockReturnValue(task.resolve({failedToAdd: [], qualifiedConversation}));
    renderMeetNowModal({meetNowMeeting});

    act(() => {
      useMeetNowModal.getState().open();
      useMeetNowModal.getState().setTitle('a'.repeat(MEETING_TITLE_MAX_LENGTH + 1));
    });

    expect(screen.getByText(meetingTitleErrorKeys.tooLong)).toBeInTheDocument();

    await submitForm();

    expect(meetNowMeeting).not.toHaveBeenCalled();
    expect(useMeetNowModal.getState().isOpen).toBe(true);
  });

  it('closes the modal after a successful submit when it was not dismissed in the meantime', async () => {
    const {fireAndForgetInvoker, resolveMeetNowMeeting} = renderMeetNowModal();

    await openModalWithTitle('Standup');
    await submitForm();

    await act(async () => {
      resolveMeetNowMeeting();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    await waitFor(() => {
      expect(useMeetNowModal.getState().isOpen).toBe(false);
    });
  });
});
