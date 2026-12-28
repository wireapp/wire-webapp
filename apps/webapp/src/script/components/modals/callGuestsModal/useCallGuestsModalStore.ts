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

import {create} from 'zustand';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';

type CallGuestsModalState = {
  /** The 1:1 conversation whose call guests are managed, `null` when the modal is closed */
  conversationId: QualifiedId | null;
  show: (conversationId: QualifiedId) => void;
  hide: () => void;
};

export const useCallGuestsModalStore = create<CallGuestsModalState>(set => {
  return {
    conversationId: null,
    show: conversationId => {
      return set({conversationId});
    },
    hide: () => {
      return set({conversationId: null});
    },
  };
});
