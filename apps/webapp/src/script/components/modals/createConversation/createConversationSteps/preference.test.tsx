/** @vitest-environment jsdom */

import '../../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {getByRole, render} from '@testing-library/react';
import {Preference} from './preference';
import {TeamState} from '../../../../repositories/team/teamState';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS} from '../../../../apiClient/team/feature/featureList.types';
import ko from 'knockout';
import {container} from 'tsyringe';
import {translateForTest} from '../../../../util/test/translateForTest';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {beforeEach, describe, expect, it} from 'vitest';

type TeamStateDateSet = {
  isAppsEnabled: boolean;
  isMLSEnabled: boolean;
  defaultProtocol: CONVERSATION_PROTOCOL;
  expectedAppsEnabled: boolean;
};

describe('Preference', () => {
  const rootContextValue = createRootContextValueForTest({translate: translateForTest});
  const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

  beforeEach(() => {
    container.clearInstances();
  });

  it.each<TeamStateDateSet>([
    // PROTEUS
    {
      defaultProtocol: CONVERSATION_PROTOCOL.PROTEUS,
      isAppsEnabled: false,
      isMLSEnabled: false,
      expectedAppsEnabled: true,
    },

    // MLS
    {
      defaultProtocol: CONVERSATION_PROTOCOL.MLS,
      isAppsEnabled: false,
      isMLSEnabled: true,
      expectedAppsEnabled: false,
    },
    {
      defaultProtocol: CONVERSATION_PROTOCOL.MLS,
      isAppsEnabled: true,
      isMLSEnabled: true,
      expectedAppsEnabled: true,
    },
  ])(
    'should result in expectedAppsEnabled=$expectedAppsEnabled when { protocol: $defaultProtocol, appsEnabled: $isAppsEnabled, whitelisted: $hasWhitelistedServices, mlsEnabled: $isMLSEnabled }',
    ({isAppsEnabled, isMLSEnabled, defaultProtocol, expectedAppsEnabled}) => {
      // Arrange
      const mockTeamState: Partial<TeamState> = {
        isMLSEnabled: ko.pureComputed(() => {
          return isMLSEnabled;
        }),
        isAppsEnabled: ko.pureComputed(() => {
          return isAppsEnabled;
        }),
        teamFeatures: ko.observable({
          mls: {
            config: {
              defaultProtocol,
              supportedProtocols: [defaultProtocol],
              defaultCipherSuite: 1,
              allowedCipherSuites: [1],
              protocolToggleUsers: ['protocolToggleUsers'],
            },
            status: FEATURE_STATUS.ENABLED,
          },
        }),
      };

      container.registerInstance(TeamState, mockTeamState);

      // Act
      const {getByTestId} = render(<Preference />, {wrapper: rootProviderWrapper});

      // Assert
      const servicesToggleContainer = getByTestId('info-toggle-services');
      const servicesCheckbox = getByRole(servicesToggleContainer, 'checkbox');

      if (expectedAppsEnabled) {
        expect(servicesCheckbox).toBeEnabled();
        expect(servicesToggleContainer).not.toHaveTextContent('appsNotEnabledNoteTitle');
      } else {
        expect(servicesCheckbox).toBeDisabled();
        expect(servicesToggleContainer).toHaveTextContent('appsNotEnabledNoteTitle');
      }
    },
  );
});
