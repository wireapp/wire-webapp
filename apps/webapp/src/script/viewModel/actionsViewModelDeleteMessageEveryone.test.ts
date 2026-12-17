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
 */

/** @vitest-environment jsdom */

import '../../../test/vitest/webappLegacyTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';

import {PrimaryModal} from '../components/modals/primaryModal';
import {ActionsViewModel} from './actionsViewModel';
import {translateForTest} from '../util/test/translateForTest';

describe('ActionsViewModel.deleteMessageEveryone', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects the returned promise and leaves the message when attachment deletion fails', async () => {
    const error = new Error('Attachment deletion failed');
    const conversation = {} as never;
    const message = {} as never;
    const deleteMessageForEveryone = vi.fn();
    const messageRepository = {
      getCellsAssetAttachmentIds: vi.fn().mockReturnValue(['attachment-uuid']),
      deleteMessageForEveryone,
    } as never;
    const deleteNodes = vi.fn().mockRejectedValue(error);
    const vm = new ActionsViewModel(
      {} as never,
      {deleteNodes} as never,
      {} as never,
      {} as never,
      {} as never,
      messageRepository,
      {} as never,
      {} as never,
      {} as never,
      translateForTest,
    );
    const showModal = vi.spyOn(PrimaryModal, 'show').mockReturnValue(undefined);

    const deletion = vm.deleteMessageEveryone(conversation, message);
    const modalContent = showModal.mock.calls[0][1];
    const action = modalContent.primaryAction?.action;

    await action?.();
    await expect(deletion).rejects.toBe(error);
    expect(deleteMessageForEveryone).not.toHaveBeenCalled();
  });
});
