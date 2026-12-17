/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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
import {toBeInTheDocument, toHaveTextContent} from '@testing-library/jest-dom/matchers';
import {queryByRole, render} from '@testing-library/react';
import {ServicesOptions} from './servicesOptions';
import {TeamState} from '../../../../../repositories/team/teamState';
import ko from 'knockout';
import {Conversation} from '../../../../../repositories/entity/conversation';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import {CONVERSATION_PROTOCOL} from '../../../../../apiClient/team/feature/featureList.types';
import {translateForTest} from '../../../../../util/test/translateForTest';

type TestData = {
  protocol: CONVERSATION_PROTOCOL;
  isAppsEnabled: boolean;
  isServicesRoom: boolean;
  isGuestAndServicesRoom: boolean;
  expectedToggleToBeVisible: boolean;
};

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

expect.extend({
  toBeInTheDocument,
  toHaveTextContent,
} as unknown as Parameters<typeof expect.extend>[0]);

describe('serviceOptions', () => {
  it.each<TestData>([
    // PROTEUS
    {
      protocol: CONVERSATION_PROTOCOL.PROTEUS,
      isAppsEnabled: false,
      isServicesRoom: true,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: true,
    },
    {
      protocol: CONVERSATION_PROTOCOL.PROTEUS,
      isAppsEnabled: false,
      isServicesRoom: false,
      isGuestAndServicesRoom: true,
      expectedToggleToBeVisible: true,
    },
    {
      protocol: CONVERSATION_PROTOCOL.PROTEUS,
      isAppsEnabled: false,
      isServicesRoom: false,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: true,
    },
    {
      protocol: CONVERSATION_PROTOCOL.PROTEUS,
      isAppsEnabled: false,
      isServicesRoom: true,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: true,
    },
    // MLS
    {
      protocol: CONVERSATION_PROTOCOL.MLS,
      isAppsEnabled: false,
      isServicesRoom: false,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: false,
    },
    {
      protocol: CONVERSATION_PROTOCOL.MLS,
      isAppsEnabled: false,
      isServicesRoom: true,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: true,
    },
    {
      protocol: CONVERSATION_PROTOCOL.MLS,
      isAppsEnabled: true,
      isServicesRoom: false,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: true,
    },
    {
      protocol: CONVERSATION_PROTOCOL.MLS,
      isAppsEnabled: true,
      isServicesRoom: true,
      isGuestAndServicesRoom: false,
      expectedToggleToBeVisible: true,
    },
  ])(
    'should make toggle visibility $expectedToggleToBeVisible',
    ({protocol, isAppsEnabled, isServicesRoom, isGuestAndServicesRoom, expectedToggleToBeVisible}) => {
      // Arrange
      const mockTeamState: Partial<TeamState> = {
        isAppsEnabled: ko.pureComputed(() => {
          return isAppsEnabled;
        }),
      };

      const mockConversation: Partial<Conversation> = {
        protocol,
        isServicesRoom: ko.pureComputed(() => {
          return isServicesRoom;
        }),
        isGuestAndServicesRoom: ko.pureComputed(() => {
          return isGuestAndServicesRoom;
        }),
      };

      // Act
      const {container} = render(
        <ServicesOptions
          activeConversation={mockConversation as Conversation}
          toggleAccessState={vi.fn()}
          teamState={mockTeamState as TeamState}
        />,
        {wrapper: rootProviderWrapper},
      );

      // Assert
      if (expectedToggleToBeVisible) {
        expect(container).not.toHaveTextContent('appsNotEnabledNoteTitle');
        expect(queryByRole(container, 'checkbox')).toBeInTheDocument();
      } else {
        expect(container).toHaveTextContent('appsNotEnabledNoteTitle');
        expect(queryByRole(container, 'checkbox')).not.toBeInTheDocument();
      }
    },
  );
});
