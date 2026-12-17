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

import '../../../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {toBeDisabled, toBeEnabled, toBeInTheDocument, toHaveTextContent} from '@testing-library/jest-dom/matchers';
import type {ReactElement} from 'react';

import {act, render, screen, waitFor, type RenderResult} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';

import {StyledApp} from '../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../uiKit/identity/theme/theme';
import {JobsTaskStatus, type RestNode} from 'cells-sdk-ts';

import {
  CellsSelfUserDriveRoleProvider,
  CELLS_SELF_USER_DRIVE_ROLE,
} from '../../common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import type {CellsRepository} from '../../../../../repositories/cells/cellsRepository';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../../util/test/translateForTest';

import {SharedDriveUploadStatusPopupHost} from '../../sharedDriveUploadStatusPopupHost';
import {SharedDriveUploadStatusProvider} from '../../sharedDriveUploadStatusContext';
import type {SharedDriveUploadController} from '../../sharedDriveUploadController';

import {CellsEmptyBinAction} from './cellsEmptyBinAction';

const uploadStatusController = {
  snapshots: () => {
    return [];
  },
  subscribe: () => {
    return () => {
      return undefined;
    };
  },
} as unknown as SharedDriveUploadController;

const conversationQualifiedId = {id: 'shared-drive', domain: 'wire.com'};

const createRepository = (overrides: Partial<CellsRepository> = {}): CellsRepository => {
  return {
    lookupNodeByPath: vi.fn().mockResolvedValue({
      Path: 'shared-drive@wire.com/recycle_bin',
      Type: 'COLLECTION',
      Uuid: 'bin-folder-uuid',
    }),
    deleteNodes: vi.fn().mockResolvedValue({Status: 'Performed'}),
    getBackgroundActionInfo: vi.fn(),
    ...overrides,
  } as unknown as CellsRepository;
};

interface EmptyBinTreeProps {
  readonly showAction?: boolean;
  readonly cellsRepository: CellsRepository;
  readonly role: typeof CELLS_SELF_USER_DRIVE_ROLE.EDITOR | typeof CELLS_SELF_USER_DRIVE_ROLE.VIEWER;
  readonly getCurrentCellsPath: () => string;
  readonly onRefreshAfterEmptyBinOutcome: () => Promise<boolean>;
  readonly onEmptyBinSubmitted: () => void;
  readonly onInProgressChange: (isInProgress: boolean) => void;
}

const createEmptyBinTree = ({
  showAction = true,
  cellsRepository,
  role,
  getCurrentCellsPath,
  onRefreshAfterEmptyBinOutcome,
  onEmptyBinSubmitted,
  onInProgressChange,
}: EmptyBinTreeProps): ReactElement => {
  return (
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <SharedDriveUploadStatusProvider>
        <CellsSelfUserDriveRoleProvider selfUserDriveRole={role}>
          {showAction && (
            <CellsEmptyBinAction
              cellsRepository={cellsRepository}
              conversationQualifiedId={conversationQualifiedId}
              getCurrentCellsPath={getCurrentCellsPath}
              onRefreshAfterEmptyBinOutcome={onRefreshAfterEmptyBinOutcome}
              onEmptyBinSubmitted={onEmptyBinSubmitted}
              onInProgressChange={onInProgressChange}
            />
          )}
        </CellsSelfUserDriveRoleProvider>
        <SharedDriveUploadStatusPopupHost
          controller={uploadStatusController}
          conversationQualifiedId={`${conversationQualifiedId.id}@${conversationQualifiedId.domain}`}
          isEnabled
          isFileTabActive
        />
      </SharedDriveUploadStatusProvider>
    </StyledApp>
  );
};

const renderEmptyBinAction = (
  cellsRepository: CellsRepository,
  {
    role = CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
    clock,
    getCurrentCellsPath = () => {
      return 'recycle_bin';
    },
    onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true),
    onEmptyBinSubmitted = vi.fn(),
    onInProgressChange = vi.fn(),
  }: {
    role?: typeof CELLS_SELF_USER_DRIVE_ROLE.EDITOR | typeof CELLS_SELF_USER_DRIVE_ROLE.VIEWER;
    clock?: ReturnType<typeof createDeterministicClock>;
    getCurrentCellsPath?: () => string;
    onRefreshAfterEmptyBinOutcome?: () => Promise<boolean>;
    onEmptyBinSubmitted?: () => void;
    onInProgressChange?: (isInProgress: boolean) => void;
  } = {},
): RenderResult => {
  const rootContext = createRootContextValueForTest({
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
    translate: translateForTest,
    clock,
  });
  const wrapper = createRootProviderWrapperForTest(rootContext);

  return render(
    createEmptyBinTree({
      cellsRepository,
      role,
      getCurrentCellsPath,
      onRefreshAfterEmptyBinOutcome,
      onEmptyBinSubmitted,
      onInProgressChange,
    }),
    {wrapper},
  );
};

expect.extend({toBeDisabled, toBeEnabled, toBeInTheDocument, toHaveTextContent} as unknown as Parameters<
  typeof expect.extend
>[0]);

describe('CellsEmptyBinAction', () => {
  it('shows confirmation without a startup feature opt-in and cancel sends no request', async () => {
    const user = userEvent.setup();
    const cellsRepository = createRepository();
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    const onEmptyBinSubmitted = vi.fn();
    renderEmptyBinAction(cellsRepository, {onRefreshAfterEmptyBinOutcome, onEmptyBinSubmitted});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));

    expect(screen.getByText('cells.emptyBin.description')).toBeInTheDocument();
    expect(screen.queryByText(/\d/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.cancel'}));

    expect(cellsRepository.lookupNodeByPath).not.toHaveBeenCalled();
    expect(cellsRepository.deleteNodes).not.toHaveBeenCalled();
    expect(onEmptyBinSubmitted).not.toHaveBeenCalled();
    expect(onRefreshAfterEmptyBinOutcome).not.toHaveBeenCalled();
  });

  it('resolves the current Bin root and permanently deletes it once on confirmation', async () => {
    const user = userEvent.setup();
    const cellsRepository = createRepository();
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    const onEmptyBinSubmitted = vi.fn();
    renderEmptyBinAction(cellsRepository, {onRefreshAfterEmptyBinOutcome, onEmptyBinSubmitted});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    await waitFor(() => {
      expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
    });
    expect(cellsRepository.lookupNodeByPath).toHaveBeenCalledTimes(1);
    expect(cellsRepository.lookupNodeByPath).toHaveBeenLastCalledWith({
      path: 'shared-drive@wire.com/recycle_bin',
    });
    expect(cellsRepository.deleteNodes).toHaveBeenLastCalledWith({
      uuids: ['bin-folder-uuid'],
      permanently: true,
    });
    expect(onEmptyBinSubmitted).toHaveBeenCalledTimes(1);
    expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('cells.emptyBin.status.completed')).toBeInTheDocument();
  });

  it('shows progress in the status popup while the Bin is being emptied', async () => {
    const user = userEvent.setup();
    let resolveDelete: (response: {Status: string}) => void = () => {
      return undefined;
    };
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockReturnValue(
        new Promise<{Status: string}>(resolve => {
          resolveDelete = resolve;
        }),
      ) as unknown as CellsRepository['deleteNodes'],
    });
    renderEmptyBinAction(cellsRepository);

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    expect(await screen.findByText('cells.emptyBin.status.processing')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'cells.bulkMove.processing'})).toBeInTheDocument();

    await act(async () => {
      resolveDelete({Status: 'Performed'});
    });
    expect(await screen.findByText('cells.emptyBin.status.completed')).toBeInTheDocument();
  });

  it('completes background deletion after leaving the Bin view', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const getBackgroundActionInfo = vi
      .fn()
      .mockResolvedValueOnce({Status: JobsTaskStatus.Running})
      .mockResolvedValueOnce({Status: JobsTaskStatus.Finished});
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo,
    });
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    const rendered = renderEmptyBinAction(cellsRepository, {clock, onRefreshAfterEmptyBinOutcome});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    rendered.rerender(
      createEmptyBinTree({
        showAction: false,
        cellsRepository,
        role: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
        getCurrentCellsPath: () => {
          return 'recycle_bin';
        },
        onRefreshAfterEmptyBinOutcome,
        onEmptyBinSubmitted: vi.fn(),
        onInProgressChange: vi.fn(),
      }),
    );

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole('progressbar', {name: 'cells.emptyBin.status.completed'})).toBeInTheDocument();
    });
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
    expect(onRefreshAfterEmptyBinOutcome).not.toHaveBeenCalled();
    rendered.rerender(
      createEmptyBinTree({
        cellsRepository,
        role: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
        getCurrentCellsPath: () => {
          return 'recycle_bin';
        },
        onRefreshAfterEmptyBinOutcome,
        onEmptyBinSubmitted: vi.fn(),
        onInProgressChange: vi.fn(),
      }),
    );
    await waitFor(() => {
      expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
    });
  });

  it('refreshes a newly mounted Bin view when a background deletion finishes', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const getBackgroundActionInfo = vi
      .fn()
      .mockResolvedValueOnce({Status: JobsTaskStatus.Running})
      .mockResolvedValueOnce({Status: JobsTaskStatus.Finished});
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo,
    });
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    const rendered = renderEmptyBinAction(cellsRepository, {clock, onRefreshAfterEmptyBinOutcome});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    rendered.rerender(
      createEmptyBinTree({
        showAction: false,
        cellsRepository,
        role: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
        getCurrentCellsPath: () => {
          return 'recycle_bin';
        },
        onRefreshAfterEmptyBinOutcome,
        onEmptyBinSubmitted: vi.fn(),
        onInProgressChange: vi.fn(),
      }),
    );
    rendered.rerender(
      createEmptyBinTree({
        cellsRepository,
        role: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
        getCurrentCellsPath: () => {
          return 'recycle_bin';
        },
        onRefreshAfterEmptyBinOutcome,
        onEmptyBinSubmitted: vi.fn(),
        onInProgressChange: vi.fn(),
      }),
    );

    await act(async () => {
      clock.advanceByMilliseconds(1000);
    });
    await waitFor(() => {
      expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
    });
  });

  it('signals that it is in progress from submission until the Bin is emptied', async () => {
    const user = userEvent.setup();
    const onInProgressChange = vi.fn();
    renderEmptyBinAction(createRepository(), {onInProgressChange});
    expect(onInProgressChange).toHaveBeenLastCalledWith(false);

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    await waitFor(() => {
      expect(onInProgressChange).toHaveBeenCalledWith(true);
    });
    await waitFor(() => {
      expect(onInProgressChange).toHaveBeenLastCalledWith(false);
    });
  });

  it('keeps signalling in progress while the outcome needs review, until the Bin is refreshed', async () => {
    const user = userEvent.setup();
    const onInProgressChange = vi.fn();
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({Status: 'Background'}) as unknown as CellsRepository['deleteNodes'],
    });
    renderEmptyBinAction(cellsRepository, {onInProgressChange});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    await screen.findByRole('button', {name: 'cells.emptyBin.refreshBin'});
    expect(onInProgressChange).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.refreshBin'}));

    await waitFor(() => {
      expect(onInProgressChange).toHaveBeenLastCalledWith(false);
    });
  });

  it('releases the in-progress signal when the Bin view is left while the outcome is unresolved', async () => {
    const user = userEvent.setup();
    const onInProgressChange = vi.fn();
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({Status: 'Background'}) as unknown as CellsRepository['deleteNodes'],
    });
    const rendered = renderEmptyBinAction(cellsRepository, {onInProgressChange});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    await screen.findByRole('button', {name: 'cells.emptyBin.refreshBin'});
    expect(onInProgressChange).toHaveBeenLastCalledWith(true);

    rendered.unmount();

    expect(onInProgressChange).toHaveBeenLastCalledWith(false);
  });

  it('does not render outside the Bin root or for viewers', () => {
    renderEmptyBinAction(createRepository(), {
      getCurrentCellsPath: () => {
        return 'recycle_bin/nested';
      },
    });
    expect(screen.queryByRole('button', {name: 'cells.emptyBin.button'})).not.toBeInTheDocument();

    renderEmptyBinAction(createRepository(), {role: CELLS_SELF_USER_DRIVE_ROLE.VIEWER});
    expect(screen.queryByRole('button', {name: 'cells.emptyBin.button'})).not.toBeInTheDocument();
  });

  it('keeps the action available when current Bin rows are not passed to the action', () => {
    renderEmptyBinAction(createRepository());

    expect(screen.getByRole('button', {name: 'cells.emptyBin.button'})).toBeInTheDocument();
  });

  it('does not submit if the Bin route changes while resolving the current root', async () => {
    const user = userEvent.setup();
    let currentPath = 'recycle_bin';
    const getCurrentCellsPath = (): string => {
      return currentPath;
    };
    let resolveLookup: (node: RestNode) => void = () => {
      return undefined;
    };
    const lookupNodeByPath = vi.fn().mockImplementation(() => {
      return new Promise<RestNode>(resolve => {
        resolveLookup = resolve;
      });
    });
    const cellsRepository = createRepository({lookupNodeByPath});
    const onEmptyBinSubmitted = vi.fn();
    renderEmptyBinAction(cellsRepository, {getCurrentCellsPath, onEmptyBinSubmitted});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    expect(lookupNodeByPath).toHaveBeenCalledTimes(1);

    currentPath = 'recycle_bin/nested';
    await act(async () => {
      resolveLookup({
        Path: 'shared-drive@wire.com/recycle_bin',
        Type: 'COLLECTION',
        Uuid: 'bin-folder-uuid',
      });
    });

    expect(cellsRepository.deleteNodes).not.toHaveBeenCalled();
    expect(onEmptyBinSubmitted).not.toHaveBeenCalled();
  });

  it('rechecks delete permission before submitting a resolved Bin root', async () => {
    const user = userEvent.setup();
    let resolveLookup: (node: RestNode) => void = () => {
      return undefined;
    };
    const lookupNodeByPath = vi.fn().mockImplementation(() => {
      return new Promise<RestNode>(resolve => {
        resolveLookup = resolve;
      });
    });
    const cellsRepository = createRepository({lookupNodeByPath});
    const onEmptyBinSubmitted = vi.fn();
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    const rendered = renderEmptyBinAction(cellsRepository, {onEmptyBinSubmitted, onRefreshAfterEmptyBinOutcome});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    rendered.rerender(
      createEmptyBinTree({
        cellsRepository,
        role: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
        getCurrentCellsPath: () => {
          return 'recycle_bin';
        },
        onRefreshAfterEmptyBinOutcome,
        onEmptyBinSubmitted,
        onInProgressChange: vi.fn(),
      }),
    );
    await act(async () => {
      resolveLookup({
        Path: 'shared-drive@wire.com/recycle_bin',
        Type: 'COLLECTION',
        Uuid: 'bin-folder-uuid',
      });
    });

    expect(cellsRepository.deleteNodes).not.toHaveBeenCalled();
    expect(onEmptyBinSubmitted).not.toHaveBeenCalled();
  });

  it('reports an unavailable Bin lookup without issuing a delete', async () => {
    const user = userEvent.setup();
    const cellsRepository = createRepository({
      lookupNodeByPath: vi.fn().mockRejectedValue(new Error('File not found')),
    });
    renderEmptyBinAction(cellsRepository);

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    expect(await screen.findByRole('alert')).toHaveTextContent('cells.emptyBin.status.lookup-error');
    expect(cellsRepository.deleteNodes).not.toHaveBeenCalled();
  });

  it('does not automatically retry an uncertain delete request', async () => {
    const user = userEvent.setup();
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockRejectedValue(new Error('Connection lost')),
    });
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    renderEmptyBinAction(cellsRepository, {onRefreshAfterEmptyBinOutcome});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    expect(await screen.findByText('cells.emptyBin.status.unknown', {selector: 'span'})).toBeInTheDocument();
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
    expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', {name: 'cells.emptyBin.button'})).toBeDisabled();

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.refreshBin'}));

    await waitFor(() => {
      expect(screen.getByRole('button', {name: 'cells.emptyBin.button'})).toBeEnabled();
    });
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('resumes polling after returning to the same Bin view', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    let currentPath = 'recycle_bin';
    const getCurrentCellsPath = (): string => {
      return currentPath;
    };
    const getBackgroundActionInfo = vi
      .fn()
      .mockResolvedValueOnce({Status: JobsTaskStatus.Running})
      .mockResolvedValueOnce({Status: JobsTaskStatus.Finished});
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo,
    });
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    const onEmptyBinSubmitted = vi.fn();
    const rendered = renderEmptyBinAction(cellsRepository, {
      clock,
      getCurrentCellsPath,
      onRefreshAfterEmptyBinOutcome,
      onEmptyBinSubmitted,
    });
    const rerender = (): void => {
      rendered.rerender(
        createEmptyBinTree({
          cellsRepository,
          role: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
          getCurrentCellsPath: getCurrentCellsPath,
          onRefreshAfterEmptyBinOutcome,
          onEmptyBinSubmitted,
          onInProgressChange: vi.fn(),
        }),
      );
    };

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('cells.emptyBin.status.processing')).toBeInTheDocument();

    currentPath = 'recycle_bin/nested';
    rerender();
    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await Promise.resolve();
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);

    currentPath = 'recycle_bin';
    rerender();
    await waitFor(() => {
      expect(screen.getByText('cells.emptyBin.status.completed')).toBeInTheDocument();
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
    expect(onEmptyBinSubmitted).toHaveBeenCalledTimes(1);
    expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
  });

  it('retries a failed status lookup without repeating the delete request', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const getBackgroundActionInfo = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary status lookup failure'))
      .mockResolvedValueOnce({Status: JobsTaskStatus.Finished});
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo,
    });
    const onEmptyBinSubmitted = vi.fn();
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    renderEmptyBinAction(cellsRepository, {clock, onEmptyBinSubmitted, onRefreshAfterEmptyBinOutcome});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('cells.emptyBin.status.processing')).toBeInTheDocument();

    await act(async () => {
      clock.advanceByMilliseconds(999);
      await Promise.resolve();
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByText('cells.emptyBin.status.completed')).toBeInTheDocument();
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
    expect(onEmptyBinSubmitted).toHaveBeenCalledTimes(1);
    expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
  });

  it('reports partial background failure, refreshes the Bin, and requires review before another action', async () => {
    const user = userEvent.setup();
    const cellsRepository = createRepository({
      deleteNodes: vi.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [
          {Name: 'delete', JobUuid: 'delete-job-1'},
          {Name: 'delete', JobUuid: 'delete-job-2'},
        ],
      }),
      getBackgroundActionInfo: vi
        .fn()
        .mockResolvedValueOnce({Status: JobsTaskStatus.Finished})
        .mockResolvedValueOnce({Status: JobsTaskStatus.Error}),
    });
    const onRefreshAfterEmptyBinOutcome = vi.fn().mockResolvedValue(true);
    renderEmptyBinAction(cellsRepository, {onRefreshAfterEmptyBinOutcome});

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.button'}));
    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.confirm'}));

    expect(await screen.findByText('cells.emptyBin.status.partial', {selector: 'span'})).toBeInTheDocument();
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
    expect(cellsRepository.getBackgroundActionInfo).toHaveBeenCalledTimes(2);
    expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', {name: 'cells.emptyBin.button'})).toBeDisabled();

    await user.click(screen.getByRole('button', {name: 'cells.emptyBin.refreshBin'}));

    await waitFor(() => {
      expect(screen.getByRole('button', {name: 'cells.emptyBin.button'})).toBeEnabled();
    });
    expect(cellsRepository.deleteNodes).toHaveBeenCalledTimes(1);
  });
});
