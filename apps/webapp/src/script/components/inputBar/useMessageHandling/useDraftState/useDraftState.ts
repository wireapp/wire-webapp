/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {useCallback} from 'react';

import {LexicalEditor, CLEAR_EDITOR_COMMAND} from 'lexical';

import {useApplicationContext} from '../../../../page/rootProvider';
import {MessageRepository} from '../../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../../repositories/entity/conversation';
import {StorageRepository} from '../../../../repositories/storage/storageRepository';
import {sanitizeMarkdown} from '../../../../util/markdownUtil';
import {DraftState, loadDraftState, saveDraftState} from '../../common/draftState/draftState';

interface UseDraftStateProps {
  conversation: Conversation;
  storageRepository: StorageRepository;
  messageRepository: MessageRepository;
  editorRef: React.RefObject<LexicalEditor | null>;
  onLoad?: (draftState: DraftState) => void;
  editedMessageId?: string;
  replyMessageEntityId?: string;
}

type UseDraftStateResult = {
  reset: () => void;
  load: () => Promise<DraftState>;
  save: (editorState: string, text: string, replyId?: string) => Promise<void>;
};
export const useDraftState = ({
  conversation,
  storageRepository,
  messageRepository,
  editorRef,
  onLoad,
  editedMessageId,
  replyMessageEntityId,
}: UseDraftStateProps): UseDraftStateResult => {
  const {fireAndForgetInvoker} = useApplicationContext();

  const reset = useCallback(() => {
    editorRef.current?.dispatchCommand(CLEAR_EDITOR_COMMAND, undefined);
  }, [editorRef]);

  const load = useCallback(async () => {
    const draftState = await loadDraftState(conversation, storageRepository, messageRepository);
    onLoad?.(draftState);
    return draftState;
  }, [conversation, messageRepository, onLoad, storageRepository]);

  const save = async (editorState: string, text: string, replyId = ''): Promise<void> => {
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await saveDraftState({
        storageRepository,
        conversation,
        editorState,
        plainMessage: sanitizeMarkdown(text),
        replyId: replyId ?? replyMessageEntityId,
        editedMessageId,
      });
    });
  };

  return {
    reset,
    load,
    save,
  };
};
