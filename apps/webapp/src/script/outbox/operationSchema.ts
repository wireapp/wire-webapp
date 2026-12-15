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

import {z} from 'zod';

// The stored shape of an operation; `types.ts` infers the operation types from these

export const operationStateSchema = z.enum([
  'queued',
  'on-hold',
  'in-progress',
  'dead-lettered',
  'succeeded',
  'deleted',
]);

/** What happened to an operation; an attempt's answer is the trigger of the same name */
export const triggerSchema = z.enum([
  'operation-queued',
  'operation-versioned',
  'operation-held',
  'operation-released',
  'operation-dead-lettered',
  'operation-deleted',
  'operation-expired',
  'attempt-started',
  'attempt-succeeded',
  'attempt-failed',
  'attempt-held',
  'attempt-dead-lettered',
  'attempt-deleted',
  'attempt-timed-out',
  'attempt-errored',
  'attempt-interrupted',
  'lane-dead-lettered',
  'lane-deleted',
]);

/**
 * Whether ending this operation still has to end the operations behind it. Decided and stored with the ending;
 * while `pending`, the operation still blocks its lane, until the operations behind it have ended with `trigger`.
 */
export const cascadeSchema = z.discriminatedUnion('state', [
  z.object({state: z.literal('none')}),
  z.object({state: z.literal('pending'), trigger: z.enum(['lane-dead-lettered', 'lane-deleted'])}),
]);

export const correlationSchema = z.discriminatedUnion('state', [
  z.object({state: z.literal('correlated'), correlationKey: z.string()}),
  z.object({state: z.literal('uncorrelated')}),
]);

export const laneMembershipSchema = z.discriminatedUnion('state', [
  z.object({state: z.literal('in-lane'), laneKey: z.string()}),
  z.object({state: z.literal('no-lane')}),
]);

/** In server time */
export const expirySchema = z.discriminatedUnion('state', [
  z.object({state: z.literal('expires-at'), serverTime: z.number()}),
  z.object({state: z.literal('never-expires')}),
]);

export const attemptTimeoutSchema = z.discriminatedUnion('state', [
  z.object({state: z.literal('times-out-after'), milliseconds: z.number()}),
  z.object({state: z.literal('never-times-out')}),
]);

/** The limits an enqueue resolved for this operation alone */
export const operationLimitsSchema = z.object({attemptTimeout: attemptTimeoutSchema});

/** The one read-only view of an operation, for owners, `attempt` and `onChanged`; its state is its tag */
export const operationViewSchema = z.object({
  state: operationStateSchema,
  id: z.string(),
  kind: z.string(),
  /** Parsed by the operation's kind, not here */
  payload: z.unknown(),
  correlation: correlationSchema,
  lane: laneMembershipSchema,
  /** Server time */
  queuedAt: z.number(),
  /** Attempts since the last enqueue, new or a version */
  attempts: z.number(),
});

/** The view plus what only the kernel reads */
export const operationDataSchema = operationViewSchema.extend({
  /** Place in its lane */
  queuedSeq: z.number(),
  expiry: expirySchema,
  limits: operationLimitsSchema,
  cascade: cascadeSchema,
});

/** What a snapshot says about the transition that stored it */
export const storedHeaderSchema = z.object({
  schemaVersion: z.number(),
  /** The operation's n-th snapshot */
  seq: z.number(),
  trigger: triggerSchema,
  /** Server time */
  at: z.number(),
});

export const operationSnapshotSchema = operationDataSchema.extend(storedHeaderSchema.shape);
