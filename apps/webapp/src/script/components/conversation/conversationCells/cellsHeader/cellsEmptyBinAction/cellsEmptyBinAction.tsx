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

import {useCallback, useEffect, useRef, useState, type FunctionComponent} from 'react';

import {Maybe, maybe} from 'true-myth';

import {
  actionStyles,
  confirmationContentStyles,
  confirmationTextStyles,
  emptyBinButtonStyles,
  statusStyles,
} from './cellsEmptyBinAction.styles';
import {emptyBin, isEmptyBinRootPath} from './emptyBinAction';
import {getEmptyBinStatusKind, type EmptyBinStatus} from './getEmptyBinStatusKind';

import type {QualifiedId} from '../../../../../apiClient/user/qualifiedId';
import {useApplicationContext} from '../../../../../page/rootProvider';
import type {CellsRepository} from '../../../../../repositories/cells/cellsRepository';
import {TrashIcon} from '../../../../../uiKit/dataDisplay/icon/trashIcon';
import {Button, ButtonVariant} from '../../../../../uiKit/inputs/button/button';
import {getCellsBackgroundActionEvidence} from '../../common/cellsBackgroundActionPolling/cellsBackgroundActionJobs';
import type {
  CellsBackgroundActionOutcome,
  CellsBackgroundActionPollingPolicy,
} from '../../common/cellsBackgroundActionPolling/cellsBackgroundActionPolling';
import {CellsModal} from '../../common/cellsModal/cellsModal';
import {
  CELLS_ACTION,
  useCellsActionPermissions,
} from '../../common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import type {SharedDriveMoveStatus} from '../../sharedDriveMoveStatus';
import {useSharedDriveUploadStatus} from '../../sharedDriveUploadStatusContext';
import {useBulkActionStatusReporter} from '../../useBulkActionStatusReporter';

const BACKGROUND_DELETE_STATUS_POLL_INTERVAL_MS = 1000;
const BACKGROUND_DELETE_STATUS_RETRY_BACKOFF_FACTOR = 2;
const MAX_BACKGROUND_DELETE_STATUS_RETRIES = 5;

const BACKGROUND_DELETE_POLLING_POLICY: CellsBackgroundActionPollingPolicy = {
  pollIntervalMs: BACKGROUND_DELETE_STATUS_POLL_INTERVAL_MS,
  maxUnknownRetries: MAX_BACKGROUND_DELETE_STATUS_RETRIES,
  maxPollAttempts: Maybe.nothing(),
  getUnknownRetryDelay: retryIndex => {
    return BACKGROUND_DELETE_STATUS_POLL_INTERVAL_MS * BACKGROUND_DELETE_STATUS_RETRY_BACKOFF_FACTOR ** retryIndex;
  },
};

interface EmptyBinOutcomeState {
  readonly status: EmptyBinStatus;
  readonly requiresReview: boolean;
  /** A terminal outcome ends the job observation; an unknown one keeps the jobs so the user can check again. */
  readonly isTerminal: boolean;
}

const EMPTY_BIN_OUTCOME: Readonly<Record<CellsBackgroundActionOutcome, EmptyBinOutcomeState>> = {
  'all-finished': {status: 'completed', requiresReview: false, isTerminal: true},
  'mixed-terminal': {status: 'partial', requiresReview: true, isTerminal: true},
  'all-failed': {status: 'failed', requiresReview: true, isTerminal: true},
  'status-unknown': {status: 'unknown', requiresReview: true, isTerminal: false},
  'check-limit': {status: 'unknown', requiresReview: true, isTerminal: false},
};

interface CellsEmptyBinActionProps {
  cellsRepository: CellsRepository;
  conversationQualifiedId: QualifiedId;
  getCurrentCellsPath: () => string;
  onRefreshAfterEmptyBinOutcome: () => Promise<boolean>;
  onEmptyBinSubmitted: () => void;
  onInProgressChange: (isInProgress: boolean) => void;
}

export const CellsEmptyBinAction: FunctionComponent<CellsEmptyBinActionProps> = ({
  cellsRepository,
  conversationQualifiedId,
  getCurrentCellsPath,
  onRefreshAfterEmptyBinOutcome,
  onEmptyBinSubmitted,
  onInProgressChange,
}: CellsEmptyBinActionProps) => {
  const {clock, fireAndForgetInvoker, translate} = useApplicationContext();
  const canPerformCellsAction = useCellsActionPermissions();
  const [isConfirmationOpen, setIsConfirmationOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<EmptyBinStatus>('idle');
  const [requiresReview, setRequiresReview] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [backgroundJobUuids, setBackgroundJobUuids] = useState<string[]>([]);
  const backgroundStatus = useRef<Maybe<SharedDriveMoveStatus>>(Maybe.nothing());
  const hasDeleteRequestStarted = useRef(false);
  const requestPending = useRef(false);
  const isMounted = useRef(false);
  const {
    observeBackgroundAction,
    setMoveJobUuids,
    pendingEmptyBinRefreshes,
    requestEmptyBinRefresh,
    consumeEmptyBinRefresh,
  } = useSharedDriveUploadStatus();
  const statusReporter = useBulkActionStatusReporter(
    'emptyBin',
    `${conversationQualifiedId.id}@${conversationQualifiedId.domain}`,
  );

  const currentCellsPath = getCurrentCellsPath();
  const isAtBinRoot = isEmptyBinRootPath(currentCellsPath);
  const canEmptyBin = isAtBinRoot && canPerformCellsAction(CELLS_ACTION.DELETE);
  const scopeKey = `${conversationQualifiedId.id}@${conversationQualifiedId.domain}`;
  const initialScopeKey = useRef(scopeKey).current;
  const currentScopeKey = useRef(scopeKey);
  currentScopeKey.current = scopeKey;
  const canEmptyBinRef = useRef(canEmptyBin);
  canEmptyBinRef.current = canEmptyBin;
  const isSameBinView = useCallback((): boolean => {
    return (
      isMounted.current && currentScopeKey.current === initialScopeKey && isEmptyBinRootPath(getCurrentCellsPath())
    );
  }, [getCurrentCellsPath, initialScopeKey]);
  const isCurrentScope = useCallback((): boolean => {
    return isSameBinView() && canEmptyBinRef.current;
  }, [isSameBinView]);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!canEmptyBin) {
      setIsConfirmationOpen(false);
    }
  }, [canEmptyBin]);

  const {report: reportStatus, clear: clearStatus, isProcessing: isStatusProcessing} = statusReporter;
  useEffect(() => {
    const statusKind = getEmptyBinStatusKind({status, refreshFailed});
    if (maybe.isNothing(statusKind)) {
      clearStatus();
      return;
    }
    reportStatus(statusKind.value);
  }, [clearStatus, refreshFailed, reportStatus, status]);

  useEffect(() => {
    return () => {
      // Leaving while the outcome is unknown must not leave the popup stuck on progress.
      if (isStatusProcessing() && !hasDeleteRequestStarted.current) {
        reportStatus('status-unknown');
      }
    };
  }, [isStatusProcessing, reportStatus]);

  const isInProgress = status === 'submitting' || status === 'processing' || requiresReview;
  useEffect(() => {
    onInProgressChange(isInProgress);
    // Leaving the Bin view must not keep the parent's lock (e.g. disabled row selection) on other views.
    return () => {
      onInProgressChange(false);
    };
  }, [isInProgress, onInProgressChange]);

  const refreshAfterOutcome = useCallback(async (): Promise<boolean> => {
    if (!isSameBinView()) {
      return false;
    }

    try {
      const wasRefreshSuccessful = await onRefreshAfterEmptyBinOutcome();
      if (isMounted.current && !wasRefreshSuccessful) {
        setRefreshFailed(true);
      }
      return wasRefreshSuccessful;
    } catch {
      if (isMounted.current) {
        setRefreshFailed(true);
      }
      return false;
    }
  }, [isSameBinView, onRefreshAfterEmptyBinOutcome]);

  useEffect(() => {
    if (isAtBinRoot && pendingEmptyBinRefreshes.has(scopeKey)) {
      consumeEmptyBinRefresh(scopeKey);
      fireAndForgetInvoker.fireAndForget(async () => {
        await refreshAfterOutcome();
      });
    }
  }, [
    consumeEmptyBinRefresh,
    isAtBinRoot,
    pendingEmptyBinRefreshes,
    refreshAfterOutcome,
    scopeKey,
    fireAndForgetInvoker,
  ]);

  const refreshOrDeferUntilBackInBin = (): void => {
    if (isSameBinView()) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await refreshAfterOutcome();
      });
    } else {
      requestEmptyBinRefresh(initialScopeKey);
    }
  };

  const handleBackgroundOutcome = (outcome: CellsBackgroundActionOutcome): void => {
    const {status: nextStatus, requiresReview: needsReview, isTerminal} = EMPTY_BIN_OUTCOME[outcome];
    if (!isMounted.current || currentScopeKey.current !== initialScopeKey) {
      requestEmptyBinRefresh(initialScopeKey);
      return;
    }
    if (isTerminal) {
      setBackgroundJobUuids([]);
    }
    setStatus(nextStatus);
    setRequiresReview(needsReview);
    refreshOrDeferUntilBackInBin();
  };

  const observeDeleteJobs = (jobUuids: readonly string[]): void => {
    if (maybe.isNothing(backgroundStatus.current)) {
      return;
    }
    setMoveJobUuids(backgroundStatus.current.value.id, jobUuids);
    observeBackgroundAction({
      cellsRepository,
      actionName: 'delete',
      fireAndForgetInvoker,
      status: backgroundStatus.current.value,
      jobUuids,
      clock,
      pollingPolicy: BACKGROUND_DELETE_POLLING_POLICY,
      onOutcome: handleBackgroundOutcome,
    });
  };

  if (!canEmptyBin) {
    return null;
  }

  const closeConfirmation = (): void => {
    if (!isSubmitting) {
      setIsConfirmationOpen(false);
    }
  };

  const handleConfirm = async (): Promise<void> => {
    if (requestPending.current || requiresReview || !isCurrentScope()) {
      setIsConfirmationOpen(false);
      return;
    }

    requestPending.current = true;
    hasDeleteRequestStarted.current = false;
    setIsSubmitting(true);
    setIsConfirmationOpen(false);
    backgroundStatus.current = Maybe.just(statusReporter.start([]));
    setStatus('submitting');
    setRefreshFailed(false);

    let deleteRequestStarted = false;
    try {
      const response = await emptyBin({
        cellsRepository,
        conversationQualifiedId,
        onDeleteStarted: () => {
          if (!isCurrentScope()) {
            throw new Error('The current Bin scope changed before submission.');
          }

          onEmptyBinSubmitted();
          deleteRequestStarted = true;
          hasDeleteRequestStarted.current = true;
        },
      });
      const actionEvidence = getCellsBackgroundActionEvidence(response, 'delete');
      if (actionEvidence.hasCompleted) {
        statusReporter.report('completed');
        if (!isSameBinView()) {
          return;
        }
        setStatus('completed');
        setRequiresReview(false);
        await refreshAfterOutcome();
        return;
      }

      if (actionEvidence.jobUuids.length > 0) {
        observeDeleteJobs(actionEvidence.jobUuids);
        if (!isSameBinView()) {
          return;
        }
        setBackgroundJobUuids([...actionEvidence.jobUuids]);
        setStatus('processing');
        return;
      }

      statusReporter.report('status-unknown');
      if (!isSameBinView()) {
        return;
      }
      setStatus('unknown');
      setRequiresReview(true);
      await refreshAfterOutcome();
    } catch {
      statusReporter.report(deleteRequestStarted ? 'status-unknown' : 'request-failed');
      if (!isSameBinView()) {
        return;
      }

      setStatus(deleteRequestStarted ? 'unknown' : 'lookup-error');
      setRequiresReview(deleteRequestStarted);
      if (deleteRequestStarted) {
        await refreshAfterOutcome();
      }
    } finally {
      requestPending.current = false;
      if (isMounted.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleReview = async (): Promise<void> => {
    const wasRefreshSuccessful = await refreshAfterOutcome();
    if (wasRefreshSuccessful && isMounted.current) {
      setRequiresReview(false);
      setBackgroundJobUuids([]);
      setStatus('idle');
      setRefreshFailed(false);
    }
  };

  const handleRetryStatusCheck = (): void => {
    if (backgroundJobUuids.length === 0) {
      return;
    }

    setStatus('processing');
    statusReporter.report('processing');
    observeDeleteJobs(backgroundJobUuids);
  };

  const statusMessage = status === 'idle' ? '' : translate(`cells.emptyBin.status.${status}`);
  const isErrorStatus = ['partial', 'failed', 'unknown', 'lookup-error'].includes(status) || refreshFailed;
  // Progress and outcomes live in the status popup; only show inline what the user has to act on.
  const isActionRequired = requiresReview || (status === 'unknown' && backgroundJobUuids.length > 0);

  return (
    <div css={actionStyles}>
      <Button
        variant={ButtonVariant.CANCEL}
        type="button"
        css={emptyBinButtonStyles}
        disabled={isSubmitting || status === 'processing' || requiresReview}
        onClick={() => {
          setIsConfirmationOpen(true);
        }}
      >
        <TrashIcon aria-hidden="true" />
        {translate('cells.emptyBin.button')}
      </Button>

      {isActionRequired && (
        <div css={statusStyles} role={isErrorStatus ? 'alert' : 'status'} aria-live="polite">
          <span>{statusMessage}</span>
          {refreshFailed && <span>{translate('cells.emptyBin.refreshFailed')}</span>}
          {status === 'unknown' && backgroundJobUuids.length > 0 && (
            <Button variant={ButtonVariant.TERTIARY} type="button" onClick={handleRetryStatusCheck}>
              {translate('cells.emptyBin.checkStatus')}
            </Button>
          )}
          {requiresReview && backgroundJobUuids.length === 0 && (
            <Button
              variant={ButtonVariant.TERTIARY}
              type="button"
              onClick={() => {
                fireAndForgetInvoker.fireAndForget(async () => {
                  await handleReview();
                });
              }}
            >
              {translate('cells.emptyBin.refreshBin')}
            </Button>
          )}
        </div>
      )}

      <CellsModal isOpen={isConfirmationOpen} onClose={closeConfirmation}>
        <CellsModal.Header>{translate('cells.emptyBin.title')}</CellsModal.Header>
        <div css={confirmationContentStyles}>
          <p css={confirmationTextStyles}>{translate('cells.emptyBin.description')}</p>
        </div>
        <CellsModal.Actions>
          <CellsModal.SecondaryButton onClick={closeConfirmation}>
            {translate('cells.emptyBin.cancel')}
          </CellsModal.SecondaryButton>
          <CellsModal.PrimaryButton
            onClick={() => {
              fireAndForgetInvoker.fireAndForget(async () => {
                await handleConfirm();
              });
            }}
            isDisabled={isSubmitting}
            isDestructive
          >
            {translate('cells.emptyBin.confirm')}
          </CellsModal.PrimaryButton>
        </CellsModal.Actions>
      </CellsModal>
    </div>
  );
};
