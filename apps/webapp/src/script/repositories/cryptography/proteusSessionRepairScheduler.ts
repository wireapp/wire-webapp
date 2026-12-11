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

import PromiseQueue from 'p-queue';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {DecryptionError} from '../../core/errors/decryptionError';
import {ProteusErrors} from '../../core/messagingProtocols/proteus/proteusService/decryptionErrorGenerator/decryptionErrorGenerator';
import {getLogger} from '../../util/logger';

export const proteusSessionRepairAttemptsKey = 'proteusSessionRepairAttempts';
const minimumRepairIntervalMs = 86_400_000;
const repairableErrorCodes = new Set<number>([
  ProteusErrors.UnknownMessageFormat,
  ProteusErrors.PreKeyMessageUnMatchedSignature,
  ProteusErrors.TooDistantFuture,
]);

export class ProteusSessionRepairScheduler {
  private readonly logger = getLogger('ProteusSessionRepairScheduler');
  private readonly queue = new PromiseQueue({concurrency: 1});
  private readonly pending = new Set<string>();

  constructor(
    private readonly prepareRepair: (userId: QualifiedId, clientId: string) => (() => Promise<void>) | undefined,
    private readonly loadAttempts: () => Promise<Record<string, number> | undefined>,
    private readonly saveAttempts: (attempts: Record<string, number>) => Promise<unknown>,
    private readonly now = Date.now,
  ) {}

  async scheduleRepairIfNeeded(error: DecryptionError, userId: QualifiedId, clientId: string): Promise<void> {
    if (error.code === undefined || !repairableErrorCodes.has(error.code)) {
      return;
    }

    const attemptKey = JSON.stringify([userId.domain, userId.id, clientId]);
    if (this.pending.has(attemptKey)) {
      return;
    }
    this.pending.add(attemptKey);

    try {
      // Serializing also protects the read-modify-write of the account's persisted cooldowns.
      await this.queue.add(async () => {
        const currentDate = this.now();
        const stored = await this.loadAttempts();
        const attempts = Object.fromEntries(
          Object.entries(stored ?? {}).filter(([, date]) => {
            const elapsed = currentDate - date;
            return Number.isFinite(date) && elapsed >= 0 && elapsed < minimumRepairIntervalMs;
          }),
        );
        if (attempts[attemptKey] !== undefined) {
          return;
        }

        const repair = this.prepareRepair(userId, clientId);
        if (repair === undefined) {
          return;
        }

        // Persist before replacing the session, including failed attempts, to prevent reset loops after reload.
        attempts[attemptKey] = currentDate;
        await this.saveAttempts(attempts);
        this.logger.info('Attempting automatic Proteus session repair');
        await repair();
      });
    } catch (error) {
      this.logger.warn('Failed to automatically repair Proteus session', {error});
    } finally {
      this.pending.delete(attemptKey);
    }
  }
}
