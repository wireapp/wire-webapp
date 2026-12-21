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

import 'core-js/full/reflect';

import '../../../util/test/mock/wireEnvMock';
import '../../../../../test/vitest/teamStateTestSetup';

import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {task} from 'true-myth';
import {createStore, StoreApi} from 'zustand/vanilla';

import type {MeetingStoreState} from '../meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../meetingStore/meetingStoreProvider';
import type {MeetingSeries} from '../types/meetingSeries';
import {PrimaryModalComponent} from '../../modals/primaryModal/primaryModal';
import {removeCurrentModal} from '../../modals/primaryModal/primaryModalState';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {translateForTest} from '../../../util/test/translateForTest';
import {KEY} from '../../../util/keyboardUtil';

import {RotateMeetingLinkModal} from './rotateMeetingLinkModal';
import {useRotateMeetingLinkModal} from './useRotateMeetingLinkModal';
import {rotateMeetingLinkErrors} from '../meetingStore/rotateMeetingLinkErrors';
import {meetingPasswordConfirmationRequiredKey} from '../shared/validation/meetingPasswordValidation';
import {FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import {TeamState} from '../../../repositories/team/teamState';
import {container} from 'tsyringe';

const meetingId = {id: 'meeting-id', domain: 'example.com'};
const rotatedLink = 'https://wire.example/new-link';

const meeting: MeetingSeries = {
  series_start_date: '2026-06-16T10:00:00.000Z',
  series_end_date: '2026-06-16T11:00:00.000Z',
  duration_ms: 3_600_000,
  recurrence: 'doesNotRepeat',
  conversation_id: 'conversation-id',
  qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
  qualified_id: meetingId,
  qualified_creator: {id: 'creator-id', domain: 'example.com'},
  link: rotatedLink,
  title: 'Weekly sync',
  type: 'scheduled',
  tzid: 'Europe/Berlin',
  has_password: false,
  invited_emails: [],
};

const createMeetingStore = (
  rotateMeetingLink: MeetingStoreState['rotateMeetingLink'],
  meetingSeries: MeetingSeries[] = [],
): StoreApi<MeetingStoreState> => {
  return createStore<MeetingStoreState>(() => {
    return {
      meetingSeries,
      isLoading: false,
      hasLoadError: false,
      loadMeetings: vi.fn().mockResolvedValue(undefined),
      rotateMeetingLink,
      scheduleMeeting: vi.fn(),
      meetNowMeeting: vi.fn(),
      updateMeeting: vi.fn(),
      loadMeetingForEdit: vi.fn(),
      deleteMeetingForMe: vi.fn(),
      deleteMeetingForAll: vi.fn(),
      removeMeetingByQualifiedId: vi.fn(),
      syncMeetingByQualifiedId: vi.fn(),
    };
  });
};

const renderModal = (
  rotateMeetingLink: MeetingStoreState['rotateMeetingLink'],
  meetingSeries: MeetingSeries[] = [meeting],
): {
  fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  unmount: ReturnType<typeof render>['unmount'];
} => {
  container.resolve(TeamState).teamFeatures({meetingsPremium: {status: FEATURE_STATUS.ENABLED}});
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const store = createMeetingStore(rotateMeetingLink, meetingSeries);

  const rootContextWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest, fireAndForgetInvoker}),
  );

  const renderResult = render(
    <ThemeProvider>
      {rootContextWrapper({
        children: (
          <MeetingStoreProvider store={store}>
            <RotateMeetingLinkModal />
          </MeetingStoreProvider>
        ),
      })}
    </ThemeProvider>,
  );

  render(
    <ThemeProvider>
      {rootContextWrapper({
        children: (
          <MeetingStoreProvider store={store}>
            <PrimaryModalComponent translate={translateForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
          </MeetingStoreProvider>
        ),
      })}
    </ThemeProvider>,
  );

  act(() => {
    useRotateMeetingLinkModal.getState().open(meetingId);
  });

  return {fireAndForgetInvoker, unmount: renderResult.unmount};
};

describe('RotateMeetingLinkModal', () => {
  afterEach(() => {
    act(() => {
      useRotateMeetingLinkModal.getState().reset();
      removeCurrentModal();
    });
  });

  it('waits until submission to require password confirmation', () => {
    renderModal(vi.fn().mockReturnValue(task.resolve(meeting)));
    fireEvent.change(screen.getByLabelText('modalGuestLinkJoinLabel'), {target: {value: 'ValidPassword1!'}});
    expect(useRotateMeetingLinkModal.getState().errors.passwordConfirmation).toBeUndefined();
    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    expect(useRotateMeetingLinkModal.getState().errors.passwordConfirmation).toBe(
      meetingPasswordConfirmationRequiredKey,
    );
    fireEvent.change(screen.getByLabelText('modalGuestLinkJoinConfirmLabel'), {target: {value: 'ValidPassword1!'}});
    expect(useRotateMeetingLinkModal.getState().errors.passwordConfirmation).toBeUndefined();
  });

  it('shows the password warning before rotating a password-protected meeting without a new password', () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.resolve(meeting));
    renderModal(rotateMeetingLink, [{...meeting, has_password: true}]);
    expect(screen.getByText('meetings.rotateLink.description')).toBeInTheDocument();
    expect(screen.queryByRole('heading', {name: 'meetings.meetingLink.title'})).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));

    expect(screen.getByText('meetings.rotateLink.generateLinkWithoutPasswordWarning')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {name: 'meetings.rotateLink.generateLinkWithoutPasswordConfirm'}),
    ).toBeInTheDocument();
    expect(rotateMeetingLink).not.toHaveBeenCalled();
  });

  it('shows the password warning when the meeting is missing from the store', () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.resolve(meeting));
    renderModal(rotateMeetingLink, []);

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));

    expect(screen.getByText('meetings.rotateLink.generateLinkWithoutPasswordWarning')).toBeInTheDocument();
    expect(rotateMeetingLink).not.toHaveBeenCalled();
  });

  it('keeps the rotation form open when the password warning is cancelled', async () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.resolve(meeting));
    renderModal(rotateMeetingLink, [{...meeting, has_password: true}]);

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.cancel'}));

    await waitFor(() => {
      expect(screen.queryByText('meetings.rotateLink.generateLinkWithoutPasswordWarning')).not.toBeInTheDocument();
    });
    expect(useRotateMeetingLinkModal.getState().isOpen).toBe(true);
    expect(rotateMeetingLink).not.toHaveBeenCalled();
  });

  it('rotates without a password after confirming the warning', async () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.resolve(meeting));
    const {fireAndForgetInvoker} = renderModal(rotateMeetingLink, [{...meeting, has_password: true}]);

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.generateLinkWithoutPasswordConfirm'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(rotateMeetingLink).toHaveBeenCalledWith(meetingId, undefined);
  });

  it('closes and shows the new link before the rotation modal unmounts', async () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.resolve(meeting));
    const {fireAndForgetInvoker, unmount} = renderModal(rotateMeetingLink);
    const password = screen.getByLabelText('modalGuestLinkJoinLabel');
    const passwordConfirmation = screen.getByLabelText('modalGuestLinkJoinConfirmLabel');
    fireEvent.change(password, {target: {value: 'Secret1!'}});
    fireEvent.change(passwordConfirmation, {target: {value: 'Secret1!'}});

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useRotateMeetingLinkModal.getState().isOpen).toBe(false);
    expect(useRotateMeetingLinkModal.getState()).toMatchObject({
      password: '',
      passwordConfirmation: '',
      error: undefined,
    });
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveTextContent(rotatedLink);
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('meetings.meetingLink.description')).toHaveClass('meeting-link-confirmation');

    unmount();
    expect(screen.getByRole('textbox', {name: 'meetings.meetingLink.title'})).toHaveTextContent(rotatedLink);
  });

  it('keeps the generation modal open after a failed rotation and allows retry', async () => {
    const rotateMeetingLink = vi
      .fn()
      .mockReturnValueOnce(task.reject(new Error('network error')))
      .mockReturnValueOnce(task.resolve(meeting));
    const {fireAndForgetInvoker} = renderModal(rotateMeetingLink);

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useRotateMeetingLinkModal.getState().isOpen).toBe(true);
    expect(screen.getByText('meetings.rotateLink.requestError')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(rotateMeetingLink).toHaveBeenCalledTimes(2);
  });

  it('shows the not-found error for a 404 rotation failure', async () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.reject(rotateMeetingLinkErrors.notFound));
    const {fireAndForgetInvoker} = renderModal(rotateMeetingLink);

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useRotateMeetingLinkModal.getState().isOpen).toBe(true);
    expect(screen.getByText('meetings.rotateLink.notFoundError')).toBeInTheDocument();
    expect(screen.queryByText('meetings.rotateLink.requestError')).not.toBeInTheDocument();
  });

  it('blocks close and Escape while rotation is submitting', async () => {
    const deferred = Promise.withResolvers<MeetingSeries>();
    const rotateMeetingLink = vi.fn().mockReturnValue(
      task.tryOrElse(
        () => {
          return new Error('rotation failed');
        },
        () => {
          return deferred.promise;
        },
      ),
    );
    const {fireAndForgetInvoker} = renderModal(rotateMeetingLink);

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.submit'}));
    await waitFor(() => {
      expect(screen.getByRole('button', {name: 'meetings.rotateLink.close'})).toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', {name: 'meetings.rotateLink.close'}));
    fireEvent.keyDown(screen.getByLabelText('modalGuestLinkJoinLabel'), {key: KEY.ESC});
    expect(useRotateMeetingLinkModal.getState().isOpen).toBe(true);

    deferred.resolve(meeting);
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
  });

  it('starts only one rotation for immediate duplicate submissions', async () => {
    const rotateMeetingLink = vi.fn().mockReturnValue(task.resolve(meeting));
    const {fireAndForgetInvoker} = renderModal(rotateMeetingLink);
    const submitButton = screen.getByRole('button', {name: 'meetings.rotateLink.submit'});

    fireEvent.click(submitButton);
    fireEvent.click(submitButton);
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(rotateMeetingLink).toHaveBeenCalledTimes(1);
  });
});
