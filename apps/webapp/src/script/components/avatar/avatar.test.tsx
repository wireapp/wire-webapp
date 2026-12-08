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

import {act, fireEvent, render} from '@testing-library/react';

import {fn, spyOn} from '@vitest/spy';

import {User} from '../../repositories/entity/user/user';
import {ServiceEntity} from '../../repositories/integration/serviceEntity';
import {container} from 'tsyringe';
import {AssetRemoteData} from '../../repositories/assets/assetRemoteData';
import {AssetRepository} from '../../repositories/assets/assetRepository';
import {viewportObserver} from '../../util/dom/viewportObserver';
import {
  createRootContextValueForTest,
  createFireAndForgetInvokerForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';

import {Avatar} from './avatar';
import {translateForTest} from '../../util/test/translateForTest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'runOnlyPendingTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

describe('Avatar', () => {
  it('executes onClick with current participant', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const props = {
      fireAndForgetInvoker,
      onAvatarClick: fn(),
      participant,
    };

    const {getByTestId} = render(<Avatar {...props} />, {wrapper: rootProviderWrapper});

    const userAvatar = getByTestId('element-avatar-user');
    fireEvent.click(userAvatar);

    expect(props.onAvatarClick).toHaveBeenCalledWith(props.participant);
  });

  it('renders temporary guest avatar', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');
    participant.isTemporaryGuest(true);

    const {getByTestId} = render(<Avatar participant={participant} fireAndForgetInvoker={fireAndForgetInvoker} />, {
      wrapper: rootProviderWrapper,
    });
    expect(getByTestId('element-avatar-temporary-guest')).not.toBeNull();
  });

  it('renders service avatar', () => {
    const participant = new ServiceEntity({id: 'id'});
    participant.name('Anton Bertha');

    const {getByTestId} = render(<Avatar participant={participant} fireAndForgetInvoker={fireAndForgetInvoker} />, {
      wrapper: rootProviderWrapper,
    });
    expect(getByTestId('element-avatar-service')).not.toBeNull();
  });

  /**
   * This behaviour exists in the message list for message avatars and in the conversation details in the services section.
   */
  it('renders service avatar with participant of type User but isService = true', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');
    participant.isService = true;

    const {getByTestId} = render(<Avatar participant={participant} fireAndForgetInvoker={fireAndForgetInvoker} />, {
      wrapper: rootProviderWrapper,
    });
    expect(getByTestId('element-avatar-service')).not.toBeNull();
  });

  it('renders user avatar', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const {getByTestId} = render(<Avatar participant={participant} fireAndForgetInvoker={fireAndForgetInvoker} />, {
      wrapper: rootProviderWrapper,
    });
    expect(getByTestId('element-avatar-user')).not.toBeNull();
  });

  it('uses the explicitly passed invoker for user avatar image work', async () => {
    const rootContextInvoker = createFireAndForgetInvokerForTest();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const fireAndForgetInvokerSpy = spyOn(fireAndForgetInvoker, 'fireAndForget');
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({fireAndForgetInvoker: rootContextInvoker, translate: translateForTest}),
    );
    const originalTrackElement = viewportObserver.trackElement;
    const assetRepository = container.resolve(AssetRepository);
    const avatarObjectUrl = Promise.withResolvers<string>();
    const getObjectUrl = spyOn(assetRepository, 'getObjectUrl').mockReturnValue(avatarObjectUrl.promise);
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');
    const pictureResource = {downloadProgress: 100} as AssetRemoteData;
    testTimerApi.useFakeTimers();
    try {
      participant.previewPictureResource(pictureResource);
      testTimerApi.runOnlyPendingTimers();
    } finally {
      testTimerApi.useRealTimers();
    }

    viewportObserver.trackElement = (_element, onVisibilityChange) => {
      onVisibilityChange(true, true);
    };

    try {
      const {container, unmount} = render(
        <Avatar
          participant={participant}
          fireAndForgetInvoker={fireAndForgetInvoker}
          translateFunction={translateForTest}
        />,
        {wrapper},
      );
      expect(getObjectUrl).toHaveBeenCalledWith(pictureResource);
      await act(async () => {
        avatarObjectUrl.resolve('blob:user-avatar');
        await fireAndForgetInvoker.waitUntilAllSettled();
      });

      expect(container.querySelector('img')).toHaveAttribute('src', 'blob:user-avatar');
      expect(fireAndForgetInvokerSpy).toHaveBeenCalledTimes(1);
      expect(rootContextInvoker.fireAndForget).not.toHaveBeenCalled();
      unmount();
    } finally {
      avatarObjectUrl.resolve('blob:user-avatar');
      viewportObserver.trackElement = originalTrackElement;
      getObjectUrl.mockRestore();
    }
  });

  it('uses the supplied translation when rendered without a RootProvider', () => {
    const participant = new User('id', '', translateForTest);
    participant.name('Anton Bertha');

    const {getByTestId} = render(
      <Avatar
        participant={participant}
        fireAndForgetInvoker={fireAndForgetInvoker}
        translateFunction={translateForTest}
      />,
    );

    expect(getByTestId('element-avatar-user')).not.toBeNull();
  });
});
