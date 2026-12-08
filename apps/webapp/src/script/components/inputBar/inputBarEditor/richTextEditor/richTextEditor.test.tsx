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

import {$convertFromMarkdownString} from '@lexical/markdown';
import {vi, type Mock} from 'vitest';

import {$createMentionNode} from './nodes/mentionNode';
import {LexicalEditor, $createParagraphNode, $createTextNode, $getRoot, KEY_ENTER_COMMAND} from 'lexical';
import {noop} from 'noop-esm';
import {Maybe, toolbelt, type Result} from 'true-myth';

import {act, render} from '@testing-library/react';

import {MessageContent} from '../../common/messageContent/messageContent';
import {User} from '../../../../repositories/entity/user/user';
import {unwrap} from '../../../../util/test/resultTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';

import {RichTextEditor} from './richTextEditor';

import {markdownTransformers} from './utils/markdownTransformers';

type TestTimerApi = Pick<
  typeof jest,
  'useFakeTimers' | 'runOnlyPendingTimers' | 'useRealTimers' | 'advanceTimersByTime'
>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

type RichTextEditorTestOptions = {
  readonly disableMessagePreprocessing: boolean;
  readonly mentionCandidates: readonly User[];
  readonly replaceEmojis: boolean;
  readonly showMarkdownPreview: boolean;
};

type RichTextEditorTestFixture = {
  readonly editor: LexicalEditor;
  readonly onUpdate: Mock<(...invocationArguments: [MessageContent]) => void>;
  readonly onSend: Mock<(...invocationArguments: []) => void>;
  readonly saveDraftState: Mock<(...invocationArguments: [string, string, string | undefined]) => void>;
};

type RichTextEditorTestFunction = () => void;
type AsyncRichTextEditorTestFunction = () => Promise<void>;

const defaultRichTextEditorTestOptions: RichTextEditorTestOptions = {
  disableMessagePreprocessing: false,
  mentionCandidates: [],
  replaceEmojis: false,
  showMarkdownPreview: true,
};

function createTestUser(userName: string): User {
  const user = new User(`${userName}-id`, '', translateForTest);
  user.name(userName);

  return user;
}

function withFakeTimers(testFunction: RichTextEditorTestFunction): RichTextEditorTestFunction {
  return function (): void {
    testTimerApi.useFakeTimers();

    try {
      testFunction();
    } finally {
      testTimerApi.runOnlyPendingTimers();
      testTimerApi.useRealTimers();
    }
  };
}

function withAsyncFakeTimers(testFunction: AsyncRichTextEditorTestFunction): AsyncRichTextEditorTestFunction {
  return async function (): Promise<void> {
    testTimerApi.useFakeTimers();

    try {
      await testFunction();
    } finally {
      testTimerApi.runOnlyPendingTimers();
      testTimerApi.useRealTimers();
    }
  };
}

function renderRichTextEditor(
  richTextEditorTestOptions: RichTextEditorTestOptions = defaultRichTextEditorTestOptions,
): Result<RichTextEditorTestFixture, Error> {
  const onUpdate = vi.fn<(...invocationArguments: [MessageContent]) => void>();
  const onSend = vi.fn<(...invocationArguments: []) => void>();
  const saveDraftState = vi.fn<(...invocationArguments: [string, string, string | undefined]) => void>();
  let capturedEditor: Maybe<LexicalEditor> = Maybe.nothing();

  function captureEditor(editor: LexicalEditor): void {
    capturedEditor = Maybe.just(editor);
  }

  render(
    <RichTextEditor
      placeholder="Message"
      replaceEmojis={richTextEditorTestOptions.replaceEmojis}
      editedMessage={undefined}
      hasLocalEphemeralTimer={false}
      showFormatToolbar={false}
      showMarkdownPreview={richTextEditorTestOptions.showMarkdownPreview}
      disableMessagePreprocessing={richTextEditorTestOptions.disableMessagePreprocessing}
      getMentionCandidates={(): User[] => {
        return richTextEditorTestOptions.mentionCandidates.slice();
      }}
      saveDraftState={saveDraftState}
      loadDraftState={async () => {
        return {editorState: null};
      }}
      fireAndForgetInvoker={createExecutingFireAndForgetInvokerForTest()}
      onUpdate={onUpdate}
      onArrowUp={noop}
      onEscape={noop}
      onShiftTab={noop}
      onBlur={noop}
      onSend={onSend}
      onSetup={captureEditor}
    >
      {null}
    </RichTextEditor>,
  );

  const fixture = capturedEditor.map(editor => {
    return {editor, onUpdate, onSend, saveDraftState};
  });

  return toolbelt.fromMaybe(new Error('The Lexical editor was not captured'), fixture);
}

function importMarkdown(editor: LexicalEditor, markdown: string): void {
  editor.update(
    () => {
      $getRoot().clear();
      $convertFromMarkdownString(markdown, markdownTransformers, undefined, true);
    },
    {discrete: true},
  );
}

function setRawParagraphs(editor: LexicalEditor, paragraphs: readonly string[]): void {
  editor.update(
    () => {
      const paragraphNodes = paragraphs.map(paragraph => {
        const paragraphNode = $createParagraphNode();
        paragraphNode.append($createTextNode(paragraph));

        return paragraphNode;
      });

      $getRoot()
        .clear()
        .append(...paragraphNodes);
    },
    {discrete: true},
  );
}

function setMentionContent(editor: LexicalEditor): void {
  editor.update(
    () => {
      const paragraphNode = $createParagraphNode();
      paragraphNode.append($createTextNode('Hello '), $createMentionNode('@', 'Alice'), $createTextNode('!'));
      $getRoot().clear().append(paragraphNode);
    },
    {discrete: true},
  );
}

describe('RichTextEditor', () => {
  it(
    'reports serialized Markdown and saves the same transformed message when preprocessing is enabled',
    withFakeTimers(() => {
      const fixture = unwrap(renderRichTextEditor());

      act(() => {
        importMarkdown(fixture.editor, '**bold**\n\n- item');
      });

      expect(fixture.onUpdate).toHaveBeenLastCalledWith({
        text: '**bold**\n\n- item',
        mentions: [],
      });

      act(() => {
        testTimerApi.advanceTimersByTime(800);
      });

      expect(fixture.saveDraftState).toHaveBeenLastCalledWith(
        JSON.stringify(fixture.editor.getEditorState().toJSON()),
        '**bold**\n\n- item',
        undefined,
      );
    }),
  );

  it(
    'reports and saves emoji replacements when preprocessing and emoji replacement are enabled',
    withFakeTimers(() => {
      const fixture = unwrap(
        renderRichTextEditor({
          ...defaultRichTextEditorTestOptions,
          replaceEmojis: true,
        }),
      );

      act(() => {
        setRawParagraphs(fixture.editor, ['hello :)']);
      });

      expect(fixture.onUpdate).toHaveBeenLastCalledWith({
        text: 'hello 🙂',
        mentions: [],
      });

      act(() => {
        testTimerApi.advanceTimersByTime(800);
      });

      expect(fixture.saveDraftState).toHaveBeenLastCalledWith(
        JSON.stringify(fixture.editor.getEditorState().toJSON()),
        'hello 🙂',
        undefined,
      );
    }),
  );

  it(
    'reports raw editor text and leaves Markdown-looking text unchanged when preprocessing is disabled',
    withFakeTimers(() => {
      const fixture = unwrap(
        renderRichTextEditor({
          ...defaultRichTextEditorTestOptions,
          disableMessagePreprocessing: true,
          replaceEmojis: true,
          showMarkdownPreview: false,
        }),
      );

      act(() => {
        setRawParagraphs(fixture.editor, ['**bold**', 'hello :)']);
      });

      expect(fixture.onUpdate).toHaveBeenLastCalledWith({
        text: '**bold**\nhello :)',
        mentions: [],
      });

      act(() => {
        testTimerApi.advanceTimersByTime(800);
      });

      expect(fixture.saveDraftState).toHaveBeenLastCalledWith(
        JSON.stringify(fixture.editor.getEditorState().toJSON()),
        '**bold**\nhello :)',
        undefined,
      );
    }),
  );

  it(
    'reports serialized mention text and extracts the matching mention entity',
    withAsyncFakeTimers(async () => {
      const fixture = unwrap(
        renderRichTextEditor({
          ...defaultRichTextEditorTestOptions,
          mentionCandidates: [createTestUser('Alice')],
        }),
      );

      await act(async () => {
        setMentionContent(fixture.editor);
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        testTimerApi.advanceTimersByTime(800);
        await Promise.resolve();
      });

      expect(fixture.onUpdate).toHaveBeenLastCalledWith({
        text: 'Hello @Alice!',
        mentions: [
          expect.objectContaining({
            startIndex: 6,
            length: 6,
            userId: 'Alice-id',
            domain: '',
          }),
        ],
      });
    }),
  );

  it('sends Enter when the mention and emoji menus are closed', () => {
    const fixture = unwrap(renderRichTextEditor());
    const enterEvent = new KeyboardEvent('keydown', {cancelable: true});

    let wasHandled = false;
    act(() => {
      wasHandled = fixture.editor.dispatchCommand(KEY_ENTER_COMMAND, enterEvent);
    });

    expect(wasHandled).toBe(true);
    expect(enterEvent.defaultPrevented).toBe(true);
    expect(fixture.onSend).toHaveBeenCalledTimes(1);
  });
});
