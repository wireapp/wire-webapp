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

import {runWebAppVersionSynchronizationCommand} from './webappVersionSynchronization.mts';
import {describe, expect, it} from 'vitest';

describe('WebApp version synchronization Production eligibility', () => {
  it('rejects a maintenance release before invoking synchronization', async () => {
    let synchronizationExecuted = false;
    const actualErrorMessages: string[] = [];

    const actualExitCode = await runWebAppVersionSynchronizationCommand(
      {commandLineArguments: ['synchronize', 'v1.2.2']},
      {
        validateHostedProductionTag(tagName) {
          expect(tagName).toBe('v1.2.2');
          throw new Error('Maintenance release v1.2.2 is not eligible for hosted Production');
        },
        executeCommand() {
          synchronizationExecuted = true;
        },
        writeOutput() {},
        writeError(message) {
          actualErrorMessages.push(message);
        },
      },
    );

    expect(actualExitCode).toBe(1);
    expect(synchronizationExecuted).toBe(false);
    expect(actualErrorMessages).toEqual(['Maintenance release v1.2.2 is not eligible for hosted Production\n']);
  });

  it('continues synchronization after hosted Production validation succeeds', async () => {
    let synchronizationExecuted = false;

    const actualExitCode = await runWebAppVersionSynchronizationCommand(
      {commandLineArguments: ['synchronize', 'v1.7.0']},
      {
        validateHostedProductionTag() {},
        executeCommand(command) {
          synchronizationExecuted = command.productionTagName === 'v1.7.0';
        },
        writeOutput() {},
        writeError() {},
      },
    );

    expect(actualExitCode).toBe(0);
    expect(synchronizationExecuted).toBe(true);
  });
});
