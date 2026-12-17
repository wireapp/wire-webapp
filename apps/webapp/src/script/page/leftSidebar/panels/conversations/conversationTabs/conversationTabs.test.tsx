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

import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';
import ko from 'knockout';
import {task} from 'true-myth';
import {container} from 'tsyringe';
import {createStore} from 'zustand/vanilla';

import type {MeetingStoreState} from '../../../../../components/meeting/meetingStore/createMeetingStore';
import {MeetingStoreProvider} from '../../../../../components/meeting/meetingStore/meetingStoreProvider';
import {ConversationRepository} from '../../../../../repositories/conversation/conversationRepository';
import {ConversationLabelRepository} from '../../../../../repositories/conversation/conversationLabelRepository';
import {User} from '../../../../../repositories/entity/user/user';
import {TeamState} from '../../../../../repositories/team/teamState';
import {CallState} from '../../../../../repositories/calling/callState';
import type {MainViewModel} from '../../../../../viewModel/mainViewModel';
import {Config} from '../../../../../config';
import {Core} from '../../../../../service/coreSingleton';
import {withThemeAndRootContext} from '../../../../../auth/util/test/testUtil';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';
import * as DataDog from '../../../../../util/dataDog';
import * as Environment from '../../../../../util/environment';
import {setStrings, translate} from '../../../../../util/localizerUtil/translate';

import en from '../../../../../../i18n/en-US.json';

import {ConversationTabs} from './conversationTabs';
import {SidebarTabs} from '../useSidebarStore';

const internalEnvironmentUrl = 'https://app.wire.com';
const conversationRepository = {
  conversationLabelRepository: {
    getLabelConversations: vi.fn().mockReturnValue([]),
    labels: ko.observableArray([]),
  } as unknown as ConversationLabelRepository,
} as unknown as ConversationRepository;
/** The Meetings entry reads the calls through the app context. */
const mainViewModel = {calling: {callState: container.resolve(CallState)}} as MainViewModel;
const translationRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({mainViewModel, translate}),
);

type TranslationTestFunction = () => void | Promise<void>;
type IsolatedTranslationTestFunction = () => Promise<void>;

function withTranslationStrings(
  strings: typeof en,
  testFunction: TranslationTestFunction,
): IsolatedTranslationTestFunction {
  return async function runTranslationTest(): Promise<void> {
    setStrings({en: strings});

    try {
      await testFunction();
    } finally {
      setStrings({en});
    }
  };
}

function withInternalEnvironment(testFunction: TranslationTestFunction): IsolatedTranslationTestFunction {
  return async function runInternalEnvironmentTest(): Promise<void> {
    const environmentSpy = vi.spyOn(Environment, 'getWebEnvironment').mockReturnValue({
      isDev: false,
      isEdge: false,
      isInternal: true,
      isLinked: false,
      isLocalhost: false,
      isProduction: false,
      isStaging: false,
      name: 'Internal Environment',
    });
    const dataDogSpy = vi.spyOn(DataDog, 'isDataDogEnabled').mockReturnValue(true);

    try {
      await testFunction();
    } finally {
      environmentSpy.mockRestore();
      dataDogSpy.mockRestore();
    }
  };
}

function withTeamCreationEnabled(testFunction: TranslationTestFunction): IsolatedTranslationTestFunction {
  return async function runWithTeamCreationEnabled(): Promise<void> {
    const core = container.resolve(Core);
    const teamState = container.resolve(TeamState);
    const originalVersion = core.backendFeatures.version;
    core.backendFeatures.version = 7;
    const isInTeamSpy = vi.spyOn(teamState, 'isInTeam').mockReturnValue(false);
    const realConfig = Config.getConfig();
    const configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...realConfig,
      FEATURE: {...realConfig.FEATURE, ENABLE_TEAM_CREATION: true},
      MIN_TEAM_CREATION_SUPPORTED_API_VERSION: 7,
    });

    try {
      await testFunction();
    } finally {
      core.backendFeatures.version = originalVersion;
      configSpy.mockRestore();
      isInTeamSpy.mockRestore();
    }
  };
}

function withMeetingsVisible(testFunction: TranslationTestFunction): IsolatedTranslationTestFunction {
  return async function runWithMeetingsVisible(): Promise<void> {
    const core = container.resolve(Core);
    const originalVersion = core.backendFeatures.version;
    core.backendFeatures.version = Config.getConfig().MIN_MEETINGS_SUPPORTED_API_VERSION;

    try {
      await testFunction();
    } finally {
      core.backendFeatures.version = originalVersion;
    }
  };
}

const emptyMeetingStore = createStore<MeetingStoreState>(() => {
  return {
    meetingSeries: [],
    isLoading: false,
    hasLoadError: false,
    loadMeetings: vi.fn().mockResolvedValue(undefined),
    scheduleMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
    meetNowMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
    rotateMeetingLink: vi.fn(),
    updateMeeting: vi.fn().mockReturnValue(task.resolve({failedToAdd: []})),
    deleteMeetingForMe: vi.fn().mockReturnValue(task.resolve(undefined)),
    deleteMeetingForAll: vi.fn().mockReturnValue(task.resolve(undefined)),
    removeMeetingByQualifiedId: vi.fn(),
    syncMeetingByQualifiedId: vi.fn(),
    loadMeetingForEdit: vi.fn(),
  };
});

function renderConversationTabs(
  rootProviderWrapper: ReturnType<typeof createRootProviderWrapperForTest>,
  selfUser = new User('self-user', '', translate),
): ReturnType<typeof render> {
  return render(
    <div id="wire-app">
      {withThemeAndRootContext(
        <MeetingStoreProvider store={emptyMeetingStore}>
          <ConversationTabs
            unreadConversations={[]}
            favoriteConversations={[]}
            archivedConversations={[]}
            groupConversations={[]}
            directConversations={[]}
            channelConversations={[]}
            draftConversations={[]}
            conversationRepository={conversationRepository}
            onChangeTab={vi.fn()}
            currentTab={SidebarTabs.RECENT}
            onClickPreferences={vi.fn()}
            showNotificationsBadge={false}
            selfUser={selfUser}
          />
        </MeetingStoreProvider>,
        rootProviderWrapper,
      )}
    </div>,
  );
}

describe('ConversationTabs — team creation banner', () => {
  it(
    'hides the team creation banner for temporary guests',
    withTeamCreationEnabled(
      withTranslationStrings(en, () => {
        const selfUser = new User('self-user', '', translate);
        selfUser.isTemporaryGuest(true);
        renderConversationTabs(translationRootProviderWrapper, selfUser);
        expect(screen.queryByRole('button', {name: translate('teamUpgradeBannerButtonText')})).not.toBeInTheDocument();
      }),
    ),
  );

  it(
    'shows the team creation banner for regular users',
    withTeamCreationEnabled(
      withTranslationStrings(en, () => {
        const selfUser = new User('self-user', '', translate);
        selfUser.isTemporaryGuest(false);
        renderConversationTabs(translationRootProviderWrapper, selfUser);
        expect(screen.queryByRole('button', {name: translate('teamUpgradeBannerButtonText')})).toBeInTheDocument();
      }),
    ),
  );
});

describe('ConversationTabs', () => {
  it(
    'shows the Meetings entry first, above the conversation tabs',
    withMeetingsVisible(() => {
      renderConversationTabs(translationRootProviderWrapper);

      const [firstTab] = screen.getAllByRole('tab');
      expect(firstTab).toHaveAttribute('data-uie-name', 'go-meetings');
      expect(screen.getAllByTestId('go-meetings')).toHaveLength(1);
    }),
  );

  it(
    'renders the environment disclaimer link in the tooltip and footer',
    withInternalEnvironment(
      withTranslationStrings(en, async () => {
        const {container, getByRole} = renderConversationTabs(translationRootProviderWrapper);
        const disclaimerLink = container.querySelector(`a[href="${internalEnvironmentUrl}"]`);
        const user = userEvent.setup();

        expect(disclaimerLink).toHaveTextContent(internalEnvironmentUrl);
        expect(disclaimerLink).toHaveAttribute('target', '_blank');
        expect(disclaimerLink).toHaveAttribute('rel', 'nofollow noopener noreferrer');

        await user.hover(getByRole('presentation'));

        const tooltipContent = document.querySelector('[data-testid="tooltip-content"]');
        const tooltipLink = tooltipContent?.querySelector(`a[href="${internalEnvironmentUrl}"]`);
        expect(tooltipLink).toHaveTextContent(internalEnvironmentUrl);
        expect(tooltipLink).toHaveAttribute('target', '_blank');
        expect(tooltipLink).toHaveAttribute('rel', 'nofollow noopener noreferrer');
      }),
    ),
  );

  it(
    'keeps translated link and URL positions controlled by the translation',
    withInternalEnvironment(
      withTranslationStrings(
        {
          ...en,
          conversationInternalEnvironmentDisclaimer: 'Open [link]{url}[/link] instead.',
        },
        async () => {
          const {container, getByRole} = renderConversationTabs(translationRootProviderWrapper);
          const disclaimerLink = container.querySelector(`a[href="${internalEnvironmentUrl}"]`);
          const user = userEvent.setup();

          expect(container).toHaveTextContent(`Open ${internalEnvironmentUrl} instead.`);
          expect(disclaimerLink).toHaveTextContent(internalEnvironmentUrl);

          await user.hover(getByRole('presentation'));

          const tooltipContent = document.querySelector('[data-testid="tooltip-content"]');
          const tooltipLink = tooltipContent?.querySelector(`a[href="${internalEnvironmentUrl}"]`);
          expect(tooltipLink).toHaveTextContent(internalEnvironmentUrl);
        },
      ),
    ),
  );

  it(
    'keeps unsupported translated markup as text',
    withInternalEnvironment(
      withTranslationStrings(
        {
          ...en,
          conversationInternalEnvironmentDisclaimer: '<img src="example"> [link]{url}[/link]',
        },
        async () => {
          const {container} = renderConversationTabs(translationRootProviderWrapper);

          expect(container).toHaveTextContent(`<img src="example"> ${internalEnvironmentUrl}`);
          expect(container.querySelector('img')).toBeNull();
        },
      ),
    ),
  );
});
