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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import type {ReactElement, ReactNode} from 'react';

import {act, renderHook} from '@testing-library/react';
import {Maybe, maybe} from 'true-myth';

import {SharedDriveUploadStatusProvider, useSharedDriveUploadStatus} from './sharedDriveUploadStatusContext';
import type {SharedDriveMoveStatus} from './sharedDriveMoveStatus';
import {useBulkActionStatusReporter, type BulkActionStatusReporter} from './useBulkActionStatusReporter';

const items = [
  {id: 'file-1', name: 'a.txt', isFolder: false},
  {id: 'folder-1', name: 'Reports', isFolder: true},
];
const conversationQualifiedId = 'conversation@example.com';

interface ReporterView {
  readonly reporter: BulkActionStatusReporter;
  readonly shown: Maybe<SharedDriveMoveStatus>;
}

const renderReporter = (onReview?: () => void): ReturnType<typeof renderHook<ReporterView, unknown>> => {
  const wrapper = ({children}: {children: ReactNode}): ReactElement => {
    return <SharedDriveUploadStatusProvider>{children}</SharedDriveUploadStatusProvider>;
  };
  return renderHook(
    (): ReporterView => {
      return {
        reporter: useBulkActionStatusReporter('restore', conversationQualifiedId, onReview),
        shown: useSharedDriveUploadStatus().getMoveStatus(conversationQualifiedId),
      };
    },
    {wrapper},
  );
};

describe('useBulkActionStatusReporter', () => {
  it('retains a conversation status while its view unmounts and remounts', () => {
    let isConversationMounted = true;
    const wrapper = ({children}: {children: ReactNode}): ReactElement => {
      return (
        <SharedDriveUploadStatusProvider>{isConversationMounted ? children : null}</SharedDriveUploadStatusProvider>
      );
    };
    const {result, rerender} = renderHook(useSharedDriveUploadStatus, {wrapper});
    const status: SharedDriveMoveStatus = {
      id: 'move-status',
      conversationQualifiedId,
      action: 'move',
      kind: 'processing',
      items,
      destinationPath: 'Reports',
    };

    act(() => {
      result.current.startMoveStatus(status);
    });
    isConversationMounted = false;
    rerender();
    isConversationMounted = true;
    rerender();

    expect(result.current.getMoveStatus(conversationQualifiedId)).toEqual(Maybe.just(status));
  });

  it('keeps status for each conversation when another conversation starts an action', () => {
    const wrapper = ({children}: {children: ReactNode}): ReactElement => {
      return <SharedDriveUploadStatusProvider>{children}</SharedDriveUploadStatusProvider>;
    };
    const {result} = renderHook(useSharedDriveUploadStatus, {wrapper});
    const firstStatus: SharedDriveMoveStatus = {
      id: 'first-status',
      conversationQualifiedId,
      action: 'move',
      kind: 'processing',
      items,
      destinationPath: 'First folder',
    };
    const secondConversationQualifiedId = 'other@example.com';
    const secondStatus: SharedDriveMoveStatus = {
      ...firstStatus,
      id: 'second-status',
      conversationQualifiedId: secondConversationQualifiedId,
      kind: 'completed',
    };

    act(() => {
      result.current.startMoveStatus(firstStatus);
      result.current.startMoveStatus(secondStatus);
    });

    expect(result.current.getMoveStatus(conversationQualifiedId)).toEqual(Maybe.just(firstStatus));
    expect(result.current.getMoveStatus(secondConversationQualifiedId)).toEqual(Maybe.just(secondStatus));

    act(() => {
      result.current.dismissMoveStatus(firstStatus.id);
    });

    expect(maybe.isNothing(result.current.getMoveStatus(conversationQualifiedId))).toBe(true);
    expect(result.current.getMoveStatus(secondConversationQualifiedId)).toEqual(Maybe.just(secondStatus));
  });

  it('ignores an older operation after a new one starts in the same conversation', () => {
    const wrapper = ({children}: {children: ReactNode}): ReactElement => {
      return <SharedDriveUploadStatusProvider>{children}</SharedDriveUploadStatusProvider>;
    };
    const {result} = renderHook(useSharedDriveUploadStatus, {wrapper});
    const first: SharedDriveMoveStatus = {
      id: 'first',
      conversationQualifiedId,
      action: 'move',
      kind: 'processing',
      items,
      destinationPath: 'First folder',
    };
    const second: SharedDriveMoveStatus = {...first, id: 'second', destinationPath: 'Second folder'};

    act(() => {
      result.current.startMoveStatus(first);
      result.current.startMoveStatus(second);
      result.current.updateMoveStatus({...first, kind: 'completed'});
    });

    expect(result.current.getMoveStatus(conversationQualifiedId)).toEqual(Maybe.just(second));
    expect(result.current.isMoveStatusCurrent(conversationQualifiedId, 'first')).toBe(false);
  });

  it('shows nothing until an action starts', () => {
    const {result} = renderReporter();

    expect(maybe.isNothing(result.current.shown)).toBe(true);
  });

  it('starts a processing status for the action with the captured items and no destination path', () => {
    const {result} = renderReporter();

    act(() => {
      result.current.reporter.start(items);
    });

    expect(maybe.isJust(result.current.shown) && result.current.shown.value).toMatchObject({
      action: 'restore',
      kind: 'processing',
      items,
      destinationPath: '',
    });
  });

  it('updates the same status id when the outcome is reported', () => {
    const {result} = renderReporter();
    act(() => {
      result.current.reporter.start(items);
    });
    const startedId = maybe.isJust(result.current.shown) ? result.current.shown.value.id : undefined;

    act(() => {
      result.current.reporter.report('completed');
    });

    expect(maybe.isJust(result.current.shown) && result.current.shown.value).toMatchObject({
      id: startedId,
      kind: 'completed',
      items,
    });
  });

  it('ignores reports when no action was started', () => {
    const {result} = renderReporter();

    act(() => {
      result.current.reporter.report('failed');
    });

    expect(maybe.isNothing(result.current.shown)).toBe(true);
  });

  it('knows whether the action it started is still processing', () => {
    const {result} = renderReporter();
    expect(result.current.reporter.isProcessing()).toBe(false);

    act(() => {
      result.current.reporter.start(items);
    });
    expect(result.current.reporter.isProcessing()).toBe(true);

    act(() => {
      result.current.reporter.report('completed');
    });
    expect(result.current.reporter.isProcessing()).toBe(false);
  });

  it('clears the status it started', () => {
    const {result} = renderReporter();
    act(() => {
      result.current.reporter.start(items);
    });

    act(() => {
      result.current.reporter.clear();
    });

    expect(maybe.isNothing(result.current.shown)).toBe(true);
  });

  it('attaches the review callback to the started and the reported status', () => {
    const onReview = vi.fn();
    const {result} = renderReporter(onReview);

    act(() => {
      result.current.reporter.start(items);
    });
    expect(maybe.isJust(result.current.shown) && result.current.shown.value.onReview).toBeDefined();

    act(() => {
      result.current.reporter.report('status-unknown');
    });
    const shown = maybe.isJust(result.current.shown) ? result.current.shown.value : undefined;
    shown?.onReview?.();

    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it('runs the latest review callback from a status published earlier', () => {
    const first = vi.fn();
    const second = vi.fn();
    let current = first;
    const {result, rerender} = renderReporter(() => {
      current();
    });
    act(() => {
      result.current.reporter.start(items);
    });
    const published = maybe.isJust(result.current.shown) ? result.current.shown.value : undefined;

    current = second;
    rerender();
    published?.onReview?.();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('marks the shown status as reviewing while a review runs, and keeps the mark across later reports', () => {
    const {result} = renderReporter(vi.fn());
    act(() => {
      result.current.reporter.start(items);
      result.current.reporter.report('status-unknown');
    });

    act(() => {
      result.current.reporter.setReviewing(true);
    });
    expect(maybe.isJust(result.current.shown) && result.current.shown.value).toMatchObject({
      kind: 'status-unknown',
      isReviewing: true,
    });

    act(() => {
      result.current.reporter.report('partial');
    });
    expect(maybe.isJust(result.current.shown) && result.current.shown.value).toMatchObject({
      kind: 'partial',
      isReviewing: true,
    });

    act(() => {
      result.current.reporter.setReviewing(false);
    });
    expect(maybe.isJust(result.current.shown) && result.current.shown.value).toMatchObject({
      kind: 'partial',
      isReviewing: false,
    });
  });

  it('shows nothing when a review starts before any action did', () => {
    const {result} = renderReporter(vi.fn());

    act(() => {
      result.current.reporter.setReviewing(true);
    });

    expect(maybe.isNothing(result.current.shown)).toBe(true);
  });

  it('does not attach a review callback when none is given', () => {
    const {result} = renderReporter();

    act(() => {
      result.current.reporter.start(items);
      result.current.reporter.report('failed');
    });

    expect(maybe.isJust(result.current.shown) && result.current.shown.value.onReview).toBeUndefined();
  });
});
