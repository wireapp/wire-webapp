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

import {useCallback, useEffect, useState} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {MediaDevicesHandler} from '../repositories/media/mediaDevicesHandler';
import {MediaStreamHandler} from '../repositories/media/mediaStreamHandler';
import {getLogger} from '../util/logger';

const logger = getLogger('useInitializeMediaDevices');

type MediaDeviceInitializationState = {areMediaDevicesInitialized: boolean};

type UseInitializeMediaDevicesOptions = {
  readonly devicesHandler: MediaDevicesHandler;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly streamHandler: MediaStreamHandler;
};

export const useInitializeMediaDevices = (
  options: UseInitializeMediaDevicesOptions,
): MediaDeviceInitializationState => {
  const {devicesHandler, fireAndForgetInvoker, streamHandler} = options;
  const [areMediaDevicesInitialized, setAreMediaDevicesInitialized] = useState(false);

  const initializeMediaDevices = useCallback(async () => {
    try {
      const stream = await streamHandler.requestMediaStreamAccess(true);

      if (stream !== undefined && stream !== null) {
        stream.getTracks().forEach(track => {
          track.stop();
        });
      }
      await devicesHandler?.initializeMediaDevices(true, true);
    } catch (error: unknown) {
      logger.warn(`Initialization of media devices failed:`, {error});
    } finally {
      setAreMediaDevicesInitialized(true);
    }
  }, [devicesHandler, streamHandler]);

  useEffect(() => {
    fireAndForgetInvoker.fireAndForget(initializeMediaDevices);
  }, [fireAndForgetInvoker, initializeMediaDevices]);

  return {areMediaDevicesInitialized};
};
