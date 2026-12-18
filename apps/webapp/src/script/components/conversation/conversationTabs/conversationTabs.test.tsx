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
import 'core-js/full/reflect';

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/reactCleanupTestSetup';
import '../../../../../test/vitest/reactActTestSetup';
import '@testing-library/jest-dom/vitest';

import {describe, expect, it, type MockedFunction, vi} from 'vitest';
import {useState, type ReactElement} from 'react';

import {act, render, type RenderResult} from '@testing-library/react';
import {THEME_ID, ThemeProvider, themes} from '../../../uiKit/identity/theme/theme';
import {Maybe} from 'true-myth';

import type {UploadState} from '../../../repositories/cells/upload/lifecycle';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';

import type {SharedDriveUploadController} from '../conversationCells/sharedDriveUploadController';
import type {DismissedUpload} from '../conversationCells/sharedDriveUploadStatus';

import {ConversationTabs} from './conversationTabs';
import {SharedDriveUploadStatusProvider} from '../conversationCells/sharedDriveUploadStatusContext';

const conversationQualifiedId = {id: 'conversation', domain: 'example.com'};
const conversationQualifiedIdString = 'conversation@example.com';
const uploadSource = {blob: new Blob(['data']), name: 'report.pdf', contentType: 'application/pdf', size: 4};
const uploadingState: UploadState = {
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

type TestController = SharedDriveUploadController & {
  snapshots: MockedFunction<SharedDriveUploadController['snapshots']>;
  subscribe: MockedFunction<SharedDriveUploadController['subscribe']>;
};

type CreateControllerResult = {controller: TestController; setState: (nextState: UploadState | null) => void};
const createController = (state: UploadState | null = null): CreateControllerResult => {
  let currentState = state;
  let notify: () => void = () => {
    return undefined;
  };
  const controller: TestController = {
    snapshots: vi.fn(scope => {
      return scope === conversationQualifiedIdString && currentState ? [currentState] : [];
    }),
    subscribe: vi.fn(listener => {
      notify = listener;
      return vi.fn();
    }),
    upload: vi.fn(),
    updateRefresh: vi.fn(),
    cancel: vi.fn(),
    retryUpload: vi.fn(),
    retryPublish: vi.fn(),
    discard: vi.fn(),
    retryDiscard: vi.fn(),
  };

  return {
    controller,
    setState: (nextState: UploadState | null) => {
      currentState = nextState;
      notify();
    },
  };
};

const renderTabs = (
  controller: SharedDriveUploadController,
  isUploadStatusIndicatorEnabled = true,
  dismissedUpload: Maybe<DismissedUpload> = Maybe.nothing<DismissedUpload>(),
  onIndexChange: (index: number) => void = vi.fn(),
  activeTabIndex = 0,
  themeId = THEME_ID.DEFAULT,
): RenderResult => {
  return render(
    <ThemeProvider theme={themes[themeId]}>
      <SharedDriveUploadStatusProvider initialDismissedUpload={dismissedUpload}>
        <ConversationTabs
          activeTabIndex={activeTabIndex}
          onIndexChange={onIndexChange}
          conversationQualifiedId={conversationQualifiedId}
          sharedDriveUploadController={controller}
          isUploadStatusIndicatorEnabled={isUploadStatusIndicatorEnabled}
        />
      </SharedDriveUploadStatusProvider>
    </ThemeProvider>,
    {
      wrapper: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
        }),
      ),
    },
  );
};

describe('ConversationTabs', () => {
  it.each([THEME_ID.LIGHT, THEME_ID.DARK])('restores a direct Files link in %s theme', themeId => {
    const previousHash = window.location.hash;
    window.location.hash = '#/conversation/conversation/example.com/files';
    const {controller} = createController();
    const StatefulTabs = (): ReactElement => {
      const [activeTabIndex, setActiveTabIndex] = useState(0);

      return (
        <ConversationTabs
          activeTabIndex={activeTabIndex}
          onIndexChange={setActiveTabIndex}
          conversationQualifiedId={conversationQualifiedId}
          sharedDriveUploadController={controller}
          isUploadStatusIndicatorEnabled
        />
      );
    };
    const view = render(
      <ThemeProvider theme={themes[themeId]}>
        <SharedDriveUploadStatusProvider>
          <StatefulTabs />
        </SharedDriveUploadStatusProvider>
      </ThemeProvider>,
      {
        wrapper: createRootProviderWrapperForTest(
          createRootContextValueForTest({
            translate: translateForTest,
          }),
        ),
      },
    );

    const filesTab = view.getByRole('tab', {name: 'conversationDetailsActionCellsTitle'});
    expect(filesTab).toHaveAttribute('aria-selected', 'true');
    expect(filesTab).toHaveAttribute('aria-controls', 'conversation-tabpanel-files');
    filesTab.focus();
    expect(filesTab).toHaveFocus();
    expect(view.getByRole('tab', {name: 'cells.tableRow.conversationName'})).toHaveAttribute('aria-selected', 'false');

    act(() => {
      window.location.hash = '#/conversation/conversation/example.com';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(view.getByRole('tab', {name: 'cells.tableRow.conversationName'})).toHaveAttribute('aria-selected', 'true');
    window.location.hash = previousHash;
  });

  it('does not render a shared drive upload icon when there is no file upload', () => {
    const {controller} = createController();
    const view = renderTabs(controller);

    expect(view.queryByTestId('shared-drive-tab-upload-uploading')).not.toBeInTheDocument();
    expect(view.queryByTestId('shared-drive-tab-upload-completed')).not.toBeInTheDocument();
    expect(view.queryByRole('status')).not.toBeInTheDocument();
  });

  it('renders a moving shared drive upload indicator while a file is uploading', () => {
    const {controller} = createController(uploadingState);
    const view = renderTabs(controller);

    expect(view.getByTestId('shared-drive-tab-upload-uploading')).toHaveClass(
      'conversation-tabs__upload-status-icon--uploading',
    );
    expect(view.getByRole('status')).toHaveTextContent('cells.uploadStatus.uploading');
    expect(view.queryByTestId('shared-drive-tab-upload-completed')).not.toBeInTheDocument();
  });

  it('announces queued uploads without saying they are uploading', () => {
    const {controller} = createController(queuedState);
    const view = renderTabs(controller);

    expect(view.getByTestId('shared-drive-tab-upload-uploading')).toHaveClass(
      'conversation-tabs__upload-status-icon--uploading',
    );
    expect(view.getByRole('status')).toHaveTextContent('cells.uploadStatus.queued');
  });

  it('updates the shared drive tab icon as the upload status changes', () => {
    const {controller, setState} = createController(uploadingState);
    const view = renderTabs(controller);

    expect(view.getByTestId('shared-drive-tab-upload-uploading')).toBeInTheDocument();

    act(() => {
      return setState(uploadedState);
    });

    expect(view.queryByTestId('shared-drive-tab-upload-uploading')).not.toBeInTheDocument();
    const completedIcon = view.getByTestId('shared-drive-tab-upload-completed');
    expect(completedIcon).toBeInTheDocument();
    expect(view.getByRole('status')).toHaveTextContent('cells.uploadStatus.uploaded');
  });

  it('renders the completion icon for failed uploads', () => {
    const {controller} = createController(failedState);
    const view = renderTabs(controller);

    expect(view.getByTestId('shared-drive-tab-upload-completed')).toBeInTheDocument();
    expect(view.getByRole('status')).toHaveTextContent('cells.uploadStatus.failed');
    expect(view.queryByTestId('shared-drive-tab-upload-uploading')).not.toBeInTheDocument();
  });

  it('does not render a dismissed shared drive upload indicator', () => {
    const {controller} = createController(uploadedState);
    const view = renderTabs(
      controller,
      true,
      Maybe.just({conversationQualifiedId: conversationQualifiedIdString, uploadId: 'upload-1'}),
    );

    expect(view.queryByTestId('shared-drive-tab-upload-completed')).not.toBeInTheDocument();
    expect(view.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not render a shared drive upload icon when the indicator is disabled', () => {
    const {controller} = createController(uploadingState);
    const view = renderTabs(controller, false);

    expect(view.queryByTestId('shared-drive-tab-upload-uploading')).not.toBeInTheDocument();
    expect(view.queryByTestId('shared-drive-tab-upload-completed')).not.toBeInTheDocument();
    expect(view.queryByRole('status')).not.toBeInTheDocument();
  });
});
