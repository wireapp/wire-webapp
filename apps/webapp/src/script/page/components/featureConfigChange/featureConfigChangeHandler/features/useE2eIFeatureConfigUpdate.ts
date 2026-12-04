/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {useEffect} from 'react';

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {configureE2EI} from './e2eIdentity';

import {FEATURE_KEY, FeatureList} from '../../../../../apiClient/team/feature/featureList.types';
import {
  FeatureUpdateType,
  detectTeamFeatureUpdate,
} from '../../../../../repositories/team/teamFeatureConfigChangeDetector/teamFeatureConfigChangeDetector';
import {TeamRepository} from '../../../../../repositories/team/teamRepository';

type UseE2EIFeatureConfigUpdateOptions = {
  readonly teamRepository: TeamRepository;
  readonly clock: Clock;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};

type FeatureConfigUpdate = {
  readonly prevFeatureList?: FeatureList;
  readonly newFeatureList: FeatureList;
};

export function useE2EIFeatureConfigUpdate(options: UseE2EIFeatureConfigUpdateOptions): void {
  const {teamRepository, clock, fireAndForgetInvoker} = options;
  useEffect(() => {
    async function onConfigUpdate(configUpdate: FeatureConfigUpdate): Promise<void> {
      const {type} = detectTeamFeatureUpdate(configUpdate, FEATURE_KEY.MLSE2EID);

      if (type !== FeatureUpdateType.UNCHANGED) {
        const client = await configureE2EI({
          teamFeatures: configUpdate.newFeatureList,
          clock,
          fireAndForgetInvoker,
        });
        await client?.startTimers();
      }
    }

    function onFeatureConfigUpdated(configUpdate: FeatureConfigUpdate): void {
      fireAndForgetInvoker.fireAndForget(async () => {
        await onConfigUpdate(configUpdate);
      });
    }

    teamRepository.on('featureConfigUpdated', onFeatureConfigUpdated);

    return () => {
      teamRepository.off('featureConfigUpdated', onFeatureConfigUpdated);
    };
  }, [teamRepository, clock, fireAndForgetInvoker]);
}
