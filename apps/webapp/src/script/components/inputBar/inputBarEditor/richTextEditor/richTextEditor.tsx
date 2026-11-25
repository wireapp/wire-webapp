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

import {ReactNode, useRef, type FunctionComponent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {$convertToMarkdownString} from '@lexical/markdown';
import {ClearEditorPlugin} from '@lexical/react/LexicalClearEditorPlugin';
import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {EditorRefPlugin} from '@lexical/react/LexicalEditorRefPlugin';
import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
import {ListPlugin} from '@lexical/react/LexicalListPlugin';
import {MarkdownShortcutPlugin} from '@lexical/react/LexicalMarkdownShortcutPlugin';
import {OnChangePlugin} from '@lexical/react/LexicalOnChangePlugin';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {isNull, isNullOrUndefined} from '@sindresorhus/is';
import {LexicalEditor, EditorState} from 'lexical';
import {noop} from 'noop-esm';

import {editorConfig} from './editorConfig';
import {FormatToolbar} from './formatToolbar/formatToolbar';
import {Placeholder} from './placeholder/placeholder';
import {AutoFocusPlugin} from './plugins/autoFocusPlugin/autoFocusPlugin';
import {AutoLinkPlugin} from './plugins/autoLinkPlugin/autoLinkPlugin';
import {BlockquotePlugin} from './plugins/blockquotePlugin/blockquotePlugin';
import {CodeHighlightPlugin} from './plugins/codeHighlightPlugin/codeHighlightPlugin';
import {DraftStatePlugin} from './plugins/draftStatePlugin/draftStatePlugin';
import {EditedMessagePlugin} from './plugins/editedMessagePlugin/editedMessagePlugin';
import {EmojiPickerPlugin} from './plugins/emojiPickerPlugin';
import {GlobalEventsPlugin} from './plugins/globalEventsPlugin/globalEventsPlugin';
import {HistoryPlugin} from './plugins/historyPlugin/historyPlugin';
import {ReplaceEmojiPlugin} from './plugins/inlineEmojiReplacementPlugin';
import {LinkPlugin} from './plugins/linkPlugin/linkPlugin';
import {ListItemTabIndentationPlugin} from './plugins/listIndentationPlugin/listIndentationPlugin';
import {ListMaxIndentLevelPlugin} from './plugins/listMaxIndentLevelPlugin/listMaxIndentLevelPlugin';
import {MentionsPlugin} from './plugins/mentionsPlugin';
import {PastePlugin} from './plugins/pastePlugin/pastePlugin';
import {PlainTextPastePlugin} from './plugins/plainTextPastePlugin/plainTextPastePlugin';
import {ReplaceCarriageReturnPlugin} from './plugins/replaceCarriageReturnPlugin/replaceCarriageReturnPlugin';
import {SendPlugin} from './plugins/sendPlugin/sendPlugin';
import {markdownTransformers} from './utils/markdownTransformers';
import {parseMentions} from './utils/parseMentions';
import {getRawMessageText, transformMessage} from './utils/transformMessage';
import {useEditorDraftState} from './utils/useEditorDraftState';

import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {User} from '../../../../repositories/entity/user';
import {DraftState} from '../../common/draftState/draftState';
import {MessageContent} from '../../common/messageContent/messageContent';

interface RichTextEditorProps {
  placeholder: string;
  replaceEmojis: boolean;
  editedMessage?: ContentMessage;
  children: ReactNode;
  hasLocalEphemeralTimer: boolean;
  showFormatToolbar: boolean;
  showMarkdownPreview: boolean;
  disableMessagePreprocessing: boolean;
  getMentionCandidates: (search?: string | null) => User[];
  /** Whether the mention of everyone (`@all`) can be sent in this conversation. */
  isEveryoneMentionAvailable?: boolean;
  saveDraftState: (editor: string, plainMessage: string, replyId?: string) => void;
  loadDraftState: () => Promise<DraftState>;
  fireAndForgetInvoker: FireAndForgetInvoker;
  onUpdate: (content: MessageContent) => void;
  onArrowUp: () => void;
  onEscape: () => void;
  onShiftTab: () => void;
  onSend: () => void;
  onBlur: () => void;
  onSetup?: (editor: LexicalEditor) => void;
}

export const RichTextEditor: FunctionComponent<RichTextEditorProps> = ({
  placeholder,
  children,
  hasLocalEphemeralTimer,
  replaceEmojis,
  editedMessage,
  showFormatToolbar,
  showMarkdownPreview,
  disableMessagePreprocessing,
  onUpdate,
  saveDraftState,
  loadDraftState,
  fireAndForgetInvoker,
  onEscape,
  onArrowUp,
  getMentionCandidates,
  isEveryoneMentionAvailable = false,
  onShiftTab,
  onBlur,
  onSend,
  onSetup = noop,
}: RichTextEditorProps) => {
  const editorRef = useRef<LexicalEditor | null>(null);
  const emojiPickerOpen = useRef<boolean>(true);
  const mentionsOpen = useRef<boolean>(true);

  const {saveDraft} = useEditorDraftState({
    editorRef,
    saveDraftState,
    replaceEmojis,
    disableMessagePreprocessing,
  });

  const handleChange = (editorState: EditorState): void => {
    editorState.read(() => {
      if (isNull(editorRef.current)) {
        return;
      }

      const markdown = disableMessagePreprocessing
        ? ''
        : $convertToMarkdownString(markdownTransformers, undefined, true);
      const text = disableMessagePreprocessing ? getRawMessageText() : transformMessage({replaceEmojis, markdown});

      onUpdate({
        text,
        mentions: parseMentions(editorRef.current, text, getMentionCandidates(), isEveryoneMentionAvailable),
      });

      saveDraft();
    });
  };

  const isEditing = !isNullOrUndefined(editedMessage);

  return (
    <LexicalComposer initialConfig={editorConfig}>
      <div className="controls-center input-bar-field">
        <div className="input-bar--wrapper">
          <AutoFocusPlugin />
          <GlobalEventsPlugin onShiftTab={onShiftTab} onEscape={onEscape} onArrowUp={onArrowUp} onBlur={onBlur} />
          <EditorRefPlugin
            editorRef={editor => {
              editorRef.current = editor;
              if (isNullOrUndefined(editor)) {
                return;
              }
              onSetup(editor);
            }}
          />
          <DraftStatePlugin loadDraftState={loadDraftState} fireAndForgetInvoker={fireAndForgetInvoker} />
          <EditedMessagePlugin message={editedMessage} showMarkdownPreview={showMarkdownPreview} />
          {!disableMessagePreprocessing && <EmojiPickerPlugin openStateRef={emojiPickerOpen} />}
          <HistoryPlugin />

          {replaceEmojis && !disableMessagePreprocessing && <ReplaceEmojiPlugin />}
          {!disableMessagePreprocessing && <ReplaceCarriageReturnPlugin />}

          {showMarkdownPreview && (
            <>
              <ListPlugin />
              <ListItemTabIndentationPlugin />
              <ListMaxIndentLevelPlugin maxDepth={3} />
              <MarkdownShortcutPlugin transformers={markdownTransformers} />
              <CodeHighlightPlugin />
              <BlockquotePlugin />
              <LinkPlugin />
              <AutoLinkPlugin />
            </>
          )}

          <RichTextPlugin
            contentEditable={<ContentEditable className="conversation-input-bar-text" data-uie-name="input-message" />}
            placeholder={<Placeholder text={placeholder} hasLocalEphemeralTimer={hasLocalEphemeralTimer} />}
            ErrorBoundary={LexicalErrorBoundary}
          />
          <ClearEditorPlugin />
          <MentionsPlugin
            fireAndForgetInvoker={fireAndForgetInvoker}
            onSearch={search => {
              return typeof search === 'string' ? getMentionCandidates(search) : [];
            }}
            openStateRef={mentionsOpen}
            isEveryoneMentionAvailable={isEveryoneMentionAvailable}
          />
          <OnChangePlugin onChange={handleChange} ignoreSelectionChange />
          <SendPlugin
            onSend={() => {
              if (!mentionsOpen.current && (disableMessagePreprocessing || !emojiPickerOpen.current)) {
                onSend();
              }
            }}
          />
          {disableMessagePreprocessing ? (
            <PlainTextPastePlugin />
          ) : (
            <PastePlugin
              getMentionCandidates={getMentionCandidates}
              isPreviewMode={showMarkdownPreview}
              isEveryoneMentionAvailable={isEveryoneMentionAvailable}
            />
          )}
        </div>
      </div>
      {showFormatToolbar && showMarkdownPreview && (
        <div className="input-bar-toolbar">
          <FormatToolbar isEditing={isEditing} />
        </div>
      )}
      {children}
    </LexicalComposer>
  );
};
