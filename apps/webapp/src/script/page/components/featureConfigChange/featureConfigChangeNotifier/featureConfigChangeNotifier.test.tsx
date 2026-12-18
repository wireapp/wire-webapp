/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import 'core-js/full/reflect';

import '../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {act, render, waitFor} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {FEATURE_STATUS, FEATURE_KEY, FeatureList} from '../../../../apiClient/team/feature/featureList.types';
import {Runtime} from '../../../../commons/util/runtime';

import {PrimaryModal} from '../../../../components/modals/primaryModal';
import en from '../../../../../i18n/en-US.json';
import {TeamState} from '../../../../repositories/team/teamState';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../../../util/localizerUtil/translate';

import {FeatureConfigChangeNotifier} from './featureConfigChangeNotifier';

setStrings({en});

describe('FeatureConfigChangeNotifier', () => {
  const showModalSpy = vi.spyOn(PrimaryModal, 'show');
  const rootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translate}));

  beforeEach(() => {
    showModalSpy.mockClear();
    localStorage.clear();
    vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
    vi.spyOn(Runtime, 'isWindows').mockReturnValue(true);
  });

  const baseConfig: FeatureList = {
    [FEATURE_KEY.FILE_SHARING]: {
      status: FEATURE_STATUS.DISABLED,
    },
    [FEATURE_KEY.VIDEO_CALLING]: {
      status: FEATURE_STATUS.DISABLED,
    },
    [FEATURE_KEY.SELF_DELETING_MESSAGES]: {
      status: FEATURE_STATUS.DISABLED,
      config: {enforcedTimeoutSeconds: 0},
    },
    [FEATURE_KEY.CONFERENCE_CALLING]: {
      config: {useSFTForOneToOneCalls: false},
      status: FEATURE_STATUS.DISABLED,
    },
    [FEATURE_KEY.CONVERSATION_GUEST_LINKS]: {
      status: FEATURE_STATUS.DISABLED,
    },
    [FEATURE_KEY.ENFORCE_DOWNLOAD_PATH]: {
      status: FEATURE_STATUS.DISABLED,
      config: {enforcedDownloadLocation: ''},
    },
  };

  it.each([
    [FEATURE_KEY.FILE_SHARING, true],
    [FEATURE_KEY.VIDEO_CALLING, true],
    [FEATURE_KEY.CONFERENCE_CALLING, false],
    [FEATURE_KEY.CONVERSATION_GUEST_LINKS, true],
    [FEATURE_KEY.ENFORCE_DOWNLOAD_PATH, true],
  ] as const)('shows a modal when feature %s is turned on and off', async (feature, hasDisabledNotification) => {
    const teamState = new TeamState();
    render(<FeatureConfigChangeNotifier selfUserId={'self'} teamState={teamState} />, {wrapper: rootProviderWrapper});
    act(() => {
      teamState.teamFeatures(baseConfig);
    });

    act(() => {
      teamState.teamFeatures({
        ...baseConfig,
        [feature]: {
          status: FEATURE_STATUS.ENABLED,
          ...(feature === FEATURE_KEY.ENFORCE_DOWNLOAD_PATH && {config: {enforcedDownloadLocation: 'dlpath'}}),
        },
      });
    });

    await waitFor(() => {
      expect(showModalSpy).toHaveBeenCalledTimes(1);
      expect(showModalSpy).toHaveBeenCalledWith(
        PrimaryModal.type.ACKNOWLEDGE,
        expect.objectContaining({
          text: expect.objectContaining({
            translatedMessage: expect.objectContaining({kind: 'translation'}),
          }),
        }),
        undefined,
        translate,
      );
    });

    act(() => {
      teamState.teamFeatures({
        ...baseConfig,
        [feature]: {
          status: FEATURE_STATUS.DISABLED,
          ...(feature === FEATURE_KEY.ENFORCE_DOWNLOAD_PATH && {config: {enforcedDownloadLocation: ''}}),
        },
      });
    });

    if (!hasDisabledNotification) {
      expect(showModalSpy).toHaveBeenCalledTimes(1);
    } else {
      await waitFor(() => {
        expect(showModalSpy).toHaveBeenCalledTimes(2);
        expect(showModalSpy).toHaveBeenCalledWith(
          PrimaryModal.type.ACKNOWLEDGE,
          expect.objectContaining({
            text: expect.objectContaining({
              translatedMessage: expect.objectContaining({kind: 'translation'}),
            }),
          }),
          undefined,
          translate,
        );
      });
    }
  });

  it('saves previous state of feature and warn of feature change at mount time', async () => {
    const teamState = new TeamState();
    teamState.teamFeatures(baseConfig);

    const {unmount} = render(<FeatureConfigChangeNotifier selfUserId={'self'} teamState={teamState} />, {
      wrapper: rootProviderWrapper,
    });

    unmount();
    expect(showModalSpy).not.toHaveBeenCalled();

    teamState.teamFeatures({...baseConfig, [FEATURE_KEY.FILE_SHARING]: {status: FEATURE_STATUS.ENABLED}});
    render(<FeatureConfigChangeNotifier selfUserId={'self'} teamState={teamState} />, {wrapper: rootProviderWrapper});
    expect(showModalSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      {status: FEATURE_STATUS.DISABLED, config: {enforcedTimeoutSeconds: 0}},
      {status: FEATURE_STATUS.ENABLED, config: {enforcedTimeoutSeconds: 10}},
      'Self-deleting messages are now mandatory. New messages will self-delete after 10 seconds.',
    ],
    [
      {status: FEATURE_STATUS.DISABLED, config: {enforcedTimeoutSeconds: 0}},
      {status: FEATURE_STATUS.ENABLED, config: {enforcedTimeoutSeconds: 0}},
      'Self-deleting messages are enabled. You can set a timer before writing a message.',
    ],
    [
      {status: FEATURE_STATUS.ENABLED, config: {enforcedTimeoutSeconds: 0}},
      {status: FEATURE_STATUS.ENABLED, config: {enforcedTimeoutSeconds: 10}},
      'Self-deleting messages are now mandatory. New messages will self-delete after 10 seconds.',
    ],
    [
      {status: FEATURE_STATUS.ENABLED, config: {enforcedTimeoutSeconds: 10}},
      {status: FEATURE_STATUS.DISABLED, config: {enforcedTimeoutSeconds: 0}},
      'Self-deleting messages are disabled',
    ],
  ])(
    'indicates the config change when self deleting messages have changed (%s) to (%s)',
    async (fromStatus, toStatus) => {
      const teamState = new TeamState();
      render(<FeatureConfigChangeNotifier selfUserId={'self'} teamState={teamState} />, {
        wrapper: rootProviderWrapper,
      });
      act(() => {
        teamState.teamFeatures({
          ...baseConfig,
          [FEATURE_KEY.SELF_DELETING_MESSAGES]: fromStatus,
        });
      });

      act(() => {
        teamState.teamFeatures({
          ...baseConfig,
          [FEATURE_KEY.SELF_DELETING_MESSAGES]: toStatus,
        });
      });

      await waitFor(() => {
        expect(showModalSpy).toHaveBeenCalledTimes(1);
        expect(showModalSpy).toHaveBeenCalledWith(
          PrimaryModal.type.ACKNOWLEDGE,
          {
            hideCloseBtn: false,
            primaryAction: undefined,
            preventClose: false,
            text: expect.objectContaining({
              translatedMessage: expect.objectContaining({kind: 'translation'}),
            }),
          },
          undefined,
          translate,
        );
      });
    },
  );
});
