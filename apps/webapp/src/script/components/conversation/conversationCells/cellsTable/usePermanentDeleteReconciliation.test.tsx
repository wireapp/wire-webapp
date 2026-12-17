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

import '../../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, type Mock, vi} from 'vitest';
import {act, renderHook, waitFor} from '@testing-library/react';
import {JobsTaskStatus} from 'cells-sdk-ts';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {isUndefined} from '@sindresorhus/is';
import type {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import type {SharedDriveMoveStatus} from '../sharedDriveMoveStatus';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';

import {
  usePermanentDeleteReconciliation,
  type UsePermanentDeleteReconciliationOptions,
} from './usePermanentDeleteReconciliation';

interface ReconciliationTestSetup {
  readonly cellsRepository: CellsRepository;
  readonly deleteNodes: Mock;
  readonly getBackgroundActionInfo: Mock;
  readonly clock: ReturnType<typeof createDeterministicClock>;
  readonly onRefresh: Mock;
  readonly onRefreshAndReportSuccess: Mock;
  readonly onDeleteCompleted: Mock;
  readonly onReconciliationCompleted: Mock;
  readonly onReviewResolved: Mock;
  readonly reportError: Mock;
  readonly onContinueAfterViewLeave: Mock;
  readonly options: UsePermanentDeleteReconciliationOptions;
}

const deleteStatus: SharedDriveMoveStatus = {
  id: 'delete-1',
  conversationQualifiedId: 'conversation-id@wire.test',
  action: 'permanentDelete',
  items: [],
  destinationPath: '',
  kind: 'processing',
};

const createOptions = (): ReconciliationTestSetup => {
  const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
  const deleteNodes = vi.fn().mockResolvedValue({
    Status: 'Background',
    BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
  });
  const getBackgroundActionInfo = vi.fn().mockResolvedValue({Status: JobsTaskStatus.Error});
  const cellsRepository = {
    deleteNodes,
    getBackgroundActionInfo,
  } as unknown as CellsRepository;
  const onRefresh = vi.fn();
  const onRefreshAndReportSuccess = vi.fn().mockResolvedValue(true);
  const onDeleteCompleted = vi.fn();
  const onReconciliationCompleted = vi.fn();
  const onReviewResolved = vi.fn();
  const reportError = vi.fn();
  const onContinueAfterViewLeave = vi.fn();
  const options = {
    cellsRepository,
    clock,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
    isCurrentScope: () => {
      return true;
    },
    visibleNodeIds: ['selected-node'],
    isNodesLoading: false,
    onRefresh,
    onRefreshAndReportSuccess,
    onDeleteCompleted,
    onReconciliationCompleted,
    onReviewResolved,
    reportError,
    onContinueAfterViewLeave,
  };

  return {
    cellsRepository,
    deleteNodes,
    getBackgroundActionInfo,
    clock,
    onRefresh,
    onRefreshAndReportSuccess,
    onDeleteCompleted,
    onReconciliationCompleted,
    onReviewResolved,
    reportError,
    onContinueAfterViewLeave,
    options,
  };
};

describe('usePermanentDeleteReconciliation', () => {
  it('refreshes once after a directly completed delete and clears the captured selection', async () => {
    const {deleteNodes, onRefresh, onDeleteCompleted, options} = createOptions();
    deleteNodes.mockResolvedValue({
      Status: 'Performed',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job', Status: JobsTaskStatus.Finished}],
    });
    const {result} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    await act(async () => {
      await result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
    });

    expect(deleteNodes).toHaveBeenCalledWith({uuids: ['selected-node'], permanently: true});
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onDeleteCompleted).toHaveBeenCalledWith(['selected-node']);
    expect(result.current.isUnresolved).toBe(false);
  });

  it('ignores a delete response that resolves after the hook unmounts', async () => {
    const {deleteNodes, onRefresh, onDeleteCompleted, onRefreshAndReportSuccess, onContinueAfterViewLeave, options} =
      createOptions();
    let resolveDelete: ((response: {Status: 'Performed'; BackgroundActions: []}) => void) | undefined;
    deleteNodes.mockImplementation(() => {
      return new Promise(resolve => {
        resolveDelete = resolve as (response: {Status: 'Performed'; BackgroundActions: []}) => void;
      });
    });
    const {result, unmount} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    let deleteRequest: Promise<void> | undefined;
    act(() => {
      deleteRequest = result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
    });
    unmount();

    await act(async () => {
      resolveDelete?.({Status: 'Performed', BackgroundActions: []});
      await deleteRequest;
    });

    expect(onDeleteCompleted).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(onRefreshAndReportSuccess).not.toHaveBeenCalled();
    expect(onContinueAfterViewLeave).toHaveBeenCalledWith({
      kind: 'terminal',
      status: deleteStatus,
      statusKind: 'completed',
    });
  });

  it('hands a background delete job to the app after unmount', async () => {
    const {deleteNodes, onContinueAfterViewLeave, options} = createOptions();
    let resolveDelete:
      ((response: {Status: 'Background'; BackgroundActions: {Name: string; JobUuid: string}[]}) => void) | undefined;
    deleteNodes.mockImplementation(() => {
      return new Promise(resolve => {
        resolveDelete = resolve;
      });
    });
    const {result, unmount} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    let deleteRequest: Promise<void> | undefined;
    act(() => {
      deleteRequest = result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
    });
    unmount();
    await act(async () => {
      resolveDelete?.({Status: 'Background', BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}]});
      await deleteRequest;
    });

    expect(onContinueAfterViewLeave).toHaveBeenCalledWith({
      kind: 'background',
      status: deleteStatus,
      jobUuids: ['delete-job'],
    });
  });

  it('reports an unknown outcome after a finished job remains visible and the view unmounts', async () => {
    const {getBackgroundActionInfo, onRefreshAndReportSuccess, onContinueAfterViewLeave, options} = createOptions();
    getBackgroundActionInfo.mockResolvedValue({Status: JobsTaskStatus.Finished});
    const {result, unmount} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    await act(async () => {
      await result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
    });
    await waitFor(() => {
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    });

    unmount();

    expect(onContinueAfterViewLeave).toHaveBeenCalledWith({
      kind: 'terminal',
      status: deleteStatus,
      statusKind: 'status-unknown',
    });
  });

  it('times out a pending status read and ignores its late result', async () => {
    const {clock, deleteNodes, getBackgroundActionInfo, onRefreshAndReportSuccess, options} = createOptions();
    let resolveStatus: ((response: {Status: JobsTaskStatus}) => void) | undefined;
    getBackgroundActionInfo.mockImplementation(() => {
      return new Promise(resolve => {
        resolveStatus = resolve as (response: {Status: JobsTaskStatus}) => void;
      });
    });
    const {result} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    await act(async () => {
      await result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
    });
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      clock.advanceByMilliseconds(19_999);
      await Promise.resolve();
    });
    expect(result.current.isReconciling).toBe(true);

    await act(async () => {
      clock.advanceByMilliseconds(1);
      await Promise.resolve();
    });
    expect(result.current.isReconciling).toBe(false);
    expect(result.current.reviewReason).toBe('timed-out');
    expect(onRefreshAndReportSuccess).not.toHaveBeenCalled();

    await act(async () => {
      resolveStatus?.({Status: JobsTaskStatus.Finished});
      await Promise.resolve();
    });

    expect(onRefreshAndReportSuccess).not.toHaveBeenCalled();
    expect(result.current.reviewReason).toBe('timed-out');
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('keeps known job failure evidence through the single 20-second deadline', async () => {
    const {clock, onRefreshAndReportSuccess, options} = createOptions();
    const {result} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    await act(async () => {
      await result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.reviewReason).toBe('job-failed');

    for (let second = 1; second < 20; second += 1) {
      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await options.fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(second + 1);
    }

    expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(20);
    expect(result.current.isReconciling).toBe(true);
    expect(result.current.reviewReason).toBe('job-failed');

    await act(async () => {
      clock.advanceByMilliseconds(999);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(result.current.isReconciling).toBe(true);

    await act(async () => {
      clock.advanceByMilliseconds(1);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(result.current.isReconciling).toBe(false);
    expect(result.current.reviewReason).toBe('job-failed');
    const refreshCountAtDeadline = onRefreshAndReportSuccess.mock.calls.length;
    await act(async () => {
      clock.advanceByMilliseconds(10_000);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(refreshCountAtDeadline);
  });

  it('keeps refresh failure evidence through the deadline', async () => {
    const {clock, onRefreshAndReportSuccess, options} = createOptions();
    onRefreshAndReportSuccess.mockResolvedValue(false);
    const {result} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    await act(async () => {
      await result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);

    for (let second = 1; second < 20; second += 1) {
      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await options.fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(second + 1);
    }
    expect(result.current.reviewReason).toBe('refresh-failed');

    await act(async () => {
      clock.advanceByMilliseconds(999);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(result.current.isReconciling).toBe(true);
    await act(async () => {
      clock.advanceByMilliseconds(1);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(result.current.isReconciling).toBe(false);
    expect(result.current.reviewReason).toBe('refresh-failed');
  });

  it('does not let a stale manual refresh rejection clear the next review deadline', async () => {
    const {clock, onRefreshAndReportSuccess, reportError, options} = createOptions();
    let shouldDeferManualRefreshes = false;
    const pendingRefreshes: Array<{
      resolve: (wasSuccessful: boolean) => void;
      reject: (error: Error) => void;
    }> = [];
    onRefreshAndReportSuccess.mockImplementation(() => {
      if (!shouldDeferManualRefreshes) {
        return Promise.resolve(true);
      }

      return new Promise((resolve, reject) => {
        pendingRefreshes.push({resolve, reject});
      });
    });
    const {result} = renderHook(() => {
      return usePermanentDeleteReconciliation(options);
    });

    await act(async () => {
      await result.current.deletePermanently(['selected-node'], 'bin-scope', '/recycle_bin', deleteStatus);
    });
    await waitFor(() => {
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      clock.advanceByMilliseconds(19_999);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(result.current.isReconciling).toBe(true);

    await act(async () => {
      clock.advanceByMilliseconds(1);
      await options.fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(result.current.isReconciling).toBe(false);

    shouldDeferManualRefreshes = true;
    let firstManualRefresh: Promise<void> = Promise.resolve();
    await act(async () => {
      firstManualRefresh = result.current.refreshReview();
      await Promise.resolve();
    });
    expect(result.current.isRefreshingReview).toBe(true);
    await act(async () => {
      clock.advanceByMilliseconds(20_000);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(result.current.isRefreshingReview).toBe(false);
    });

    let secondManualRefresh: Promise<void> = Promise.resolve();
    await act(async () => {
      secondManualRefresh = result.current.refreshReview();
      await Promise.resolve();
    });
    expect(result.current.isRefreshingReview).toBe(true);
    const staleRefreshError = new Error('expired manual refresh failed');
    const firstRefreshSettlement = pendingRefreshes.at(0);
    if (isUndefined(firstRefreshSettlement)) {
      throw new Error('Expected the first manual refresh to be pending');
    }
    await act(async () => {
      firstRefreshSettlement.reject(staleRefreshError);
      await firstManualRefresh;
    });

    expect(reportError).toHaveBeenCalledWith(staleRefreshError);
    expect(result.current.isRefreshingReview).toBe(true);

    await act(async () => {
      clock.advanceByMilliseconds(19_999);
      await Promise.resolve();
    });
    expect(result.current.isRefreshingReview).toBe(true);

    await act(async () => {
      clock.advanceByMilliseconds(1);
      const secondRefreshSettlement = pendingRefreshes.at(1);
      if (isUndefined(secondRefreshSettlement)) {
        throw new Error('Expected the second manual refresh to be pending');
      }
      secondRefreshSettlement.resolve(true);
      await secondManualRefresh;
    });
    expect(result.current.isRefreshingReview).toBe(false);
  });
});
