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

import '../../../../../../../../../test/vitest/reactTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {fireEvent, render} from '@testing-library/react';
import ko from 'knockout';
import {noop} from 'noop-esm';

import {AssetTransferState} from '../../../../../../../repositories/assets/assetTransferState';
import {FileAsset} from '../../../../../../../repositories/entity/message/fileAsset';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../../page/testSupport/rootContextTestSupport';

import {MediaButton, MediaButtonProps} from './mediaButton';
import {translateForTest} from '../../../../../../../util/test/translateForTest';
import {registerTestIdAttributeForEachTest} from '../../../../../../../util/test/registerTestIdAttributeForEachTest';

registerTestIdAttributeForEachTest({afterEach, beforeEach, testIdAttribute: 'data-uie-name'});

describe('MediaButton', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );

  const getDefaultProps = (): MediaButtonProps => {
    const videoElement = document.createElement('video');

    return {
      asset: {
        downloadProgress: ko.pureComputed(() => {
          return 0;
        }),
      } as FileAsset,
      cancel: noop,
      large: false,
      mediaElement: videoElement,
      pause: () => {
        videoElement.dispatchEvent(new Event('pause'));
      },
      play: () => {
        videoElement.dispatchEvent(new Event('playing'));
      },
      transferState: AssetTransferState.UPLOAD_PENDING,
      uploadProgress: 0,
    };
  };

  it('displays the media buttons if the media is uploaded', () => {
    const props: MediaButtonProps = {...getDefaultProps(), transferState: AssetTransferState.UPLOADED};

    props.play = vi.fn(props.play);
    props.pause = vi.fn(props.pause ?? noop);

    const {getByRole} = render(<MediaButton {...props} />, {wrapper: rootProviderWrapper});

    const playButton = getByRole('button', {name: 'mediaBtnPlay'});
    fireEvent.click(playButton);
    expect(props.play).toHaveBeenCalledTimes(1);

    const pauseButton = getByRole('button', {name: 'mediaBtnPause'});
    fireEvent.click(pauseButton);
    expect(props.pause).toHaveBeenCalledTimes(1);
  });

  it('displays a loader if the media is being downloaded', () => {
    const props: MediaButtonProps = {...getDefaultProps(), transferState: AssetTransferState.DOWNLOADING};

    const {queryByTestId} = render(<MediaButton {...props} />, {wrapper: rootProviderWrapper});

    expect(queryByTestId('status-loading-media')).not.toBe(null);
  });

  it('displays a loader if the media is being uploaded', () => {
    const props: MediaButtonProps = {...getDefaultProps(), transferState: AssetTransferState.UPLOADING};

    const {queryByTestId} = render(<MediaButton {...props} />, {wrapper: rootProviderWrapper});

    expect(queryByTestId('status-loading-media')).not.toBe(null);
  });
});
