/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/** @vitest-environment jsdom */

import '../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactActTestSetup';

import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, type Mock, type MockInstance, vi} from 'vitest';

import {FileWithPreview, useFileUploadState} from '../../../conversation/useFilesUploadState/useFilesUploadState';
import {Config} from '../../../../config';
import {MessageHasher} from '../../../../message/messageHasher';
import type {RootContextValue} from '../../../../page/rootProvider';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import {requireValueForTest} from '../../../../page/testSupport/rootContextTestSupport';

import {useMessageSend} from './useMessageSend';

const conversationId = 'conversation';
const appNotificationDelayMilliseconds = 100;

function createDeferred<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

const createFile = (
  id: string,
  uploadStatus: 'success' | 'uploading' = 'success',
  media: Pick<FileWithPreview, 'audio' | 'video'> = {},
): FileWithPreview => {
  return Object.assign(new File(['content'], `${id}.png`, {type: 'image/png'}), {
    id,
    preview: `blob:${id}`,
    remoteUuid: `remote-${id}`,
    remoteVersionId: `version-${id}`,
    uploadStatus,
    uploadProgress: uploadStatus === 'success' ? 100 : 40,
    image: {width: 10, height: 20},
    ...media,
  });
};

type CreatePropsResult = {
  replyMessageEntity: null;
  eventRepository: never;
  messageRepository: never;
  conversation: never;
  conversationRepository: never;
  cellsRepository: never;
  draftState: {reset: Mock};
  cancelMessageEditing: Mock;
  cancelMessageReply: Mock;
  editedMessage: undefined;
  replyMessageCallback: Mock;
  editorRef: {current: null};
  pastedFile: null;
  sendPastedFile: Mock;
  messageContent: {text: string; mentions: never[]};
  translate: never;
  fireAndForgetInvoker: RootContextValue['fireAndForgetInvoker'];
};
const createProps = (overrides: Record<string, unknown> = {}): CreatePropsResult => {
  return {
    replyMessageEntity: null,
    eventRepository: {eventService: {loadEvent: vi.fn()}} as never,
    messageRepository: {sendTextWithLinkPreview: vi.fn()} as never,
    conversation: {
      id: conversationId,
      mlsVerificationState: () => {
        return 'unverified';
      },
    } as never,
    conversationRepository: {refreshMLSConversationVerificationState: vi.fn()} as never,
    cellsRepository: {promoteNodeDraft: vi.fn().mockResolvedValue(undefined)} as never,
    draftState: {reset: vi.fn()},
    cancelMessageEditing: vi.fn(),
    cancelMessageReply: vi.fn(),
    editedMessage: undefined,
    replyMessageCallback: vi.fn(),
    editorRef: {current: null},
    pastedFile: null,
    sendPastedFile: vi.fn(),
    messageContent: {text: 'hello', mentions: []},
    translate: ((key: string) => {
      return key;
    }) as never,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
    ...overrides,
  };
};

describe('useMessageSend', () => {
  let configSpy: MockInstance | undefined;
  let appNotificationTimeoutSpy: MockInstance | undefined;
  let appNotificationTimeoutCompletions = new Set<Promise<void>>();
  let notificationContainer: HTMLDivElement | undefined;

  beforeEach(() => {
    appNotificationTimeoutCompletions = new Set();
    const notificationWindow: Window = window;
    const originalWindowSetTimeout = notificationWindow.setTimeout.bind(notificationWindow);
    appNotificationTimeoutSpy = vi
      .spyOn(notificationWindow, 'setTimeout')
      .mockImplementation((handler, timeout, ...argumentsList) => {
        if (timeout !== appNotificationDelayMilliseconds) {
          return originalWindowSetTimeout(handler, timeout, ...argumentsList);
        }

        if (typeof handler !== 'function') {
          return originalWindowSetTimeout(handler, timeout, ...argumentsList);
        }

        if (argumentsList.length > 0) {
          return originalWindowSetTimeout(handler, timeout, ...argumentsList);
        }

        const completion = createDeferred<void>();
        appNotificationTimeoutCompletions.add(completion.promise);

        return originalWindowSetTimeout(() => {
          try {
            handler.call(notificationWindow);
          } finally {
            appNotificationTimeoutCompletions.delete(completion.promise);
            completion.resolve();
          }
        }, timeout);
      });
    notificationContainer = document.createElement('div');
    notificationContainer.id = 'app-notification';
    document.body.appendChild(notificationContainer);
    useFileUploadState.getState().clearAll({conversationId});
    configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue({
      FEATURE: {ENABLE_CELLS: true},
      MAXIMUM_MESSAGE_LENGTH: 1000,
    } as never);
  });

  afterEach(async () => {
    try {
      cleanup();
      await act(async () => {
        await Promise.all([...appNotificationTimeoutCompletions]);
      });
    } finally {
      appNotificationTimeoutSpy?.mockRestore();
      appNotificationTimeoutSpy = undefined;
      appNotificationTimeoutCompletions.clear();
      configSpy?.mockRestore();
      configSpy = undefined;
      notificationContainer?.remove();
      notificationContainer = undefined;
      act(() => {
        useFileUploadState.getState().clearAll({conversationId});
      });
    }
  });

  it('keeps sending disabled until every selected file is ready', () => {
    useFileUploadState
      .getState()
      .addFiles({conversationId, files: [createFile('ready'), createFile('loading', 'uploading')]});

    const {result} = renderHook(() => {
      return useMessageSend(createProps());
    });

    expect(result.current.isSendingDisabled).toBe(true);
  });

  it('publishes every ready draft before sending text with preserved attachment metadata', async () => {
    const sendTextWithLinkPreview = vi.fn();
    const publication = createDeferred<void>();
    const publicationStarted = createDeferred<void>();
    const promoteNodeDraft = vi.fn().mockImplementation(() => {
      publicationStarted.resolve();

      return publication.promise;
    });
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const files = [createFile('image')];
    useFileUploadState.getState().addFiles({conversationId, files});
    const props = createProps({
      cellsRepository: {promoteNodeDraft} as never,
      messageRepository: {sendTextWithLinkPreview} as never,
      fireAndForgetInvoker,
    });
    const {result} = renderHook(() => {
      return useMessageSend(props);
    });

    let sendPromise: Promise<void> | undefined;
    try {
      await act(async () => {
        sendPromise = result.current.sendMessage();
        await Promise.race([publicationStarted.promise, sendPromise]);
      });
      expect(promoteNodeDraft).toHaveBeenCalledWith({uuid: 'remote-image', versionId: 'version-image'});
      expect(sendTextWithLinkPreview).not.toHaveBeenCalled();
    } finally {
      await act(async () => {
        publication.resolve();
        try {
          if (sendPromise !== undefined) {
            await requireValueForTest(sendPromise);
          }
        } finally {
          await fireAndForgetInvoker.waitUntilAllSettled();
        }
      });
    }

    expect(sendTextWithLinkPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        textMessage: 'hello',
        attachments: [
          {
            cellAsset: {
              uuid: 'image',
              contentType: 'image/png',
              initialName: 'image.png',
              initialSize: files[0].size,
              image: {width: 10, height: 20},
              audio: undefined,
              video: undefined,
            },
          },
        ],
      }),
    );
    expect(useFileUploadState.getState().getFiles({conversationId})).toEqual([]);
  });

  it('returns publication failures without sending or clearing retryable files', async () => {
    const sendTextWithLinkPreview = vi.fn();
    const promoteNodeDraft = vi.fn().mockRejectedValue(new Error('publication failed'));
    const file = createFile('failed');
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(() => {
      return useMessageSend(
        createProps({
          cellsRepository: {promoteNodeDraft} as never,
          messageRepository: {sendTextWithLinkPreview} as never,
        }),
      );
    });

    await act(async () => {
      await expect(result.current.sendMessage()).rejects.toThrow('publication failed');
    });

    expect(promoteNodeDraft).toHaveBeenCalledWith({uuid: 'remote-failed', versionId: 'version-failed'});
    expect(sendTextWithLinkPreview).not.toHaveBeenCalled();
    expect(useFileUploadState.getState().getFiles({conversationId})).toEqual([file]);
  });

  it('preserves image, audio, and video attachment metadata', async () => {
    const sendTextWithLinkPreview = vi.fn();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const file = createFile('media', 'success', {
      audio: {durationInMillis: 3},
      video: {width: 1920, height: 1080},
    });
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(() => {
      return useMessageSend(createProps({messageRepository: {sendTextWithLinkPreview} as never, fireAndForgetInvoker}));
    });

    await act(async () => {
      await result.current.sendMessage();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(sendTextWithLinkPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          expect.objectContaining({
            cellAsset: expect.objectContaining({
              image: {width: 10, height: 20},
              audio: {durationInMillis: 3},
              video: {width: 1920, height: 1080},
            }),
          }),
        ],
      }),
    );
  });

  it('sends text without attachments when no files are selected', async () => {
    const sendTextWithLinkPreview = vi.fn();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {result} = renderHook(() => {
      return useMessageSend(createProps({messageRepository: {sendTextWithLinkPreview} as never, fireAndForgetInvoker}));
    });

    await act(async () => {
      await result.current.sendMessage();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(sendTextWithLinkPreview).toHaveBeenCalledWith(
      expect.objectContaining({textMessage: 'hello', attachments: []}),
    );
  });

  it('deletes an edited message when existing whitespace normalization produces empty text', async () => {
    const editedMessage = {id: 'edited-message'};
    const deleteMessageForEveryone = vi.fn().mockResolvedValue(undefined);
    const sendMessageEdit = vi.fn().mockResolvedValue(undefined);
    const {result} = renderHook(() => {
      return useMessageSend(
        createProps({
          editedMessage,
          messageContent: {text: '   ', mentions: []},
          messageRepository: {deleteMessageForEveryone, sendMessageEdit} as never,
        }),
      );
    });

    await act(async () => {
      return result.current.sendMessage();
    });

    expect(deleteMessageForEveryone).toHaveBeenCalledWith(expect.objectContaining({id: conversationId}), editedMessage);
    expect(sendMessageEdit).not.toHaveBeenCalled();
  });

  it('keeps message edits fire-and-forget while resetting the composer', async () => {
    const editCompletion = createDeferred<void>();
    const editStarted = createDeferred<void>();
    const sendMessageEdit = vi.fn().mockImplementation(() => {
      editStarted.resolve();

      return editCompletion.promise;
    });
    const draftReset = vi.fn();
    const cancelMessageReply = vi.fn();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {result} = renderHook(() => {
      return useMessageSend(
        createProps({
          editedMessage: {id: 'edited-message'},
          messageRepository: {sendMessageEdit} as never,
          draftState: {reset: draftReset},
          cancelMessageReply,
          fireAndForgetInvoker,
        }),
      );
    });

    let sendPromise: Promise<void> | undefined;
    try {
      await act(async () => {
        sendPromise = result.current.sendMessage();
        await Promise.race([editStarted.promise, sendPromise]);
      });

      expect(sendMessageEdit).toHaveBeenCalledWith(
        expect.objectContaining({id: conversationId}),
        'hello',
        {id: 'edited-message'},
        [],
      );
      expect(cancelMessageReply).toHaveBeenCalledTimes(1);
      expect(draftReset).toHaveBeenCalledTimes(1);
      expect(sendMessageEdit).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        editCompletion.resolve();
        try {
          if (sendPromise !== undefined) {
            await requireValueForTest(sendPromise);
          }
        } finally {
          await fireAndForgetInvoker.waitUntilAllSettled();
        }
      });
    }
  });

  it('keeps empty reply identifiers when creating the outgoing quote', async () => {
    const loadEvent = vi.fn().mockResolvedValue({id: ''});
    const sendTextWithLinkPreview = vi.fn();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const hashEvent = vi.spyOn(MessageHasher, 'hashEvent').mockResolvedValue(new ArrayBuffer(0));
    const {result} = renderHook(() => {
      return useMessageSend(
        createProps({
          replyMessageEntity: {id: '', conversation_id: '', from: ''},
          eventRepository: {eventService: {loadEvent}} as never,
          messageRepository: {sendTextWithLinkPreview} as never,
          fireAndForgetInvoker,
        }),
      );
    });

    try {
      await act(async () => {
        await result.current.sendMessage();
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(loadEvent).toHaveBeenCalledWith('', '');
      expect(sendTextWithLinkPreview).toHaveBeenCalledWith(
        expect.objectContaining({QuoteEntity: expect.objectContaining({messageId: '', userId: ''})}),
      );
    } finally {
      hashEvent.mockRestore();
    }
  });
});
