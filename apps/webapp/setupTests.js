/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

/**
 * ---------------------------------------------------------------------------
 * Global polyfills required by the application runtime inside the Jest env
 * ---------------------------------------------------------------------------
 */
import 'core-js/full/reflect';
import 'core-js/stable/structured-clone';
import 'fake-indexeddb/auto';
import 'jest-canvas-mock';
import '@testing-library/jest-dom';
import {container, Lifecycle} from 'tsyringe';

/**
 * ---------------------------------------------------------------------------
 * Wire specific side-effect mocks (mutate global objects when imported)
 * ---------------------------------------------------------------------------
 */
import './src/script/util/test/mock/createObjectUrlMock';
import './src/script/util/test/mock/cryptoMock';
import './src/script/util/test/mock/intersectionObserverMock';
import './src/script/util/test/mock/matchMediaMock';
import './src/script/util/test/mock/mediaDevicesMock';
import './src/script/util/test/mock/navigatorPermissionsMock';
import './src/script/util/test/mock/responseMock';
import './src/script/util/test/mock/webRtcMock';
import './src/script/util/test/mock/resizeObserver.mock';
import './src/script/util/test/mock/wireEnvMock';
import './src/script/util/test/mock/browserApiMock';

/**
 * ---------------------------------------------------------------------------
 * Testing library configuration
 * ---------------------------------------------------------------------------
 */
const testLib = require('@testing-library/react');
testLib.configure({testIdAttribute: 'data-uie-name'});

/**
 * ---------------------------------------------------------------------------
 * Third-party module mocks (implementations live in __mocks__)
 * ---------------------------------------------------------------------------
 */
jest.mock('axios');
jest.mock('@formkit/auto-animate/react');
jest.mock('react-pdf');
jest.mock('@wireapp/core-crypto');

const {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} = require('./src/script/commons/util/testUtils');
const {APIClient} = require('./src/script/service/apiClientSingleton');
const {Core} = require('./src/script/service/coreSingleton');
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const testApiClientFactoryToken = Symbol('test API client factory');
const testCoreFactoryToken = Symbol('test Core factory');
const testApiClients = new Set();
container.register(testApiClientFactoryToken, {
  useFactory() {
    const apiClient = new APIClient({fireAndForgetInvoker});
    testApiClients.add(apiClient);

    return apiClient;
  },
});
container.register(APIClient, {useToken: testApiClientFactoryToken}, {lifecycle: Lifecycle.Singleton});
container.register(testCoreFactoryToken, {
  useFactory(dependencyContainer) {
    const apiClient = dependencyContainer.resolve(APIClient);

    return new Core(apiClient, fireAndForgetInvoker);
  },
});
container.register(Core, {useToken: testCoreFactoryToken}, {lifecycle: Lifecycle.Singleton});
afterAll(async function disposeApplicationTestServices() {
  testApiClients.forEach(apiClient => {
    apiClient.dispose();
  });

  await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
});
