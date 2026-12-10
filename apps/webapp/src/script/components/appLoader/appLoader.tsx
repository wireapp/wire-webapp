/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {FC, ReactNode, useEffect, useRef, useState} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {styles} from './appLoader.styles';

import {User} from '../../repositories/entity/user/user';
import {LoadingBar} from '../loadingBar/loadingBar';

interface AppLoaderProps {
  fireAndForgetInvoker: FireAndForgetInvoker;
  init: (onProgress: (message?: string) => void) => Promise<User | undefined>;
  children: (selfUser: User) => ReactNode;
}

interface LoadingProgress {
  message: string;
}

const defaultLoadingState: LoadingProgress = {
  message: '',
};

export const AppLoader: FC<AppLoaderProps> = ({fireAndForgetInvoker, init, children}) => {
  const [loadingState, setLoadingState] = useState<LoadingProgress>(defaultLoadingState);
  const [selfUser, setSelfUser] = useState<User>();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (!isFirstRender.current) {
      return;
    }
    isFirstRender.current = false;

    fireAndForgetInvoker.fireAndForget(async () => {
      await init(message => {
        setLoadingState(previousState => {
          return {message: message ?? previousState?.message ?? ''};
        });
      }).then(user => {
        return setSelfUser(user);
      });
    });
  }, [fireAndForgetInvoker, init]);

  if (selfUser !== undefined) {
    return children(selfUser);
  }

  return (
    <div css={styles} data-uie-name="status-webapp" data-uie-value="is-loading">
      <LoadingBar {...loadingState} />
    </div>
  );
};
