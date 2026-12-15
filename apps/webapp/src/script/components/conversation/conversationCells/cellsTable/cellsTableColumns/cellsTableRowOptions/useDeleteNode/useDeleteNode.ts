/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {QualifiedId} from '../../../../../../../apiClient/user/qualifiedId';
import {CellsRepository} from '../../../../../../../repositories/cells/cellsRepository';
import {useAppNotification} from '../../../../../../appNotification/appNotification';
import {useCellsStore} from '../../../../common/useCellsStore/useCellsStore';

interface UseDeleteNodeProps {
  conversationQualifiedId: QualifiedId;
  cellsRepository: CellsRepository;
  deleteNodeFailedMessage: string;
}

type UseDeleteNodeResult = {deleteNode: ({uuid, permanently}: {uuid: string; permanently?: boolean}) => Promise<void>};
export const useDeleteNode = ({
  conversationQualifiedId,
  cellsRepository,
  deleteNodeFailedMessage,
}: UseDeleteNodeProps): UseDeleteNodeResult => {
  const {removeNode} = useCellsStore();

  const deleteFileFailedNotification = useAppNotification({
    message: deleteNodeFailedMessage,
  });

  return {
    deleteNode: async ({uuid, permanently = false}: {uuid: string; permanently?: boolean}) => {
      try {
        removeNode({conversationId: conversationQualifiedId.id, nodeId: uuid});
        await cellsRepository.deleteNode({uuid, permanently});
      } catch (error: unknown) {
        deleteFileFailedNotification.show();
        console.error(error);
      }
    },
  };
};
