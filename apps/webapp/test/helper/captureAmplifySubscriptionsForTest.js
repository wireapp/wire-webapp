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

// @ts-check

import {amplify} from 'amplify';

/**
 * @typedef {(...callbackArguments: unknown[]) => unknown} AmplifyCallbackForTest
 * @typedef {{readonly topic: string; readonly callback: AmplifyCallbackForTest}} AmplifySubscriptionForTest
 */

/**
 * Capture subscriptions made while synchronously creating a test fixture.
 * @template Value
 * @param {() => Value} createFixture
 * @returns {{readonly value: Value; readonly dispose: () => void}}
 */
export function captureAmplifySubscriptionsForTest(createFixture) {
  /** @type {AmplifySubscriptionForTest[]} */
  const capturedSubscriptions = [];
  let hasDisposed = false;
  let fixtureValue;

  const originalSubscribeDescriptor = Object.getOwnPropertyDescriptor(amplify, 'subscribe');
  if (
    originalSubscribeDescriptor === undefined ||
    !('value' in originalSubscribeDescriptor) ||
    !originalSubscribeDescriptor.configurable
  ) {
    throw new Error('Amplify subscribe method is not a configurable data property');
  }
  const subscribeDescriptor = /** @type {PropertyDescriptor} */ (originalSubscribeDescriptor);

  const originalSubscribe = amplify.subscribe;

  /**
   * @param {string} topic
   * @param {AmplifyCallbackForTest} callback
   * @returns {void}
   */
  function rememberSubscription(topic, callback) {
    capturedSubscriptions.push({topic, callback});
  }

  /**
   * @returns {void}
   */
  function restoreSubscribeMethod() {
    Object.defineProperty(amplify, 'subscribe', subscribeDescriptor);
  }

  /**
   * @returns {void}
   */
  function dispose() {
    if (hasDisposed) {
      return;
    }

    hasDisposed = true;
    for (const {topic, callback} of capturedSubscriptions) {
      amplify.unsubscribe(topic, callback);
    }
    capturedSubscriptions.length = 0;
  }

  /**
   * @param {...unknown} subscriptionArguments
   * @returns {unknown}
   */
  const wrappedSubscribe = function (...subscriptionArguments) {
    const subscriptionResult = Reflect.apply(originalSubscribe, amplify, subscriptionArguments);
    const topic = subscriptionArguments[0];
    const callbackCandidate = subscriptionArguments[1];

    if (typeof topic === 'string' && typeof callbackCandidate === 'function') {
      rememberSubscription(topic, /** @type {AmplifyCallbackForTest} */ (callbackCandidate));
    }

    return subscriptionResult;
  };

  Object.defineProperty(amplify, 'subscribe', {...subscribeDescriptor, value: wrappedSubscribe});

  try {
    fixtureValue = createFixture();
  } catch (error) {
    restoreSubscribeMethod();
    dispose();
    throw error;
  }

  restoreSubscribeMethod();

  return {value: fixtureValue, dispose};
}
