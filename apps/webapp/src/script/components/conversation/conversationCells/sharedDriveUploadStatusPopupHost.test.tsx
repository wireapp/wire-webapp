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

import {act, fireEvent, render, renderHook, screen, waitFor, within, type RenderResult} from '@testing-library/react';
import type {FunctionComponent, ReactElement, ReactNode} from 'react';
import {Maybe} from 'true-myth';
import userEvent from '@testing-library/user-event';
import type {UploadState} from '../../../repositories/cells/upload';
import type {Translate} from '../../../util/localizerUtil';
import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {
  SharedDriveUploadStatusProvider,
  useSharedDriveUploadStatus,
  type SharedDriveMoveStatus,
} from './sharedDriveUploadStatusContext';
import {SharedDriveUploadStatusPopupHost} from './sharedDriveUploadStatusPopupHost';
import {
  createExecutingFireAndForgetInvokerForTest,
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {ThemeProvider, themes, THEME_ID} from '../../../uiKit/identity/theme/theme';
import {translateForTest} from '../../../util/test/translateForTest';

const conversationQualifiedId = 'conversation@example.com';
const otherConversationQualifiedId = 'other@example.com';
const translateMoveSummaryForTest: Translate = (key, substitutions) => {
  if (key === 'cells.bulkMove.movingItems') {
    return `Moving ${substitutions?.count} items`;
  }
  if (key === 'cells.bulkMove.movedItems') {
    return `Moved ${substitutions?.count} items`;
  }
  if (key === 'cells.uploadStatus.destination') {
    return `to ${substitutions?.destination}`;
  }
  return translateForTest(key);
};

type TestMoveStatus = SharedDriveMoveStatus;

const MoveStatusPollControl: FunctionComponent<{readonly status: TestMoveStatus}> = ({status}) => {
  const {isMoveStatusCurrent, startMoveStatus, updateMoveStatus} = useSharedDriveUploadStatus();
  return (
    <button
      type="button"
      onClick={() => {
        return isMoveStatusCurrent(status.conversationQualifiedId, status.id)
          ? updateMoveStatus(status)
          : startMoveStatus(status);
      }}
    >
      Poll move status
    </button>
  );
};

const uploadSource = {blob: new Blob(['data']), name: 'report.pdf', contentType: 'application/pdf', size: 4};
const uploadState: UploadState = {
  kind: 'uploading',
  identity: {uploadId: 'upload-1'},
  source: uploadSource,
  progress: 0,
};
const queuedState: UploadState = {
  kind: 'queued',
  identity: {uploadId: 'upload-1'},
  source: uploadSource,
};
const uploadedState: UploadState = {
  kind: 'published',
  identity: {uploadId: 'upload-1', resourceUuid: 'resource-1', versionId: 'version-1'},
  source: uploadSource,
};
const failedState: UploadState = {
  kind: 'uploadFailed',
  identity: {uploadId: 'upload-1'},
  source: uploadSource,
  error: {kind: 'uploadFailed', cause: new Error('upload failed')},
};
const publishFailedState: UploadState = {
  kind: 'publishFailed',
  identity: {uploadId: 'upload-1', resourceUuid: 'resource-1', versionId: 'version-1'},
  source: uploadSource,
  error: {kind: 'publishFailed', cause: new Error('publish failed')},
};
type TestController = SharedDriveUploadController & {
  snapshots: jest.MockedFunction<SharedDriveUploadController['snapshots']>;
  subscribe: jest.MockedFunction<SharedDriveUploadController['subscribe']>;
  cancel: jest.MockedFunction<SharedDriveUploadController['cancel']>;
  retryUpload: jest.MockedFunction<SharedDriveUploadController['retryUpload']>;
  retryPublish: jest.MockedFunction<SharedDriveUploadController['retryPublish']>;
  dismiss: jest.MockedFunction<NonNullable<SharedDriveUploadController['dismiss']>>;
  isDismissed: jest.MockedFunction<NonNullable<SharedDriveUploadController['isDismissed']>>;
};

const createController = (state: UploadState | readonly UploadState[] = uploadState): TestController => {
  const dismissedUploadIdsByConversation = new Map<string, Set<string>>();

  return {
    snapshots: jest.fn(scope => {
      return scope === conversationQualifiedId ? (Array.isArray(state) ? state : [state]) : [];
    }),
    subscribe: jest.fn((_: () => void) => {
      return jest.fn();
    }),
    upload: jest.fn(),
    updateRefresh: jest.fn(),
    cancel: jest.fn(async (_: string): Promise<void> => {
      return undefined;
    }),
    retryUpload: jest.fn(),
    retryPublish: jest.fn(),
    discard: jest.fn(),
    retryDiscard: jest.fn(),
    dismiss: jest.fn((scope, uploadId) => {
      const dismissedUploadIds = dismissedUploadIdsByConversation.get(scope) ?? new Set<string>();
      dismissedUploadIds.add(uploadId);
      dismissedUploadIdsByConversation.set(scope, dismissedUploadIds);
    }),
    isDismissed: jest.fn((scope, uploadId) => {
      return dismissedUploadIdsByConversation.get(scope)?.has(uploadId) ?? false;
    }),
  };
};

const renderHost = (
  controller: TestController,
  scope: string,
  isEnabled = true,
  isFileTabActive = true,
  translate = translateForTest,
  moveStatus?: Omit<TestMoveStatus, 'conversationQualifiedId'>,
): RenderResult => {
  const scopedMoveStatus = moveStatus ? {...moveStatus, conversationQualifiedId: scope} : undefined;
  return render(
    scopedMoveStatus ? (
      <SharedDriveUploadStatusProvider initialMoveStatus={Maybe.just(scopedMoveStatus)}>
        <MoveStatusPollControl status={scopedMoveStatus} />
        <SharedDriveUploadStatusPopupHost
          controller={controller}
          conversationQualifiedId={scope}
          isEnabled={isEnabled}
          isFileTabActive={isFileTabActive}
        />
      </SharedDriveUploadStatusProvider>
    ) : (
      <SharedDriveUploadStatusPopupHost
        controller={controller}
        conversationQualifiedId={scope}
        isEnabled={isEnabled}
        isFileTabActive={isFileTabActive}
      />
    ),
    {
      wrapper: createRootProviderWrapperForTest(
        createRootContextValueForTest({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(), translate}),
      ),
    },
  );
};

describe('SharedDriveUploadStatusPopupHost', () => {
  it.each(['completed', 'failed'] as const)('persists %s downloads by conversation until dismissed', kind => {
    const controller = createController([]);
    let conversation = conversationQualifiedId;
    let isFileTabActive = true;
    const RootWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
    const wrapper = ({children}: {children: ReactNode}): ReactElement => {
      return (
        <RootWrapper>
          <ThemeProvider theme={themes[THEME_ID.LIGHT]}>
            <SharedDriveUploadStatusProvider>
              {children}
              <SharedDriveUploadStatusPopupHost
                controller={controller}
                conversationQualifiedId={conversation}
                isEnabled
                isFileTabActive={isFileTabActive}
              />
            </SharedDriveUploadStatusProvider>
          </ThemeProvider>
        </RootWrapper>
      );
    };
    const {result, rerender} = renderHook(useSharedDriveUploadStatus, {wrapper});
    act(() => {
      result.current.updateDownloadStatus({
        conversationQualifiedId,
        fileName: 'bulk-download.zip',
        kind,
        bytesReceived: 1024,
        onCancel: jest.fn(),
      });
    });
    expect(screen.getByText('bulk-download.zip')).toBeInTheDocument();
    expect(screen.getByRole(kind === 'failed' ? 'alert' : 'status')).toHaveTextContent(
      kind === 'failed' ? 'cells.bulkDownload.failed' : 'cells.bulkDownload.completed',
    );
    isFileTabActive = false;
    rerender();
    expect(screen.queryByText('bulk-download.zip')).not.toBeInTheDocument();
    isFileTabActive = true;
    conversation = otherConversationQualifiedId;
    rerender();
    expect(screen.queryByText('bulk-download.zip')).not.toBeInTheDocument();
    act(() => {
      result.current.updateDownloadStatus({
        conversationQualifiedId: otherConversationQualifiedId,
        fileName: 'other.zip',
        kind: 'completed',
        bytesReceived: 2048,
        onCancel: jest.fn(),
      });
    });
    fireEvent.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));
    expect(screen.queryByText('other.zip')).not.toBeInTheDocument();
    conversation = conversationQualifiedId;
    rerender();
    expect(screen.getByText('bulk-download.zip')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));
    expect(screen.queryByText('bulk-download.zip')).not.toBeInTheDocument();
  });

  it('uses the existing popup for indeterminate move status and prioritizes it over concurrent upload status', () => {
    const controller = createController();
    renderHost(controller, conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'move-job',
      kind: 'processing',
      items: [
        {id: 'folder-1', name: 'Design reviews', isFolder: true},
        {id: 'file-1', name: 'mockup.pdf', isFolder: false},
        {id: 'file-2', name: 'notes.txt', isFolder: false},
      ],
      destinationPath: 'Design reviews',
      action: 'move',
    });

    expect(document.querySelectorAll('[data-uie-name="shared-drive-upload-status-popup"]')).toHaveLength(1);
    expect(screen.getByText('Moving 3 items')).toBeInTheDocument();
    expect(screen.getByText('to Design reviews')).toBeInTheDocument();
    expect(within(screen.getByRole('list')).getByText('Design reviews')).toBeInTheDocument();
    expect(screen.getByText('mockup.pdf')).toBeInTheDocument();
    expect(screen.getByText('notes.txt')).toBeInTheDocument();
    const progress = screen.getByRole('progressbar', {name: 'cells.bulkMove.processing'});
    expect(progress).not.toHaveAttribute('aria-valuenow');
    expect(progress).not.toHaveAttribute('aria-valuemax');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows restore progress with its own title, label and original-location destination', () => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'restore-job',
      action: 'restore',
      kind: 'processing',
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
    });

    expect(screen.getByText('cells.bulkRestore.status.restoring')).toBeInTheDocument();
    expect(screen.getByText('to cells.bulkRestore.status.destination')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'cells.bulkMove.processing'})).not.toHaveAttribute('aria-valuenow');
  });

  it('shows a completed restore with a full progress bar', () => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'restore-job',
      action: 'restore',
      kind: 'completed',
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
    });

    expect(screen.getByText('cells.bulkRestore.status.restored')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'cells.bulkRestore.status.completed'})).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
  });

  it.each(['request-failed', 'partial', 'finished-unknown', 'failed', 'status-unknown'] as const)(
    'announces a %s restore as needing review with the shared restore error',
    kind => {
      renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
        id: 'restore-job',
        action: 'restore',
        kind,
        items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
        destinationPath: '',
      });

      expect(screen.getByText('cells.bulkRestore.status.needsReview')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('cells.restore.error');
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    },
  );

  it.each([
    ['processing', 'cells.bulkDelete.status.deleting'],
    ['completed', 'cells.bulkDelete.status.deleted'],
  ] as const)('titles a %s permanent delete and shows no destination line', (kind, title) => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'delete-job',
      action: 'permanentDelete',
      kind,
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
    });

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.queryByText(/^to /)).not.toBeInTheDocument();
  });

  it.each([
    ['request-failed', 'cells.bulkDelete.rejected'],
    ['failed', 'cells.bulkDelete.jobFailed'],
    ['finished-unknown', 'cells.bulkDelete.refreshFailed'],
    ['status-unknown', 'cells.bulkDelete.timedOut'],
    ['partial', 'cells.bulkDelete.stillVisible'],
  ] as const)('announces a %s permanent delete with its delete-specific message', (kind, message) => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'delete-job',
      action: 'permanentDelete',
      kind,
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
    });

    expect(screen.getByText('cells.bulkDelete.status.needsReview')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it.each([
    ['processing', 'cells.emptyBin.status.processing'],
    ['completed', 'cells.emptyBin.status.completed'],
  ] as const)('titles a %s empty-Bin action and lists no items or destination', (kind, title) => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'empty-bin',
      action: 'emptyBin',
      kind,
      items: [],
      destinationPath: '',
    });

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByText(/^to /)).not.toBeInTheDocument();
  });

  it.each([
    ['request-failed', 'cells.emptyBin.status.lookup-error'],
    ['partial', 'cells.emptyBin.status.partial'],
    ['failed', 'cells.emptyBin.status.failed'],
    ['status-unknown', 'cells.emptyBin.status.unknown'],
    ['finished-unknown', 'cells.emptyBin.refreshFailed'],
  ] as const)('announces a %s empty-Bin action with its existing message', (kind, message) => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'empty-bin',
      action: 'emptyBin',
      kind,
      items: [],
      destinationPath: '',
    });

    expect(screen.getByText('cells.emptyBin.status.needsReview')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it.each([
    ['request-failed', 'cells.bulkMove.requestFailed'],
    ['partial', 'cells.bulkMove.partialMoveWarning'],
    ['finished-unknown', 'cells.bulkMove.finishedUnknown'],
    ['failed', 'cells.bulkMove.allJobsFailed'],
    ['status-unknown', 'cells.bulkMove.statusLookupUnknown'],
  ] as const)('announces %s in the move status popup without showing progress', (kind, warning) => {
    const controller = createController();
    renderHost(controller, conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'move-job',
      kind,
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: 'Design reviews',
      action: 'move',
    });

    expect(screen.getByRole('alert')).toHaveTextContent(warning);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('mockup.pdf');
    expect(screen.getByRole('listitem')).not.toHaveTextContent(/failed/i);
  });

  it('offers a review button for a restore that needs review and runs its callback', async () => {
    const user = userEvent.setup();
    const onReview = jest.fn();
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'restore-job',
      action: 'restore',
      kind: 'status-unknown',
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
      onReview,
    });

    await user.click(screen.getByRole('button', {name: 'cells.bulkAction.refresh'}));

    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it('disables the review button and shows it is refreshing while the review runs', async () => {
    const user = userEvent.setup();
    const onReview = jest.fn();
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'restore-job',
      action: 'restore',
      kind: 'status-unknown',
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
      onReview,
      isReviewing: true,
    });

    const refreshingButton = screen.getByRole('button', {name: 'cells.bulkAction.refreshing'});
    expect(refreshingButton).toBeDisabled();
    await user.click(refreshingButton);

    expect(onReview).not.toHaveBeenCalled();
  });

  it.each(['processing', 'completed'] as const)('does not offer the review button while %s', kind => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'restore-job',
      action: 'restore',
      kind,
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: '',
      onReview: jest.fn(),
    });

    expect(screen.queryByRole('button', {name: 'cells.bulkAction.refresh'})).not.toBeInTheDocument();
  });

  it('does not offer the review button when the status has no review callback', () => {
    renderHost(createController(), conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'move-job',
      action: 'move',
      kind: 'partial',
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: 'Design reviews',
    });

    expect(screen.queryByRole('button', {name: 'cells.bulkAction.refresh'})).not.toBeInTheDocument();
  });

  it('keeps a dismissed pending move hidden across status updates without cancelling it', async () => {
    const user = userEvent.setup();
    const controller = createController();
    renderHost(controller, conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'move-job',
      kind: 'processing',
      items: [{id: 'file-1', name: 'mockup.pdf', isFolder: false}],
      destinationPath: 'Design reviews',
      action: 'move',
    });

    await user.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));
    expect(screen.queryByText('Moving 1 items')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: 'Poll move status'}));
    expect(screen.queryByText('Moving 1 items')).not.toBeInTheDocument();
    expect(controller.cancel).not.toHaveBeenCalled();
  });

  it('shows completion then resumes the upload status in the same popup after dismissal', async () => {
    const user = userEvent.setup();
    const controller = createController();
    renderHost(controller, conversationQualifiedId, true, true, translateMoveSummaryForTest, {
      id: 'move-job',
      kind: 'completed',
      items: [
        {id: 'folder-1', name: 'Design reviews', isFolder: true},
        {id: 'file-1', name: 'mockup.pdf', isFolder: false},
        {id: 'file-2', name: 'notes.txt', isFolder: false},
      ],
      destinationPath: 'Design reviews',
      action: 'move',
    });

    expect(screen.getByText('Moved 3 items')).toBeInTheDocument();
    expect(screen.getAllByText('cells.bulkMove.completed')).toHaveLength(3);
    const progress = screen.getByRole('progressbar', {name: 'cells.bulkMove.completed'});
    expect(progress).toHaveAttribute('aria-valuemin', '0');
    expect(progress).toHaveAttribute('aria-valuemax', '100');
    expect(progress).toHaveAttribute('aria-valuenow', '100');
    expect(document.querySelectorAll('[data-uie-name="shared-drive-upload-status-popup"]')).toHaveLength(1);
    await user.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));

    expect(await screen.findByText('report.pdf')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-uie-name="shared-drive-upload-status-popup"]')).toHaveLength(1);
  });

  it('does not render when direct upload is disabled', () => {
    renderHost(createController(), conversationQualifiedId, false);

    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).not.toBeInTheDocument();
  });

  it('opens when the upload controller reports a newly registered file', () => {
    const controller = createController();
    let state: UploadState | null = null;
    let notify: () => void = jest.fn();
    controller.snapshots.mockImplementation(scope => {
      return scope === conversationQualifiedId && state ? [state] : [];
    });
    controller.subscribe.mockImplementation(listener => {
      notify = listener;
      return jest.fn();
    });

    renderHost(controller, conversationQualifiedId);
    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).not.toBeInTheDocument();

    state = uploadState;
    act(() => {
      return notify();
    });

    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).toBeInTheDocument();
  });

  it('renders seven ordered files, aggregate header copy, and failed-row dismiss action', async () => {
    const user = userEvent.setup();
    const statuses: UploadState[] = [
      uploadState,
      {...uploadState, identity: {uploadId: 'upload-2'}, source: {...uploadSource, name: 'second.jpg'}},
      {...failedState, identity: {uploadId: 'upload-3'}},
      ...Array.from({length: 4}, (_, index) => {
        return {
          ...uploadedState,
          identity: {
            uploadId: `upload-${index + 4}`,
            resourceUuid: `resource-${index + 4}`,
            versionId: `version-${index + 4}`,
          },
          source: {...uploadSource, name: `uploaded-${index + 4}.txt`},
        };
      }),
    ];
    const controller = createController(statuses);
    const translateAggregate: Translate = (key, substitutions) => {
      if (key === 'cells.uploadStatus.uploadingItems') {
        return `Uploading ${substitutions?.count} items`;
      }
      if (key === 'cells.uploadStatus.cancelAll') {
        return 'Cancel all';
      }
      return translateForTest(key);
    };
    const view = renderHost(controller, conversationQualifiedId, true, true, translateAggregate);

    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));
    const rows = view.getAllByRole('listitem');
    expect(rows).toHaveLength(7);
    expect(view.getByText('Uploading 7 items')).toBeInTheDocument();
    expect(within(view.getByRole('group')).getByRole('button', {name: 'Cancel all'})).toBeInTheDocument();
    expect(
      Array.from(rows).map(row => {
        return row.querySelector('strong')?.textContent;
      }),
    ).toEqual([
      'report.pdf',
      'second.jpg',
      'report.pdf',
      'uploaded-4.txt',
      'uploaded-5.txt',
      'uploaded-6.txt',
      'uploaded-7.txt',
    ]);
    expect(within(rows[2]).getByRole('button', {name: 'cells.uploadStatus.closeAriaLabel'})).toBeInTheDocument();
  });

  it('collapses nested folder files and retries only failed children', async () => {
    const user = userEvent.setup();
    const controller = createController([
      {
        ...uploadedState,
        identity: {uploadId: 'upload-folder-1', resourceUuid: 'resource-1', versionId: 'version-1'},
        source: {...uploadSource, name: 'cover.jpg', relativePath: 'Marketing/cover.jpg'},
      },
      {
        ...failedState,
        identity: {uploadId: 'upload-folder-2'},
        source: {...uploadSource, name: 'logo.svg', relativePath: 'Marketing/Assets/logo.svg'},
      },
    ]);
    controller.retryUpload.mockResolvedValue(undefined);
    const translateFolder: Translate = (key, substitutions) => {
      if (key === 'cells.uploadStatus.failedFiles') {
        return `Couldn’t upload ${substitutions?.failed} of ${substitutions?.total} files`;
      }
      if (key === 'cells.uploadStatus.failedItems') {
        return 'Failed to upload items';
      }
      return translateForTest(key);
    };

    const view = renderHost(controller, conversationQualifiedId, true, true, translateFolder);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    const rows = view.getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText('Marketing')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Couldn’t upload 1 of 2 files')).toBeInTheDocument();

    await user.click(within(rows[0]).getByRole('button', {name: 'conversationFilePreviewErrorRetry'}));
    expect(controller.retryUpload).toHaveBeenCalledWith('upload-folder-2');
    expect(controller.retryUpload).not.toHaveBeenCalledWith('upload-folder-1');
  });

  it('keeps a folder uploading while a child fails and another child is active', async () => {
    const user = userEvent.setup();
    const controller = createController([
      {
        ...uploadedState,
        identity: {uploadId: 'upload-folder-uploaded', resourceUuid: 'resource-1', versionId: 'version-1'},
        source: {...uploadSource, relativePath: 'Marketing/cover.jpg'},
      },
      {
        ...failedState,
        identity: {uploadId: 'upload-folder-failed'},
        source: {...uploadSource, relativePath: 'Marketing/logo.svg'},
      },
      {
        ...uploadState,
        identity: {uploadId: 'upload-folder-active'},
        source: {...uploadSource, relativePath: 'Marketing/hero.jpg'},
      },
    ]);
    const translateFolder: Translate = (key, substitutions) => {
      if (key === 'cells.uploadStatus.uploadingFiles') {
        return `Uploading ${substitutions?.uploaded} of ${substitutions?.total} files…`;
      }
      return translateForTest(key);
    };

    const view = renderHost(controller, conversationQualifiedId, true, true, translateFolder);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    const row = view.getByRole('listitem', {hidden: true});
    expect(within(row).getByText('Uploading 1 of 3 files…')).toBeInTheDocument();
    expect(within(row).getByRole('button', {name: 'conversationAssetUploadCancel'})).toBeInTheDocument();
    expect(within(row).queryByRole('button', {name: 'fileCardDefaultCloseButtonLabel'})).not.toBeInTheDocument();
  });

  it('cancels only cancellable children in a mixed folder', async () => {
    const user = userEvent.setup();
    const controller = createController([
      {
        ...uploadedState,
        identity: {uploadId: 'completed-child', resourceUuid: 'resource-1', versionId: 'version-1'},
        source: {...uploadSource, relativePath: 'Marketing/completed.pdf'},
      },
      {
        ...failedState,
        identity: {uploadId: 'failed-child'},
        source: {...uploadSource, relativePath: 'Marketing/failed.pdf'},
      },
      {
        ...uploadState,
        identity: {uploadId: 'active-child'},
        source: {...uploadSource, relativePath: 'Marketing/active.pdf'},
      },
      {
        ...queuedState,
        identity: {uploadId: 'queued-child'},
        source: {...uploadSource, relativePath: 'Marketing/queued.pdf'},
      },
    ]);
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    await user.click(
      within(view.getByRole('listitem', {hidden: true})).getByRole('button', {
        name: 'conversationAssetUploadCancel',
      }),
    );

    expect(controller.cancel).toHaveBeenCalledTimes(2);
    expect(controller.cancel).toHaveBeenNthCalledWith(1, 'active-child');
    expect(controller.cancel).toHaveBeenNthCalledWith(2, 'queued-child');
  });

  it.each([
    ['uploading', uploadState],
    ['uploaded', uploadedState],
    ['failed', failedState],
  ])('hides a %s upload on the Messages tab and shows it again on the Files tab', (_kind, state) => {
    const controller = createController(state);
    const view = renderHost(controller, conversationQualifiedId);

    expect(view.getByRole('status')).toBeInTheDocument();

    view.rerender(
      <SharedDriveUploadStatusPopupHost
        controller={controller}
        conversationQualifiedId={conversationQualifiedId}
        isEnabled
        isFileTabActive={false}
      />,
    );

    expect(view.queryByRole('status')).not.toBeInTheDocument();

    view.rerender(
      <SharedDriveUploadStatusPopupHost
        controller={controller}
        conversationQualifiedId={conversationQualifiedId}
        isEnabled
        isFileTabActive
      />,
    );

    expect(view.getByRole('status')).toBeInTheDocument();
    expect(controller.snapshots).toHaveBeenCalledWith(conversationQualifiedId);
  });

  it('keeps other status rows visible while row cancellation is pending', async () => {
    const user = userEvent.setup();
    const controller = createController();
    const cancellationCompletion = Promise.withResolvers<void>();
    controller.cancel.mockReturnValue(cancellationCompletion.promise);

    const view = renderHost(controller, conversationQualifiedId);
    const cancel = within(view.getByRole('group')).getByRole('button', {
      name: 'conversationAssetUploadCancel',
    });
    await user.click(cancel);

    expect(controller.cancel).toHaveBeenCalledWith('upload-1');
    expect(view.queryByRole('status')).toBeInTheDocument();
    expect(view.queryByRole('status')).toBeInTheDocument();

    await act(async () => {
      cancellationCompletion.resolve();
    });
  });

  it('marks a row pending before invoking its deferred cancellation', async () => {
    const controller = createController();
    const cancellationCompletion = Promise.withResolvers<void>();
    controller.cancel.mockReturnValue(cancellationCompletion.promise);

    const view = renderHost(controller, conversationQualifiedId);
    const cancel = within(view.getByRole('group')).getByRole('button', {
      name: 'conversationAssetUploadCancel',
    });
    fireEvent.click(cancel);

    expect(cancel).toBeDisabled();
    expect(controller.cancel).not.toHaveBeenCalled();

    await waitFor(() => {
      return expect(controller.cancel).toHaveBeenCalledWith('upload-1');
    });
    await act(async () => {
      cancellationCompletion.resolve();
    });
    await waitFor(() => {
      return expect(cancel).not.toBeDisabled();
    });
  });

  it('keeps each row cancel disabled until its own batch cancellation settles', async () => {
    const user = userEvent.setup();
    const secondUploadState = {...uploadState, identity: {...uploadState.identity, uploadId: 'upload-2'}};
    let rejectFirst: () => void = () => {
      return undefined;
    };
    let resolveSecond: () => void = () => {
      return undefined;
    };
    const controller = createController([uploadState, secondUploadState]);
    controller.cancel.mockImplementation(uploadId => {
      return new Promise<void>((resolve, reject) => {
        if (uploadId === 'upload-1') {
          rejectFirst = () => {
            return reject(new Error('first cancellation failed'));
          };
        } else {
          resolveSecond = resolve;
        }
      });
    });
    const view = renderHost(controller, conversationQualifiedId);

    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));
    await user.click(
      within(view.getByRole('group')).getByRole('button', {
        name: 'cells.uploadStatus.cancelAll',
      }),
    );
    const rowCancels = view.getAllByRole('listitem').map(row => {
      return within(row).getByRole('button', {name: 'conversationAssetUploadCancel'});
    });
    expect(rowCancels).toHaveLength(2);
    expect(rowCancels[0]).toBeDisabled();
    expect(rowCancels[1]).toBeDisabled();

    rejectFirst();
    await waitFor(() => {
      return expect(rowCancels[0]).not.toBeDisabled();
    });
    expect(rowCancels[1]).toBeDisabled();

    resolveSecond();
    await waitFor(() => {
      return expect(rowCancels[1]).not.toBeDisabled();
    });
  });

  it('keeps the popup visible when row cancellation fails', async () => {
    const user = userEvent.setup();
    const controller = createController();
    controller.cancel.mockRejectedValue(new Error('cancellation failed'));

    const view = renderHost(controller, conversationQualifiedId);
    const cancel = within(view.getByRole('group')).getByRole('button', {
      name: 'conversationAssetUploadCancel',
    });
    await user.click(cancel);

    expect(controller.cancel).toHaveBeenCalledWith('upload-1');
    await waitFor(() => {
      return expect(view.queryByRole('status')).toBeInTheDocument();
    });
  });

  it('dismisses a successful upload from the header close action', async () => {
    const user = userEvent.setup();
    const controller = createController(uploadedState);
    const view = renderHost(controller, conversationQualifiedId);

    const close = within(view.getByRole('group')).getByRole('button', {
      name: 'cells.uploadStatus.closeAriaLabel',
    });
    expect(close).toHaveTextContent('fileCardDefaultCloseButtonLabel');

    await user.click(close);

    expect(view.queryByRole('status')).not.toBeInTheDocument();
    expect(controller.dismiss).toHaveBeenCalledWith(conversationQualifiedId, 'upload-1');
  });

  it('keeps a dismissed successful upload hidden after the popup is remounted', async () => {
    const user = userEvent.setup();
    const controller = createController(uploadedState);
    const firstRender = renderHost(controller, conversationQualifiedId);
    const close = within(firstRender.getByRole('group')).getByRole('button', {
      name: 'cells.uploadStatus.closeAriaLabel',
    });

    await user.click(close);
    expect(controller.dismiss).toHaveBeenCalledWith(conversationQualifiedId, 'upload-1');
    firstRender.unmount();
    renderHost(controller, conversationQualifiedId);

    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).not.toBeInTheDocument();
  });

  it('shows a new upload of a previously dismissed folder', async () => {
    const user = userEvent.setup();
    let states: readonly UploadState[] = [
      {
        ...uploadedState,
        identity: {uploadId: 'first-marketing-upload', resourceUuid: 'resource-1', versionId: 'version-1'},
        source: {...uploadSource, relativePath: 'Marketing/report.pdf'},
      },
    ];
    let notify: () => void = jest.fn();
    const dismissedUploadIds = new Set<string>();
    const queriedUploadIds: string[] = [];
    const controller = createController(states);
    controller.snapshots.mockImplementation(scope => {
      return scope === conversationQualifiedId ? states : [];
    });
    controller.dismiss.mockImplementation((scope, uploadId) => {
      if (scope === conversationQualifiedId) {
        dismissedUploadIds.add(uploadId);
      }
    });
    controller.isDismissed.mockImplementation((scope, uploadId) => {
      queriedUploadIds.push(uploadId);
      return scope === conversationQualifiedId && dismissedUploadIds.has(uploadId);
    });
    controller.subscribe.mockImplementation(listener => {
      notify = listener;
      return jest.fn();
    });
    const view = renderHost(controller, conversationQualifiedId);

    await user.click(
      within(view.getByRole('group')).getByRole('button', {
        name: 'cells.uploadStatus.closeAriaLabel',
      }),
    );
    expect(controller.dismiss).toHaveBeenCalledWith(conversationQualifiedId, 'folder:first-marketing-upload');

    states = [
      {
        ...uploadedState,
        identity: {uploadId: 'second-marketing-upload', resourceUuid: 'resource-2', versionId: 'version-2'},
        source: {...uploadSource, relativePath: 'Marketing/report.pdf'},
      },
    ];
    act(() => {
      return notify();
    });

    expect(view.getByRole('status')).toBeInTheDocument();
    expect(queriedUploadIds).toContain('folder:second-marketing-upload');
    expect(dismissedUploadIds).toEqual(new Set(['folder:first-marketing-upload']));
    expect(controller.dismiss).toHaveBeenCalledTimes(1);
  });

  it('does not show close for a failed upload because retry is still actionable', () => {
    const controller = createController(failedState);
    const view = renderHost(controller, conversationQualifiedId);

    expect(view.queryByRole('button', {name: 'cells.uploadStatus.closeAriaLabel'})).not.toBeInTheDocument();
  });

  it('does not show close when the latest upload succeeded but another upload is still actionable', () => {
    const controller = createController(uploadedState);
    const secondUploadedState = {
      ...uploadedState,
      identity: {...uploadedState.identity, uploadId: 'upload-2'},
    };
    controller.snapshots.mockImplementation(scope => {
      return scope === conversationQualifiedId ? [failedState, secondUploadedState] : [];
    });

    const view = renderHost(controller, conversationQualifiedId);

    expect(view.getByText('cells.uploadStatus.failedItems')).toBeInTheDocument();
    expect(view.queryByRole('button', {name: 'cells.uploadStatus.closeAriaLabel'})).not.toBeInTheDocument();
  });

  it('calls retry for a failed upload and prevents duplicate retries for the same row', async () => {
    const user = userEvent.setup();
    const controller = createController(failedState);
    const retryCompletion = Promise.withResolvers<void>();
    controller.retryUpload.mockReturnValue(retryCompletion.promise);
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    const retry = view.getByRole('button', {name: 'conversationFilePreviewErrorRetry'});
    await user.click(retry);
    await user.click(retry);

    expect(controller.retryUpload).toHaveBeenCalledTimes(1);
    expect(controller.retryUpload).toHaveBeenCalledWith('upload-1');
    expect(retry).toBeDisabled();

    await act(async () => {
      retryCompletion.resolve();
    });
  });

  it('tracks retry state independently for failed rows', async () => {
    const user = userEvent.setup();
    const secondFailedState = {
      ...failedState,
      identity: {uploadId: 'upload-2'},
      source: {...failedState.source, name: 'second-report.pdf'},
    };
    const controller = createController([failedState, secondFailedState]);
    const retrySettlements = new Map<string, {resolve: () => void; reject: (reason?: unknown) => void}>();
    controller.retryUpload.mockImplementation(uploadId => {
      return new Promise<void>((resolve, reject) => {
        retrySettlements.set(uploadId, {resolve, reject});
      });
    });
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    const retryButtons = view.getAllByRole('listitem').map(row => {
      return within(row).getByRole('button', {name: 'conversationFilePreviewErrorRetry'});
    });
    await user.click(retryButtons[0]);
    await user.click(retryButtons[1]);

    expect(controller.retryUpload).toHaveBeenNthCalledWith(1, 'upload-1');
    expect(controller.retryUpload).toHaveBeenNthCalledWith(2, 'upload-2');
    expect(retryButtons[0]).toBeDisabled();
    expect(retryButtons[1]).toBeDisabled();

    retrySettlements.get('upload-1')?.resolve();
    await waitFor(() => {
      return expect(retryButtons[0]).not.toBeDisabled();
    });
    expect(retryButtons[1]).toBeDisabled();

    retrySettlements.get('upload-2')?.reject(new Error('retry failed'));
    await waitFor(() => {
      return expect(retryButtons[1]).not.toBeDisabled();
    });
  });

  it('keeps retry available when a retry fails', async () => {
    const user = userEvent.setup();
    const controller = createController(failedState);
    controller.retryUpload.mockRejectedValue(new Error('retry failed'));
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    await user.click(view.getByRole('button', {name: 'conversationFilePreviewErrorRetry'}));

    await waitFor(() => {
      return expect(view.getByRole('button', {name: 'conversationFilePreviewErrorRetry'})).not.toBeDisabled();
    });
  });

  it('retries publication when the upload succeeded but promotion failed', async () => {
    const user = userEvent.setup();
    const controller = createController(publishFailedState);
    controller.retryPublish.mockResolvedValue(undefined);
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    await user.click(view.getByRole('button', {name: 'conversationFilePreviewErrorRetry'}));

    expect(controller.retryPublish).toHaveBeenCalledWith('upload-1');
    expect(controller.retryUpload).not.toHaveBeenCalled();
  });

  it('uses the correct retry action for each failed child in a folder', async () => {
    const user = userEvent.setup();
    const controller = createController([
      {
        ...failedState,
        identity: {uploadId: 'upload-failed-child'},
        source: {...uploadSource, relativePath: 'Marketing/upload-failed.pdf'},
      },
      {
        ...publishFailedState,
        identity: {uploadId: 'publish-failed-child', resourceUuid: 'resource-2', versionId: 'version-2'},
        source: {...uploadSource, relativePath: 'Marketing/publish-failed.pdf'},
      },
      {
        ...uploadedState,
        identity: {uploadId: 'completed-child', resourceUuid: 'resource-3', versionId: 'version-3'},
        source: {...uploadSource, relativePath: 'Marketing/completed.pdf'},
      },
    ]);
    controller.retryUpload.mockResolvedValue(undefined);
    controller.retryPublish.mockResolvedValue(undefined);
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    await user.click(view.getByRole('button', {name: 'conversationFilePreviewErrorRetry'}));

    expect(controller.retryUpload).toHaveBeenCalledTimes(1);
    expect(controller.retryUpload).toHaveBeenCalledWith('upload-failed-child');
    expect(controller.retryPublish).toHaveBeenCalledTimes(1);
    expect(controller.retryPublish).toHaveBeenCalledWith('publish-failed-child');
  });

  it('renders every incremental progress update before completion', () => {
    const controller = createController(uploadState);
    let state: UploadState = uploadState;
    let notify: () => void = jest.fn();
    controller.snapshots.mockImplementation(scope => {
      return scope === conversationQualifiedId ? [state] : [];
    });
    controller.subscribe.mockImplementation(listener => {
      notify = listener;
      return jest.fn();
    });

    renderHost(controller, conversationQualifiedId);
    const progress = screen.getByRole('progressbar', {name: 'report.pdf'});
    const indeterminateClassName = progress.className;
    let determinateClassName: string | undefined;

    for (const [index, nextProgress] of [0.1, 0.45, 0.8].entries()) {
      state = {...uploadState, progress: nextProgress};
      act(() => {
        return notify();
      });
      expect(document.querySelectorAll('[data-uie-name="shared-drive-upload-status-popup"]')).toHaveLength(1);
      expect(screen.getAllByRole('progressbar')).toHaveLength(1);
      const decorativeIcon = screen
        .getByRole('listitem', {hidden: true})
        .querySelector('[data-uie-name="shared-drive-upload-uploading"]');
      expect(decorativeIcon).toHaveAttribute('aria-hidden', 'true');
      expect(screen.getByRole('progressbar', {name: 'report.pdf'})).toBe(progress);
      expect(progress).toHaveAttribute('aria-valuenow', `${nextProgress * 100}`);
      expect(progress).toHaveStyle({transform: `scaleX(${nextProgress})`});
      if (index === 0) {
        determinateClassName = progress.className;
        expect(progress).not.toHaveClass(indeterminateClassName);
      } else {
        expect(progress.className).toBe(determinateClassName);
      }
    }
  });

  it('shows the uploading status when retry updates the upload lifecycle', async () => {
    const user = userEvent.setup();
    const controller = createController(failedState);
    let state: UploadState = failedState;
    let notify: () => void = jest.fn();
    controller.snapshots.mockImplementation(scope => {
      return scope === conversationQualifiedId ? [state] : [];
    });
    controller.subscribe.mockImplementation(listener => {
      notify = listener;
      return jest.fn();
    });
    controller.retryUpload.mockImplementation(async () => {
      state = uploadState;
      act(() => {
        return notify();
      });
    });
    const view = renderHost(controller, conversationQualifiedId);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    await user.click(view.getByRole('button', {name: 'conversationFilePreviewErrorRetry'}));

    expect(view.getByText('cells.uploadStatus.uploading')).toBeInTheDocument();
  });

  it('formats the source size in the expanded status copy', async () => {
    const user = userEvent.setup();
    const controller = createController();
    const translate = (key: string, substitutions?: Record<string, string | number>): string => {
      return substitutions?.size ? `${key} ${substitutions.size}` : key;
    };

    const view = renderHost(controller, conversationQualifiedId, true, true, translate);
    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    expect(view.getByText('cells.uploadStatus.uploadingSize 4 B')).toBeInTheDocument();
  });

  it('uses queued copy for queued uploads', async () => {
    const user = userEvent.setup();
    const controller = createController(queuedState);
    const translate = (key: string, substitutions?: Record<string, string | number>): string => {
      if (substitutions?.name) {
        return `${key} ${substitutions.name}`;
      }
      if (substitutions?.size) {
        return `${key} ${substitutions.size}`;
      }
      return key;
    };

    const view = renderHost(controller, conversationQualifiedId, true, true, translate);

    expect(view.getByText('cells.uploadStatus.queued report.pdf')).toBeInTheDocument();

    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));

    expect(view.getByText('cells.uploadStatus.queuedSize 4 B')).toBeInTheDocument();
    expect(view.queryByText('cells.uploadStatus.uploadingSize 4 B')).not.toBeInTheDocument();
  });

  it('keeps the collapsed state when the upload lifecycle changes', () => {
    const controller = createController();
    let state: UploadState = uploadState;
    let notify: () => void = jest.fn();
    controller.snapshots.mockImplementation(scope => {
      return scope === conversationQualifiedId ? [state] : [];
    });
    controller.subscribe.mockImplementation(listener => {
      notify = listener;
      return jest.fn();
    });

    renderHost(controller, conversationQualifiedId);
    expect(screen.getByRole('button', {name: 'cells.uploadStatus.expand'})).toHaveAttribute('aria-expanded', 'false');

    state = uploadedState;
    act(() => {
      return notify();
    });

    expect(screen.getByText('cells.uploadStatus.uploaded')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'cells.uploadStatus.expand'})).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('listitem', {hidden: true})).not.toBeVisible();
  });

  it('preserves the expanded state while switching tabs', async () => {
    const user = userEvent.setup();
    const controller = createController();
    const view = renderHost(controller, conversationQualifiedId);

    await user.click(view.getByRole('button', {name: 'cells.uploadStatus.expand'}));
    expect(view.getByRole('listitem', {hidden: true})).toBeVisible();

    view.rerender(
      <SharedDriveUploadStatusPopupHost
        controller={controller}
        conversationQualifiedId={conversationQualifiedId}
        isEnabled
        isFileTabActive={false}
      />,
    );
    expect(view.queryByRole('status')).not.toBeInTheDocument();

    view.rerender(
      <SharedDriveUploadStatusPopupHost
        controller={controller}
        conversationQualifiedId={conversationQualifiedId}
        isEnabled
        isFileTabActive
      />,
    );

    expect(view.getByRole('button', {name: 'cells.uploadStatus.collapse'})).toHaveAttribute('aria-expanded', 'true');
    expect(view.getByRole('listitem', {hidden: true})).toBeVisible();
  });

  it('does not show an upload from another conversation', () => {
    const controller = createController();

    renderHost(controller, otherConversationQualifiedId);

    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).not.toBeInTheDocument();
    expect(controller.snapshots).toHaveBeenCalledWith(otherConversationQualifiedId);
  });

  it('does not render the previous conversation upload while switching conversations', () => {
    const controller = createController();
    const view = renderHost(controller, conversationQualifiedId);

    expect(view.getByRole('status')).toBeInTheDocument();

    view.rerender(
      <SharedDriveUploadStatusPopupHost
        controller={controller}
        conversationQualifiedId={otherConversationQualifiedId}
        isEnabled
        isFileTabActive
      />,
    );

    expect(view.queryByText('Uploading report.pdf')).not.toBeInTheDocument();
    expect(view.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows the same upload after the host is remounted for the conversation', () => {
    const controller = createController();

    const firstRender = renderHost(controller, conversationQualifiedId);
    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).toBeInTheDocument();

    firstRender.unmount();
    renderHost(controller, conversationQualifiedId);

    expect(document.querySelector('[data-uie-name="shared-drive-upload-status-popup"]')).toBeInTheDocument();
  });

  it('keeps bulk statuses with their conversations when switching between them', async () => {
    const user = userEvent.setup();
    const controller = createController([]);
    const firstStatus: TestMoveStatus = {
      id: 'first-move',
      conversationQualifiedId,
      action: 'move',
      kind: 'processing',
      items: [{id: 'first-file', name: 'first.txt', isFolder: false}],
      destinationPath: 'First folder',
    };
    const secondStatus: TestMoveStatus = {
      ...firstStatus,
      id: 'second-move',
      conversationQualifiedId: otherConversationQualifiedId,
      items: [{id: 'second-file', name: 'second.txt', isFolder: false}],
      destinationPath: 'Second folder',
    };
    const host = (scope: string): ReactElement => {
      return (
        <SharedDriveUploadStatusProvider initialMoveStatus={Maybe.just(firstStatus)}>
          <MoveStatusPollControl status={secondStatus} />
          <SharedDriveUploadStatusPopupHost
            controller={controller}
            conversationQualifiedId={scope}
            isEnabled
            isFileTabActive
          />
        </SharedDriveUploadStatusProvider>
      );
    };
    const view = render(host(conversationQualifiedId), {
      wrapper: createRootProviderWrapperForTest(
        createRootContextValueForTest({translate: translateMoveSummaryForTest}),
      ),
    });

    expect(screen.getByText('first.txt')).toBeInTheDocument();
    view.rerender(host(otherConversationQualifiedId));
    expect(screen.queryByText('first.txt')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Poll move status'}));
    expect(screen.getByText('second.txt')).toBeInTheDocument();
    view.rerender(host(conversationQualifiedId));
    expect(screen.getByText('first.txt')).toBeInTheDocument();
    expect(screen.queryByText('second.txt')).not.toBeInTheDocument();
  });
});
