/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import type {Config} from './config';
import {Priority} from './priority';
import {PriorityQueue} from './priorityQueue';

const reportedDetachedErrors: unknown[] = [];
const fireAndForgetInvokerForTest = createFireAndForgetInvoker({
  reportError(error: unknown) {
    reportedDetachedErrors.push(error);
  },
});

function createPriorityQueue(options: Partial<Config> = {}): PriorityQueue {
  return new PriorityQueue({...options, fireAndForgetInvoker: fireAndForgetInvokerForTest});
}

describe('PriorityQueue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  let queue: PriorityQueue;

  afterEach(async () => {
    if (queue) {
      queue.deleteAll();
    }

    await fireAndForgetInvokerForTest.waitUntilAllSettled();
    expect(reportedDetachedErrors.splice(0)).toEqual([]);
  });

  describe('"add"', () => {
    it('works with thunked Promises', async () => {
      queue = createPriorityQueue();

      const results = await Promise.all([
        queue.add(() => {
          return Promise.resolve('ape');
        }),
        queue.add(() => {
          return Promise.resolve('bear');
        }),
        queue.add(() => {
          return Promise.resolve('cat');
        }),
        queue.add(() => {
          return Promise.resolve('dog');
        }),
        queue.add(() => {
          return Promise.resolve('eagle');
        }),
        queue.add(() => {
          return Promise.resolve('falcon');
        }),
      ]);

      expect(results[0]).toBe('ape');
      expect(results[1]).toBe('bear');
      expect(results[2]).toBe('cat');
      expect(results[3]).toBe('dog');
      expect(results[4]).toBe('eagle');
      expect(results[5]).toBe('falcon');
    });

    it('works with thunked functions', async () => {
      function happyFn(): string {
        return 'happy';
      }

      queue = createPriorityQueue();
      const value = await queue.add(() => {
        return happyFn();
      });

      expect(value).toBe('happy');
    });

    it('works with thunked primitive values', async () => {
      queue = createPriorityQueue();

      const results = await Promise.all([
        queue.add(() => {
          return 'ape';
        }),
        queue.add(() => {
          return 'cat';
        }),
        queue.add(() => {
          return 'dog';
        }),
        queue.add(() => {
          return 'zebra';
        }),
      ]);

      expect(results[0]).toBe('ape');
      expect(results[1]).toBe('cat');
      expect(results[2]).toBe('dog');
      expect(results[3]).toBe('zebra');
    });

    it('catches throwing thunked functions', async () => {
      function notHappyFn(): never {
        throw Error('not so happy');
      }

      queue = createPriorityQueue({maxRetries: 3, retryDelay: 100});
      try {
        await queue.add(() => {
          return notHappyFn();
        });
      } catch (error) {
        expect((error as Error).message).toBe('not so happy');
      }
    });

    it('supports adding a label', async () => {
      const {promise: requestCompletion, resolve: completeRequest} = Promise.withResolvers<void>();

      queue = createPriorityQueue();

      const firstRequest = queue.add(
        () => {
          return requestCompletion;
        },
        Priority.LOW,
        'get request',
      );
      const secondRequest = queue.add(
        () => {
          return requestCompletion;
        },
        Priority.LOW,
        'put request',
      );
      const tokenRefreshRequest = queue.add(
        () => {
          return requestCompletion;
        },
        Priority.MEDIUM,
        'access token refresh',
      );
      const finalRequest = queue.add(
        () => {
          return requestCompletion;
        },
        Priority.LOW,
        'another get request',
      );

      try {
        expect(queue.first.label).toBe('access token refresh');
      } finally {
        completeRequest();
        await Promise.all([firstRequest, secondRequest, tokenRefreshRequest, finalRequest]);
      }
    });

    it('does not retry execution with maxRetries set to 0', async () => {
      const task = vi.fn().mockReturnValue(Promise.reject(new Error('nope')));

      queue = createPriorityQueue({maxRetries: 0});
      try {
        await queue.add(task);
      } catch {
      } finally {
        expect(task).toHaveBeenCalledTimes(1);
      }
    });

    it('does retry execution with maxRetries set to 1', async () => {
      const task = vi.fn().mockReturnValue(Promise.reject(new Error('nope')));

      queue = createPriorityQueue({maxRetries: 1});
      try {
        await queue.add(task);
      } catch {
      } finally {
        expect(task).toHaveBeenCalledTimes(2);
      }
    });
  });

  describe('"delete"', () => {
    it("deletes a Promise from the queue by it's UUID", async () => {
      const {promise: requestCompletion, resolve: completeRequest} = Promise.withResolvers<void>();

      queue = createPriorityQueue();
      const firstRequest = queue.add(() => {
        return requestCompletion;
      }, Priority.LOW);
      const secondRequest = queue.add(() => {
        return requestCompletion;
      }, Priority.LOW);
      const deletedRequest = vi.fn(() => {
        return requestCompletion;
      });
      const deletedRequestPromise = queue.add(deletedRequest, Priority.LOW, 'delete-me');
      const finalRequest = queue.add(() => {
        return requestCompletion;
      }, Priority.LOW);

      try {
        // When adding four items, three are in the queue and one is in progress.
        expect(queue.all.length).toBe(3);

        queue.delete('delete-me');

        // After deleting one item, two are in the queue and one is in progress.
        expect(queue.all.length).toBe(2);
      } finally {
        completeRequest();
        await Promise.all([firstRequest, secondRequest, finalRequest]);
      }

      expect(deletedRequest).not.toHaveBeenCalled();
      expect(deletedRequestPromise).toBeInstanceOf(Promise);
    });
  });

  describe('"deleteAll"', () => {
    it('deletes all queued Promises', async () => {
      const {promise: requestCompletion, resolve: completeRequest} = Promise.withResolvers<void>();

      queue = createPriorityQueue();
      const runningRequest = queue.add(() => {
        return requestCompletion;
      });
      const queuedRequest = vi.fn(() => {
        return requestCompletion;
      });
      const queuedRequestPromises = [queue.add(queuedRequest), queue.add(queuedRequest)];

      try {
        // When adding three items, two are in the queue and one is in progress.
        expect(queue.all.length).toBe(2);

        queue.deleteAll();

        expect(queue.all.length).toBe(0);
      } finally {
        completeRequest();
        await runningRequest;
      }

      expect(queuedRequest).not.toHaveBeenCalled();
      expect(queuedRequestPromises).toHaveLength(2);
    });
  });

  describe('"getGrowingDelay"', () => {
    it('delay is growing exponentially', () => {
      queue = createPriorityQueue({maxRetries: 3, retryDelay: 1000, retryGrowthFactor: 1.3});
      // first try
      expect(queue['getGrowingDelay'](0)).toBe(1000);
      // one try lef
      expect(queue['getGrowingDelay'](1)).toBe(1300);
      // last try
      expect(queue['getGrowingDelay'](2)).toBe(2600);
    });

    it('does not exceed maxRetryDelay', () => {
      const config = {
        maxRetries: 3,
        maxRetryDelay: Number.MAX_SAFE_INTEGER,
        retryDelay: Number.MAX_SAFE_INTEGER + 1,
        retryGrowthFactor: 1.3,
      };
      queue = createPriorityQueue(config);

      expect(queue['getGrowingDelay'](1)).toBe(config.maxRetryDelay);
    });
  });
});
