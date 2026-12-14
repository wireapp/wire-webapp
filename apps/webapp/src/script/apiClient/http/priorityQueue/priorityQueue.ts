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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isObject, isUndefined} from '@sindresorhus/is';

import {Config} from './config';
import {Item} from './item';
import {Priority} from './priority';

type PriorityQueueOptions = Partial<Config> & {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};

export class PriorityQueue {
  private readonly config: Config = {
    comparator: (firstItem: Item, secondItem: Item): Priority => {
      if (firstItem.priority === secondItem.priority) {
        return firstItem.timestamp - secondItem.timestamp;
      }
      return secondItem.priority - firstItem.priority;
    },
    maxRetries: 0,
    maxRetryDelay: Number.MAX_SAFE_INTEGER,
    retryDelay: 1000,
    retryGrowthFactor: 1.3,
    shouldRetry: () => {
      return true;
    },
  };

  private isRunning: boolean = false;
  private queue: Item[] = [];
  private readonly fireAndForgetInvoker: FireAndForgetInvoker;

  constructor(options: PriorityQueueOptions) {
    const {fireAndForgetInvoker, ...queueConfig} = options;
    this.config = {...this.config, ...queueConfig};
    this.fireAndForgetInvoker = fireAndForgetInvoker;
  }

  public add<T>(thunkedPromise: () => T, priority: Priority = Priority.MEDIUM, label?: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const item = new Item();
      item.fn = thunkedPromise;
      item.label = label;
      item.priority = priority;
      item.reject = reject;
      item.resolve = resolve;
      item.retry = 0;
      item.timestamp = Date.now() + this.size;

      this.enqueue(item);

      if (!this.isRunning) {
        this.isRunning = true;
        this.invokeNextQueueItem();
      }
    });
  }

  enqueue(item: Item): void {
    this.queue.push(item);
    this.queue.sort(this.config.comparator);
  }

  public delete(label: string): void {
    this.queue = this.queue.filter(item => {
      return item.label !== label;
    });
  }

  public deleteAll(): void {
    this.queue = [];
  }

  public get all(): Item[] {
    return this.queue;
  }

  public get first(): Item {
    const firstItem = this.queue[0];
    if (isUndefined(firstItem)) {
      throw new Error('Cannot read the first item from an empty priority queue');
    }

    return firstItem;
  }

  public get last(): Item {
    const lastItem = this.queue[this.queue.length - 1];
    if (isUndefined(lastItem)) {
      throw new Error('Cannot read the last item from an empty priority queue');
    }

    return lastItem;
  }

  public get size(): number {
    return this.queue.length;
  }

  private async processList(): Promise<void> {
    const item = this.queue.shift();

    if (!isObject(item)) {
      this.isRunning = false;
      return;
    }

    try {
      item.resolve(await item.fn());
      this.invokeNextQueueItem();
    } catch (error) {
      if (this.config.shouldRetry(error) && item.retry < this.config.maxRetries) {
        this.enqueue(item);
        setTimeout(() => {
          this.invokeNextQueueItem();
        }, this.getGrowingDelay(item.retry));
        item.retry++;
      } else {
        item.reject(error);
        this.invokeNextQueueItem();
      }
    }
  }

  private invokeNextQueueItem(): void {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      await this.processList();
    });
  }

  private getGrowingDelay(currentRetry: number): number {
    const delay =
      currentRetry < 1 ? this.config.retryDelay : this.config.retryDelay * currentRetry * this.config.retryGrowthFactor;
    return Math.min(delay, this.config.maxRetryDelay);
  }

  public toString(): string {
    return this.queue
      .map((item: Item, index: number) => {
        return `"${index}": ${item.toString()}`;
      })
      .join('\r\n');
  }
}
