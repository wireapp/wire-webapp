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
import './../../../../../../../test/vitest/reactActTestSetup';
import './../../../../../util/test/mock/wireEnvMock';

import {translate as translateForRootContext} from '../../../../../util/localizerUtil/translate';

import '../../../../../../../test/runnerFixtures/tabAndFilterSettings.mocks';

import {cleanup, fireEvent, render, waitFor} from '@testing-library/react';

import {Config} from '../../../../../config';
import {ThemeProvider} from '../../../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import {useChannelsFeatureFlag} from '../../../../../util/useChannelsFeatureFlag';
import {afterEach, beforeEach, describe, expect, it, type MockedFunction} from 'vitest';

import {TabAndFilterSettings} from './tabAndFilterSettings';
import {SidebarTabs, useSidebarStore} from '../useSidebarStore';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

describe('TabAndFilterSettings', () => {
  const mockedUseChannelsFeatureFlag = useChannelsFeatureFlag as MockedFunction<typeof useChannelsFeatureFlag>;
  const initialFeatures = Config.getConfig().FEATURE;
  const initialVisibleTabs = useSidebarStore.getState().visibleTabs;
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );

  beforeEach(() => {
    mockedUseChannelsFeatureFlag.mockReturnValue({
      canCreateChannels: false,
      isChannelsEnabled: false,
      isChannelsFeatureEnabled: false,
      isChannelsHistorySharingEnabled: false,
      isPublicChannelsEnabled: false,
      shouldShowChannelTab: false,
    });
    Config._dangerouslySetConfigFeaturesForDebug({
      ...Config.getConfig().FEATURE,
      ENABLE_ADVANCED_FILTERS: true,
    });
    useSidebarStore.setState({
      visibleTabs: [SidebarTabs.RECENT, SidebarTabs.FAVORITES, SidebarTabs.GROUPS],
    });
  });

  afterEach(() => {
    cleanup();
    Config._dangerouslySetConfigFeaturesForDebug(initialFeatures);
    useSidebarStore.setState({visibleTabs: initialVisibleTabs});
  });

  it('opens the dropdown and toggles a tab visibility', async () => {
    const {getByTitle, getByText} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <TabAndFilterSettings />})}</ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );

    fireEvent.click(getByTitle('tabsFilterTooltip'));

    const favoritesLabel = getByText('conversationLabelFavorites');
    fireEvent.click(favoritesLabel);

    await waitFor(() => {
      expect(useSidebarStore.getState().visibleTabs).not.toContain(SidebarTabs.FAVORITES);
    });
  });

  it('inserts the channels tab between groups and directs when channels are enabled', () => {
    mockedUseChannelsFeatureFlag.mockReturnValue({
      canCreateChannels: false,
      isChannelsEnabled: true,
      isChannelsFeatureEnabled: true,
      isChannelsHistorySharingEnabled: true,
      isPublicChannelsEnabled: true,
      shouldShowChannelTab: true,
    });

    const {getByTitle, getAllByRole} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <TabAndFilterSettings />})}</ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );

    fireEvent.click(getByTitle('tabsFilterTooltip'));

    const tabLabels = getAllByRole('menuitemcheckbox').map(checkboxElement => {
      return checkboxElement.textContent;
    });

    expect(tabLabels).toEqual([
      'conversationLabelFavorites',
      'conversationLabelGroups',
      'conversationLabelChannels',
      'conversationLabelDirects',
      'folderViewTooltip',
      'conversationFooterArchive',
      'conversationLabelUnread',
      'conversationLabelMentions',
      'conversationLabelReplies',
      'conversationLabelDrafts',
      'conversationLabelPings',
    ]);
  });
});
